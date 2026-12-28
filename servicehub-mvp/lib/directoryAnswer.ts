import type { SupabaseClient } from '@supabase/supabase-js'
import type { DirectoryResult, SourceCard } from './chatLookup'
import { KINDS, kindsAsked } from './search/kinds'
import { nextMove, searchMove } from './search/nextSteps'
import { eventEnded, matchesSupport, placeScope, supportNeeds, venueCategories, type ListingEvidence, type Need, type Scope } from './search/support'
import { countryCode, placeTitle } from './search/worldPlace.js'
import { readTyped } from './search/otherWordsHere'
import { towns } from './search/townsHere'
import { audienceMatcher, ownStudentsOnly, type Listing, type Step } from './stepFit.js'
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
type Resource = Listing & ListingEvidence & { id: string; name: string; location: unknown; status: string; is_first_party?: boolean; missing?: string[]; reach?: string; averageRating?: number; ratingCount?: number }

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
  return [scope.city && city.split(' ').length < 5 ? placeTitle(city) : '', ...wide].filter(Boolean).join(', ')
}

/** `home` is the person's own town: it decides which “Sydney” they mean. */
export function topicOf(text: string, home?: string): Topic {
  const needs = supportNeeds(text)
  return { needs, kinds: kindsAsked(text, needs).slice(0, 2).map((k) => k.id), place: placeIn(text, home) }
}
const asksFor = (t?: Topic) => Boolean(t && (t.needs.length || t.kinds.length))
/** “Show my saved picks” is about the picks themselves, not about what was said before. */
const aboutPicks = /\b(?:picks?|saved?|lists?|listings?|enregistr|guardad|salv[aoei]|gespeichert)|保存/i

/** A kind of help someone asks for. A new one replaces the last: everything else they said about themselves stays. */
const SERVICES: readonly Need[] = ['group', 'therapy', 'doctor', 'walkin', 'support', 'speech', 'occupational', 'academic', 'tmu']
/** A swim or a library is asked for by price and access, not by who somebody is (as lib/search/support.ts reads one). */
const PLAIN_PLACES = ['swimming', 'riding', 'study', 'library', 'cafe', 'restaurant', 'hotel', 'bank', 'zoo', 'amusement', 'museum', 'park', 'recreation']
const ANYWHERE: readonly Need[] = ['cost', 'free', 'online', 'mobility']
// “Free time” is not a price, and a boss's condition isn't theirs.
const notAPrice = /\bfeel free\b|\bfree (?:time|slots?|days?|hours?|evenings?|weekends?|mornings?|afternoons?)\b/gi
const someoneElse = /\b(?:my|a) (?:friends?|boss|manager|co ?workers?|colleagues?|roommates?|teacher|professor|neighbou?rs?)\b/i
const forThemselves = /\bfor (?:me|myself)\b(?! and)/i

/** What a message says about the person, even when it asks for nothing: “I’m Black”, “any free ones?”. */
function aboutThem(text: string): Need[] {
  if (someoneElse.test(text)) return []
  return supportNeeds(`${text.replace(notAPrice, ' ')}. support group`).filter((n) => !SERVICES.includes(n))
}

/** “What about Houston?” and “and online?” without the words that only join them to what came before. */
const joins = /^[\s¿¡]*(?:(?:ok(?:ay)?|and|or|also|so|then|now|but|y|et|und|oder|e)\b[\s,]*)*(?:(?:what|how) about\b|what if\b|maybe\b)?[\s,]*/i
const bare = (text: string) => text.replace(joins, '').replace(/[?!.\s]+$/, '')
const questions = /\b(?:how(?! about)|why|should|what (?:do|should|can|is|are|to|does)|help me|explain|tips?|advice|ideas?|feel(?:s|ing)?|tired|sad|anxious|stressed|overwhelmed|scared|worried)\b/i
const addsTo = /^(?:and\b|or\b|also\b|any\b|are (?:there|any)\b|is there\b|do (?:they|any\w*|you (?:know|have))\b|does (?:it|one|any\w*)\b|(?:what|how) about\b|with\b|for\b|only\b|just\b|preferably\b|i(?: also)? (?:need|want|prefer|would like|live|am|have)\b|i(?:['’]?m|['’]d like)\b)|\b(?:ones?|instead|too)[\s?!.]*$/i

/** “Any free ones?”, “What about Houston?” or “I also need French” right after a search: part of that search, so no
 * AI is asked. A question about how or why, what to do, or how somebody feels is not. */
export function narrows(typed: string): boolean {
  if (placeOnly(typed)) return true
  const text = readTyped(typed).text.trim()
  if (!text || text.length > 80 || questions.test(text) || /\bthank/i.test(text)) return false
  const rest = bare(text)
  if (!rest) return false
  if (placeOnly(rest)) return true
  if (rest.split(/\s+/).length > 4 && !addsTo.test(text)) return false
  const topic = topicOf(rest)
  return asksFor(topic) || Boolean(topic.place) || aboutThem(rest).length > 0
}

/** One message as part of a conversation: its needs, also those said on their own, and a place named on its own. */
function added(text: string, home?: string): Topic {
  const said = text.replace(notAPrice, ' '), topic = topicOf(said, home), rest = bare(text)
  // Talk about a boss or a friend isn't a search, and their condition isn't this person's.
  const theirs = someoneElse.test(said) && !topic.kinds.length && !topic.needs.some((n) => SERVICES.includes(n) && n !== 'support')
  return { kinds: topic.kinds, needs: theirs ? [] : [...new Set([...topic.needs, ...aboutThem(said)])],
    place: topic.place ?? (placeOnly(rest) ? placeIn(`in ${rest.replace(/^(?:in|near|around)\s+/i, '')}`, home) : undefined) }
}

/** What the conversation is about, from all the person wrote before. */
export function topicSoFar(earlier: readonly string[], home?: string): Topic {
  let about: Topic | undefined, place: string | undefined
  for (const text of earlier) {
    const turn = added(text, home)
    if (asksFor(turn)) about = about ? together(about, turn, text) : turn
    place = turn.place ?? place
  }
  // “I’m a student”, then “money is tight”: together they say something neither does alone.
  return { ...(about ?? topicOf(earlier.filter((t) => !someoneElse.test(t)).join('. ').replace(notAPrice, ' '), home)), place }
}

/** Every need stays for the whole chat (the team, 27 December 2026): who they are, what they have, the language and
 * the price. Only the kind of help or place asked for changes, when they name another one. */
function together(before: Topic, next: Topic, said: string): Topic {
  const services = next.needs.filter((n) => SERVICES.includes(n) && n !== 'support')
  const another = services.length > 0 || next.kinds.length > 0
  const kinds = next.kinds.length ? next.kinds : another ? [] : before.kinds
  const theirs = [...before.needs, ...next.needs].filter((n) => !SERVICES.includes(n) &&
    !(forThemselves.test(said) && (n === 'child' || n === 'caregiver' || n === 'sibling')))
  const needs = new Set([...(another ? services : before.needs.filter((n) => SERVICES.includes(n) && n !== 'support')), ...theirs])
  if (next.needs.includes('support') || (before.needs.includes('support') && (!another || kinds.includes('diagnosis')))) needs.add('support')
  return { kinds, needs: [...needs], place: next.place ?? before.place }
}

/** Needs with no kind of help or place named are a search for support with them. */
function whole(topic: Topic): Topic {
  const named = topic.kinds.length || topic.needs.some((n) => SERVICES.includes(n))
  return named || !topic.needs.length ? topic : { ...topic, needs: [...topic.needs, 'support'] }
}

/** These are suggestions for the person, not extra search filters or details to disclose. */
function firstAction(words: string, topic: Topic) {
  const notes: string[] = []
  if (topic.kinds.includes('diagnosis') && topic.needs.includes('free')) {
    notes.push('First, ask one service about free support while you explore assessment options.')
  }
  if (/\b(?:commut(?:e|ing)|long trip|long journey)\b/i.test(words)) {
    notes.push('Ask by phone or online first to avoid an extra commute.')
  }
  if (/\b(?:family|parents?)\b.{0,30}\b(?:do(?:es)?n[’']?t|do(?:es)? not|won[’']?t|unsupportive|dismiss\w*)\b/i.test(words)) {
    notes.push('If family support is hard to get, ask what you can discuss privately before sharing details.')
  }
  return notes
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
  (Array.isArray(raw) ? raw : []).filter((t): t is string => typeof t === 'string').slice(-50).map((t) => t.slice(0, 500))

type Lookup = {
  db: SupabaseClient; search: Search; words: string; earlier?: readonly string[]; picks?: Picks; home?: string
}

/** The chat and step preview expose only the cards, never the raw search rows. */
export async function directoryAnswer(input: Lookup): Promise<DirectoryResult> {
  return (await lookup(input)).answer
}

/** The server supplies the owned step, never a client-provided search. For
 * non-service steps keep the plan's existing recommendation algorithm. */
export function directoryForStep(input: Pick<Lookup, 'db' | 'search' | 'home'>, step: Step & { name: string }, exclude: Set<string>) {
  const topic = topicOf(readTyped(step.name).text, input.home)
  if (!topic.needs.some(n => ['group', 'walkin', 'doctor', 'therapy', 'speech', 'occupational', 'academic'].includes(n)) &&
      !topic.kinds.some(k => ['doctor', 'diagnosis', 'therapy'].includes(k))) return null
  return lookup({ ...input, words: step.name }, { step, exclude })
}

async function lookup({ db, search, words: typed, earlier: wrote = [], picks, home }: Lookup,
  plan?: { step: Step; exclude: Set<string> }) {
  let first: Resource | undefined
  let unavailable = false
  // Listings are written in English, and so are the words a request is read by (lib/search/otherWords.js).
  const words = readTyped(typed).text, earlier = wrote.map((text) => readTyped(text).text)
  const strict = topicOf(words, home)
  // A question that names no help or place (“Who can help me there?”) is about
  // what was said before, or the step in view.
  const own = !typed || aboutPicks.test(typed)
  const before = topicSoFar(own ? [] : earlier, home)
  // After something was asked for, “any free ones?” or “I’m Black” adds to it.
  const asked = !own && asksFor(before) ? added(words, home) : strict
  let topic = own ? strict : asksFor(before) ? together(before, asked, words) : asksFor(asked) ? asked : topicOf(picks?.step ?? '')
  topic = topic.kinds.length && topic.kinds.every((k) => PLAIN_PLACES.includes(k))
    ? { ...topic, needs: topic.needs.filter((n) => ANYWHERE.includes(n) || strict.needs.includes(n)) } : whole(topic)
  const said = asked.place ?? before.place
  const notes = picks ? [picks.summary] : []
  const sources: SourceCard[] = []
  const seen = new Set<string>()
  const accepts = audienceMatcher(plan?.step ?? { name: words })
  // A name with a phone number, an address or a link in it isn't shown here.
  const usable = (row: Resource) => uuid.test(row.id) && row.status === 'approved' && Boolean(row.name?.trim()) && !row.is_first_party && !seen.has(row.id) && !eventEnded(row) &&
    !/^(?:autinerary|resource\s*hub|service\s*hub)\b/i.test(row.name.trim()) &&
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
        next = nextMove(['support'], scope, undefined, !!said)
      }
    } else if (!place && !topic.needs.length) {
      notes.push('Name a city and country to check nearby options.')
    } else {
      const local = !!said && !own && (topic.needs.length > 0 || topic.kinds.some(k => ['diagnosis', 'doctor', 'therapy'].includes(k)))
      if (local) notes.push(...firstAction(asksFor(asked) ? words : earlier.join(' '), topic))
      const follow = (area = scope) => {
        // A chat lists the same places as the search page. A step of a plan has room for three.
        const move = plan ? nextMove(topic.needs, area, topic.kinds[0], local) : searchMove(topic.needs, area, topic.kinds[0], local)
        if (local && !topic.needs.includes('group') && (topic.kinds.includes('diagnosis') || topic.needs.includes('support'))) move.groupSearch = said
        return move
      }
      try {
        const params: Record<string, string> = {
          q: [...kinds.map((k) => k.id === 'doctor' && topic.needs.includes('walkin') ? 'clinic' : k.triggers[0]), place && `in ${place}`].filter(Boolean).join(' '),
          needs: topic.needs.join(','), pageSize: '10', ...(!place && { online: '1' }),
        }
        const found = readFound(await search(params))
        // “Pool Sides Bar & Grille” is not somewhere to swim.
        const eating = topic.kinds.some((id) => ['cafe', 'restaurant', 'hotel', 'study'].includes(id))
        const fresh = (row: Resource) => usable(row) && (eating || !venueCategories.includes(row.category || '')) && !picks?.removed.has(row.id) && !picks?.saved.has(row.id) && accepts(row) &&
          (!plan || (!plan.exclude.has(row.id) && (row.reach !== 'online' || !ownStudentsOnly(row.name, plan.step))))
        const exact = (r: Resource) => fresh(r) && (!plan || (!r.missing?.length && matchesSupport(r, topic.needs)))
        let page = found.results
        let matches = page.filter(exact).slice(0, 5)
        // A step can have removed every card on page one. Keep the lookup bounded,
        // and never claim the whole directory is empty if we have nothing new to show.
        for (let n = 2; plan && !matches.length && page.length === 10 && (n - 1) * 10 < found.total && n <= 3; n++) {
          page = readFound(await search({ ...params, page: String(n) })).results
          matches = page.filter(exact).slice(0, 5)
        }
        first = matches[0]
        const close = matches.length < FEW || topic.needs.includes('walkin') ? found.closest.filter(fresh).slice(0, FEW) : []
        // Whole sentences: each one is looked up as it is to be translated (lib/phrases.js).
        const where = place ? found.name || place : ''
        if (matches.length) {
          if (found.total === 1) notes.push(where ? `ResourceHub has 1 match for ${where}.` : 'ResourceHub has 1 match online.')
          else notes.push(where ? `ResourceHub has ${found.total} matches for ${where}.` : `ResourceHub has ${found.total} matches online.`)
          if (close.length) notes.push('The others below come close.')
        } else if (plan && found.total > 0) {
          notes.push('No new matches to show for this step. Try searching ResourceHub in your own words.')
        } else if (close.length) {
          notes.push(where ? `Nothing in ResourceHub mentions all of this for ${where}.` : 'Nothing in ResourceHub mentions all of this online.')
          notes.push('These come closest.')
        } else {
          notes.push(where ? `I couldn’t find this in ResourceHub for ${where}.` : 'I couldn’t find this in ResourceHub online.')
          notes.push('That doesn’t mean there’s no help.')
        }
        if (!place) notes.push('Name a city and country to check nearby options.')
        add([...matches, ...close], 'Directory')
        if (local || matches.length < FEW) next = follow(scope ?? found.scope)
      } catch {
        unavailable = true
        notes.push('Directory search is unavailable. Please try again.')
        next = follow()
      }
    }
  }
  if (sources.length) notes.push('Check availability, eligibility and current fees with the provider before making a trip.')
  const answer: DirectoryResult = { reply: notes.join(' '), sources: sources.slice(0, 25), ...(next && { next }) }
  return { answer, first, unavailable }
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
