/** Evidence requested in this search, never inferred from a profile or from who rated a venue. */
const needs = {
  black: { terms: ['black', 'african canadian', 'african-canadian', 'afro-caribbean'], evidence: /\b(?:black|african canadian|afro caribbean)\b/ },
  indigenous: { terms: ['indigenous', 'first nations', 'métis', 'inuit'], evidence: /\b(?:indigenous|first nations|métis|inuit)\b/ },
  student: { terms: ['student', 'campus', 'college', 'universit', 'post-secondary', 'postsecondary'], evidence: /\b(?:students?|campus|college|universit(?:y|ies)|post ?secondary)\b/ },
  neuro: { terms: ['neurodiv', 'adhd', 'autis', 'audhd', 'dyslex', 'attention deficit'], evidence: /\b(?:neurodiver\w*|adhd|audhd|autis\w*|dyslex\w*|attention deficit)\b/ },
  adhd: { terms: ['adhd', 'attention deficit', 'audhd'], evidence: /\b(?:adhd|attention deficit|audhd)\b/ },
  autism: { terms: ['autis', 'audhd'], evidence: /\b(?:autistic|autism|audhd)\b/ },
  cost: { terms: [], evidence: /\b(?:free|(?:low|no) cost|financial (?:aid|assistance|support)|bursar(?:y|ies)|low income|sliding scale|subsid\w+|funding)\b/ },
  language: { terms: ['interpreter', 'interpretation', 'translation', 'multilingual', 'language support'], evidence: /\b(?:interpreters?|interpretation|translation|multilingual|language support)\b/ },
  support: { terms: ['support', 'peer', 'mentoring', 'counsel', 'therap', 'accessib', 'accommodat', 'advoca', 'assessment', 'tutor', 'bursar', 'financial aid', 'clinic', 'wellness'], evidence: /\b(?:support\w*|peers?|mentoring|counsel\w*|therap\w*|accessibility|accommodations?|advoca\w*|assessments?|tutoring|bursar(?:y|ies)|financial aid|clinics?|wellness)\b/ },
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
  if (!parts.size && !((identity && (student || neuro || helping)) || (neuro && (student || helping || cost)) || (student && helping))) return []
  if (cost) parts.add('cost')
  for (const id of ['black', 'indigenous', 'student', 'adhd', 'autism', 'language'] as const) {
    if (needs[id].evidence.test(text)) parts.add(id)
  }
  if (neuro && !parts.has('adhd') && !parts.has('autism')) parts.add('neuro')
  parts.add('support')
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
}

export function matchesSupport(row: ListingEvidence, parts: Need[], cost?: 'free' | 'paid') {
  if (!parts.length) return true
  const name = plain(row.name || '')
  const category = plain(row.category || '')
  const description = plain(row.description || '')
  if (/\b(?:restaurants?|caf[eé]s?|bistro|dining|eatery|bar|coffee shop|hotel|diner)\b/.test(`${category} ${name}`)) return false
  // Do not manufacture an audience phrase by joining a brand ending in
  // “Black” to an unrelated “Student support” category.
  const text = [name, category, description].join('\n')
  // A category's usual cost (STEP 78) isn't a price this service has offered.
  const free = row.cost_source !== 'usual' && row.cost_type !== 'paid' &&
    (row.price === 0 || (row.price == null && row.cost_type === 'free'))
  // A bursary can address affordability, but it does not make a paid service free.
  if (cost === 'free' && !free) return false
  if (cost === 'paid' && !(typeof row.price === 'number' && row.price > 0) &&
      !(row.cost_source !== 'usual' && row.cost_type === 'paid')) return false
  if (!parts.every(id => (id === 'cost' && free) || needs[id].evidence.test(text))) return false
  // A surname or business name alone is not evidence of the community served.
  if (parts.includes('black') && !/\b(?:black (?:students?|learners?|neurodiv\w*|autistic|adhd|youth|community|communities|mental health|wellness|peer|support|access|advocacy|people|adults?|families|canadians?|and indigenous|and neurodiv\w* students?)|african canadian|afro caribbean|(?:identify as|who are) black)\b/.test(text)) return false
  return true
}

/** Reject an incomplete page as a whole. Filtering its rows here would leave a
 * misleading count and could turn a failed check into “nothing found”. */
export function completeSearchPage(
  data: { results?: unknown; total?: unknown; page?: unknown; pageSize?: unknown; productCount?: unknown } | null,
  parts: Need[], page: number, pageSize: number,
  { costType, maxDistance }: { costType?: 'free' | 'paid'; maxDistance?: number } = {},
) {
  if (!Array.isArray(data?.results) || typeof data.total !== 'number' || !Number.isSafeInteger(data.total) || data.total < data.results.length) return false
  if (parts.length) {
    const expected = Math.max(0, Math.min(pageSize, data.total - (page - 1) * pageSize))
    if (data.results.length !== expected || (data.page !== undefined && data.page !== page) ||
        (data.pageSize !== undefined && data.pageSize !== pageSize) || (data.productCount ?? 0) !== 0) return false
  }
  const ids = new Set<string>()
  for (const row of data.results) {
    if (typeof row?.id !== 'string' || !row.id.trim() || typeof row.name !== 'string' || !row.name.trim() ||
        (row.category != null && typeof row.category !== 'string') || (row.description != null && typeof row.description !== 'string')) return false
    if (parts.length) {
      if (ids.has(row.id) || row.kind === 'product' || !matchesSupport(row, parts, costType)) return false
      if (maxDistance !== undefined && !(typeof row.distance === 'number' && row.distance >= 0 && row.distance <= maxDistance)) return false
    }
    ids.add(row.id)
  }
  return true
}