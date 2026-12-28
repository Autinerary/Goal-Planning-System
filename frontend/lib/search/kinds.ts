// The kinds of place, with the words people use for them (triggers) and the
// words listings use (terms; in Quebec some are only in French). Categories in ResourceHub, and the Ontario
// import's (scripts/import-ontario-services.mjs). Kept identical in both apps.
export interface Intent {
  id: string
  label: string
  /** Any of these in a listing's name, description or category. */
  terms: string[]
  /** But none of these in its name or category: a legal clinic has no doctor. */
  not?: string[]
  /** The words it was read from. */
  said?: string
}

export const KINDS: (Intent & { triggers: string[] })[] = [
  { id: 'swimming', label: 'Swimming', triggers: ['swim', 'swimming', 'swims', 'pool', 'pools', 'aquatic', 'aquatics', 'swim lessons'], terms: ['swim', 'pool', 'aquatic', 'piscine'] },
  { id: 'riding', label: 'Horseback riding and animal programs', triggers: ['horse', 'horses', 'horseback', 'riding', 'equestrian', 'equine', 'hippotherapy', 'animal therapy', 'pet therapy', 'animal assisted', 'farm animals'], terms: ['horse', 'equestrian', 'riding', 'equine', 'animal therapy', 'animal-assisted'] },
  { id: 'diagnosis', label: 'Diagnosis and assessment', triggers: ['diagnosis', 'diagnose', 'diagnosed', 'diagnostic', 'assessment', 'assessments', 'assess', 'evaluation', 'evaluate', 'testing for', 'screening'], terms: ['diagnos', 'assessment', 'psycholog', 'developmental'] },
  { id: 'therapy', label: 'Therapists and counselling', triggers: ['therapist', 'therapists', 'therapy', 'counsellor', 'counselor', 'counselling', 'counseling', 'psychotherapist', 'psychotherapy', 'psychologist', 'aba', 'occupational therapy', 'speech therapy', 'speech therapist', 'occupational therapist', 'ot', 'slp'], terms: ['therap', 'counsel', 'psycholog'] },
  { id: 'doctor', label: 'Doctors and clinics', triggers: ['doctor', 'doctors', 'physician', 'gp', 'family doctor', 'clinic', 'clinics', 'clinique', 'cliniques', 'paediatrician', 'pediatrician', 'psychiatrist', 'nurse practitioner', 'walk-in', 'walk in', 'medical'], terms: ['doctor', 'clinic', 'clinique', 'medical', 'physician', 'health centre', 'health center', 'hospital'], not: ['legal', 'juridique', 'veterinar', 'animal'] },
  { id: 'dentist', label: 'Dentists', triggers: ['dentist', 'dentists', 'dental', 'dental clinic', 'dental care', 'dentistry', 'orthodontist', 'orthodontists', 'toothache'], terms: ['dentist', 'dental', 'orthodon', 'dentaire'] },
  { id: 'jobs', label: 'Jobs and job training', triggers: ['job', 'jobs', 'work', 'employment', 'employer', 'employers', 'career', 'careers', 'hiring', 'hire', 'job training', 'internship', 'apprenticeship', 'resume', 'résumé', 'job coach', 'job coaching', 'career counselling', 'career counseling', 'career counsellor', 'career counselor', 'employment counselling', 'employment counseling', 'employment counsellor'], terms: ['employ', 'job', 'career', 'workforce'] },
  { id: 'study', label: 'Study spots', triggers: ['study', 'studying', 'study spot', 'study spots', 'quiet place to work', 'place to study', 'work from'], terms: ['library', 'biblioth', 'caf', 'coffee'] },
  { id: 'library', label: 'Libraries', triggers: ['library', 'libraries'], terms: ['library', 'biblioth'] },
  { id: 'cafe', label: 'Cafés', triggers: ['cafe', 'café', 'cafes', 'cafés', 'coffee', 'coffee shop', 'coffee shops', 'tea'], terms: ['caf', 'coffee'] },
  { id: 'restaurant', label: 'Restaurants', triggers: ['restaurant', 'restaurants', 'eat', 'eating out', 'dinner', 'lunch', 'brunch', 'breakfast', 'diner'], terms: ['restaurant', 'diner', 'bistro', 'grill', 'eatery'] },
  { id: 'hotel', label: 'Hotels', triggers: ['hotel', 'hotels', 'motel', 'motels', 'stay', 'stay overnight', 'accommodation', 'lodging', 'inn'], terms: ['hotel', 'motel', 'inn', 'lodge'] },
  { id: 'bank', label: 'Banks', triggers: ['bank', 'banks', 'banking', 'atm', 'credit union'], terms: ['bank', 'credit union'] },
  { id: 'zoo', label: 'Zoos and aquariums', triggers: ['zoo', 'zoos', 'aquarium', 'aquariums', 'petting zoo', 'wildlife'], terms: ['zoo', 'aquarium', 'wildlife', 'safari'] },
  { id: 'amusement', label: 'Amusement parks', triggers: ['amusement park', 'amusement parks', 'theme park', 'theme parks', 'water park', 'waterpark', 'rides', 'fun park', 'fair'], terms: ['amusement', 'theme park', 'water park', 'waterpark', 'fun park'] },
  { id: 'museum', label: 'Museums', triggers: ['museum', 'museums', 'gallery', 'galleries', 'science centre', 'science center'], terms: ['museum', 'gallery', 'science centre', 'science center'] },
  { id: 'park', label: 'Parks and playgrounds', triggers: ['park', 'parks', 'playground', 'playgrounds', 'trail', 'trails', 'outdoors'], terms: ['park', 'playground', 'trail'] },
  { id: 'school', label: 'Schools', triggers: ['school', 'schools', 'tutor', 'tutoring', 'tutors'], terms: ['school', 'tutor', 'academy'] },
  { id: 'campus', label: 'Colleges and universities', triggers: ['college', 'colleges', 'university', 'universities', 'campus', 'campuses'], terms: ['college', 'universit', 'campus'] },
  { id: 'support', label: 'Support groups', triggers: ['support group', 'support groups', 'peer support', 'parent group', 'parents group', 'meetup', 'social group', 'social skills'], terms: ['support', 'peer', 'social skills'] },
  { id: 'recreation', label: 'Recreation and sports', triggers: ['recreation', 'sports', 'sport', 'gym', 'gyms', 'community centre', 'community center', 'activities', 'camp', 'camps', 'martial arts', 'dance', 'climbing'], terms: ['recreation', 'sport', 'community cent', 'arena', 'gym', 'camp'] },
  { id: 'child_care', label: 'Child care', triggers: ['daycare', 'day care', 'child care', 'childcare', 'preschool', 'nursery'], terms: ['child care', 'childcare', 'daycare', 'day care', 'preschool', 'nursery', 'garderie'] },
  { id: 'housing', label: 'Housing and shelter', triggers: ['housing', 'shelter', 'group home', 'supported housing', 'respite'], terms: ['housing', 'shelter', 'residential', 'respite'] },
  { id: 'food', label: 'Food support', triggers: ['food bank', 'food banks', 'meal', 'meals', 'groceries', 'food support'], terms: ['food bank', 'food support', 'meal program', 'meals on wheels', 'community meal', 'free meal'] },
]

// In a chat or a step's name these are rarely the kind of place someone is asking for: “after work”, “stay calm”, “my school”.
const passing = new Set(('work stay eat tea study studying meal meals lunch dinner breakfast brunch rides fair medical inn screening assess evaluate evaluation activities ' +
  'sport sports dance camp camps outdoors trail trails career careers hire hiring resume résumé school schools college colleges university universities campus campuses ' +
  'groceries').split(' '))
/** The kinds of place a message or a step asks for, beside the needs already read from it. */
export const kindsAsked = (text: string, needs: readonly string[]) => phrasesIn(text.toLowerCase().replace(/[^\p{L}\p{N}']+/gu, ' '), KINDS).found
  .filter((k) => !passing.has(k.said) && !['support', 'campus', 'hotel'].includes(k.id) && !needs.includes(k.id))

/** Which of a list's phrases are in a text (lower case, words split by single
 * spaces), each with the words it was read from, and the text without them. */
export function phrasesIn<T extends { triggers: string[] }>(text: string, list: readonly T[]): { found: (T & { said: string })[]; rest: string } {
  let rest = ` ${text.trim()} `
  const out = new Map<T, T & { said: string }>()
  // Longer phrases first, across the whole list: a food bank is not a bank,
  // and animal therapy is not a therapist.
  const phrases = list.flatMap((item) => item.triggers.map((said) => ({ item, said }))).sort((a, b) => b.said.length - a.said.length)
  for (const { item, said } of phrases) {
    if (out.has(item) || !rest.includes(` ${said.toLowerCase()} `)) continue
    out.set(item, { ...item, said })
    // “Career counselling” before “career”, or “counselling” is left over.
    for (const t of [said, ...item.triggers]) rest = rest.replaceAll(` ${t.toLowerCase()} `, ' ')
  }
  return { found: list.flatMap((item) => out.get(item) ?? []), rest }
}
