/**
 * The app's own words in the language somebody chose, found by the English on the page. lib/phrases/<language>.json
 * holds them: made by scripts/phrases, and loaded only when the language is chosen (docs/languages.md). “{0}” in a
 * phrase stands for a value, and “{=0}” in its translation for one that stays as it is, a name for example, also when
 * we have that word. The same file in both apps.
 */

/** @type {Record<string, string>} */
const LOCALE = { es: 'es', fr: 'fr-CA', zh: 'zh-CN', de: 'de', it: 'it', pt: 'pt-BR' }

/** A mark on its own, after words in this language. @type {Record<string, Record<string, string>>} */
const MARKS = { zh: { '.': '。', ',': '，', ':': '：', ';': '；', '!': '！', '?': '？' } }

/** One way to write a phrase, whatever its spaces and apostrophes. @param {string} text */
export const plain = (text) => text.trim().replace(/\s+/g, ' ').replace(/[’‘]/g, "'").replace(/…/g, '...')
/** @param {string} text @returns {string[]} */
const wordsIn = (text) => text.match(/\p{L}{2,}/gu) || []
const SMALL = /^(an|the|of|to|in|on|at|by|for|and|or|but|if|so|is|are|was|were|be|as|with|from|its?|no|not|this|that|these|those|your?|yours|my|me|we|us|our|he|him|his|she|her|they|them|their|has|have|had|do|did|does|will|can|up|out|all)$/i
/** “{0} of {1}” says too little to know that a text is ours. @param {string} text */
export const onlySmallWords = (text) => wordsIn(text).every((word) => SMALL.test(word))

/** “friend” in the middle of a sentence is “amigo”, though the phrase we have is “Friend”: “Amigo”. German and Chinese keep theirs.
 * @param {string} lang @param {string} shown @param {string} english @param {string} said */
export function sameCase(lang, shown, english, said) {
  if (/^\p{Lu}/u.test(shown) && /^\p{Ll}/u.test(english)) return said.charAt(0).toUpperCase() + said.slice(1)
  if (/^\p{Ll}/u.test(shown) && /^\p{Lu}/u.test(english) && lang !== 'de' && /^\p{Lu}(?!\p{Lu})/u.test(said)) return said.charAt(0).toLowerCase() + said.slice(1)
  return said
}

/** French keeps “?”, “:” and “»” beside the word before them: a line can't break at the space between.
 * @param {string} lang @param {string} said */
export const unbroken = (lang, said) => (lang === 'fr' ? said.replace(/« /g, '«\u00a0').replace(/ (?=[»?!:;%])/g, '\u00a0') : said)

// ------------------------------------------------------------------ dates and times
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const LONG_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const LONG_DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

/** “Mon, Dec 28, 2026”, “December 2026” or “2:30 p.m.” as the language writes it. Undefined when it is anything else.
 * @param {string} lang @param {string} text @returns {string | undefined} */
function dateIn(lang, text) {
  if (text.length > 60) return undefined
  const range = /^(.+?)(?:\s?[–—]\s?| to )(.+)$/.exec(text)
  if (range) {
    const [from, to] = [dateIn(lang, range[1]), dateIn(lang, range[2])]
    return from && to ? `${from} – ${to}` : undefined
  }
  /** @type {{ weekday?: number, month?: number, day?: number, year?: number, hour?: number, minute?: number }} */
  const seen = {}
  /** @type {Intl.DateTimeFormatOptions} */
  const style = {}
  let half = ''
  for (const token of text.toLowerCase().replace(/([ap])\.?m\.?(?=[\s,]|$)/g, '$1m').split(/[\s,\u202f]+/).filter(Boolean)) {
    const word = token.replace(/\.$/, '')
    const short = word === 'sept' ? 'sep' : word === 'tues' ? 'tue' : word === 'thurs' ? 'thu' : word
    const [longDay, day, longMonth, month] = [LONG_DAYS.indexOf(word), DAYS.indexOf(short), LONG_MONTHS.indexOf(word), MONTHS.indexOf(short)]
    const time = /^(\d{1,2}):(\d{2})$/.exec(word)
    if (seen.weekday === undefined && (longDay >= 0 || day >= 0)) { seen.weekday = longDay >= 0 ? longDay : day; style.weekday = longDay >= 0 ? 'long' : 'short' }
    else if (seen.month === undefined && (longMonth >= 0 || month >= 0)) { seen.month = longMonth >= 0 ? longMonth : month; style.month = longMonth >= 0 ? 'long' : 'short' }
    else if (time && seen.hour === undefined && +time[1] < 24 && +time[2] < 60) { seen.hour = +time[1]; seen.minute = +time[2]; style.hour = 'numeric'; style.minute = '2-digit' }
    else if (/^[ap]m$/.test(word) && !half) half = word
    else if (/^\d{4}$/.test(word) && seen.year === undefined) { seen.year = +word; style.year = 'numeric' }
    else if (/^\d{1,2}$/.test(word) && +word >= 1 && +word <= 31 && seen.day === undefined) { seen.day = +word; style.day = 'numeric' }
    else if (word !== 'at' || seen.hour !== undefined) return undefined
  }
  if (half && seen.hour === undefined && seen.day !== undefined && seen.month === undefined) { seen.hour = seen.day; seen.minute = 0; seen.day = undefined; delete style.day; style.hour = 'numeric'; style.minute = '2-digit' } // “2 pm”
  if (half && seen.hour !== undefined) seen.hour = (seen.hour % 12) + (half === 'pm' ? 12 : 0)
  // A number alone, or “14:30”, reads the same everywhere.
  if (seen.weekday === undefined && seen.month === undefined && !half) return undefined
  if (half && seen.hour === undefined) return undefined
  if (seen.day !== undefined && seen.month === undefined && seen.weekday === undefined) return undefined
  // The weekday has to be the one written, so without a year look for a year that has it.
  /** @param {number} year */
  const at = (year) => new Date(year, seen.month ?? 0, seen.day ?? 1, seen.hour ?? 0, seen.minute ?? 0)
  let when = at(seen.year ?? 2024)
  if (seen.weekday !== undefined && seen.year === undefined) {
    if (seen.day !== undefined && seen.month !== undefined) for (let y = 2024; y < 2052 && when.getDay() !== seen.weekday; y++) when = at(y)
    else for (let d = 1; d <= 366 && (when.getDay() !== seen.weekday || (seen.day !== undefined && when.getDate() !== seen.day)); d++) when = new Date(2024, 0, d, seen.hour ?? 0, seen.minute ?? 0)
  }
  try { return new Intl.DateTimeFormat(LOCALE[lang] || lang, style).format(when) } catch { return undefined }
}

// ------------------------------------------------------------------ phrases with values in them
/** @typedef {{ test: RegExp, longest: RegExp, texts: string[], parts?: RegExp[], anchor: string, quoted: boolean[], names: boolean[], said: string[], order: number[], small: boolean, weak: boolean, beside: boolean, sentences: boolean, size: number }} Pattern */

/** Values written side by side (“{0}{1}”) are one value here: nothing says where the first ends.
 * @param {string} english @param {string} said @returns {[string, string] | null} */
function oneValue(english, said) {
  for (const run of english.match(/(?:\{\d+\}){2,}/g) || []) {
    const there = new RegExp(run.replace(/\{(\d+)\}/g, '\\{=?$1\\}')).exec(said)
    if (!there) return null
    const first = run.slice(0, run.indexOf('}') + 1)
    english = english.replace(run, first); said = said.replace(there[0], there[0].includes('=') ? first.replace('{', '{=') : first)
  }
  return [english, said]
}
/** @param {string} text */
const literal = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\.\\\.\\\.|…/g, '(?:…|\\.\\.\\.)').replace(/['’‘]/g, "['’‘]").replace(/ /g, '\\s+')
/** @param {string} key @param {string} value @returns {Pattern | null} */
function compile(key, value) {
  const pair = oneValue(key, value)
  if (!pair) return null
  const parts = pair[0].split(/\{(\d+)\}/)
  const order = parts.filter((_, i) => i % 2).map(Number)
  if (new Set(order).size !== order.length) return null
  const texts = parts.filter((_, i) => i % 2 === 0)
  const said = pair[1].replace(/\{=/g, '{').split(/\{(\d+)\}/)
  const names = new Set([...pair[1].matchAll(/\{=(\d+)\}/g)].map(([, n]) => Number(n)))
  const all = texts.join(' '), words = wordsIn(all), own = words.filter((word) => !SMALL.test(word)).length
  /** @param {string} value */
  const test = (value) => new RegExp(`^${parts.map((part, i) => (i % 2 ? value : literal(part))).join('')}$`)
  return {
    test: test('([\\s\\S]*?)'), longest: test('([\\s\\S]*)'),
    // The longest run of plain letters has to be there before the slower test is worth making.
    anchor: texts.flatMap((t) => t.split(/[^\p{L}\p{N} ]+/u)).sort((a, b) => b.length - a.length)[0].trim(),
    quoted: order.map((_, i) => /["“‘«]$/.test(texts[i])),
    names: order.map((n) => names.has(n)),
    said, order, texts,
    small: !own,
    // “Go to {0}” can begin anybody's sentence. “{0} of {1} steps done” and “You joined {0}.” can't.
    weak: !own || words.length < 2 || own < 2 && !/[.!?:;“”«»%·()/]/.test(all),
    beside: key.includes(' · '),
    sentences: /[.!?] /.test(all),
    size: texts.join('').length,
  }
}

/** Where the pieces of a text meet, counted without the spaces before it. Spaces beside a meeting point count with it.
 * @param {string[]} pieces */
function meetings(pieces) {
  const text = pieces.join(''), before = text.length - text.trimStart().length
  const at = new Set([0, text.trim().length])
  let end = 0
  for (const piece of pieces) {
    end += piece.length
    let [from, to] = [end, end]
    while (/\s/.test(text.charAt(from - 1))) from--
    while (/\s/.test(text.charAt(to))) to++
    for (let i = from; i <= to; i++) at.add(i - before)
  }
  return [...at].filter((i) => i >= 0).sort((a, b) => a - b)
}
/** The values of a pattern in a text of several pieces, when each value is whole pieces: then the words between are the app's.
 * @param {Pattern} p @param {string} text @param {number[]} cuts @returns {string[] | null} */
function fit(p, text, cuts) {
  const parts = (p.parts ??= p.texts.map((t) => new RegExp(literal(t), 'y')))
  /** @type {string[]} */
  const values = []
  /** @param {number} i @param {number} at @returns {boolean} */
  const from = (i, at) => {
    parts[i].lastIndex = at
    if (!parts[i].test(text)) return false
    const start = parts[i].lastIndex
    if (i === parts.length - 1) return start === text.length
    return cuts.includes(start) && cuts.some((end) => end >= start && ((values[i] = text.slice(start, end)), from(i + 1, end)))
  }
  return from(0, 0) ? values : null
}

/** Texts that aren't in the files but have a translation: the steps of the person's own plan (frontend/lib/planWords.ts).
 * @typedef {(english: string) => string | undefined} Own */
/** @typedef {(english: string | string[], attribute?: boolean, own?: Own) => string | undefined} Find */

/**
 * Looks up what the page shows: a text, or the pieces of one that stand side by side (“3”, “ of ”, “7”, “ done”). Only
 * whole phrases match, so what people write stays as they wrote it. A short phrase and a value (“Open {0}”, “Go to {0}”)
 * could be somebody's own note: in one text it matches only when the value is a number, in quotation marks or one of
 * our own words; between pieces, or where the words are surely ours (`attribute`: a button's spoken label, a question
 * the browser asks), it always does.
 * @param {string} lang @param {Record<string, string>} all @returns {Find}
 */
export function phraseBook(lang, all) {
  /** @type {Map<string, string>} */
  const exact = new Map()
  /** @type {Map<string, [string, string]>} */
  const loose = new Map()
  /** @type {Pattern[]} */
  const patterns = []
  for (const [english, said] of Object.entries(all)) {
    const key = plain(english)
    if (/\{\d+\}/.test(key)) { const made = compile(key, said); if (made) patterns.push(made); continue }
    exact.set(key, said)
    if (!loose.has(key.toLowerCase())) loose.set(key.toLowerCase(), [key, said])
  }
  patterns.sort((a, b) => b.size - a.size)

  /** @type {Own | undefined} The ones of whoever is asking now. */
  let own
  /** How many values in the phrase found last we have no word for. */
  let unknown = 0
  /** @param {string} text */
  const known = (text) => {
    // “Toronto, ON” is in Ontario, not switched on.
    const key = plain(text), near = /^[A-Z]{2}$/.test(key) ? undefined : loose.get(key.toLowerCase())
    return own?.(text) ?? exact.get(key) ?? (near ? sameCase(lang, key, ...near) : dateIn(lang, key))
  }
  /** One phrase, with or without values; or only the ones that hold “ · ”, or several sentences, themselves.
   * @param {string} text @param {boolean} attribute @param {number} depth @param {'' | 'beside' | 'sentences'} [only] @param {number[]} [cuts] @returns {string | undefined} */
  function one(text, attribute, depth, only = '', cuts) {
    const found = known(text)
    unknown = 0
    if (found !== undefined || depth > 2) return found
    const key = plain(text)
    for (const p of patterns) {
      if (only && !p[only] || !key.includes(plain(p.anchor))) continue
      const match = cuts ? fit(p, text.trim(), cuts) : p.test.exec(text.trim())?.slice(1)
      const made = match && filled(p, match, !cuts && (!attribute || p.small), depth)
      if (!made) continue
      // “Call Dr. Lee. Education. Next step”: a name can hold a full stop itself.
      const again = only === 'sentences' && made.unknown && p.names.includes(true) ? p.longest.exec(text.trim())?.slice(1) : undefined
      const other = again && filled(p, again, !attribute || p.small, depth)
      const best = other && other.unknown < made.unknown ? other : made
      unknown = best.unknown
      return best.said
    }
    return undefined
  }
  /** A phrase with its values in it, and how many of those we have no word for. Undefined when it says too little to be surely ours.
   * @param {Pattern} p @param {string[]} match @param {boolean} doubt @param {number} depth @returns {{ said: string, unknown: number } | undefined} */
  function filled(p, match, doubt, depth) {
    /** @type {Record<number, string>} */
    const values = {}
    let missing = 0
    for (let i = 0; i < p.order.length; i++) {
      const value = match[i], letters = /\p{L}/u.test(value)
      const inner = own?.(value) ?? (p.quoted[i] || p.names[i] || !letters ? undefined : look(value, false, depth + 1))
      if (inner === undefined && letters) {
        if (p.weak && doubt && !p.quoted[i]) return undefined
        if (!p.names[i]) missing++
      }
      values[p.order[i]] = inner === undefined ? value : value.replace(value.trim(), () => inner)
    }
    return { said: p.said.map((part, i) => (i % 2 ? values[Number(part)] ?? '' : part)).join(''), unknown: missing }
  }

  /** Sentences one after another, each of them ours. The shortest that fits first: “… for St. John’s, NL.” is one.
   * @param {string[]} parts @param {boolean} attribute @param {number} depth @returns {{ said: string[], unknown: number } | undefined} */
  function each(parts, attribute, depth) {
    if (!parts.length) return { said: [], unknown: 0 }
    for (let n = 1; n <= parts.length; n++) {
      const first = one(parts.slice(0, n).join(' '), attribute, depth), missing = unknown
      const rest = first === undefined ? undefined : each(parts.slice(n), attribute, depth)
      if (first !== undefined && rest) return { said: [first, ...rest.said], unknown: missing + rest.unknown }
    }
    return undefined
  }

  /** A phrase, several of them, a list (“Autism, Dyslexia”), or a name and what it is. Every part has to be ours, so what somebody wrote is
   * never changed in part.
   * @param {string} text @param {boolean} attribute @param {number} depth @returns {string | undefined} */
  function look(text, attribute, depth) {
    const found = known(text)
    if (found !== undefined) return found
    // “Toronto · Under 1 km away”: the app puts these side by side, so each is looked up alone and a name stays.
    const side = text.split(' · ')
    if (side.length > 1 && side.length < 9) {
      const whole = one(text, attribute, depth, 'beside')
      const theirs = whole === undefined ? side.map((part) => look(part, attribute, depth + 1)) : []
      if (whole !== undefined || theirs.some((part) => part !== undefined)) return whole ?? side.map((part, i) => theirs[i] ?? part).join(' · ')
    }
    // “2. Call the clinic”, in a list to choose from: the number stays.
    const [, number, line] = /^(\d{1,3}\. )(\S.*)$/.exec(text) || []
    const said = line && look(line, attribute, depth)
    if (said) return number + said
    const parts = (text.match(/(?:[^.!?]|[.!?](?!\s|$))+[.!?]*/g) || []).map((part) => part.trim()).filter(Boolean)
    // “Step 2: Ask for more time. Education. Next step” is one phrase of ours, not three: whichever leaves the least in English.
    const together = parts.length > 1 ? one(text, attribute, depth, 'sentences') : undefined, missing = unknown
    const apart = parts.length && parts.length < 9 && (together === undefined || missing) ? each(parts, attribute, depth) : undefined
    if (together !== undefined && !(apart && apart.unknown < missing)) return together
    if (apart) return apart.said.join(lang === 'zh' ? '' : ' ')
    const items = text.split(', '), list = items.map(known)
    // “Call the clinic, Sunday 27 December, 12:01”: a time or a number stays.
    if (list.length > 1 && list.some((part) => part !== undefined) && list.every((part, i) => part !== undefined || !/\p{L}/u.test(items[i])))
      return list.map((part, i) => part ?? items[i]).join(lang === 'zh' ? '、' : ', ')
    // “Education: opens later”
    const [name, state, more] = text.split(': ').map(known)
    return name !== undefined && state !== undefined && more === undefined ? `${name}${{ zh: '：', fr: ' : ' }[lang] ?? ': '}${state}` : undefined
  }

  /** What was found before, for each `own`. @type {WeakMap<Own | object, Map<string, string | undefined>>} */
  const before = new WeakMap()
  return (english, attribute = false, theirs) => {
    const pieces = Array.isArray(english) ? english : [english]
    if (pieces.some((piece) => typeof piece !== 'string')) return undefined
    const text = pieces.join('')
    if (attribute && MARKS[lang]?.[text]) return MARKS[lang][text]
    if (text.length > 1500 || !/\p{L}/u.test(text)) return undefined
    const id = `${attribute ? 'a' : 't'}${pieces.join('\0')}`
    const seen = before.get(theirs ?? before) ?? new Map()
    if (seen.has(id)) return seen.get(id)
    if (seen.size > 4000) seen.clear()
    before.set(theirs ?? before, seen)
    own = theirs
    const found = (pieces.length > 1 ? one(text, attribute, 0, '', meetings(pieces)) : undefined) ?? look(text, attribute, 0)
    const said = found === undefined ? undefined : unbroken(lang, found)
    seen.set(id, said)
    return said
  }
}
