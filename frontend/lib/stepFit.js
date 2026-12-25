// Shared by saved plans, new directory searches and older task hints. Match
// the activity, not the person's profile, a generated explanation or a rating.
const transit = /\b(?:transport(?:ation)?|commut(?:e|ing|es)|transit|paratransit|buses|bus|fares?|subway|carpool|ttc|presto|train station|trip planner)\b/i
const access = /\b(?:academic accommodations?|accommodation request|accessibility (?:office|services)|disability (?:office|services)|exam accommodations?)\b/i
const skip = new Set(('the and for with your you that this from into about their them they have has are was were will can our its how what when who which not but all any find get help support supports services service program programs people goals goal milestone steps step plan plans first start starting work help helps use using task tasks complete create check build make take learn set look choose join new options local free affordable cost money online available information personal needs need resources tools compare').split(' '))
const audience = /^(?:student|college|campus|university|child|children|family|adult|adhd|autism|autistic|black|neurodivergent|disability)$/

/** @param {string} text */
function terms(text) {
  return (text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter(w => !skip.has(w))
    .map(w => w.length > 4 && /[^s]s$/.test(w) ? w.slice(0, -1) : w)
}

/** Build once per step, not once per listing in a directory scan.
 * @param {{ name?: string, title?: string, description?: string | null, goal?: string | null }} step */
export function stepMatcher(step) {
  const name = String(step?.name || step?.title || '')
  const topic = name || String(step?.description || '')
  if (transit.test(topic)) return (/** @type {string} */ text) => transit.test(text)
  if (access.test(topic)) return (/** @type {string} */ text) =>
    !/\b(?:hotel|motel|lodging)\b/i.test(text) && /\b(?:accommodations?|accessibility|disability services|accessible learning)\b/i.test(text)
  const words = terms(name)
  const specific = words.filter(w => !audience.test(w))
  const focus = specific.length ? specific : words.length ? words : terms(String(step?.description || step?.goal || ''))
  return (/** @type {string} */ text) => {
    const evidence = new Set(terms(text))
    return focus.some(w => evidence.has(w))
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