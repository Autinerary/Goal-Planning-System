import { listedCost } from '../listingCost.js'
import { audienceMatcher } from '../stepFit.js'
import { countryCode, coversPlace, placeScope } from './worldPlace.js'
export { coversPlace, placeScope, listedCost }
export type Scope = ReturnType<typeof placeScope>

export const nearbyRequest = (text = '') => /\b(?:near (?:me|us|my (?:home|location))|nearby|around (?:me|us)|in my (?:area|city|country))\b/i.test(text)

/** Empty fields are sent by the search form. The string "0" is an actual limit. */
export const hasListingLimits = (params: Pick<URLSearchParams, 'get'>) =>
  ['cost', 'minPrice', 'maxPrice', 'maxDistance'].some(key => Boolean(params.get(key)))

/** Only for support or nearby searches without an explicit place or pin. */
export function savedCountryScope(value: unknown, terms = ''): Scope {
  const country = countryCode(value)
  return country ? { country, city: '', terms, label: country } : undefined
}

/** Evidence requested in this search, never inferred from a profile or from who rated a venue. */
const needs = {
  black: { terms: ['black', 'african canadian', 'african-canadian', 'afro-caribbean'], evidence: /\b(?:black|african canadian|afro caribbean)\b/ },
  indigenous: { terms: ['indigenous', 'first nations', 'métis', 'inuit'], evidence: /\b(?:indigenous|first nations|métis|inuit)\b/ },
  student: { terms: ['student', 'campus', 'college', 'universit', 'post-secondary', 'postsecondary'], evidence: /\b(?:students?|campus|college|universit(?:y|ies)|post ?secondary)\b/ },
  neuro: { terms: ['neurodiv', 'adhd', 'autis', 'audhd', 'dyslex', 'attention deficit'], evidence: /\b(?:neurodiver\w*|adhd|audhd|autis\w*|dyslex\w*|attention deficit)\b/ },
  adhd: { terms: ['adhd', 'attention deficit', 'audhd'], evidence: /\b(?:adhd|attention deficit|audhd)\b/ },
  autism: { terms: ['autis', 'audhd'], evidence: /\b(?:autistic|autism[eo]?|autista[s]?|audhd)\b/ },
  academic: { terms: ['accommodat', 'accessib', 'disability services', 'accessible learning'], evidence: /\b(?:academic|exam|student|campus|college|school|university|tmu|post ?secondary|accessible learning)\b/ },
  tmu: { terms: ['tmu', 'toronto metropolitan'], evidence: /\b(?:tmu|toronto metropolitan university)\b/ },
  doctor: { terms: ['doctor', 'physician', 'general practitioner', 'family medicine'], evidence: /\b(?:doctors?|physicians?|general practitioners?|family medicine)\b/ },
  therapy: { terms: ['therap', 'counsel', 'psycholog'], evidence: /\b(?:\w*therap(?:y|ists?)|counsel\w*|psychologists?)\b/ },
  group: { terms: ['group', 'peer', 'meetup', 'circle'], evidence: /\b(?:groups?|peers?|meetups?|circles?)\b/ },
  sibling: { terms: ['sibling', 'brother', 'sister'], evidence: /\b(?:siblings?|brothers?|sisters?)\b/ },
  caregiver: { terms: ['parent', 'caregiv', 'carer', 'guardian'], evidence: /\b(?:parents?|caregivers?|carers?|guardians?)\b/ },
  child: { terms: [], evidence: /\b(?:child(?:ren)?|youth|teens?|kids?|all ages)\b/ },
  professional: { terms: [], evidence: /\b(?:professionals?|educators?|allies|ally)\b/ },
  offer: { terms: [], evidence: /./ },
  free: { terms: [], evidence: /\bfree\b/ },
  cost: { terms: [], evidence: /\b(?:free|(?:low|no) cost|financial (?:aid|assistance|support)|bursar(?:y|ies)|low income|sliding scale|subsid\w+|funding)\b/ },
  language: { terms: ['interpreter', 'interpretation', 'translation', 'multilingual', 'language support'], evidence: /\b(?:interpreters?|interpretation|translation|multilingual|language support)\b/ },
  support: { terms: ['support', 'peer', 'mentoring', 'counsel', 'therap', 'accessib', 'accommodat', 'advoca', 'assessment', 'tutor', 'bursar', 'financial aid', 'clinic', 'wellness', 'apoio', 'apoyo', 'services', 'psycholog'], evidence: /\b(?:support\w*|peers?|mentoring|counsel\w*|\w*therap\w*|accessibility|accessible learning|accommodations?|advoca\w*|assessments?|tutoring|bursar(?:y|ies)|financial aid|clinics?|wellness|apoio|apoyo|services|psychologists?)\b/ },
}
export type Need = keyof typeof needs
export const combinations: Record<string, Need[]> = {
  black_neuro_students: ['black', 'neuro', 'student'],
  adhd_affordability: ['adhd', 'cost'],
  student_language: ['student', 'language'],
}
export const combinedFilter = (id: string) => Object.prototype.hasOwnProperty.call(combinations, id)
const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** Match whole concepts in either order. Ordinary venue/colour searches stay ordinary. */
export function supportNeeds(raw = '', selected: readonly string[] = []): Need[] {
  const text = plain(raw)
  const parts = new Set<Need>(selected.filter(combinedFilter).flatMap(id => combinations[id]))
  const identity = needs.black.evidence.test(text) || needs.indigenous.evidence.test(text)
  const student = needs.student.evidence.test(text)
  const neuro = needs.neuro.evidence.test(text)
  const helping = needs.support.evidence.test(text) || /\b(?:help|services?|resources?)\b/.test(text)
  const cost = needs.cost.evidence.test(text) || /\b(?:afford\w*|(?:no|little) money|can t pay|cannot pay|cost support)\b/.test(text)
  if (needs.doctor.evidence.test(text)) parts.add('doctor')
  if (needs.academic.evidence.test(text) && /\b(?:accommodations?|accessibility|disability services|accessible learning)\b/.test(text)) {
    parts.add('academic')
    if (needs.tmu.evidence.test(text)) parts.add('tmu')
  }
  if (/\b(?:support groups?|peer support|peer groups?|social groups?)\b/.test(text)) parts.add('group')
  // A person describing who will swim is not asking for a clinic. Keep
  // the activity as the required intent and the description as ranking hints.
  if (!parts.size && !helping && /\b(?:pools?|swim(?:s|ming)?|aquatics?|libraries|library|parks?|museums?|playgrounds?|gyms?|recreation|sports?)\b/.test(text)) {
    return !cost ? [] : /\b(?:free|at no cost)\b/.test(text) ? ['cost', 'free'] : ['cost']
  }
  if (!parts.size && !((identity && (student || neuro || helping)) || (neuro && (student || helping || cost || placeScope(raw))) || (student && helping) || (cost && helping))) return []
  if (cost) parts.add('cost')
  if (/\b(?:free|at no cost)\b/.test(text)) parts.add('free')
  for (const id of ['therapy', 'sibling', 'caregiver', 'child', 'professional'] as const) {
    if (needs[id].evidence.test(text)) parts.add(id)
  }
  for (const id of ['black', 'indigenous', 'student', 'adhd', 'autism', 'language'] as const) {
    if (needs[id].evidence.test(text)) parts.add(id)
  }
  if (neuro && !parts.has('adhd') && !parts.has('autism')) parts.add('neuro')
  if (!parts.has('doctor')) parts.add('support')
  return [...parts]
}

// Cheap database prefilter (AND of groups, OR within each). Exact evidence
// is checked before counting and paging, never by pruning a returned page.
// Cost may be recorded only in structured fields. The two shortest groups
// keep PostgREST URLs bounded even with rating ID batches and extra filters.
export const supportGroups = (parts: Need[]) => parts.map(part => needs[part].terms)
  .filter(terms => terms.length).sort((a, b) => a.length - b.length).slice(0, 2)

type ListingEvidence = {
  name?: string
  category?: string | null
  description?: string | null
  cost_type?: string | null
  cost_source?: string | null
  price?: number | null
  source_type?: string | null
  source_ref?: string | null
  import_batch?: string | null
  age_ranges?: string[] | null
  tags?: string[] | null
}

export function matchesSupport(row: ListingEvidence, parts: Need[], cost?: 'free' | 'paid') {
  const offer = listedCost(row)
  if ((cost && cost !== offer?.costType) || (parts.includes('free') && offer?.costType !== 'free')) return false
  if (!parts.some(p => p !== 'offer')) return true
  const name = plain(row.name || '')
  const category = plain(row.category || '')
  const description = plain(row.description || '')
  if (/\b(?:restaurants?|caf[eé]s?|bistro|dining|eatery|bar|coffee shop|hotels?|motel|inn|lodging|diner|steak house|zoo)\b/.test(`${category} ${name}`)) return false
  // Do not manufacture an audience phrase by joining a brand ending in
  // “Black” to an unrelated “Student support” category.
  const text = [name, category, description].join('\n')
  if (parts.includes('academic') && !/\b(?:accommodations?|accessibility|disability services|accessible learning)\b/.test(text)) return false
  if (parts.includes('doctor') && /\b(?:osteopath|dentist|chiropractor)\b/.test(`${name} ${category}`)) return false
  if (parts.includes('support') || parts.includes('group')) {
    const roles = parts.filter(p => p === 'child' || p === 'sibling' || p === 'caregiver' || p === 'professional')
    if (!audienceMatcher({ name: roles.join(' and ') })(row)) return false
  }
  // Funding can be relevant without the service itself being free. An
  // imported or category-based estimate never proves a price.
  if (!parts.every(id => {
    if (id === 'free' || id === 'offer') return true
    if (id === 'cost') return offer?.costType === 'free' || /\b(?:financial (?:aid|assistance|support)|bursar(?:y|ies)|funding)\b/.test(text) ||
      (!!offer && /\b(?:low cost|sliding scale|subsid\w+)\b/.test(text))
    return needs[id].evidence.test(text)
  })) return false
  // A surname or business name alone is not evidence of the community served.
  if (parts.includes('black') && !/\b(?:black (?:students?|learners?|neurodiv\w*|autistic|adhd|youth|community|communities|mental health|wellness|peer|support|access|advocacy|people|adults?|families|canadians?|and indigenous|and neurodiv\w* students?)|african canadian|afro caribbean|(?:identify as|who are) black)\b/.test(text)) return false
  return true
}

type ListingFilters = {
  scope?: Scope
  costType?: 'free' | 'paid'
  minPrice?: number
  maxPrice?: number
  maxDistance?: number
}

/** Use the same evidence when counting, loading the current listing and showing it. */
export function matchesListing(row: ListingEvidence & { location?: unknown }, parts: Need[], filters: ListingFilters) {
  if (!coversPlace(row.location, filters.scope) || !matchesSupport(row, parts, filters.costType)) return false
  if (filters.minPrice == null && filters.maxPrice == null) return true
  const cost = listedCost(row)
  const amount = cost?.costType === 'free' ? 0 : cost?.price
  return amount != null && amount >= (filters.minPrice ?? 0) && amount <= (filters.maxPrice ?? Infinity)
}

/** Reject an incomplete page as a whole. Filtering its rows here would leave a
 * misleading count and could turn a failed check into “nothing found”. */
export function completeSearchPage(
  data: { results?: unknown; total?: unknown; page?: unknown; pageSize?: unknown; productCount?: unknown } | null,
  parts: Need[], page: number, pageSize: number,
  filters: ListingFilters = {},
) {
  if (!Array.isArray(data?.results) || typeof data.total !== 'number' || !Number.isSafeInteger(data.total) || data.total < data.results.length) return false
  const { scope, costType, maxDistance, minPrice, maxPrice } = filters
  const checked = parts.length || scope || costType || maxDistance != null || minPrice != null || maxPrice != null
  if (checked) {
    const expected = Math.max(0, Math.min(pageSize, data.total - (page - 1) * pageSize))
    if (data.results.length !== expected || (data.page !== undefined && data.page !== page) ||
        (data.pageSize !== undefined && data.pageSize !== pageSize) || (data.productCount ?? 0) !== 0) return false
  }
  const ids = new Set<string>()
  for (const row of data.results) {
    if (typeof row?.id !== 'string' || !row.id.trim() || typeof row.name !== 'string' || !row.name.trim() ||
        (row.category != null && typeof row.category !== 'string') || (row.description != null && typeof row.description !== 'string')) return false
    if (checked) {
      if (ids.has(row.id) || row.kind === 'product' || !matchesListing(row, parts, filters)) return false
      if (maxDistance !== undefined && !(typeof row.distance === 'number' && row.distance >= 0 && row.distance <= maxDistance)) return false
    }
    ids.add(row.id)
  }
  return true
}