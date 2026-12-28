import { fitsCost, knownPrice, listedCost } from '../listingCost.js'
import { audienceMatcher } from '../stepFit.js'
import { eventEnded } from './events.js'
export { eventEnded, eventKinds } from './events.js'
import { countryCode, coversPlace, elsewhere, listingPlace, placeLabel, placeScope } from './worldPlace.js'
export { coversPlace, placeScope, listedCost }
export type Scope = ReturnType<typeof placeScope>

export const nearbyRequest = (text = '') => /\b(?:near (?:me|us|my (?:home|location))|nearby|around (?:me|us)|in my (?:area|city|country))\b/i.test(text)

/** Empty fields are sent by the search form. The string "0" is an actual limit. */
export const hasListingLimits = (params: Pick<URLSearchParams, 'get'>) =>
  ['cost', 'minPrice', 'maxPrice', 'maxDistance'].some(key => Boolean(params.get(key)))

/** Only for support or nearby searches without an explicit place or pin. In the US it is somebody's own town (`home`):
 * there are too many health centers to check them all. */
export function savedCountryScope(value: unknown, terms = '', home?: unknown): Scope {
  const country = countryCode(value)
  const at = country === 'US' ? listingPlace(home) : null, city = at?.city ?? '', region = at?.region || undefined
  return country ? { country, city, ...(region && { region }), terms, label: placeLabel(city, region, country) } : undefined
}

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** Something a search can ask for. Evidence comes from the listing's own words,
 * never from a profile or from who rated it. `weight` orders the closest
 * matches: the kind of help and who it is for matter most, the price least. */
type Rule = { weight: number; label: string; terms: string[]; evidence: RegExp; asked?: RegExp }
const words = (list: string) => new RegExp(`(?:^|[ \\n])(${list})(?=$|[ \\n])`)
const rule = (weight: number, label: string, terms: string[], listing: string, asked?: string): Rule =>
  ({ weight, label, terms, evidence: words(listing), ...(asked && { asked: words(asked) }) })

// Somebody with no insurance asks what it costs, in the words people use: “uninsured”, “I don't have health insurance”,
// “my insurance won't cover it”, “no OHIP”. “Do you take my insurance?” isn't one of them.
const cover = '(?:(?:health|medical|dental|private|public|work|extended|mental health|drug|provincial|any|my|our|an?|good|enough|valid) ){0,3}(?:insurance|coverage|ohip|msp|medicaid|medicare|health (?:card|plan)|(?:health|medical|dental|work|extended) benefits)'
const isnt = '(?:do(?:es)? not|do(?:es)?n t|do(?:es)?nt|did(?: not|n t|nt)|ha(?:ve|s) not|ha(?:ve|s)n t|ha(?:ve|s)nt|can ?not|can t|cant|never)'
const noInsurance = `(?:un|under)insured|(?:not|(?:are|is)n t|(?:are|is)nt) (?:currently |yet )?insured|(?:no|without|w o|lost|losing|lack(?:s|ing)?) ${cover}|${isnt} (?:(?:have|had|got|get) )?${cover}|` +
  `insurance (?:won t|wont|will not|${isnt}|refuses to|refused to|stopped)(?: \\w+)?|not covered by ${cover}`

// A surname or a business name (“Black Dog”) is not the community served.
const blackCommunity = 'black (?:students?|learners?|neurodiv\\w*|autistic|adhd|youth|girls|boys|m[ae]n|wom[ae]n|mothers|parents|children|clients?|community|communities|mental health|wellness|health|peer|support|access|advocacy|people|adults?|families|canadians?|therap\\w*|counsell?\\w*|psycholog\\w*|practitioners?|led|and (?:indigenous|raciali[sz]ed|brown|caribbean|african)|and neurodiv\\w* students?)|african canadians?|african americans?|afro caribbean|(?:identify as|who are) black|bipoc'
const needs = {
  black: rule(3, 'Black', ['black', 'african canadian', 'african-canadian', 'afro-caribbean', 'bipoc'], blackCommunity, 'black|african canadian|african american|afro caribbean'),
  indigenous: rule(3, 'Indigenous', ['indigenous', 'first nation', 'métis', 'metis', 'inuit', 'aboriginal', 'friendship cent'], 'indigenous|first nations?|m[ée]tis|inuit|aboriginal|friendship cent(?:re|er)s?|bipoc|american indians?|alaska natives?|native americans?', 'indigenous|first nations?|m[ée]tis|inuit|aboriginal|american indians?|alaska natives?|native americans?'),
  south_asian: rule(3, 'South Asian', ['south asian', 'tamil', 'punjabi', 'gujarati', 'pakistani', 'bangladeshi', 'sri lankan'], 'south asians?|desi|tamils?|punjabis?|gujaratis?|pakistanis?|bangladeshis?|sri lankans?', 'south asians?|desi|indian|tamils?|punjabis?|gujaratis?|pakistanis?|bangladeshis?|sri lankans?'),
  asian: rule(3, 'Asian', ['asian', 'chinese', 'korean', 'japanese', 'vietnamese', 'filipino'], 'asians?|chinese|koreans?|japanese|vietnamese|filipin[oa]s?', '(?:east |southeast )?asians?|chinese|koreans?|japanese|vietnamese|filipin[oa]s?'),
  latin: rule(3, 'Latin American', ['latin', 'hispanic'], 'latin[oaxe]?s?|hispanics?'),
  arab: rule(3, 'Arab', ['arab', 'middle eastern'], 'arabs?|arabic|middle eastern', 'arabs?|middle eastern'),
  muslim: rule(3, 'Muslim', ['muslim', 'islam'], 'muslims?|islamic'),
  jewish: rule(3, 'Jewish', ['jewish'], 'jewish|jews'),
  sikh: rule(3, 'Sikh', ['sikh'], 'sikhs?'),
  hindu: rule(3, 'Hindu', ['hindu'], 'hindus?'),
  christian: rule(3, 'Christian', ['christian'], 'christians?'),
  lgbtq: rule(3, 'LGBTQ+', ['lgbt', 'queer', 'two-spirit', 'lesbian'], '(?:2s)?lgbt\\w*|queer|gay|lesbians?|bisexual|two spirit'),
  trans: rule(3, 'trans or non-binary', ['transgender', 'non-binary', 'nonbinary', 'gender affirming', 'gender-affirming', 'gender diverse', 'gender-diverse', 'lgbt', 'queer'], 'trans|transgender|non ?binary|gender (?:affirming|diverse|identity)|(?:2s)?lgbt\\w*|queer', 'trans|transgender|non ?binary|gender (?:affirming|diverse)'),
  newcomer: rule(3, 'newcomers', ['newcomer', 'immigrant', 'refugee', 'settlement', 'new to canada'], 'newcomers?|immigrants?|refugees?|settlement|new (?:canadians?|to canada)', 'newcomers?|immigrants?|refugees?|asylum seekers?|new to canada'),
  women: rule(2, 'women', ['women', 'girls', 'female'], 'wom[ae]n s?|wom[ae]n|womens|girls|female', 'for (?:wom[ae]n|girls)|wom[ae]n s|womens|wom[ae]n only'),
  student: rule(2, 'students', ['student', 'campus', 'college', 'universit', 'post-secondary', 'postsecondary'], 'students?|campus|college|universit(?:y|ies)|post ?secondary'),
  sibling: rule(2, 'siblings', ['sibling', 'brother', 'sister'], 'siblings?|brothers?|sisters?'),
  caregiver: rule(2, 'parents or caregivers', ['parent', 'caregiv', 'carer', 'guardian'], 'parents?|caregivers?|carers?|guardians?'),
  child: rule(2, 'children', [], 'child(?:ren)?|youth|teens?|kids?|all ages'),
  professional: rule(2, 'professionals', [], 'professionals?|educators?|allies|ally'),

  neuro: rule(2, 'neurodivergent', ['neurodiv', 'adhd', 'autis', 'audhd', 'dyslex', 'attention deficit'], 'neurodiver\\w*|adhd|audhd|autis\\w*|dyslex\\w*|attention deficit'),
  adhd: rule(2, 'ADHD', ['adhd', 'attention deficit', 'audhd'], 'adhd|attention deficit|audhd'),
  autism: rule(2, 'autism', ['autis', 'audhd'], 'autistic|autism[eo]?|autistas?|audhd'),
  anxiety: rule(2, 'anxiety', ['anxiet', 'anxious'], 'anxi\\w+|panic attacks?'),
  depression: rule(2, 'depression', ['depress'], 'depress\\w+'),
  ocd: rule(2, 'OCD', ['ocd', 'obsessive'], 'ocd|obsessive compulsive'),
  trauma: rule(2, 'trauma', ['trauma', 'ptsd'], 'trauma\\w*|c?ptsd|post traumatic'),
  dyslexia: rule(2, 'dyslexia', ['dyslex', 'learning disab'], 'dyslexi[ac]\\w*|learning disabilit\\w*', 'dyslexi[ac]\\w*'),
  learning: rule(2, 'learning disabilities', ['learning disab', 'dyslex'], 'learning disabilit\\w*|dyslexi[ac]\\w*', 'learning (?:disabilit\\w*|disorders?|differences?)|dyscalculia|dysgraphia'),
  tourette: rule(2, 'Tourette', ['tourette'], 'tourettes?'),
  deaf: rule(2, 'Deaf or hard of hearing', ['deaf', 'hard of hearing', 'hearing loss', 'sign language'], 'deaf\\w*|hard of hearing|hearing (?:loss|impair\\w*)|sign language|asl|lsq', 'deaf\\w*|hard of hearing|hearing (?:loss|impair\\w*)'),
  blind: rule(2, 'blind or low vision', ['blind', 'low vision', 'vision loss', 'visually imp'], 'blind|low vision|vision loss|visually impair\\w*'),
  mobility: rule(2, 'wheelchair or mobility', ['wheelchair', 'mobility', 'physical disab'], 'wheelchairs?|mobility|physical(?:ly)? disab\\w*'),
  bipolar: rule(2, 'bipolar', ['bipolar'], 'bipolar'),
  eating: rule(2, 'eating disorders', ['eating disorder', 'anorexi', 'bulimi'], 'eating disorders?|anorexia|bulimia'),
  addiction: rule(2, 'addiction', ['addict', 'substance use'], 'addict\\w*|substance use'),
  grief: rule(2, 'grief', ['grief', 'bereave'], 'grief|griev\\w+|bereave\\w+'),
  brain_injury: rule(2, 'brain injury', ['brain injur'], 'brain injur\\w+'),
  down_syndrome: rule(2, 'Down syndrome', ['down syndrome', 'trisom'], 'down s? ?syndrome|trisom\\w+'),
  fasd: rule(2, 'FASD', ['fasd', 'fetal alcohol'], 'fasd|fetal alcohol'),
  intellectual: rule(2, 'intellectual disability', ['intellectual disab', 'developmental disab'], '(?:intellectual|developmental) disabilit\\w*'),

  academic: rule(3, 'academic accommodations', ['accommodat', 'accessib', 'disability services', 'accessible learning'], 'academic|exam|student|campus|college|school|university|tmu|post ?secondary|accessible learning'),
  tmu: rule(2, 'TMU', ['tmu', 'toronto metropolitan'], 'tmu|toronto metropolitan university'),
  doctor: rule(3, 'doctor', ['doctor', 'physician', 'general practitioner', 'family medicine'], 'doctors?|physicians?|general practitioners?|family medicine'),
  walkin: rule(2, 'walk-ins', ['walk', 'without an appointment', 'no appointment', 'sans rendez', 'sans rdv'],
    'walk ?ins?|without an appointment|no appointment (?:needed|required|necessary)|sans (?:rendez vous|rdv)'),
  therapy: rule(3, 'therapy', ['therap', 'counsel', 'psycholog'], '\\w*therap(?:y|ists?)|counsel\\w*|psycholog\\w+', 'therap(?:y|ies|ists?)|psychotherap\\w+|counsel(?:l?ing|l?ors?)|psycholog(?:y|ists?|ue|ues)'),
  speech: rule(3, 'speech therapy', ['speech'], 'speech', 'speech (?:and |language )*(?:therap\\w+|patholog\\w+)|slp'),
  occupational: rule(3, 'occupational therapy', ['occupational'], 'occupational', 'occupational therap\\w+'),
  group: rule(3, 'support group', ['group', 'peer', 'meetup', 'circle'], 'groups?|peers?|meetups?|circles?'),
  language: rule(3, 'interpretation', ['interpreter', 'interpretation', 'translation', 'multilingual', 'language support'], 'interpreters?|interpretation|translation|multilingual|language support'),
  online: rule(1, 'online', [], 'online|virtual\\w*|zoom|webinars?', 'online|virtual(?:ly)?|zoom'),
  free: rule(1, 'free', [], 'free|(?:at )?no cost'),
  cost: rule(1, 'low cost', [], `free|(?:low|no) cost|cheap(?:er)?|budget|pay what (?:you|i) can|financial (?:aid|assistance|support)|bursar(?:y|ies)|low income|sliding scale|subsid\\w+|funding|afford\\w*|(?:no|little) money|(?:can t|cannot|can not|unable to) (?:pay|afford)(?: (?:the )?full price)?|full price|cost support|${noInsurance}`),
  support: rule(1, 'support', ['support', 'peer', 'mentoring', 'counsel', 'therap', 'accessib', 'accommodat', 'advoca', 'assessment', 'tutor', 'bursar', 'financial aid', 'clinic', 'wellness', 'apoio', 'apoyo', 'services', 'psycholog'],
    'support\\w*|peers?|mentoring|counsel\\w*|\\w*therap\\w*|accessibility|accessible learning|accommodations?|advoca\\w*|assessments?|tutoring|bursar(?:y|ies)|financial aid|clinics?|wellness|apoio|apoyo|services|psychologists?|psychiatrists?'),
} satisfies Record<string, Rule>
export type Need = keyof typeof needs | `speaks:${string}`

const identities = ['black', 'indigenous', 'south_asian', 'asian', 'latin', 'arab', 'muslim', 'jewish', 'sikh', 'hindu', 'christian', 'lgbtq', 'trans', 'newcomer'] as const
const conditions = ['adhd', 'autism', 'anxiety', 'depression', 'ocd', 'trauma', 'dyslexia', 'learning', 'tourette', 'deaf', 'blind', 'mobility', 'bipolar', 'eating',
  'addiction', 'grief', 'brain_injury', 'down_syndrome', 'fasd', 'intellectual'] as const

// Languages by the names listings use for them.
const languages: Record<string, string> = {
  mandarin: 'mandarin|chinese', cantonese: 'cantonese|chinese', chinese: 'chinese|mandarin|cantonese', bengali: 'bengali|bangla', bangla: 'bengali|bangla',
  farsi: 'farsi|persian|dari', persian: 'farsi|persian', dari: 'dari|farsi', tagalog: 'tagalog|filipino', french: 'french|fran[çc]ais\\w*|francophones?',
  spanish: 'spanish|espa[ñn]ol', portuguese: 'portuguese|portugu[êe]s', asl: 'asl|american sign language', 'sign language': 'sign language|asl|lsq',
  ...Object.fromEntries('arabic hindi urdu punjabi tamil gujarati pashto turkish kurdish somali amharic tigrinya swahili yoruba igbo hausa twi creole russian ukrainian polish italian german greek romanian hungarian hebrew korean japanese vietnamese thai nepali sinhala malayalam telugu albanian serbian croatian'
    .split(' ').map(name => [name, name])),
}
const tongue = Object.keys(languages).join('|')
const speaking = [words(`(?:speaks?|speaking|spoken|in|habla|parle) (?:${tongue})`), words(`(?:${tongue}) (?:speaking|speakers?|language|interpret\\w+)`)]
// “Arabic doctor” names a language. “Korean therapist” is more likely who they are.
const spokenAs = words(`(?:${Object.keys(languages).filter(l => !needs.asian.evidence.test(l) && !needs.south_asian.evidence.test(l)).join('|')}) (?:therap\\w+|doctors?|physicians?|counsel\\w+|psycholog\\w+|psychiatr\\w+|support|clinics?|services?|groups?|help)`)
const language = (text: string) => {
  const said = [...speaking, spokenAs].map(pattern => pattern.exec(text)?.[1]).find(Boolean)
  const name = said && Object.keys(languages).find(l => new RegExp(`\\b${l}\\b`).test(said))
  return name ? { id: `speaks:${name}` as const, said } : undefined
}
const spokenRules = new Map(Object.entries(languages).map(([name, listing]) => [`speaks:${name}`,
  rule(3, name[0].toUpperCase() + name.slice(1), [name === 'asl' ? 'sign language' : name], listing)]))
const ruleFor = (id: Need): Rule => (needs as Record<string, Rule>)[id] ?? spokenRules.get(id) ?? needs.support
export const isNeed = (id: unknown): id is Need => typeof id === 'string' && (Object.hasOwn(needs, id) || spokenRules.has(id))
export const needKind = (id: Need): 'who' | 'has' | 'speaks' | 'other' =>
  id.startsWith('speaks:') ? 'speaks' : (identities as readonly string[]).includes(id) ? 'who' : id === 'neuro' || (conditions as readonly string[]).includes(id) ? 'has' : 'other'
/** Plain words for a need that wasn't typed (it came from a filter, or from an earlier message). */
export const needLabel = (id: Need) => ruleFor(id).label

export const combinations: Record<string, Need[]> = {
  black_neuro_students: ['black', 'neuro', 'student'],
  adhd_affordability: ['adhd', 'cost'],
  student_language: ['student', 'language'],
}
export const combinedFilter = (id: string) => Object.prototype.hasOwnProperty.call(combinations, id)

const social = words('communit(?:y|ies)(?: cent(?:re|er)s?)?|organi[sz]ations?|associations?|clubs?|camps?|schools?|shelters?|housing|jobs?|employment|legal|lawyers?|day ?care|child ?care|food banks?')
const accommodations = words('accommodations?|accessibility|disability services|accessible learning')

// “Near York University” and “in Blind River” say where, not who it is for.
const nameOnly = /^(?:black (?:river|lake|tickle)|blind river|indian (?:bay|head))\b|^(?!toronto metropolitan).*\b(?:universit|college\b)/

/** Match whole concepts in either order. Ordinary venue/colour searches stay ordinary. */
export function supportNeeds(raw = '', selected: readonly string[] = []): Need[] {
  const at = placeScope(raw)
  const text = at && !at.bare && nameOnly.test(at.city) ? plain(raw).replace(at.city, ' ') : plain(raw)
  const parts = new Set<Need>(selected.filter(combinedFilter).flatMap(id => combinations[id]))
  // “American Indian” isn’t South Asian.
  const asks = (id: keyof typeof needs) => ((needs[id] as Rule).asked ?? needs[id].evidence).test(id === 'south_asian' ? text.replace(/\bamerican indians?\b/g, ' ') : text)
  const who = identities.filter(id => id !== 'asian' || !/\bsouth asian\b/.test(text) ? asks(id) : false)
  const has = conditions.filter(asks)
  const spoken = language(text)?.id
  const student = asks('student')
  const neuro = asks('neuro')
  const helping = asks('support') || /\b(?:help|services?|resources?)\b/.test(text)
  const cost = asks('cost')
  const free = /\b(?:free|at no cost|no money (?:for|to pay))\b/.test(text)
  if (asks('doctor')) parts.add('doctor')
  if (asks('walkin') && (asks('doctor') || /\b(?:clinics?|cliniques?|medical|health cent(?:re|er)s?)\b/.test(text) || /^walk ?ins?$/.test(text))) parts.add('walkin')
  // “Massage therapist”, “therapy dog” and “career counselling” are something else.
  const therapist = asks('therapy') && !/\b(?:career|job|employment|vocational|academic|guidance|credit|debt|financial|budget|legal|immigration) counsel|\b(?:physical|massage|animal|pet|equine|horse|aqua\w*|light|radiation|hormone|respiratory) therap|\btherapy (?:dogs?|putty|balls?|swings?|pools?|cats?)\b/.test(text)
  const exact = (['speech', 'occupational'] as const).filter(asks)
  for (const id of exact.length ? exact : therapist ? ['therapy'] as const : []) parts.add(id)
  if (needs.academic.evidence.test(text) && accommodations.test(text)) {
    parts.add('academic')
    if (asks('tmu')) parts.add('tmu')
  }
  // “ADHD group for women” asks for a group too. A group home is somewhere to live.
  if (/\b(?:support groups?|peer support|peer groups?|social groups?)\b/.test(text) ||
      ((who.length || neuro || has.length) && /\b(?:groups?(?! homes?\b)|meet ?ups?|circles?)\b/.test(text))) parts.add('group')
  // A person describing who will swim is not asking for a clinic. Keep
  // the activity as the required intent and the description as ranking hints.
  if (!parts.size && !helping && /\b(?:pools?|swim(?:s|ming)?|aquatics?|libraries|library|parks?|museums?|playgrounds?|gyms?|recreation|sports?|dentists?|dental|dentistry|orthodontists?)\b/.test(text)) {
    return !cost ? [] : free ? ['cost', 'free'] : ['cost']
  }
  const mixed = (who.length && (student || neuro || has.length || helping || social.test(text))) ||
    ((neuro || has.length) && (student || helping || cost || at)) || (spoken && helping) || (student && helping) || (cost && helping)
  if (!parts.size && !mixed) return []
  if (cost) parts.add('cost')
  if (free) parts.add('free')
  for (const id of ['sibling', 'caregiver', 'child', 'professional', 'women'] as const) if (asks(id)) parts.add(id)
  for (const id of [...who, ...(student ? ['student'] as const : []), ...has, ...(asks('language') ? ['language'] as const : [])]) parts.add(id)
  if (spoken) parts.add(spoken)
  if (asks('online')) parts.add('online')
  if (neuro && !['adhd', 'autism', 'dyslexia'].some(id => parts.has(id as Need))) parts.add('neuro')
  // “Jewish community centre” already says what kind of place it is.
  // So does “ADHD group”, but a “support group” is not any company with “Group” in its name.
  if (!['doctor', 'walkin', 'therapy', 'speech', 'occupational'].some(id => parts.has(id as Need)) && (helping || !(parts.has('group') || social.test(text)))) parts.add('support')
  return [...parts]
}

const uninsured = new RegExp(`^(?:${noInsurance})$`)
/** Each need in the words the person typed, so “doesn't mention: …” reads the
 * same in every language. A need from a filter keeps its plain name. */
export function needWords(raw: string, parts: readonly Need[]): string[] {
  const text = plain(raw)
  return parts.map(id => {
    if (id === 'walkin') return needLabel(id)
    const { asked, evidence, label } = ruleFor(id)
    const said = id.startsWith('speaks:') ? label : (asked ?? evidence).exec(text)?.[1]
    // What a listing doesn't mention is a lower price, not that somebody has no insurance.
    if (id === 'cost' && said && uninsured.test(said)) return label
    const typed = said && new RegExp(said.split(' ').join('[^\\p{L}\\p{N}]+'), 'iu').exec(raw)?.[0]
    return typed || label
  })
}

/** Every word these needs were read from, so a page never says it didn't check one of them. */
export function wordsUsed(raw: string, parts: readonly Need[]): Set<string> {
  const text = plain(raw)
  return new Set(parts.flatMap(id => {
    const { asked, evidence } = ruleFor(id)
    return Array.from(text.matchAll(new RegExp(asked ?? evidence, 'g')), found => found[1].split(' ')).flat()
  }))
}

// Cheap database prefilter (AND of groups, OR within each). Exact evidence
// is checked before counting and paging, never by pruning a returned page.
// Cost may be recorded only in structured fields. The two shortest groups
// keep PostgREST URLs bounded even with rating ID batches and extra filters.
export function supportGroups(parts: readonly Need[]) {
  const groups = parts.map(part => ({ part, terms: ruleFor(part).terms })).filter(({ terms }) => terms.length)
  // “Support” alone is almost every service, so it narrows only when nothing else does.
  const specific = groups.filter(({ part }) => part !== 'support')
  return (specific.length ? specific : groups).map(({ terms }) => terms).sort((a, b) => a.length - b.length).slice(0, 2)
}
/** Any of the needs that say who or what it is for: where the closest matches come from. */
export const anySupport = (parts: readonly Need[]) =>
  Array.from(new Set(parts.filter(part => ruleFor(part).weight > 1).flatMap(part => ruleFor(part).terms)))

export type ListingEvidence = {
  name?: string
  category?: string | null
  description?: string | null
  cost_type?: string | null
  cost_source?: string | null
  price?: number | null
  delivery?: string | null
  source_type?: string | null
  source_ref?: string | null
  import_batch?: string | null
  age_ranges?: string[] | null
  tags?: string[] | null
}
/** Kinds of place never offered for a need (below), so they needn't be read at all. */
export const venueCategories = ['Restaurant', 'Café', 'Hotel', 'Zoo & Aquarium']
const venue = words('restaurants?|caf[eé]s?|bistro|dining|eatery|bar|coffee shop|hotels?|motel|inn|lodging|diner|steak house|zoo')
// Filed under Therapist by the imports, with the weight-loss shops.
const otherTherapy = words('jenny craig|ww studio|weigh\\w*|diet|massage|rmt|physio\\w*|hearing|bone|dogs?|pet|foot|laser|spa|chiropract\\w+|acupunct\\w*|bowen|mediation')
// Filed under Doctor by the imports. Not who a person looking for a doctor means.
const otherCare = words('osteopath\\w*|dentists?|dental|orthodont\\w*|chiropract\\w+|physio\\w*|massage|optometr\\w*|optical|opticians?|eye ?care|podiatr\\w*|foot|acupunctur\\w*|naturopath\\w*|homeopath\\w*|veterinar\\w*|animal|pet|pharmac\\w*|hearing|laser|spa')
// “Medical & Dental Centre” and “Pharmacy and Walk-in Clinic” have doctors too.
const general = '(?:medical|medicine|primary care|family practice|walk.?in|health cent(?:er|re))', beside = '(?:dental|dentistry|pharmacy|optometry|eye ?care|vision|podiatry)'
const joined = (a: string, b: string) => `${a}(?: \\w+){0,2} ?(?:\\band\\b|[&/,]) ?(?:\\w+ ){0,2}${b}`
const doctorsToo = new RegExp(`^[^(]*(?:${joined(general, beside)}|${joined(beside, general)})`, 'i')
const cheaper = words('(?:low|no) cost|no charge|pay what you can|sliding scale|subsid\\w+|financial (?:aid|assistance|support)|bursar(?:y|ies)|funding|(?:fees?|rates?|prices?) based on (?:your |family )?income|ability to pay|(?:people|patients?|clients?|anyone) (?:with no|without) (?:health )?insurance')

/** What was asked for that a listing doesn't mention. Null when it is for
 * somebody else (a child, siblings, professionals) or isn't a service at all:
 * those are never offered, not even as a near match. */
export function missingNeeds(row: ListingEvidence, parts: readonly Need[]): Need[] | null {
  if (eventEnded(row)) return null
  const name = plain(row.name || '')
  const category = plain(row.category || '')
  if (venue.test(`${category} ${name}`)) return null
  const noDoctor = otherCare.test(`${name} ${category}`) && !doctorsToo.test(row.name || '')
  if (parts.includes('doctor') && noDoctor) return null
  if (parts.includes('therapy') && otherTherapy.test(name)) return null
  if (parts.includes('support') || parts.includes('group')) {
    const roles = parts.filter(p => p === 'child' || p === 'sibling' || p === 'caregiver' || p === 'professional')
    if (!audienceMatcher({ name: roles.join(' and ') })(row)) return null
  }
  // Do not manufacture an audience phrase by joining a brand ending in
  // “Black” to an unrelated “Student support” category.
  const text = [name, category, plain(row.description || '')].join('\n')
  if (parts.includes('walkin')) {
    if (noDoctor || !/\b(?:clini(?:cs?|ques?)|doctors?|physicians?|medical|family medicine|health cent(?:re|er)s?|hospitals?)\b/.test(text)) return null
    // “No walk-ins” contradicts the request; “no appointment needed” supports it.
    if (/\b(?:no(?! appointments? (?:needed|required|necessary)\b)|not|never|don t|doesn t|cannot|can t|formerly)(?: \w+){0,3} (?:walk ?ins?|without an appointment)\b/.test(text) ||
      /\b(?:walk ?ins? (?:are |is )?(?:currently )?(?:not|no longer|unavailable|suspended|closed)|appointments? only)\b/.test(text) ||
      /\b(?:sur rendez vous uniquement|(?:pas de|aucune?)(?: \w+){0,3} sans (?:rendez vous|rdv))\b/.test(text)) return null
  }
  return parts.filter(id => {
    if (id === 'free') return !fitsCost(row, 'free')
    // Funding can be relevant without the service itself being free. A kind of
    // place that is usually free counts, and its price label says to check.
    if (id === 'cost') return !fitsCost(row, 'free') && !cheaper.test(text)
    if (id === 'online' && (row.delivery === 'online' || row.delivery === 'both')) return false
    if (id === 'academic' && !accommodations.test(text)) return true
    return !ruleFor(id).evidence.test(text)
  })
}

/** How much of the request a listing covers, for ordering near matches. */
export const needScore = (parts: readonly Need[], missing: readonly Need[] = []) =>
  parts.reduce((sum, id) => sum + (missing.includes(id) ? 0 : ruleFor(id).weight), 0)

export function matchesSupport(row: ListingEvidence, parts: readonly Need[], cost?: 'free' | 'paid') {
  return (!cost || fitsCost(row, cost)) && (!parts.length || missingNeeds(row, parts)?.length === 0)
}

export type ListingFilters = {
  scope?: Scope
  costType?: 'free' | 'paid'
  minPrice?: number
  maxPrice?: number
  maxDistance?: number
  /** What was typed. A service looked up by name is that service (planSearch). */
  names?: readonly string[]
}

/** Someone typed (part of) this listing's name, not a list of needs. */
export function isNamed(row: ListingEvidence, names: readonly string[] = []) {
  const name = ` ${plain(row.name || '')} `
  return names.map(plain).some(said => said.length > 7 && said.includes(' ') && name.includes(` ${said} `))
}

/** Use the same evidence when counting, loading the current listing and showing it. */
export function matchesListing(row: ListingEvidence & { location?: unknown }, parts: readonly Need[], filters: ListingFilters) {
  if (eventEnded(row) || elsewhere(row.location, filters.scope) || !matchesSupport(row, [], filters.costType)) return false
  if (parts.length) {
    const missing = missingNeeds(row, parts)
    if (!missing || missing.includes('walkin') || (missing.length && !isNamed(row, filters.names))) return false
  }
  if (filters.minPrice == null && filters.maxPrice == null) return true
  const amount = knownPrice(row)
  return amount != null && amount >= (filters.minPrice ?? 0) && amount <= (filters.maxPrice ?? Infinity)
}

/** Reject an incomplete page as a whole. Filtering its rows here would leave a
 * misleading count and could turn a failed check into “nothing found”. */
export function completeSearchPage(
  data: { results?: unknown; total?: unknown; page?: unknown; pageSize?: unknown; productCount?: unknown } | null,
  parts: readonly Need[], page: number, pageSize: number,
  filters: ListingFilters = {},
) {
  if (!Array.isArray(data?.results) || typeof data.total !== 'number' || !Number.isSafeInteger(data.total) || data.total < data.results.length) return false
  const { scope, costType, maxDistance, minPrice, maxPrice } = filters
  const mixed = Boolean(parts.length || scope)
  const checked = mixed || costType || maxDistance != null || minPrice != null || maxPrice != null
  // Shop items are added to a page only when a Shop type is ticked, never to a mix of needs.
  const products = Number(data.productCount ?? 0)
  if (checked) {
    const expected = products + Math.max(0, Math.min(pageSize, data.total - products - (page - 1) * pageSize))
    if (data.results.length !== expected || (data.page !== undefined && data.page !== page) ||
        (data.pageSize !== undefined && data.pageSize !== pageSize) || (mixed && products !== 0)) return false
  }
  const ids = new Set<string>()
  for (const row of data.results) {
    if (typeof row?.id !== 'string' || !row.id.trim() || typeof row.name !== 'string' || !row.name.trim() ||
        (row.category != null && typeof row.category !== 'string') || (row.description != null && typeof row.description !== 'string')) return false
    if (checked && !(products && row.kind === 'product')) {
      if (ids.has(row.id) || row.kind === 'product' || !matchesListing(row, parts, filters)) return false
      if (maxDistance !== undefined && !(typeof row.distance === 'number' && row.distance >= 0 && row.distance <= maxDistance)) return false
    }
    ids.add(row.id)
  }
  return true
}
