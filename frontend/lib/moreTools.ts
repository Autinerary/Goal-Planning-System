import type { PlanTool } from './milestoneTools'
import { costRank, planCost, type CostEvidence } from './listingCost.js'
import { borderStates, countryCode, placeKey } from './search/worldPlace.js'
import { ageLimit, audienceMatcher, ownStudentsOnly, stepMatcher, type Step } from './stepFit.js'
import { eventEnded } from './search/events.js'
import { US_STATES } from './usStates.js'

/**
 * "Recommend more" on a milestone (the team's notes on the Milestone view,
 * October 2026): the next best ResourceHub listings for it, from the same
 * pool and the same signals as the plan's own (backend/core/agents/
 * tool_recommendation_agent.py): the services checked on their own sites and
 * everything people have rated; words the milestone and the listing share;
 * the listing's real ratings; ratings from people with the same norms. Free
 * first, then the cheapest. Nothing is suggested on no evidence at all.
 */

export interface PoolRow extends CostEvidence {
  id: string
  name: string
  description: string | null
  category: string | null
  tags: string[] | null
  age_ranges?: string[] | null
  cost_type: string | null
  price: number | string | null
  location?: PersonPlace | null
  delivery?: string | null
  status?: string | null
  website?: string | null
  is_first_party?: boolean | null
}

const SELF_NAME = /^\s*(autinerary|resource\s*hub|service\s*hub)\b/i

/** Autinerary's or ResourceHub's own listing: never suggested (as in the agent). */
export const isSelfListing = (row: Pick<PoolRow, 'name' | 'is_first_party'>): boolean =>
  Boolean(row.is_first_party) || SELF_NAME.test(String(row.name || ''))

/** A listing's ratings: their total and number, and how often each norm was scored. */
export interface RatingAgg {
  sum: number
  count: number
  norms: Record<string, number>
}

export interface MilestoneText extends Step {
  name: string
}

// Words that say nothing about what a step or a listing is about.
const STOP = new Set([
  'about', 'after', 'again', 'their', 'there', 'these', 'those', 'which', 'would', 'could', 'should', 'other',
  'where', 'while', 'within', 'without', 'yours', 'every', 'things', 'thing', 'using', 'being', 'first',
  'support', 'supports', 'services', 'service', 'resource', 'resources', 'people', 'helps', 'help', 'build',
  'start', 'plan', 'plans', 'steps', 'personalised', 'personalized', 'tailored', 'milestone',
])

const stem = (w: string) => (w.length > 5 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)

/** The meaningful words of a text: longer than four letters, not filler, lightly stemmed. */
export function words(text: string | null | undefined): Set<string> {
  const out = new Set<string>()
  for (const w of String(text || '').toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (w.length > 4 && !STOP.has(w)) out.add(stem(w))
  }
  return out
}

/** Norms as the words ratings store them under ("Sensory Impairment" → sensory, impairment). */
export function normWords(norms: readonly string[]): Set<string> {
  const out = new Set<string>()
  for (const n of norms) for (const w of String(n || '').toLowerCase().split(/[^a-z0-9]+/)) if (w.length > 2) out.add(w)
  return out
}

/** The agent's four groups (tool_recommendation_agent._tool_type_for). */
export function typeFor(category: string | null | undefined): string {
  const c = String(category || '').toLowerCase()
  if (c === 'app' || c === 'store') return 'product'
  if (c === 'book' || c === 'workshop') return 'commentary'
  if (['therapist', 'school', 'doctor', 'support_group', 'organization', 'park', 'recreation'].includes(c)) return 'service'
  return 'other'
}

export function toPlanTool(row: PoolRow, hubUrl: string, agg?: RatingAgg): PlanTool {
  return {
    id: `sh_${row.id}`,
    resourceId: row.id,
    name: row.name || 'Resource',
    description: row.description || '',
    type: row.kind === 'product' || row.type === 'product' ? 'product' : typeFor(row.category),
    category: row.category,
    url: `${hubUrl.replace(/\/$/, '')}/resources/${encodeURIComponent(row.id)}`,
    ...planCost(row),
    ...whereOf(row),
    rating: agg && agg.count ? Math.round((agg.sum / agg.count) * 100) / 100 : null,
    reviews: agg ? agg.count : 0,
  }
}

/** How well one listing fits the milestone, 0 to 1; 0 when nothing links them. */
export function fit(row: PoolRow, milestone: Set<string>, norms: Set<string>, agg?: RatingAgg): number {
  const listing = words([row.name, row.description, row.category, ...(row.tags || []).map((t) => t.replace(/_/g, ' '))].join(' '))
  let shared = 0
  for (const w of milestone) if (listing.has(w)) shared++
  const overlap = milestone.size ? shared / milestone.size : 0
  const normHits = agg ? Object.keys(agg.norms).filter((k) => k.split(/[^a-z0-9]+/).some((w) => norms.has(w))).length : 0
  if (!shared) return 0
  const rated = agg && agg.count ? (agg.sum / agg.count / 5) * Math.min(agg.count / 10, 1) : 0
  return Math.min(1, 0.6 * Math.min(overlap * 2, 1) + 0.25 * rated + 0.15 * Math.min(normHits, 1))
}

/**
 * The next `limit` listings for a milestone: the ten that fit best, free
 * first among them (as the agent orders its picks), leaving out `exclude`
 * (ResourceHub ids already shown, removed or suggested).
 */
export function rankMore(
  pool: readonly PoolRow[],
  milestone: MilestoneText,
  opts: { place?: PersonPlace | null; townOf?: TownOf; exclude: Set<string>; norms: readonly string[]; ratings: Map<string, RatingAgg>; limit: number; hubUrl: string },
): PlanTool[] {
  const m = words([milestone.name, milestone.description, milestone.goal].filter(Boolean).join(' '))
  const n = normWords(opts.norms)
  const matches = stepMatcher(milestone)
  const eligible = audienceMatcher(milestone)
  const areaFor = regionMatcher(opts.place ?? null, opts.townOf)
  const scored = pool
    .filter((row) => row.id && !opts.exclude.has(row.id) && !isSelfListing(row) && !eventEnded(row))
    .filter(row => matches([row.name, row.description, row.category, ...(row.tags || [])].join(' ')))
    .filter(eligible)
    // A match can be a short word (bus) or synonym (transit), even when
    // the long-word scoring function has no further evidence to rank it by.
    .flatMap((row, i) => {
      const area = areaFor(row)
      return area && !farSchool(row, area, opts.place, milestone) ? [{ row, i, wide: area === 'broader' ? 1 : 0, score: fit(row, m, n, opts.ratings.get(row.id)) }] : []
    })
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, 10)
  scored.sort((a, b) => {
    const [ga, pa] = costRank(a.row)
    const [gb, pb] = costRank(b.row)
    return ga - gb || pa - pb || a.wide - b.wide || b.score - a.score || a.i - b.i
  })
  return scored.slice(0, Math.max(0, opts.limit)).map((x) => toPlanTool(x.row, opts.hubUrl, opts.ratings.get(x.row.id)))
}

// ── Services near the person, for one step (Send my request) ─────────────

/**
 * Services near the person for one step of their plan (the account holder's
 * choice, 26 October 2026), so Send my request has somewhere to go on every
 * plan, old or new: the same pool, place rule and scoring as "Recommend
 * more", but
 *   - only a clear match: at least two words the step and the service share
 *     (one, for a step of one or two words), so a single common word
 *     ("learn") doesn't bring in a tax clinic;
 *   - never a student-only service (a university's, a college's) unless their
 *     plan says they study;
 *   - for whom: planning for themselves (an adult), never one only for
 *     children or teens; for their child, never one only for adults;
 *   - only services the caller can reach (`reachable`: lib/requests.ts, an
 *     email or a website, never a place);
 *   - nearer first, when both have a map position or share a city.
 */
export interface LocalRow extends PoolRow {
  geo_lat?: number | null
  geo_lng?: number | null
  contact_info?: unknown
  source_url?: string | null
}

export interface PersonPlace {
  city?: string | null
  town?: string | null
  municipality?: string | null
  province?: string | null
  region?: string | null
  state?: string | null
  country?: string | null
  country_code?: string | null
  countryCode?: string | null
  lat?: number | null
  lng?: number | null
}

const PROVINCES: Record<string, string> = {
  on: 'ON', ontario: 'ON',
  bc: 'BC', 'british columbia': 'BC',
  ab: 'AB', alberta: 'AB',
  sk: 'SK', saskatchewan: 'SK',
  mb: 'MB', manitoba: 'MB',
  qc: 'QC', quebec: 'QC', 'québec': 'QC',
  nb: 'NB', 'new brunswick': 'NB',
  ns: 'NS', 'nova scotia': 'NS',
  pe: 'PE', pei: 'PE', 'prince edward island': 'PE',
  nl: 'NL', 'newfoundland and labrador': 'NL', newfoundland: 'NL',
  yt: 'YT', yukon: 'YT',
  nt: 'NT', 'northwest territories': 'NT',
  nu: 'NU', nunavut: 'NU',
}

/** A province as its two letters ("Ontario", "ON" → "ON"); '' for none; null for something that isn't one. */
export function provinceCode(v: unknown): string | null {
  const s = String(v ?? '').trim().toLowerCase().replace(/\.$/, '')
  if (!s) return ''
  return Object.hasOwn(PROVINCES, s) ? PROVINCES[s] : null
}

/** Where a listing is, to show next to it (whereLabel in lib/milestoneTools.ts). Never the person's own place. */
export function whereOf(row: { location?: PersonPlace | null; delivery?: string | null }) {
  const { city, province } = placeNames(row.location)
  const country = countriesOf(row.location).find((v): v is string => typeof v === 'string')
  return {
    place: [city, province].filter(Boolean).join(', ') || country?.trim() || null,
    online: row.delivery === 'online' || row.delivery === 'both',
  }
}

/** Only the city and region are returned to the services view, never coordinates. */
export function placeNames(p?: PersonPlace | null) {
  const text = (...values: unknown[]) => values.find((v): v is string => typeof v === 'string' && !!v.trim())?.trim() || null
  return { city: text(p?.city, p?.town, p?.municipality), province: text(p?.province, p?.state, p?.region) }
}

const countriesOf = (p?: PersonPlace | null) => [p?.country, p?.country_code, p?.countryCode]
  .filter(v => v != null && (typeof v !== 'string' || v.trim() !== ''))

/** Prefer the signed-in profile, then a structured location saved in this plan.
 * Never combine coordinates from one address with the country of another. */
export function personPlace(...locations: unknown[]): PersonPlace | null {
  for (const value of locations) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue
    const p = value as PersonPlace
    const { city, province } = placeNames(p)
    if (city || province || countriesOf(p).length) return p
  }
  return null
}

// A Canadian province is useful evidence on older rows without a country.
// A city name, a website, currency or the absence of a country never is.
function address(p?: PersonPlace | null) {
  if (p != null && (typeof p !== 'object' || Array.isArray(p))) return null
  const names = placeNames(p)
  const city = placeKey(names.city)
  const region = placeKey(names.province)
  const province = provinceCode(region)
  const countries = countriesOf(p).map(countryCode)
  if (countries.some(code => !code || code !== countries[0])) return null
  const uk = countryCode(region) === 'GB'
  // Imports near the border name the state and no country.
  const country = countries[0] || (province ? 'CA' : uk ? 'GB' : borderStates.includes(region) ? 'US' : undefined)
  // Short region codes can overlap (e.g. NT in Australia and Canada). Only
  // expand them in Canada; reject a conflicting full province name.
  if ((province && region.length > 2 && country !== 'CA') || (uk && country !== 'GB') || (country === 'CA' && province === null)) return null
  return { city, region: country === 'CA' ? province || '' : (country === 'US' && US_STATES[region]) || region, country, explicit: countries.length > 0 || uk }
}

/** One country's regions compared: `apart` when they aren't written the same, `certain` when they can't be the same
 * one. Canada and the US have codes. Elsewhere “NSW” and “New South Wales” are one state, and only the town can say. */
const regions = (a: Address, b: Address) => {
  const apart = Boolean(a.region && b.region && a.region !== b.region)
  return { apart, certain: apart && (b.country === 'CA' || b.country === 'US' || (a.region.length < 4 && b.region.length < 4)) }
}

type Address = NonNullable<ReturnType<typeof address>>

/** A town's centre and province, for a listing or a person with no map point (lib/townCentre.ts). */
export type TownOf = (place: Pick<Address, 'city' | 'region' | 'country'>) => { lat: number; lng: number; region: string } | undefined

const NEARBY_KM = 50   // as NEAR_KM in the planner (backend/core/listing_place.py)
const TOO_FAR_KM = 100 // in person only: too far to go for one service

/** A university's or a college's own service: for its students. */
export const studentOnly = (row: Pick<PoolRow, 'name' | 'description'>): boolean =>
  /\b(university|college|campus|c[ée]gep|polytechnic)\b/i.test(row.name || '') || /\b(for|registered|enrolled|current) students\b/i.test(row.description || '')

/** Only for children or teens ("PEERS® for Adolescents"); one for "children and adults" isn't. */
export const youthOnly = (row: Pick<PoolRow, 'name' | 'description' | 'age_ranges'>): boolean => ageLimit(row) === 'child'

/** Only for adults (and not their families either). */
export const adultOnly = (row: Pick<PoolRow, 'name' | 'description' | 'age_ranges'>): boolean => ageLimit(row) === 'adult'

/** Whether their plan says they study (its profile's own words). */
export const studies = (profileText: string): boolean => /\b(student|studying|college|university|campus|enrolled)\b/i.test(profileText)

function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad
  const dLng = (b.lng - a.lng) * rad
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(x)))
}

function point(lat: unknown, lng: unknown) {
  const numeric = (v: unknown) => typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')
  if (!numeric(lat) || !numeric(lng) || !(Math.abs(Number(lat)) <= 90 && Math.abs(Number(lng)) <= 180)) return null
  return { lat: Number(lat), lng: Number(lng) }
}

/** Whether a listing serves someone who lives here, and how; null leaves it out.
 * The planner's rule (Place.reach in backend/core/listing_place.py):
 *   - never another country or province. Online describes delivery, not
 *     permission to cross one (a therapist is licensed by province);
 *   - with no place saved, what works from anywhere: online, or across the
 *     country. Never one town's service;
 *   - a map point with no town or province says nothing about where it is. */
function regionMatcher(place: PersonPlace | null, townOf?: TownOf) {
  const found = address(place)
  const town = found?.city ? townOf?.(found) : undefined
  const home = found && { ...found, region: found.region || (found.country === 'CA' && town?.region) || '' }
  const origin = point(place?.lat, place?.lng) ?? town
  return (row: LocalRow): 'nearby' | 'online' | 'broader' | null => {
    if (row.status != null && row.status !== 'approved') return null
    const site = address(row.location)
    if (!home || !site) return null
    const remote = row.delivery === 'online' || row.delivery === 'both'
    if (!site.country) {
      // Listings from before countries were kept: only for someone who never
      // named theirs, and only under “Broader options · check location”.
      if (home.explicit || site.region) return null
      if (site.city) return site.city === home.city ? 'broader' : null
      return remote ? 'online' : row.delivery ? null : 'broader'
    }
    if (home.country && site.country !== home.country) return null
    const { apart, certain } = regions(home, site)
    if (certain || (site.region !== home.region && site.country !== 'CA' && provinceCode(site.region))) return null

    const mapped = point(row.geo_lat, row.geo_lng) ?? point(row.location?.lat, row.location?.lng)
    const venue = site.city || site.region ? mapped ?? (site.city ? townOf?.(site) : null) : null
    const away = origin && venue ? km(origin, venue) : null
    const near = away !== null ? away <= NEARBY_KM : Boolean(home.country && home.city && site.city === home.city)
    if (apart && !near) return null
    if (near && row.delivery !== 'online') return 'nearby'
    if (remote) return 'online'
    const everywhere = !site.city && !mapped
    if (!home.country) return everywhere && !site.region ? 'broader' : null
    if (everywhere || !home.city) return 'broader'
    if (away !== null) return row.delivery === 'in_person' && away > TOO_FAR_KM ? null : 'broader'
    return site.region && home.region ? 'broader' : null
  }
}

/** A college's own service is for its students, even online: one nearby (or anywhere in their province, when that's all
 * they gave) may be theirs. Any other only for a step that names the school. As _for_place in the planner. */
function farSchool(row: LocalRow, area: string, place: PersonPlace | null | undefined, step: MilestoneText): boolean {
  const { city, province } = placeNames(place)
  return area === 'online' && !(province && !city) && ownStudentsOnly(row.name, step)
}

export function serviceArea(row: LocalRow, place: PersonPlace | null, townOf?: TownOf) {
  return regionMatcher(place, townOf)(row) ?? 'broader'
}

export function localServices(
  pool: readonly LocalRow[],
  milestone: MilestoneText,
  opts: { place: PersonPlace | null; townOf?: TownOf; student: boolean; forWhom?: 'adult' | 'child' | null; exclude: Set<string>; norms: readonly string[]; ratings: Map<string, RatingAgg>; limit: number; reachable: (row: LocalRow) => boolean },
): LocalRow[] {
  const m = words([milestone.name, milestone.description, milestone.goal].filter(Boolean).join(' '))
  const n = normWords(opts.norms)
  const matches = stepMatcher(milestone)
  const eligible = audienceMatcher(milestone, opts.forWhom)
  const areaFor = regionMatcher(opts.place, opts.townOf)
  const scored: { row: LocalRow; score: number; i: number; order: number }[] = []
  pool.forEach((row, i) => {
    if (!row.id || opts.exclude.has(row.id) || isSelfListing(row) || eventEnded(row) || !opts.reachable(row)) return
    if (!matches([row.name, row.description, row.category, ...(row.tags || [])].join(' '))) return
    const area = areaFor(row)
    if (!area || farSchool(row, area, opts.place, milestone)) return
    if (!opts.student && studentOnly(row)) return
    if (!eligible(row)) return
    const listing = words([row.name, row.description, row.category, ...(row.tags || []).map((t) => t.replace(/_/g, ' '))].join(' '))
    let shared = 0
    for (const w of m) if (listing.has(w)) shared++
    if (shared < Math.min(2, m.size)) return
    const score = fit(row, m, n, opts.ratings.get(row.id))
    if (score <= 0) return
    scored.push({ row, score, i, order: area === 'nearby' ? 0 : area === 'online' ? 1 : 2 })
  })
  return scored.sort((a, b) => a.order - b.order || b.score - a.score || a.i - b.i).slice(0, Math.max(0, opts.limit)).map((x) => x.row)
}
