import { NextRequest, NextResponse } from 'next/server'
import { isAgeRange, isSpecialTag, isConnectionType, isSourceType, isTherapyChoice } from '@/lib/filters/taxonomy'
import { isActivity, keywordGroupsFor } from '@/lib/search/keywordFilters'
import { tidbitCommentaries, wantsTidbitCommentaries, type TidbitCommentary } from '@/lib/search/tidbitCommentaries'
import {
  searchResources,
  distanceFrom,
  compareNearFirst,
  nearGroup,
  AROUND_KM,
  listedTown,
  listingNamed,
  NEAR_KM,
  TooManyMatches,
  type SearchFilters,
  type SortOption,
  type SortRule,
} from '@/lib/supabase/queries'
import { createClient } from '@/lib/supabase/server'
import { semanticResourceSearch } from '@/lib/supabase/vector-queries'
import { lifeAreaKeywords } from '@/lib/search/lifeAreas'
import { searchProducts } from '@/lib/search/products'
import { conditionStems } from '@/lib/search/conditions'
import { eventEnded, hasListingLimits, isNeed, nearbyRequest, placeScope, savedCountryScope } from '@/lib/search/support'
import { couldBeOthers, planSearch, readSearch } from '@/lib/search/plan'
import { towns } from '@/lib/search/townsHere'
import { isShopFilterId } from '@/lib/shop/categories'
import { clientIp, rateLimited } from '@/lib/rateLimit'
import { teamStates } from '@/lib/team'
import { tagGroupsFor, wantsLocalGroups, isTag, SERVICE_AGES } from '@/lib/filters/tags'

// The same URL can return a different origin and team for each signed-in person.
export const dynamic = 'force-dynamic'

// Reading a sentence with AI (ai=1) is a paid call (lib/llm.ts). Signed-out
// searches get a tighter limit per address, signed-in ones a looser one per
// person; past it, the sentence is read by its words alone, so the search
// still works (bug audit, 17 November 2026, item 16).
const AI_READS_SIGNED_OUT = 15
const AI_READS_SIGNED_IN = 60
const AI_WINDOW_MS = 10 * 60_000

// How far “local” is where we know no town to be in: most of the world.
const LOCAL_KM = 30

/** Only a sentence is asked about at all (lib/search/plan.ts). */
async function mayReadWithAI(request: NextRequest): Promise<boolean> {
  let userId: string | null = null
  try {
    const {
      data: { user },
    } = await createClient().auth.getUser()
    userId = user?.id ?? null
  } catch {
    userId = null
  }
  return userId
    ? !rateLimited('search-ai-user', userId, AI_READS_SIGNED_IN, AI_WINDOW_MS)
    : !rateLimited('search-ai-ip', clientIp(request.headers), AI_READS_SIGNED_OUT, AI_WINDOW_MS)
}

const VALID_SORT_KEYS: SortOption[] = [
  'relevance',
  'rating',
  'distance',
  'reviews',
  'newest',
  'cost',
]

/**
 * Parse the `sort` query param. Accepts either:
 *  - a single sort key:        ?sort=rating
 *  - a multi-rule, comma list: ?sort=cost:asc,rating:desc
 */
function parseSortParam(raw: string | null): SortOption | SortRule[] {
  if (!raw) return 'relevance'
  if (!raw.includes(',') && !raw.includes(':')) {
    return VALID_SORT_KEYS.includes(raw as SortOption) ? (raw as SortOption) : 'relevance'
  }
  const rules: SortRule[] = []
  for (const piece of raw.split(',')) {
    const trimmed = piece.trim()
    if (!trimmed) continue
    const [keyRaw, dirRaw] = trimmed.split(':')
    const key = keyRaw?.trim() as SortOption
    const dir = (dirRaw?.trim() === 'asc' ? 'asc' : 'desc') as 'asc' | 'desc'
    if (VALID_SORT_KEYS.includes(key)) {
      rules.push({
        key,
        direction: !dirRaw && (key === 'cost' || key === 'distance') ? 'asc' : dir,
      })
    }
  }
  return rules.length > 0 ? rules : 'relevance'
}


export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams

    // Extract query parameters
    const written = searchParams.get('q') || undefined
    const conditions = searchParams.get('conditions')?.split(',').filter(Boolean)
    // “Search the exact words instead” is exact=1; a part taken away is drop=.
    const exact = searchParams.get('exact') === '1'
    const drop = (searchParams.get('drop') || '').split(',').filter(Boolean)
    // Listings are in English: “terapeuta en Toronto” is searched as “therapist in Toronto”, and the page says so (`read`).
    const reading = written && !exact ? await readSearch(written, request.cookies.get('rh_language')?.value, listingNamed) : undefined
    const typed = reading?.text ?? written
    const read = reading?.lang ? typed : undefined
    // What we say back to the person is in their own words.
    const theirs = new Map(Object.entries(reading?.said ?? {}).map(([en, said]) => [en.toLowerCase(), said]))
    const inTheirWords = (words: string[]) => words.map((word) => theirs.get(word.toLowerCase()) ?? word)
    const typedPlace = placeScope(typed)
    const categories = searchParams.get('categories')
      ? searchParams.get('categories')!.split(',').filter(Boolean)
      : undefined
    const barriers = searchParams.get('barriers')
      ? searchParams.get('barriers')!.split(',').filter(Boolean)
      : undefined
    const lifeAreas = searchParams.get('lifeAreas')
      ? searchParams.get('lifeAreas')!.split(',').filter(Boolean)
      : undefined
    const ratingStars = searchParams.get('ratingStars')
      ? searchParams
          .get('ratingStars')!
          .split(',')
          .map((s) => Number(s))
          .filter((n) => !Number.isNaN(n))
      : undefined
    const minRating = searchParams.get('minRating')
      ? Number(searchParams.get('minRating'))
      : undefined
    const minPrice = searchParams.get('minPrice')
      ? Number(searchParams.get('minPrice'))
      : undefined
    const maxPrice = searchParams.get('maxPrice')
      ? Number(searchParams.get('maxPrice'))
      : undefined
    const maxDistance = searchParams.get('maxDistance')
      ? Number(searchParams.get('maxDistance'))
      : undefined
    // Odosa's new filters. Each value is validated against its vocabulary —
    // an unrecognised string would otherwise reach the query builder and
    // silently match nothing, which reads as "the filter is broken".
    const csv = (key: string) =>
      searchParams.get(key) ? searchParams.get(key)!.split(',').filter(Boolean) : undefined
    const ageRanges = csv('ageRanges')?.filter(isAgeRange)
    const specialTags = csv('specialTags')?.filter(isSpecialTag)
    const connectionTypes = csv('connectionTypes')?.filter(isConnectionType)
    const sourceTypes = csv('sourceTypes')?.filter(isSourceType)
    // Activities (Swimming, Horseback Riding, Animal Therapy) and therapy
    // kinds, matched on what listings say (lib/search/keywordFilters.ts).
    const activities = csv('activities')?.filter(isActivity) || []
    const therapy = csv('therapy')?.filter(isTherapyChoice) || []
    const keywordGroups = keywordGroupsFor(activities, therapy)

    // Tags, free or paid, online, and the age of a service (lib/filters/tags.ts;
    // the team's planning note, October 2026, Goal 1).
    const tagIds = csv('tags')?.filter(isTag) || []
    const tagGroups = tagGroupsFor(tagIds)
    // "Surprising Finds" is a tag a listing carries (the team's notes).
    if (specialTags?.includes('surprising_find')) tagGroups.push(['surprising_find'])
    const costParam = searchParams.get('cost')
    const costType = costParam === 'free' || costParam === 'paid' ? costParam : undefined
    const delivery = searchParams.get('online') === '1' ? ('online' as const) : undefined
    // A short wait, by what people said or the service states (STEP 83).
    const shortWait = searchParams.get('wait') === 'short'
    const age = SERVICE_AGES.find((a) => a.id === searchParams.get('age'))
    const startedAfter = age ? new Date(Date.now() - age.days * 86_400_000).toISOString().slice(0, 10) : undefined

    const sort = parseSortParam(searchParams.get('sort'))
    const page = Number(searchParams.get('page') || '1')
    const pageSize = Number(searchParams.get('pageSize') || '20')
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 200 ||
        [maxDistance, minPrice, maxPrice].some(n => n != null && (!Number.isFinite(n) || n < 0))) {
      return NextResponse.json({ error: 'Invalid search filters' }, { status: 400 })
    }

    // Get user location from profile if authenticated
    let userLocation: { lat: number; lng: number; province?: string } | undefined = undefined
    // Who is searching, so the page can say "Near Surrey, BC", or offer to
    // set a location (Riipen Labs, Group 8).
    let signedIn = false
    let place: string | null = null
    let userId: string | null = null
    let country: string | null = null
    let home: unknown = null
    const pin = searchParams.get('near')?.trim()

    try {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()

      if (user) {
        signedIn = true
        userId = user.id
      }
      // A place typed in full is the place. A town alone (“London”) is read
      // with where the person lives, and their pin only when none is typed.
      if (user && !pin && (!typedPlace || typedPlace.guess || couldBeOthers(typedPlace))) {
        const profile = await supabase
          .from('profiles')
          .select('location')
          .eq('id', user.id)
          .single()

        if (profile.data?.location) {
          const location = profile.data.location as any
          home = location
          country = typeof location?.country === 'string' && location.country.trim() ? location.country.trim() : null
          if (Number.isFinite(location?.lat) && Math.abs(location.lat) <= 90 &&
              Number.isFinite(location?.lng) && Math.abs(location.lng) <= 180) {
            userLocation = {
              lat: location.lat,
              lng: location.lng,
              province: typeof location.province === 'string' ? location.province : undefined,
            }
            place = [location.city, location.province].map((v: unknown) => (typeof v === 'string' ? v.trim() : '')).filter(Boolean).join(', ') || null
          }
        }
      }
    } catch {
      console.warn('Search location unavailable')
    }

    // How the search was read (lib/search/plan.ts): the needs, the kind of
    // place and where. With AI too when someone pressed Enter on a sentence
    // (ai=1), but never for a mix of needs or an explicit price or distance limit.
    const limits = hasListingLimits(searchParams)
    const plan = await planSearch(typed, {
      conditions, exact, drop, written, home: async () => home, listed: listedTown, needs: csv('needs')?.filter(isNeed),
      mayAsk: !limits && searchParams.get('ai') === '1' ? () => mayReadWithAI(request) : undefined,
    })
    const { support, understood, query, groups } = plan
    let listingScope = plan.scope
    let savedCountry: string | undefined
    // A place named in the search is where "near" is measured from, for
    // this search ("a pool near Kitchener"), over the profile's. So is a
    // point a link gives (near=lat,lng&nearName=, the campus pages).
    if (plan.hasPlace) {
      place = plan.place ?? null
      country = plan.country ?? null
      // Never a saved pin, or an Ontario namesake, for a distance in another country.
      userLocation = plan.start
    } else if (pin) {
      const near = pin.split(',').map(value => value.trim() ? Number(value) : NaN)
      if (near.length !== 2 || !near.every(Number.isFinite) || Math.abs(near[0]) > 90 || Math.abs(near[1]) > 180) {
        return NextResponse.json({ code: 'location_required' }, { status: 422 })
      }
      userLocation = { lat: near[0], lng: near[1] }
      place = (searchParams.get('nearName') || '').slice(0, 80) || 'that point'
    } else if (plan.start) {
      userLocation = plan.start
      place = plan.place ?? null
      country = 'Canada'
    } else if (support.length || nearbyRequest(typed)) {
      // The saved country is evidence only for an otherwise unscoped search.
      // Never fill a local support page with results from another country.
      const saved = savedCountryScope(country, plan.typed, home)
      if (country && !saved) return NextResponse.json({ code: 'country_required' }, { status: 422 })
      if (saved && !place) place = country
      if (nearbyRequest(typed) && !userLocation && !saved) return NextResponse.json({ code: 'country_required' }, { status: 422 })
      // An ordinary “near me” in Canada is ordered by distance. Abroad there is nothing nearby to order.
      if (support.length || saved?.country !== 'CA') listingScope = saved
      savedCountry = listingScope?.country
    }
    if (maxDistance !== undefined && !userLocation) {
      return NextResponse.json({ code: 'location_required', placeTyped: plan.hasPlace }, { status: 422 })
    }

    let maxKm = maxDistance ?? (plan.placeOnly && userLocation ? AROUND_KM : undefined)
    // "Local" community groups: the ones in the person's city; without a
    // place, community groups anywhere. Most name a city and have no map
    // point, so a distance would leave them out: it is for the rest of the
    // world, where we know no town to look in.
    if (wantsLocalGroups(tagIds)) {
      if (!tagGroups.some((g) => g.includes('community_group'))) tagGroups.push(['community_group'])
      const town = userLocation && towns.at(userLocation.lat, userLocation.lng)
      if (town) listingScope ??= { city: town.key, region: town.region || undefined, country: town.country, terms: '', label: town.name }
      else if (userLocation && !listingScope) maxKm ??= LOCAL_KM
    }
    // Checked listing by listing, so nothing else is mixed in: no semantic
    // matches, shop items or Tidbits, which none of the needs were checked on.
    const checked = Boolean(support.length || listingScope)

    // Build filters
    const filters: SearchFilters = {
      query,
      support, scope: listingScope, kinds: plan.kinds, names: plan.names, raw: plan.raw,
      tagGroups: tagGroups.length ? tagGroups : undefined,
      costType,
      delivery,
      shortWait: shortWait || undefined,
      startedAfter,
      groups,
      keywordGroups: keywordGroups.length ? keywordGroups : undefined,
      softWords: plan.softWords,
      categories,
      barriers,
      conditions,
      lifeAreas,
      ratingStars,
      minRating,
      minPrice,
      maxPrice,
      maxDistance: maxKm,
      userLocation,
      ageRanges,
      specialTags,
      connectionTypes,
      sourceTypes,
      status: 'approved',
    }

    // Option 1: Semantic search using vector DB (if query provided). Not for
    // an understood search, which already says what kind of place it wants.
    let semanticResults: any[] = []
    const limited = limits || maxKm != null
    if (!checked && !limited && query && query.trim().length > 0 && !understood) {
      try {
        semanticResults = await semanticResourceSearch(query, pageSize * 2, 0.7, categories?.[0])

        // Filter by additional criteria
        if (minRating && semanticResults.length > 0) {
          const supabase = createClient()
          const resourceIds = semanticResults.map((r: any) => r.resource_id || r.id)
          const { data: ratings } = await supabase
            .from('ratings')
            .select('resource_id, overall_score')
            .in('resource_id', resourceIds)

          // Calculate average ratings
          const ratingMap = new Map<string, { sum: number; count: number }>()
          ratings?.forEach((r) => {
            const existing = ratingMap.get(r.resource_id) || { sum: 0, count: 0 }
            ratingMap.set(r.resource_id, {
              sum: existing.sum + r.overall_score,
              count: existing.count + 1,
            })
          })

          // Filter by minimum rating
          semanticResults = semanticResults.filter((r: any) => {
            const resourceId = r.resource_id || r.id
            const ratingData = ratingMap.get(resourceId)
            if (!ratingData || ratingData.count === 0) return false
            const avgRating = ratingData.sum / ratingData.count
            return avgRating >= minRating
          })
        }
      } catch {
        console.error('Semantic search unavailable')
        // Fall back to keyword search
      }
    }

    // Option 2: Traditional keyword search
    const keywordResult = await searchResources(filters, sort, page, pageSize)
    // “147 km away” would be from the largest town of a region (Sudbury for Northern Ontario), so nothing is said.
    if (listingScope?.area && !keywordResult.around) for (const list of ['results', 'closest'] as const) {
      const rows = keywordResult[list]
      if (rows) Object.assign(keywordResult, { [list]: rows.map((row) => ({ ...row, distance: undefined })) })
    }

    // Resolve shop items ONCE, above both return paths.
    //
    // Normally skipped when a norm/condition/life-area filter is active — the
    // product catalog has no such tagging, so including products would silently
    // ignore the filter the user set. But shop categories now live in the
    // Resource Type list, so an explicit shop tick is a direct request for
    // products and outranks a filter the catalog cannot honour.
    // The same goes for the other filters only venues carry: who rated them,
    // the special tags, age bands and commentary sources (Riipen Labs, Group
    // 3's functional check: those filters used to be ignored, and products
    // still showed under them). And the service directory's (STEP 78): a
    // tag, online, the age of a service, and "Free", which shop items never
    // are; "Paid" keeps them. And "Short wait" (STEP 83).
    const normFilterActive =
      (barriers && barriers.length > 0) ||
      (conditions && conditions.length > 0) ||
      (lifeAreas && lifeAreas.length > 0) ||
      (connectionTypes && connectionTypes.length > 0) ||
      (specialTags && specialTags.length > 0) ||
      (ageRanges && ageRanges.length > 0) ||
      (sourceTypes && sourceTypes.length > 0) ||
      tagGroups.length > 0 ||
      keywordGroups.length > 0 ||
      costType === 'free' ||
      !!delivery ||
      !!startedAfter ||
      // A wait is a service's, never a shop item's (STEP 83).
      shortWait
    const shopCategorySelected =
      Array.isArray(categories) &&
      categories.some((c: string) => isShopFilterId(String(c)))

    // Services is services (the team's notes, October 2026: "it seems all the
    // products were added to services; only services should show up when I
    // click services"). Shop items come only when a Shop type is ticked, or
    // when a caller asks for both (Tidbits' "services and products you
    // mention" picker: include=products).
    const wantsProducts = searchParams.get('include') === 'products'
    let products: any[] = []
    if (!checked && maxKm == null && (shopCategorySelected || (wantsProducts && !normFilterActive))) {
      products = await searchProducts({ query: typed, categories, minPrice, maxPrice })
    }

    // Tidbits as commentaries (lib/search/tidbitCommentaries.ts), on the
    // first page, beside the listings.
    let tidbits: TidbitCommentary[] = []
    if (!checked && !limited && page === 1 && wantsTidbitCommentaries(categories, sourceTypes)) {
      try {
        tidbits = await tidbitCommentaries(typed)
      } catch {
        tidbits = []
      }
    }

    // Where each place on the page is on the person's team, for "Add to my
    // team" and "Sign them on" on the cards (lib/team.ts).
    const teamFor = async (rows: any[]) => {
      if (!userId) return {}
      try {
        return await teamStates(createClient(), userId, rows.filter((r) => r.kind !== 'product').map((r) => r.id))
      } catch {
        return {}
      }
    }
    // The person's own tags on the page (the planning note, October 2026):
    // already in their support team, already owned (shop items they bought),
    // already read (articles they opened).
    const mineFor = async (rows: any[], team: Record<string, string>) => {
      const mine: Record<string, string[]> = {}
      const add = (id: string, tag: string) => { mine[id] = [...(mine[id] || []), tag] }
      for (const [id, state] of Object.entries(team)) if (state === 'signed') add(id, 'team')
      if (!userId) return mine
      const supabase = createClient()
      const productIds = rows.filter((r) => r.kind === 'product').map((r) => r.id)
      const resourceIds = rows.filter((r) => r.kind !== 'product').map((r) => r.id)
      try {
        if (productIds.length) {
          const { data } = await supabase
            .from('order_items')
            .select('product_id, orders!inner(user_id, status)')
            .in('product_id', productIds)
            .eq('orders.user_id', userId)
          for (const r of (data || []) as any[]) {
            if (!['cancelled', 'returned'].includes(String(r.orders?.status))) add(r.product_id, 'owned')
          }
        }
        if (resourceIds.length) {
          // STEP 78; before it the table is missing and nothing is marked.
          const { data } = await supabase.from('resource_reads').select('resource_id').in('resource_id', resourceIds)
          for (const r of (data || []) as any[]) add(r.resource_id, 'read')
        }
      } catch {
        /* the cards just go without */
      }
      for (const id of Object.keys(mine)) mine[id] = Array.from(new Set(mine[id]))
      return mine
    }

    // Combine results: semantic results first (higher relevance), then keyword
    if (semanticResults.length > 0) {
      // Remove duplicates (prioritize semantic results)
      const seenIds = new Set(semanticResults.map((r: any) => r.resource_id || r.id))
      const uniqueKeywordResults = keywordResult.results.filter((r) => !seenIds.has(r.id))

      // Fetch full resource data for semantic results
      const supabase = createClient()
      const resourceIds = semanticResults.map((r: any) => r.resource_id || r.id)
      const { data: semanticResources } = await supabase
        .from('resources')
        .select('*')
        .in('id', resourceIds)
        .eq('status', 'approved')
        .limit(pageSize)

      // Apply the best-effort Life-area keyword filter to semantic results too,
      // so a query + life-area combination stays consistent with keyword search.
      let filteredSemantic = (semanticResources || []).filter((r) => !eventEnded(r))
      if (lifeAreas && lifeAreas.length > 0) {
        const keywords = lifeAreaKeywords(lifeAreas)
        if (keywords.length > 0) {
          filteredSemantic = filteredSemantic.filter((r: any) => {
            const tags = Array.isArray(r.tags) ? r.tags.join(' ') : ''
            const cats = Array.isArray(r.category_tags) ? r.category_tags.join(' ') : ''
            const haystack =
              `${r.name || ''} ${r.description || ''} ${r.category || ''} ${tags} ${cats}`.toLowerCase()
            return keywords.some((k) => haystack.includes(k))
          })
        }
      }

      // The rest of the filters apply to them too (feedback, 31 August: "The
      // same results come up for therapists, schools, doctors, parks"): with
      // words in the search, its semantic matches came first whatever
      // category, cost or norm was chosen. A filter that only ratings or
      // distance can answer leaves them out rather than show them unchecked.
      const wantCategories = (categories || []).map((c) => c.toLowerCase())
      const conditionWords = (conditions || []).flatMap((token) => conditionStems(token.split(':')[0]))
      const unchecked = Boolean(barriers?.length || connectionTypes?.length || specialTags?.length || ratingStars?.length || maxKm || shortWait)
      filteredSemantic = unchecked
        ? []
        : filteredSemantic.filter((r: any) => {
            if (wantCategories.length && !wantCategories.includes(String(r.category || '').toLowerCase())) return false
            if (delivery === 'online' && !['online', 'both'].includes(r.delivery)) return false
            if (ageRanges?.length && !(r.age_ranges || []).some((a: string) => ageRanges.includes(a as any))) return false
            if (sourceTypes?.length && !sourceTypes.includes(r.source_type)) return false
            if (tagGroups.length && !tagGroups.every((g) => g.some((tag) => (r.tags || []).includes(tag)))) return false
            if (keywordGroups.length) {
              const text = `${r.name || ''} ${r.description || ''} ${r.category || ''}`.toLowerCase()
              if (!keywordGroups.every((g) => g.some((w) => text.includes(w)))) return false
            }
            if (conditionWords.length) {
              const hay = ` ${r.name || ''} ${r.description || ''} ${r.category || ''} ${(r.tags || []).join(' ')}`.toLowerCase()
              if (!conditionWords.some((w) => hay.includes(w))) return false
            }
            return true
          })

      // Merge results
      let merged: any[] = [
        ...filteredSemantic.map((r) => {
          const semanticMatch = semanticResults.find((s: any) => (s.resource_id || s.id) === r.id)
          return { ...r, similarity: semanticMatch?.similarity || 0 }
        }),
        ...uniqueKeywordResults,
      ]
      // The same near-first order as keyword search, when it applies.
      const nearFirst = Boolean(keywordResult.nearFirst && userLocation)
      const radiusKm = keywordResult.radiusKm ?? NEAR_KM
      if (nearFirst && userLocation) {
        const here = userLocation
        merged = merged.map(r => ({ ...r, distance: r.distance ?? distanceFrom(here, r.location) }))
        merged.sort((a, b) => compareNearFirst(a, b, radiusKm, here.province))
      }
      const combinedResults = merged.slice(0, pageSize)

      // Products belong here as much as in the keyword path. This branch used
      // to return before products were resolved, so searching text AND ticking
      // a Shop category returned no products at all.
      return NextResponse.json({
        results: [...combinedResults, ...products],
        total: combinedResults.length + products.length,
        page,
        pageSize,
        semanticCount: semanticResults.length,
        keywordCount: uniqueKeywordResults.length,
        productCount: products.length,
        nearFirst,
        radiusKm,
        // Keyword search counted every match; the merged list is one page.
        nearCount: nearFirst
          ? Math.max(keywordResult.nearCount || 0, merged.filter((r) => nearGroup(r, radiusKm, userLocation?.province) === 0).length)
          : undefined,
        you: { signedIn, place, country, placeTyped: plan.hasPlace, lost: plan.lost },
        unused: inTheirWords(plan.unused),
        read,
        checked,
        understood,
        tidbits,
        ...(await (async () => {
          const team = await teamFor(combinedResults)
          return { team, mine: await mineFor([...combinedResults, ...products], team) }
        })()),
      })
    }

    // No semantic results, return keyword results (+ any matching products).
    return NextResponse.json({
      ...keywordResult,
      ...(keywordResult.closest && { closest: keywordResult.closest.map((row) => ({ ...row, missing: inTheirWords(row.missing ?? []) })) }),
      read,
      results: [...keywordResult.results, ...products],
      total: (keywordResult.total || 0) + products.length,
      productCount: products.length,
      you: { signedIn, place: keywordResult.around ?? place, country, savedCountry, placeTyped: plan.hasPlace, lost: plan.lost },
      // So the page can check each row against the same place and needs.
      checked,
      scope: listingScope,
      names: plan.names,
      unused: inTheirWords(plan.unused),
      understood,
      tidbits,
      ...(await (async () => {
        const shown = [...keywordResult.results, ...(keywordResult.closest || [])]
        const team = await teamFor(shown)
        return { team, mine: await mineFor([...shown, ...products], team) }
      })()),
    })
  } catch (error) {
    if (error instanceof TooManyMatches) return NextResponse.json({ code: 'too_many' }, { status: 422 })
    // A database or provider error can contain the search or location.
    console.error('Resource search unavailable')
    return NextResponse.json(
      { error: 'Failed to search resources', results: [], total: 0, page: 1, pageSize: 20 },
      { status: 500 }
    )
  }
}