/** Private Path Market choices only. Keep this file identical in both apps. */
export type NormChoice = {
  id: string
  connection: 'lived' | 'family' | 'professional' | 'ally'
  impact?: 'little' | 'some' | 'a_lot'
}

// Normalize search terms, never stored IDs. A language or identity is not a barrier.
function words(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .split(/[\s_/.+(),‐‑–—-]+/).filter(Boolean)
}

type Kind = 'condition' | 'identity' | 'language' | 'barrier'

function group(kind: Kind, impact: 'none' | 'optional', keywords: string, rows: [id: string, label: string, aliases?: string][]) {
  return rows.map(([id, label, aliases = '']) => ({
    id, label, kind, impact, terms: words(`${id} ${label} ${aliases} ${keywords}`),
  }))
}

const catalogue = [
  ...group('condition', 'optional', 'neurodivergence neurodivergent', [
    ['adhd', 'ADHD', 'attention deficit hyperactivity disorder'],
    ['autism', 'Autism', 'autistic spectrum ASD'],
    ['audhd', 'AuDHD', 'autism and ADHD'],
    ['dyslexia', 'Dyslexia', 'learning difference reading'],
    ['dyscalculia', 'Dyscalculia', 'learning difference maths'],
    ['dyspraxia', 'Dyspraxia', 'coordination'],
    ['sensory_processing', 'Sensory processing differences', 'noise light'],
  ]),
  ...group('condition', 'optional', 'health disability support', [
    ['ocd', 'OCD', 'obsessive compulsive disorder'],
    ['bipolar', 'Bipolar disorder'],
    ['anxiety', 'Anxiety'],
    ['depression', 'Depression'],
    ['mental_health', 'Mental health support'],
    ['chronic_health', 'Chronic illness or pain'],
    ['physical_mobility', 'Mobility access', 'wheelchair physical accessibility'],
    ['communication_access', 'Communication access', 'AAC nonspeaking'],
  ]),
  ...group('condition', 'none', 'disability', [
    ['sensory_deaf', 'Deaf or hard of hearing'],
    ['sensory_blind', 'Blind or low vision'],
    ['physical_wheelchair', 'Wheelchair user'],
    ['intellectual', 'Intellectual disability'],
  ]),
  ...group('identity', 'none', 'race racial identity ethnicity ethnic background', [
    ['black', 'Black', 'African Canadian American Afro Caribbean'],
    ['indigenous', 'Indigenous', 'Aboriginal Native'],
    ['first_nations', 'First Nations', 'Indigenous'],
    ['inuit', 'Inuit', 'Indigenous'],
    ['metis', 'Métis', 'Indigenous'],
    ['south_asian', 'South Asian'],
    ['east_asian', 'East Asian'],
    ['southeast_asian', 'Southeast Asian', 'south east'],
    ['middle_eastern', 'Middle Eastern', 'West Asian MENA'],
    ['north_african', 'North African', 'MENA'],
    ['arab', 'Arab'],
    ['latin_american', 'Latin American', 'Latino Latina Latine Latinx Hispanic'],
    ['pacific_islander', 'Pacific Islander', 'Pasifika'],
    ['white', 'White'],
    ['mixed_race', 'Mixed race', 'multiracial biracial multi ethnic'],
    ['racialized', 'Racialized', 'racialised visible minority'],
  ]),
  ...group('identity', 'none', 'gender identity', [
    ['woman', 'Woman', 'women female'],
    ['man', 'Man', 'men male'],
    ['nonbinary', 'Non-binary', 'enby'],
    ['transgender', 'Transgender', 'trans'],
    ['cisgender', 'Cisgender'],
    ['genderfluid', 'Gender-fluid'],
    ['agender', 'Agender'],
    ['two_spirit', 'Two-Spirit', '2S Indigenous'],
  ]),
  ...group('identity', 'none', 'sexual orientation LGBTQ+ 2SLGBTQ+', [
    ['lgbtq', 'LGBTQ+'],
    ['lesbian', 'Lesbian'],
    ['gay', 'Gay'],
    ['bisexual', 'Bisexual'],
    ['queer', 'Queer'],
    ['asexual', 'Asexual'],
  ]),
  ...group('identity', 'none', 'religion religions religious faith beliefs', [
    ['muslim', 'Muslim', 'Islam'],
    ['christian', 'Christian', 'Christianity Catholic Protestant Orthodox'],
    ['hindu', 'Hindu', 'Hinduism'],
    ['sikh', 'Sikh', 'Sikhism Sikhi'],
    ['jewish', 'Jewish', 'Judaism'],
    ['buddhist', 'Buddhist', 'Buddhism'],
    ['jain', 'Jain', 'Jainism'],
    ['bahai', 'Bahá’í'],
    ['spiritual', 'Spiritual', 'spirituality'],
    ['religious_minority', 'Religious minority'],
    ['no_religion', 'No religion', 'secular atheist agnostic'],
  ]),
  ...group('language', 'none', 'languages primary mother tongue', [
    ['english', 'English'],
    ['french', 'French', 'français'],
    ['spanish', 'Spanish', 'español'],
    ['portuguese', 'Portuguese', 'português'],
    ['arabic', 'Arabic', 'العربية'],
    ['mandarin', 'Mandarin Chinese', '普通话 中文'],
    ['cantonese', 'Cantonese', 'Chinese 廣東話 粤语'],
    ['hindi', 'Hindi', 'हिन्दी हिंदी'],
    ['punjabi', 'Punjabi', 'Panjabi ਪੰਜਾਬੀ پنجابی'],
    ['bengali', 'Bengali', 'Bangla বাংলা'],
    ['urdu', 'Urdu', 'اردو'],
    ['tamil', 'Tamil', 'தமிழ்'],
    ['telugu', 'Telugu', 'తెలుగు'],
    ['gujarati', 'Gujarati', 'ગુજરાતી'],
    ['marathi', 'Marathi', 'मराठी'],
    ['persian', 'Persian (Farsi)', 'فارسی'],
    ['turkish', 'Turkish', 'Türkçe'],
    ['tagalog', 'Tagalog', 'Filipino'],
    ['vietnamese', 'Vietnamese', 'Tiếng Việt'],
    ['indonesian', 'Indonesian', 'Bahasa Indonesia'],
    ['japanese', 'Japanese', '日本語'],
    ['korean', 'Korean', '한국어'],
    ['swahili', 'Swahili', 'Kiswahili'],
    ['amharic', 'Amharic', 'አማርኛ'],
    ['somali', 'Somali', 'Soomaali'],
    ['yoruba', 'Yoruba'],
    ['hausa', 'Hausa'],
    ['zulu', 'Zulu', 'isiZulu'],
    ['german', 'German', 'Deutsch'],
    ['italian', 'Italian', 'italiano'],
    ['ukrainian', 'Ukrainian', 'українська'],
    ['russian', 'Russian', 'русский'],
    ['cree', 'Cree', 'Indigenous'],
    ['inuktitut', 'Inuktitut', 'Indigenous ᐃᓄᒃᑎᑐᑦ'],
    ['ojibwe', 'Ojibwe', 'Indigenous Anishinaabemowin'],
    ['asl', 'American Sign Language (ASL)'],
    ['bsl', 'British Sign Language (BSL)'],
    ['lsq', 'Quebec Sign Language (LSQ)', 'langue des signes québécoise'],
  ]),
  ...group('identity', 'none', 'caste community background', [
    ['caste', 'Caste background', 'jati jaati'],
    ['dalit', 'Dalit'],
    ['bahujan', 'Bahujan'],
  ]),
  ...group('identity', 'none', 'migration immigration', [
    ['migration', 'Migration experience'],
    ['immigrant', 'Immigrant'],
    ['newcomer', 'Newcomer'],
    ['first_generation', 'First generation'],
    ['refugee', 'Refugee'],
    ['asylum_seeker', 'Asylum seeker'],
    ['displaced', 'Internally displaced', 'displacement'],
    ['migrant_worker', 'Migrant worker'],
    ['international_student', 'International student'],
  ]),
  ...group('barrier', 'optional', 'economic socioeconomic money financial barriers', [
    ['low_income', 'Low income', 'limited income poverty'],
    ['money_constraints', 'Money constraints', 'tight budget cost affordability fees finances'],
    ['food_insecurity', 'Food insecurity', 'hunger groceries'],
    ['housing_instability', 'Housing instability', 'rent homelessness housing insecurity'],
  ]),
  ...group('barrier', 'optional', 'local access barriers', [
    ['rural', 'Rural area', 'village countryside small town community'],
    ['remote', 'Remote community', 'isolated area northern fly in'],
    ['distance_to_services', 'Long distance to services', 'rural remote travel'],
    ['transportation', 'Limited transportation', 'transport public transit bus'],
    ['internet_access', 'Unreliable internet', 'connectivity broadband data digital divide'],
    ['technology_access', 'Limited technology access', 'device computer phone'],
    ['electricity', 'Unreliable electricity', 'power cuts outages'],
    ['water_access', 'Limited access to clean water', 'sanitation'],
    ['childcare', 'Limited childcare', 'child care daycare'],
    ['caregiving', 'Caregiving responsibilities', 'family carer caregiver'],
    ['language_barrier', 'Language barrier', 'translation interpreter additional language ESL'],
    ['documentation', 'Documentation barriers', 'immigration migration visa permits papers ID'],
    ['credential_recognition', 'Qualifications not recognized', 'foreign credentials education'],
    ['caste_discrimination', 'Caste discrimination', 'casteism caste based exclusion'],
    ['racism', 'Racial discrimination', 'racism'],
    ['gender_discrimination', 'Gender discrimination', 'sexism'],
    ['religious_discrimination', 'Religious discrimination', 'faith religion'],
    ['disability_discrimination', 'Disability discrimination', 'ableism'],
  ]),
]

const byId = new Map(catalogue.map(entry => [entry.id, entry]))

// Accept only own data, not inherited values, getters or a custom iterator.
function ownValue(row: object, key: string | number): unknown {
  return Object.getOwnPropertyDescriptor(row, key)?.value
}

/** Reject the whole receipt rather than silently losing a choice on the next save. */
export function privateChoices(value: unknown): NormChoice[] | null {
  if (!Array.isArray(value) || value.length > 30 || Reflect.ownKeys(value).length !== value.length + 1) return null
  const seen = new Set<string>()
  const choices: NormChoice[] = []
  for (let index = 0; index < value.length; index++) {
    const item = ownValue(value, index)
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null
    const prototype = Object.getPrototypeOf(item)
    if (prototype !== Object.prototype && prototype !== null) return null
    const keys = Reflect.ownKeys(item)
    const hasImpact = keys.includes('impact')
    if (keys.length !== (hasImpact ? 3 : 2)) return null
    const id = ownValue(item, 'id')
    const connection = ownValue(item, 'connection')
    if (typeof id !== 'string' || id.length > 40 || !byId.has(id) || seen.has(id)) return null
    if (connection !== 'lived' && connection !== 'family' && connection !== 'professional' && connection !== 'ally') return null
    seen.add(id)
    if (hasImpact) {
      const impact = ownValue(item, 'impact')
      if (byId.get(id)?.impact !== 'optional' || (impact !== 'little' && impact !== 'some' && impact !== 'a_lot')) return null
      choices.push({ id, connection, impact })
    } else {
      choices.push({ id, connection })
    }
  }
  return choices
}

export function privateLabel(id: string): string {
  return byId.get(id)?.label ?? 'Private choice'
}

/** What somebody has, who they are, a language, or what stands in the way. */
export const privateKind = (id: string): Kind | undefined => byId.get(id)?.kind

/** Empty search browses the catalogue. Never return aliases or mutable catalogue entries. */
export function privateMatches(query: string): { id: string; label: string }[] {
  if (typeof query !== 'string' || query.length > 100) return []
  const parts = words(query)
  if (!parts.length && query.trim()) return []
  return catalogue.filter(({ terms }) => parts.every(part => terms.some(term => term.startsWith(part))))
    .map(({ id, label }) => ({ id, label }))
}