import { isSentence, searchFor, understandByWords, understandWithAI, withoutParts, type Understood } from './understand'
import { needWords, placeScope, supportNeeds, wordsUsed, type Need, type Scope } from './support'
import { listingPlace, placeKey, placeLabel, provinceName } from './worldPlace.js'
import { towns } from './townsHere'
import { readTyped } from './otherWordsHere'
import { searchWords } from './words'

/** A kind of place somebody named, as a listing has to say it. */
export type Kind = { said: string; terms: string[]; not?: string[] }

/** How to run what someone typed: ResourceHub's search page, its search-everything page and the chat share it. */
export interface SearchPlan {
  /** As typed, and without the place. */
  raw: string
  typed: string
  /** What may be a service's own name: “Autism Nova Scotia” as much as the “autism” in it. */
  names: string[]
  support: Need[]
  kinds: Kind[]
  query?: string
  groups?: string[][]
  softWords?: string[]
  /** Checked listing by listing: another country, a province, or a town with no map point; or any place for a mix of needs. */
  scope?: Scope
  /** The place searched, as shown to the person. */
  place?: string
  country?: string
  /** A Canadian town: where near is measured from. */
  start?: { lat: number; lng: number; province: string }
  /** Only a place was typed (“Toronto, Ontario”): what is around it. */
  placeOnly: boolean
  /** A place was typed, and it is one. */
  hasPlace: boolean
  /** What followed “in” or “near” and is no place we know (“jobs in welding”, a small town abroad): each listing has to mention it. */
  lost?: string
  /** Words the search didn't use, so the page can say so. */
  unused: string[]
  understood: Understood | null
}

/** “Lagos, Nigeria” and “Ontario”, not “lagos, NG” and “ON, CA”. */
function placeName(scope: NonNullable<Scope>) {
  const title = (s: string) => s.replace(/(^|[ -])\p{L}/gu, (c) => c.toUpperCase())
  const country = scope.country && new Intl.DisplayNames('en', { type: 'region' }).of(scope.country)
  const region = scope.region && provinceName(scope.region)
  return [title(scope.city), region ? title(region) : country].filter(Boolean).join(', ')
}

/** What was typed, as the English words listings use, when it is in one of our other languages (`page`: the page's own).
 * A listing's name stays as it is (“La Casa”); `named` says whether there is one. */
export async function readSearch(typed: string, page: string | undefined, named: (name: string) => Promise<boolean>) {
  const reading = readTyped(typed, page)
  return reading.lang && !reading.sure && (await named(typed)) ? { text: typed, sure: true, said: {}, lang: undefined } : reading
}

/** A place as it was typed, from the plain letters it is compared by: “Trois-Pistoles”, not “trois pistoles”. */
function asTyped(raw: string, key: string) {
  const words = raw.trim().split(/\s+/)
  for (let i = 0; i < words.length; i++) for (let j = i + 1; j <= words.length; j++) {
    const said = words.slice(i, j).join(' ')
    if (placeKey(said) === key) return said.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
  }
  return key
}

/** A town typed with neither a country nor a province, and Georgia, which is a state and a country. */
export const couldBeOthers = (scope: NonNullable<Scope>) => (!scope.region && (!scope.country || Boolean(scope.assumed))) || (scope.region === 'ga' && !scope.city)

// Towns in the US that are also something to get help with. “Help in reading” isn't in Pennsylvania; “a clinic in Reading” is.
const alsoWords = /^(?:reading|mobile|media|independence|friendship|freedom|liberty|hope|faith|talent|mission|union|alliance|council|commerce|enterprise|industry|security|energy|reserve|advance|transfer|marathon|holiday|surprise|clay|fashion|ministry|seminary|counselor|temperance|recluse)$/

// “A legal clinic” and “a vet clinic” are what these ask for, not a doctor's.
const otherClinic = /\b(?:legal|law|lawyers?|vets?|veterinar\w*|animals?|pets?|dogs?|cats?)\b/i

const ASKING = /^(?:friendly|coach|coaching|speaks?|speaking|spoken|pays?|paying|full|price|prices|cost|costs|afford|affordable|free|low|cant|cannot|help|support|services?|resources?|someone|person|people|live|living|need|also|family)$/

export async function planSearch(raw = '', options: {
  conditions?: string[]
  /** The words before they were read as English (readSearch): they can be a service's name too. */
  written?: string
  /** Needs already worked out by rule (the chats), beside what was typed. */
  needs?: Need[]
  /** “Search the exact words instead”, and parts taken away from what was understood. */
  exact?: boolean
  drop?: string[]
  /** The location on the person's own profile, asked for only when the town typed could be more than one. */
  home?: () => Promise<unknown>
  /** Where the listings of this town are, if any name it. Asked only about one our own list doesn't have. */
  listed?: (scope: NonNullable<Scope>) => Promise<{ country?: string; region?: string } | null>
  /** May AI read this text? Asked only for a search it can help with. */
  mayAsk?: (text: string) => Promise<boolean>
} = {}): Promise<SearchPlan> {
  const { conditions, exact = false, drop = [] } = options
  let scope = placeScope(raw)
  let lost: Scope
  if (scope && couldBeOthers(scope) && options.home) scope = towns.meant(scope, listingPlace(await options.home()))
  // In Canada it has to be a place we know, or one a listing gives. Anything else is a word to look for, so somebody
  // in a town abroad that we don't know is never shown Canada's services as if they were there.
  if (scope?.city && (!scope.country || scope.country === 'CA')) {
    const said = scope, ours = towns.place(said)
    // “Perth Amboy” is a town of its own, not Perth.
    const listed = (!ours || ours.beside) && !(alsoWords.test(said.city) && !said.region && !/^\p{Lu}\p{Ll}/u.test(asTyped(raw, said.city)))
      ? await options.listed?.(said) : null
    scope = listed?.country ? { ...said, ...listed, label: placeLabel(said.city, listed.region, listed.country) } : ours ?? (listed ? said : undefined) ?? towns.noTown(said)
    if (!scope && !said.guess) lost = said
  }
  const town = scope && towns.named(scope)
  const area = scope?.area ? towns.start(scope) : undefined
  const unknown = lost && asTyped(raw, lost.city)
  const support = Array.from(new Set([...supportNeeds(raw, conditions), ...(options.needs || [])]))
  // “in Toronto” is an answer to where, so what is left is what to look for.
  const typed = (scope ?? lost ? (scope ?? lost)!.terms : raw).trim()

  let understood: Understood | null = null
  if (typed && !exact) {
    const read = !support.length && (!scope || town) && options.mayAsk && isSentence(typed) && (await options.mayAsk(typed))
      ? await understandWithAI(typed) : understandByWords(typed)
    const kept = withoutParts(read, drop)
    if (scope) kept.place = null
    // Worth using only when it found something more than words.
    if (read.intents.length || read.place || read.norms.length || read.ages.length) understood = kept
  }
  const asked = understood ? searchFor(understood) : null
  const query = asked ? asked.query || undefined : typed || undefined

  // The needs already cover some of the kinds of place, and the ordinary
  // reading maps “accommodation” to hotels and “study” to cafés.
  const covered = (id: string) => (id === 'support' && (support.includes('support') || support.includes('group'))) ||
    (id === 'campus' && support.includes('student')) || (support.includes('academic') && ['hotel', 'campus', 'school'].includes(id)) ||
    (id === 'doctor' && support.includes('doctor')) || (id === 'therapy' && support.some((n) => n === 'therapy' || n === 'speech' || n === 'occupational')) ||
    (id === 'diagnosis' && /\b(?:cannot|can['’]t|unable to) afford (?:an? )?(?:assessment|diagnosis)\b/i.test(typed))
  const kinds = support.length
    ? (understood?.intents || []).filter((i) => !covered(i.id)).map((i) => ({
        said: i.said || i.label, terms: i.id === 'study' ? ['study', 'academic', 'tutor', 'learning'] : i.terms, not: otherClinic.test(typed) ? undefined : i.not,
      })) : []

  const named = needWords(raw, support).concat(kinds.map((k) => k.said)).join(' ').toLowerCase()
  // “No insurance” is one need, said in two words.
  const used = wordsUsed(raw, support)
  const checked = (w: string) => named.includes(w) || ASKING.test(w) || placeKey(w).split(' ').every((part) => used.has(part))
  const unused = [...(support.length && understood ? understood.words.filter((w) => !checked(w)).slice(0, 4) : []),
    ...(scope?.beside && !scope.beside.split(' ').every(checked) ? [asTyped(raw, scope.beside)] : [])]

  // Words beside a filter's needs, with no kind of place in them, all have to be there.
  const everyWord = exact || (!supportNeeds(raw).length && !kinds.length)
  const near = understood?.place
  const each = (text?: string) => searchWords(text).map((w) => [w])
  const required = support.length ? (everyWord ? each(query) : undefined) : asked?.groups.length ? asked.groups : undefined
  const softWords = [...(asked?.softWords ?? []), ...searchWords(scope?.beside)]
  // All of Canada is no limit for an ordinary search, and a town is where to start from.
  const checkedPlace = scope && (support.length > 0 || Boolean(area) || !(town || (scope.country === 'CA' && !scope.region && !scope.city)))
  return {
    raw, typed, support, kinds, understood, unused,
    names: Array.from(new Set([typed, ...(scope?.bare || lost ? [raw.trim()] : []), (options.written ?? '').trim()])).filter(Boolean),
    query: support.length ? undefined : query,
    groups: unknown ? [...(required ?? (support.length ? [] : each(query))), ...each(unknown)] : required,
    softWords: softWords.length ? softWords : undefined,
    scope: scope && checkedPlace ? { ...scope, country: town ? 'CA' : scope.country, region: town ? town.region : scope.region, ...(town?.kind === 'hood' && !town.holds && { around: true as const }) } : undefined,
    place: town || area ? towns.called(scope) : near ? [near.name, near.province].filter(Boolean).join(', ') : scope && placeName(scope),
    country: town || near ? 'CA' : scope?.country,
    start: town || area ? { lat: (town ?? area)!.lat, lng: (town ?? area)!.lng, province: (town ?? area)!.region.toUpperCase() } : near ?? undefined,
    placeOnly: Boolean(town || near) && !query && !asked?.groups.length && !support.length,
    hasPlace: Boolean(scope),
    lost: unknown,
  }
}
