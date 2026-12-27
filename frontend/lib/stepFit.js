// Shared by saved plans, new directory searches and older task hints. Match
// the activity, not the person's profile, a generated explanation or a rating.
const transit = /\b(?:transport(?:ation)?|commut(?:e|ing|es)|transit|paratransit|buses|bus|fares?|subway|carpool|ttc|presto|train station|trip planner)\b/i
const access = /\b(?:academic accommodations?|accommodation request|accessibility (?:office|services)|disability (?:office|services)|exam accommodations?)\b/i
// “Find a support group” asks for a group. A school that offers support isn't one. When the step names another
// kind of help as well (“a coach or a support group”), either will do.
const group = /\b(?:(?:support|peer|social|community|discussion|self help) (?:groups?|circles?)|peer support|meet ?ups?)\b/i
const otherHelp = /\b(?:therap|counsel|psych|doctor|clinic|coach|mentor|tutor|class|course|lesson|workshop|camp|apps?\b|book|lawyer|legal|fund|grant|benefit|job|employ|hous|food)/i
const skip = new Set(('the and for with your you that this from into about their them they have has are was were will can our its how what when who which not but all any find get help support supports services service program programs people goals goal milestone steps step plan plans first start starting work help helps use using task tasks complete create check build make take learn set look choose join new options local free affordable cost money online available information personal needs need resources tools compare').split(' '))

/** One form for a word and its plural: tax and taxes, coach and coaches, library and libraries, job and jobs.
 * @param {string} word */
function stem(word) {
  if (word.length < 4) return word
  let one = word.replace(/(x|ss|sh)es$|(ch)es?$/, '$1$2')
  if (one === word && /[^s]s$/.test(word)) one = word.slice(0, -1)
  return one.length > 3 ? one.replace(/(?:ie|y)$/, 'i') : one
}
const audience = new Set('student college campus university child children family adult adhd autism autistic black neurodivergent disability'.split(' ').map(stem))

/** @param {string} text */
function terms(text) {
  return (text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter(w => !skip.has(w)).map(stem)
}

/** @typedef {{ name?: string, title?: string, description?: string | null, goal?: string | null, forPerson?: string | null, audience?: string | null }} Step */
/** @typedef {{ name?: string, category?: string | null, description?: string | null, tags?: string[] | null, age_ranges?: string[] | null, ageRanges?: string[] | null }} Listing */

/** Activity only: tips and benefit text are not directory listings.
 * @param {Step} step */
export function stepMatcher(step) {
  const name = String(step?.name || step?.title || '')
  const topic = name || String(step?.description || '')
  if (transit.test(topic)) return (/** @type {string} */ text) => transit.test(text)
  if (access.test(topic)) return (/** @type {string} */ text) =>
    !/\b(?:hotel|motel|lodging)\b/i.test(text) && /\b(?:accommodations?|accessibility|disability services|accessible learning)\b/i.test(text)
  if (group.test(topic.replace(/-/g, ' ')) && !otherHelp.test(topic)) return (/** @type {string} */ text) =>
    /\b(?:groups?|peers?|circles?|clubs?|meet ?ups?|networks?)\b/i.test(text)
  const words = terms(name)
  const specific = words.filter(w => !audience.has(w))
  const focus = specific.length ? specific : words.length ? words : terms(String(step?.description || step?.goal || ''))
  return (/** @type {string} */ text) => {
    const evidence = new Set(terms(text))
    return focus.some(w => evidence.has(w))
  }
}

const school = /\S*(?:universit|coll[eè]ge|c[ée]gep|polytech)\S*|\b(?:nait|sait|bcit)\b/gi

/** “Humber Polytechnic — Learning Centre” is for Humber's own students. True for a school's service unless the step names the school.
 * @param {string | null | undefined} name @param {Step} step */
export function ownStudentsOnly(name, step) {
  const [place, service] = String(name || '').toLowerCase().split(' — ')
  const words = place.replace(school, ' ')
  if (!service || words === place) return false
  const asked = [step?.name, step?.title, step?.description, step?.goal].join(' ').toLowerCase()
  // “Humber” is enough for Humber Polytechnic, but “Toronto” isn't for the University of Toronto.
  const own = /^universit/.test(place) ? [] : words.match(/[\p{L}]{3,}/gu) || []
  return !asked.includes(place) && !(own.length && own.every(w => asked.includes(w)))
}

// Keep in sync with core/step_fit.py. Look for participants, not every person
// mentioned: “for parents of children” is a parent group, “led by parents” isn't.
const roles = {
  sibling: 'siblings?|brothers?|sisters?',
  caregiver: 'parents?|guardians?|care ?givers?|care ?takers?|carers?|mothers?|fathers?|moms?|mums?|dads?',
  professional: 'professionals?|educators?|teachers?|clinicians?|therapists?|practitioners?|service providers?|support workers?',
  ally: 'ally|allies',
  child: 'child(?:ren)?|kids?|sons?|daughters?|youths?|pre ?teens?|teens?|teenagers?|adolescents?|minors?|infants?|babies|toddlers?|preschoolers?|boys|girls|(?:\\d|1[0-7]) year olds?',
  adult: 'adults?|seniors?|grown ups?',
}
const endings = Object.entries(roles).map(([role, words]) => ({ role, pattern: new RegExp(`\\b(?:${words})$`) }))
const modifier = 'a|an|the|my|your|our|their|all|new|family|foster|younger|older|young|adult|autistic|neurodivergent|neurotypical|disabled|school aged?|health ?care|health|mental health|\\d{1,2} year old'
const person = `(?:(?:${modifier}) ){0,4}(?:${Object.values(roles).join('|')})`
const conjunction = /, ?(?:(?:and|or) )?| (?:and|or) /
const participants = new RegExp(`\\b${person}(?:(?:${conjunction.source})${person})*\\b`, 'g')
const addressed = /(?:^|[.,:;!?] |\b(?:support|groups?|programs?|services?|workshops?|circles?|clubs?|classes|lessons?|sessions?|meetings?|networks?|training|space|place|is|are|designed|intended|meant|tailored|specifically|especially|exclusively|just|only) )for $|\b(?:only|open (?:only )?to|aimed at|geared towards?|restricted to|limited to|exclusive(?:ly)? to|serves?|serving|supports|participants (?:are|must be)|audience:) $/
const namedGroup = /^ (?:only|(?:peer |social |support |mentoring |autism ){0,2}(?:groups?|programs?|networks?|circles?|clubs?|camps?|workshops?|sessions?|meet ?ups?|classes|training|services?))\b/

/** @param {unknown} value */
function wording(value) {
  return String(value || '').toLowerCase().replace(/(\d)\s*[-‐‑–—−]\s*(?=\d)/g, '$1 to ')
    .replace(/[-‐‑–—−_]/g, ' ').replace(/\bi[’']m\b/g, 'i am').replace(/[’']s\b|[’']/g, '')
    .replace(/[&/]/g, ' and ').replace(/\s+/g, ' ').trim()
    .replace(/\badults? (?:caring|who care) for\b/g, 'caregivers of')
}

/** @param {string} text @param {boolean} [request] @param {boolean} [heading] */
function recipients(text, request = false, heading = false) {
  const found = new Set()
  for (const match of text.matchAll(participants)) {
    const before = text.slice(0, match.index)
    const after = text.slice(match.index + match[0].length)
    if (/\b(?:(?:not|no|never) (?:just |only |exclusively )?(?:a |for )?|(?:care|caring) for )$/.test(before)) continue
    if (/\bprofessional$/.test(match[0]) && /^ (?:support|services?|help|advice)\b/.test(after)) continue
    const direct = addressed.test(before) || /\bmeet ?ups? for $/.test(before) || namedGroup.test(after) || after === ' support'
    const title = heading && (/\bfor $/.test(before) || (!before && after.startsWith(' of ')))
    const asking = request && ((!before && !after) || /\b(?:for|as|i am|help|support) $/.test(before))
    if (!direct && !title && !asking) continue
    for (const member of match[0].split(conjunction)) {
      const kind = endings.find(({ pattern }) => pattern.test(member))
      if (kind) found.add(kind.role)
    }
  }
  return found
}

const childBands = new Set(['babies_0_4', 'children_5_8', 'preteens_9_12', 'teens_13_17'])
const adultBands = new Set(['young_adults_18_30', 'adults_30_45', 'adults_45_65', 'seniors_65_plus'])
const childAges = /\b(?:(?:ages?|aged|age range|ages of)[: ]+\d{1,2} (?:to|through|and) (?:\d|1[0-8])|\d{1,2} to (?:\d|1[0-8]) (?:years?|yrs?)|under (?:the age of )?1[0-8]s?|(?:\d|1[0-8]) (?:and|or) (?:under|younger))\b/
const allAges = /\b(?:all ages|all age groups|any age|everyone welcome|open to everyone|adults and (?:their )?families)\b/

/** @param {Listing} row */
function listingAudience(row) {
  const fields = [row.name, row.category, row.description].map(wording)
  const text = fields.join('. ')
  const targets = new Set(fields.flatMap((field, i) => [...recipients(field, false, i < 2)]))
  const bands = row.age_ranges ?? row.ageRanges
  let child = Array.isArray(bands) && bands.some(b => childBands.has(b))
  let adult = Array.isArray(bands) && bands.some(b => adultBands.has(b))
  const inclusive = allAges.test(text)
  if (!child && !adult) {
    child = targets.has('child') || (!inclusive && childAges.test(text))
    adult = targets.has('adult') || (!inclusive && /\b18(?:\+| (?:and|or) (?:older|over)\b)/.test(text))
  }
  // All ages can still mean *siblings* of all ages. A tag alone, however,
  // doesn't narrow an explicitly inclusive listing.
  if (!targets.size && !inclusive && Array.isArray(row.tags)) {
    if (row.tags.includes('siblings')) targets.add('sibling')
    if (row.tags.includes('parent_support')) targets.add('caregiver')
  }
  const restricted = targets.has('adult') ? [] : [...targets].filter(t => t !== 'child')
  return { restricted, age: child === adult ? '' : child ? 'child' : 'adult' }
}

/** @param {Listing} row */
export const ageLimit = row => listingAudience(row).age

/** A veto, never a reason to recommend an otherwise unrelated listing. An
 * unknown local-services audience does not override an explicit participant.
 * @param {Step} step @param {'adult' | 'child' | null} [forWhom] */
export function audienceMatcher(step, forWhom) {
  let wanted = new Set()
  let adultOnly = false
  for (const value of [step.name || step.title, step.description, step.goal, step.forPerson, step.audience, forWhom]) {
    if (!value) continue
    const text = wording(value)
    wanted = recipients(text, true, true)
    adultOnly = /\badults?\b/.test(text) && !wanted.has('child')
    if (!wanted.size && childAges.test(text)) wanted.add('child')
    if (wanted.size || /\bfor (?:me|myself|yourself)\b/.test(text)) break
  }
  return (/** @type {Listing} */ row) => {
    const { restricted, age } = listingAudience(row)
    if (age === 'child' && adultOnly) return false
    if (restricted.length) return restricted.some(role => wanted.has(role))
    if (!age || (forWhom === null && !wanted.size)) return true
    return age === 'child' ? wanted.has('child') : !wanted.has('child') || wanted.has('adult')
  }
}

/** A legacy plan can repeat the very same profile-wide hints on every task.
 * @param {unknown} hints @param {string} name @param {string} [task] */
export function taskHints(hints, name, task = '') {
  const matches = stepMatcher({ name: name || task })
  const own = stepMatcher({ name: task })
  const lines = Array.isArray(hints) ? hints.filter(t => typeof t === 'string' && (matches(t) || (!transit.test(name) && own(t)))) : []
  if (!lines.length && transit.test(name || task)) return [
    'Check one route and its fare for the time you need to arrive.',
    'If the trip costs too much, ask whether the appointment can be online.',
  ]
  return lines
}

/** @param {string} name */
export const isTransitStep = name => transit.test(name)