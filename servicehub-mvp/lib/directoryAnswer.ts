import type { SupabaseClient } from '@supabase/supabase-js'
import type { DirectoryResult, SourceCard } from './chatLookup'
import { KINDS, kindsAsked } from './search/kinds'
import { nextMove } from './search/nextSteps'
import { matchesSupport, placeScope, supportNeeds, venueCategories, type Need, type Scope } from './search/support'
import { countryCode } from './search/worldPlace.js'
import { readTyped } from './search/otherWordsHere'
import { towns } from './search/townsHere'
import { audienceMatcher, type Listing } from './stepFit.js'
import { priceLabel } from './listingCost.js'

export type Picks = {
  summary: string
  /** The step in view: what “there” means when nothing else was said. */
  step?: string
  saved: Map<string, { here: boolean; accepts: (row: Listing) => boolean }>
  removed: Set<string>
}
/** ResourceHub's own search (app/api/search), given only fixed needs, kinds of place and a place. */
export type Search = (params: Record<string, string>) => Promise<unknown>

/** Fewer matches than this, and there is also something else to do. */
const FEW = 3
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
const columns = 'id,name,category,description,status,is_first_party,age_ranges,tags,location,price,currency,cost_type,cost_source,source_type,source_ref,import_batch,delivery'
type Resource = Listing & { id: string; name: string; location: unknown; status: string; is_first_party?: boolean; price?: number; missing?: string[]; reach?: string }

/** What a message asks for, as fixed search terms. Never the message itself. */
export type Topic = { needs: Need[]; kinds: string[]; place?: string }

/** What a card has to say about a listing beside its name: what it lacks, or that it isn't in the town itself. */
const note = (row: Resource) => row.missing?.length ? `Doesn’t mention: ${row.missing.join(', ')}` :
  row.reach === 'online' ? 'Online' : row.reach === 'wide' ? 'Across the province or Canada' : undefined
const kindOf = (id: string) => KINDS.find((k) => k.id === id)

/** A place someone named: with its country or province, or a Canadian town we know. “In a hurry” is neither. */
function placeIn(text: string, home?: string): string | undefined {
  const said = placeScope(text)
  if (!said) return
  const lives = home ? placeScope(`in ${home}`) : undefined
  // Only for a famous name (“Sydney”): “a hurry” is no town where they live either.
  let scope: NonNullable<Scope> = said.assumed ? towns.meant(said, lives) : said
  // “I just moved to Lagos, Nigeria”: the city is what follows the last “to” or “in”.
  const city = scope.city.split(/(?:^| )(?:to|in|from|at|near|around|about) /).pop()!
  if (scope.city && (scope.country ?? 'CA') === 'CA') {
    for (const part of [scope.city, city]) {
      // “Downtown Toronto” and “the GTA”. With more words beside it than that, only when it comes first.
      const known = towns.place(towns.meant({ ...scope, city: part }, lives))
      if (known && (known.beside ?? '').split(' ').length < 3) return towns.called(known)
      const words = part.split(' ')
      for (let n = Math.min(4, words.length); n > 0; n--) {
        const town = towns.called(towns.meant({ ...scope, city: words.slice(0, n).join(' ') }, lives))
        if (town) return town
      }
    }
    if (scope.guess) scope = towns.noTown(scope) ?? { ...scope, city: '', country: undefined }
  }
  if (!scope.country && !scope.region) return
  // The country by its name: “Pune, IN” would be read as Indiana's.
  const wide = [scope.region?.toUpperCase(), scope.country && new Intl.DisplayNames('en', { type: 'region' }).of(scope.country)]
  return [scope.city && city.split(' ').length < 5 ? city : '', ...wide].filter(Boolean).join(', ')
}

/** `home` is the person's own town: it decides which “Sydney” they mean. */
export function topicOf(text: string, home?: string): Topic {
  const needs = supportNeeds(text)
  return { needs, kinds: kindsAsked(text, needs).slice(0, 2).map((k) => k.id), place: placeIn(text, home) }
}
const asksFor = (t?: Topic) => Boolean(t && (t.needs.length || t.kinds.length))
/** “Show my saved picks” is about the picks themselves, not about what was said before. */
const aboutPicks = /\b(?:picks?|saved?|lists?|listings?|enregistr|guardad|salv[aoei]|gespeichert)|保存/i

/** What the conversation is about, from what the person wrote before: the latest that says so. */
export function topicSoFar(earlier: readonly string[], home?: string): Topic {
  const turns = earlier.map((text) => topicOf(text, home)).reverse()
  // “I have ADHD”, then “I live in Toronto”: together they say something neither does alone.
  const about = turns.find((t) => t.needs.length) ?? turns.find(asksFor) ?? topicOf(earlier.join('. '), home)
  return { ...about, place: turns.find((t) => t.place)?.place }
}

/** Only a place, as an answer to “which city?”. */
export function placeOnly(typed: string): boolean {
  const text = readTyped(typed).text, place = text.trim().replace(/^(?:in|near|around|em|en|dans)\s+/i, '')
  if (text.length > 100 || !/^[\p{L}\p{M}\s.'’,-]+$/u.test(place) ||
      /^(?:what|who|why|how|where|tell|next|can|i|we|help|show|find|plan)\b/i.test(place)) return false
  const scope = placeScope(`in ${place}`)
  return Boolean(scope && !scope.terms && placeIn(`in ${place}`) && !asksFor(topicOf(text)))
}

/** The town on someone's own profile, in words the search reads. */
export function homePlace(location: unknown): string | undefined {
  const { city, province, country } = (location ?? {}) as Record<string, unknown>
  // Outside Canada, the country: “Sydney, New South Wales” isn't in Nova Scotia.
  const abroad = (countryCode(country) ?? 'CA') !== 'CA'
  const text = [city, abroad ? country : province || country].filter((v): v is string => typeof v === 'string' && Boolean(v.trim())).join(', ')
  return placeIn(`in ${text}`) ?? placeIn(`in ${[city, country].filter(Boolean).join(', ')}`)
}

/** What was asked for before this message, checked again: it comes from the browser. */
export const readEarlier = (raw: unknown): string[] =>
  (Array.isArray(raw) ? raw : []).filter((t): t is string => typeof t === 'string').slice(-6).map((t) => t.slice(0, 500))

/** The only service facts returned by chat. No prose, addresses, contact
 * records, uploaded names, scores or provider-supplied URLs are forwarded. */
export async function directoryAnswer({ db, search, words: typed, earlier: wrote = [], picks, home }: {
  db: SupabaseClient; search: Search; words: string; earlier?: readonly string[]; picks?: Picks; home?: string
}): Promise<DirectoryResult> {
  // Listings are written in English, and so are the words a request is read by (lib/search/otherWords.js).
  const words = readTyped(typed).text, earlier = wrote.map((text) => readTyped(text).text)
  const asked = topicOf(words, home)
  // A question that names no help or place (“Who can help me there?”) is about
  // what was said before, or the step in view.
  const own = !typed || aboutPicks.test(typed)
  const before = topicSoFar(own ? [] : earlier, home)
  const topic = asksFor(asked) || own ? asked : asksFor(before) ? before : topicOf(picks?.step ?? '')
  const said = asked.place ?? before.place
  const notes = picks ? [picks.summary] : []
  const sources: SourceCard[] = []
  const seen = new Set<string>()
  const accepts = audienceMatcher({ name: words })
  // A name with a phone number, an address or a link in it isn't shown here.
  const usable = (row: Resource) => uuid.test(row.id) && row.status === 'approved' && Boolean(row.name?.trim()) && !row.is_first_party && !seen.has(row.id) &&
    !/@|:\/\/|\w\.\p{L}{2,}|(?:\d[\s.+-]*){7}/u.test(row.name)
  const add = (rows: Resource[], from: SourceCard['from']) => rows.filter(usable).forEach((row) => {
    seen.add(row.id)
    sources.push({ id: row.id, name: row.name.trim().slice(0, 140), cost: priceLabel(row), from,
      ...(note(row) && { note: note(row) }) })
  })

  if (picks?.saved.size) {
    const scope: Scope = said ? placeScope(`in ${said}`) : undefined
    const all = own && !asksFor(asked) && !scope
    const there = scope && towns.reach((scope.city && scope.country === 'CA' && towns.place(scope)) || scope)
    const fits = (row: Resource) => (!there || there(row)?.how === 'in') && matchesSupport(row, topic.needs) &&
      topic.kinds.every((id) => kindOf(id)?.terms.some((t) => `${row.name} ${row.category} ${row.description}`.toLowerCase().includes(t)))
    try {
      const ids = [...picks.saved.keys()].filter((id) => uuid.test(id))
      if (ids.length > 100) notes.push('Checking the first 100 saved listings.')
      const { data, error } = await db.from('resources').select(columns).eq('status', 'approved')
        .in('id', ids.slice(0, 100)).abortSignal(AbortSignal.timeout(4500))
      if (error || !Array.isArray(data)) throw new Error()
      const rows = new Map((data as unknown as Resource[]).map((r) => [r.id, r]))
      for (const [id, pick] of picks.saved) {
        const row = rows.get(id)
        // With nothing to go by but the step in view, only that step's.
        if (!(asksFor(topic) || own || pick.here)) continue
        if (row && pick.accepts(row) && (!asksFor(asked) || accepts(row)) && fits(row)) add([row], pick.here ? 'This step' : 'This goal')
      }
      if (sources.length < picks.saved.size) notes.push(all ? 'Only current listings are shown.' : sources.length ? 'These are the ones that fit.' : 'None of them fit this request.')
    } catch { notes.push('I couldn’t check the saved listings right now.') }
  }

  let next: DirectoryResult['next']
  if (words) {
    const place = said ?? home
    const scope = place ? placeScope(`in ${place}`) : undefined
    const kinds = topic.kinds.map((id) => kindOf(id)!)
    if (!asksFor(topic)) {
      if (!sources.length) {
        notes.push('Tell me what kind of help you need, with a city and country, and I’ll check ResourceHub.')
        next = nextMove(['support'], scope)
      }
    } else if (!place && !topic.needs.length) {
      notes.push('Name a city and country to check nearby options.')
    } else {
      try {
        const found = readFound(await search({
          q: [...kinds.map((k) => k.triggers[0]), place && `in ${place}`].filter(Boolean).join(' '),
          needs: topic.needs.join(','), pageSize: '10', ...(!place && { online: '1' }),
        }))
        // “Pool Sides Bar & Grille” is not somewhere to swim.
        const eating = topic.kinds.some((id) => ['cafe', 'restaurant', 'hotel', 'study'].includes(id))
        const fresh = (row: Resource) => usable(row) && (eating || !venueCategories.includes(row.category || '')) && !picks?.removed.has(row.id) && !picks?.saved.has(row.id) && accepts(row)
        const matches = found.results.filter(fresh).slice(0, 5)
        const close = matches.length < FEW ? found.closest.filter(fresh).slice(0, FEW) : []
        // Whole sentences: each one is looked up as it is to be translated (lib/phrases.js).
        const where = place ? found.name || place : ''
        if (matches.length) {
          if (found.total === 1) notes.push(where ? `ResourceHub has 1 match for ${where}.` : 'ResourceHub has 1 match online.')
          else notes.push(where ? `ResourceHub has ${found.total} matches for ${where}.` : `ResourceHub has ${found.total} matches online.`)
          if (close.length) notes.push('The others below come close.')
        } else if (close.length) {
          notes.push(where ? `Nothing in ResourceHub mentions all of this for ${where}.` : 'Nothing in ResourceHub mentions all of this online.')
          notes.push('These come closest.')
        } else {
          notes.push(where ? `I couldn’t find this in ResourceHub for ${where}.` : 'I couldn’t find this in ResourceHub online.')
          notes.push('That doesn’t mean there’s no help.')
        }
        if (!place) notes.push('Name a city and country to check nearby options.')
        add([...matches, ...close], 'Directory')
        if (matches.length < FEW) next = nextMove(topic.needs, found.scope ?? scope, topic.kinds[0])
      } catch {
        notes.push('Directory search is unavailable. Please try again.')
        next = nextMove(topic.needs, scope, topic.kinds[0])
      }
    }
  }
  if (sources.length) notes.push('Check availability, eligibility and current fees with the provider before making a trip.')
  return { reply: notes.join(' '), sources: sources.slice(0, 25), ...(next && { next }) }
}

/** The parts of a search answer a chat uses. Anything else in it is ignored. */
function readFound(raw: unknown) {
  const data = raw as { results?: unknown; closest?: unknown; total?: unknown; nearFirst?: boolean; nearCount?: number; radiusKm?: number; scope?: Scope; you?: { place?: unknown } } | null
  if (!Array.isArray(data?.results) || typeof data.total !== 'number') throw new Error('Incomplete search')
  // An ordinary search lists what is near first, then the rest of the country.
  const near = (row: { distance?: number }) => !data.nearFirst || (typeof row.distance === 'number' && row.distance <= (data.radiusKm ?? 0))
  return {
    results: data.results.filter(near) as Resource[], total: data.nearFirst ? data.nearCount ?? 0 : data.total, scope: data.scope,
    closest: (Array.isArray(data.closest) ? data.closest : []) as Resource[],
    name: typeof data.you?.place === 'string' ? data.you.place : '',
  }
}
