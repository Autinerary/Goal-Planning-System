import { createClient } from '@/lib/supabase/server'
import { searchProducts } from './products'
import { orIlikeValue } from './words'
import { planSearch, readSearch, type SearchPlan } from './plan'
import { AROUND_KM, listedTown, listingNamed, searchResources } from '@/lib/supabase/queries'

/**
 * Search across every kind of thing ResourceHub holds (Odosa).
 *
 * Three sources that were previously only reachable from three separate tabs:
 *   service — public.resources        (a place or person you go to)
 *   product — public.products         (something you buy)
 *   post    — public.community_posts  (something someone wrote)
 *
 * They stay DISTINCT rather than being flattened into one list of "results".
 * A therapist, a weighted blanket and a question about masking are not
 * interchangeable, and a single ranked list would imply they were. Each result
 * carries `kind`, and the page groups by it.
 */

export type ResultKind = 'service' | 'product' | 'post'

export interface UniversalResult {
  kind: ResultKind
  id: string
  title: string
  description: string
  href: string
  category?: string
  /** Services and products only. */
  rating?: number | null
  ratingCount?: number
  price?: number | null
  currency?: string | null
  source_type?: string | null
  location?: string | null
  /** Services that come close: what was asked for that they don't mention. */
  missing?: string[]
  /** Posts only. */
  answerCount?: number
  isSolved?: boolean
}

export interface UniversalResults {
  services: UniversalResult[]
  products: UniversalResult[]
  posts: UniversalResult[]
  total: number
  /** How the search was read: the needs, the kind of place and where. */
  plan?: SearchPlan
  /** The English words searched for, when others were typed. */
  read?: string
  /** Not checked, because reading them failed. That isn't “no matches”. */
  failed: ResultKind[]
}

const EMPTY: UniversalResults = { services: [], products: [], posts: [], total: 0, failed: [] }

export interface UniversalFilters {
  /** Which types to include. Empty or absent means all three. */
  kinds?: ResultKind[]
  /** Norm tags. Applies to services and posts; products carry no norm data. */
  norms?: string[]
  /** The language the page is in, and “Search the exact words instead”. */
  lang?: string
  exact?: boolean
  /** How to order within each section. */
  sort?: 'relevance' | 'rating' | 'newest'
}

/** Where the person lives, for a town typed that could be more than one. */
async function savedPlace(): Promise<unknown> {
  try {
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return null
    return (await supabase.from('profiles').select('location').eq('id', user.id).maybeSingle()).data?.location
  } catch {
    return null
  }
}

export async function universalSearch(
  query: string,
  filters: UniversalFilters = {},
  perKind = 12
): Promise<UniversalResults> {
  const written = (query || '').trim()
  if (!written) return EMPTY
  // Listings and shop items are in English. Tidbits are searched for the words as typed as well.
  const reading = filters.exact ? undefined : await readSearch(written, filters.lang, listingNamed)
  const term = reading?.text ?? written
  // Read as the search page reads it (lib/search/plan.ts), by words alone.
  const plan = await planSearch(term, { written, exact: filters.exact, home: savedPlace, listed: listedTown })
  const elsewhere = Boolean(plan.support.length || plan.place)
  const failed: ResultKind[] = []

  const wanted = (k: ResultKind) =>
    !filters.kinds || filters.kinds.length === 0 || filters.kinds.includes(k)
  const norms = (filters.norms || []).filter(Boolean)
  // Products have no norm tagging at all. Rather than returning them anyway
  // and silently ignoring the filter, they are excluded while a norm filter is
  // active — and the page says so, so it does not look like a broken query.
  const normFilterActive = norms.length > 0

  const supabase = createClient()
  // Escaped and quoted: a comma or bracket in what someone typed used to end
  // the filter or add conditions to it (lib/search/words.ts).
  const likes = Array.from(new Set([term, written])).map((text) => orIlikeValue(text.slice(0, 200)))

  // All three in parallel — one slow source should not hold up the others.
  // Each is caught individually so a single failure degrades that section
  // rather than emptying the whole page.
  // Each source is wrapped so a single failure degrades that one section
  // instead of emptying the page. Supabase's builder is a PromiseLike, not a
  // Promise, so it has no .catch() — the try/catch has to be explicit.
  const safe = async <T,>(kind: ResultKind, fn: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await fn()
    } catch {
      console.error('[universalSearch] source failed')
      failed.push(kind)
      return fallback
    }
  }

  const [services, products, posts] = await Promise.all([
    safe('service', async () => {
      if (!wanted('service')) return []
      const { results, closest } = await searchResources({
        query: plan.query, support: plan.support, kinds: plan.kinds, raw: plan.raw, names: plan.names, scope: plan.scope,
        groups: plan.groups, softWords: plan.softWords, userLocation: plan.start,
        maxDistance: plan.placeOnly && plan.start ? AROUND_KM : undefined, barriers: norms.length ? norms : undefined,
      }, filters.sort || 'relevance', 1, perKind)
      return results.length ? results : closest || []
    }, [] as any[]),

    safe('product', async () => {
      if (!wanted('product') || normFilterActive || elsewhere) return []
      return (await searchProducts({ query: term })).slice(0, perKind)
    }, [] as any[]),

    safe('post', async () => {
      if (!wanted('post') || plan.place) return []
      let q = supabase
        .from('community_posts')
        .select('id, title, body_markdown, answer_count, accepted_answer_id, barrier_tags, score, created_at')
        .eq('is_deleted', false)
        .or(likes.map((like) => `title.ilike.${like},body_markdown.ilike.${like}`).join(','))
      // overlaps, not contains: several norms should widen the result set,
      // not demand a post carry all of them.
      if (normFilterActive) q = q.overlaps('barrier_tags', norms)
      q = filters.sort === 'newest'
        ? q.order('created_at', { ascending: false })
        : q.order('last_activity_at', { ascending: false })
      const { data } = await q.limit(perKind)
      return data || []
    }, [] as any[]),
  ])

  // Ratings for the services in one round-trip rather than one query each.
  let ratingByResource = new Map<string, { avg: number; count: number }>()
  if (services.length > 0) {
    try {
      const { data } = await supabase
        .from('ratings')
        .select('resource_id, overall_score')
        .in('resource_id', services.map((s: any) => s.id))
      const agg = new Map<string, { sum: number; count: number }>()
      for (const r of data || []) {
        const cur = agg.get(r.resource_id) || { sum: 0, count: 0 }
        cur.sum += Number(r.overall_score) || 0
        cur.count += 1
        agg.set(r.resource_id, cur)
      }
      ratingByResource = new Map(
        Array.from(agg.entries()).map(([k, v]) => [k, { avg: v.sum / v.count, count: v.count }])
      )
    } catch {
      /* ratings are decoration here — a failure must not hide the services */
    }
  }

  const serviceResults: UniversalResult[] = services.map((s: any) => {
    const r = ratingByResource.get(s.id)
    return {
      kind: 'service',
      id: s.id,
      title: s.name,
      description: s.description || '',
      href: `/resources/${s.id}`,
      category: s.category,
      rating: r ? r.avg : null,
      ratingCount: r?.count ?? 0,
      location: s.location?.city || null,
      missing: s.missing,
    }
  })

  const productResults: UniversalResult[] = products.map((p: any) => ({
    kind: 'product',
    id: p.id,
    title: p.name,
    description: p.description || '',
    href: `/shop/${p.id}`,
    category: p.category,
    rating: p.averageRating || null,
    ratingCount: p.ratingCount ?? 0,
    price: p.price ?? null,
    currency: p.currency ?? null,
    source_type: p.source_type ?? null,
  }))

  const postResults: UniversalResult[] = posts.map((p: any) => ({
    kind: 'post',
    id: p.id,
    title: p.title,
    // Markdown stripped just enough to read as a plain excerpt.
    description: String(p.body_markdown || '')
      .replace(/[#*_`>\[\]]/g, '')
      .slice(0, 200),
    href: `/community/post/${p.id}`,
    category: Array.isArray(p.barrier_tags) ? p.barrier_tags[0] : undefined,
    answerCount: p.answer_count ?? 0,
    isSolved: p.accepted_answer_id != null,
  }))

  // Sort within each section. Rating order is applied after the fact because
  // a service's rating is an aggregate of another table, not a column.
  if (filters.sort === 'rating') {
    const byRating = (a: UniversalResult, b: UniversalResult) =>
      (b.rating ?? -1) - (a.rating ?? -1)
    serviceResults.sort(byRating)
    productResults.sort(byRating)
  }

  return {
    services: serviceResults,
    products: productResults,
    posts: postResults,
    total: serviceResults.length + productResults.length + postResults.length,
    plan,
    read: reading?.lang ? term : undefined,
    failed,
  }
}
