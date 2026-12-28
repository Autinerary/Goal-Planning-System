// A search typed in Spanish, French, Chinese, German, Italian or Portuguese, as the English words the search reads.
// Listings are written in English, so “terapeuta gratis en Toronto” found nothing. The words are in otherWords.json, and
// it all happens on our server: nothing is sent to a translator or to AI, so it works for everybody. Kept identical in both apps.
import { countryCode, countryCodes, famous } from './worldPlace.js'

const LANGS = ['es', 'fr', 'zh', 'de', 'it', 'pt']
const HAN = /\p{Script=Han}/u
const accented = (/** @type {string} */ text) => /\p{M}/u.test(text.normalize('NFD'))

/** Small letters without accents or punctuation: how two spellings of a word are compared.
 * @param {string} text */
export const plainKey = (text) => text.normalize('NFKC').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss').replace(/œ/g, 'oe').replace(/æ/g, 'ae')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** @typedef {{ kind: 'words' | 'places' | 'little', en: string, weak: boolean }} Meaning */
/** `lang` only when it was another language. `sure`: it asks for something. Otherwise it could be a service's own name too
 * (“La Casa”). `said`: the English words, each in the person's own.
 * @typedef {{ text: string, lang?: string, sure: boolean, said: Record<string, string> }} Reading */

/** Who something is for. English says “for” before them. */
const PEOPLE = new Set(['women', 'men', 'girls', 'boys', 'children', 'kids', 'teenagers', 'youth', 'young adults', 'adults', 'seniors', 'parents', 'mothers', 'fathers', 'families', 'couples', 'siblings', 'caregivers', 'students', 'newcomers', 'immigrants', 'refugees'])
/** Left out of the English: what asks for something, whose it is, and joining words (scripts/search-words/little.mjs). */
const LEFT_OUT = new Set(['looking for', 'my', 'the', 'on'])
/** A country's name in English. “Georgien” and “格鲁吉亚” are only the country; “Georgia” is the state too (worldPlace.js).
 * @param {string} said @param {string} code */
const countryIn = (said, code) => /georgien|格[鲁魯]吉[亚亞]/i.test(said) ? 'Republic of Georgia' : new Intl.DisplayNames('en', { type: 'region' }).of(code) || said
/** Little words that names have too. The others show that somebody is asking for something. */
const IN_NAMES = new Set(['the', 'and', 'or', 'in', 'on'])
/** A text with more of these than words of another language is English (“Therapy for families in the city”). */
const ENGLISH = new Set('the of to is are was for with and or at from my your our their you they we it this that have need want what who where how when which can does not be if but by about in'.split(' '))

/**
 * @param {{ words: Record<string, string[]>, little: Record<string, string[]>, places: Record<string, string[]>, parts: Record<string, string[]>, tongues: string[], also: string[] }} data otherWords.json
 * @param {Iterable<string>} townNames the towns and areas we know, as plainKey gives them
 */
export function otherWords(data, townNames) {
  const towns = new Set(townNames), also = new Set(data.also), tongues = new Set(data.tongues)
  /** @type {Record<string, Map<string, Meaning>>} */
  const books = {}
  /** Every word of ours: in another language's sentence these are neither known nor unknown. */
  const ours = new Set(Object.keys(data.words).flatMap((en) => plainKey(en).split(' ')))
  for (const kind of /** @type {const} */ (['places', 'words', 'little'])) for (const [en, row] of Object.entries(data[kind])) row.forEach((forms, i) => {
    const book = (books[LANGS[i]] ??= new Map())
    for (const form of forms.split('|')) {
      const key = plainKey(form)
      if (!key) continue
      const meaning = { kind, en, weak: also.has(key) }
      // Later kinds win: “para” is a little word first.
      book.set(LANGS[i] === 'zh' ? key.replace(/ /g, '') : key, meaning)
      // “Aerztin” for “Ärztin”.
      if (LANGS[i] === 'de' && /[äöü]/i.test(form)) book.set(plainKey(form.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')), meaning)
    }
  })
  /** Which part of a place: “el centro de” is “downtown *”. @type {Record<string, Map<string, string>>} */
  const parts = {}
  for (const [en, row] of Object.entries(data.parts)) row.forEach((forms, i) => {
    const book = (parts[LANGS[i]] ??= new Map())
    for (const form of forms.split('|')) if (form) book.set(LANGS[i] === 'zh' ? form : plainKey(form), en)
  })
  /** “downtown Toronto, Ontario” @param {string} part @param {string} name */
  const partOf = (part, name) => name.replace(/^[^,]+/, (first) => part.replace('*', first))
  /** @type {Map<string, string>} */
  const zhCountries = new Map()
  for (const locale of ['zh', 'zh-Hant']) for (const code of countryCodes) {
    const name = new Intl.DisplayNames(locale, { type: 'region', fallback: 'none' }).of(code)
    if (name && HAN.test(name)) zhCountries.set(name, countryIn(name, code))
  }

  /** One word: as it is, without a plural's ending, or (German) as two words written as one.
   * @param {string} lang @param {string} key @returns {Meaning | undefined} */
  const single = (lang, key) => {
    const book = books[lang], hit = book.get(key)
    if (hit || key.length < 5 || ours.has(key)) return hit
    if (lang !== 'de') return lang !== 'it' && /[sx]$/.test(key) ? book.get(key.slice(0, -1)) ?? (/es$/.test(key) ? book.get(key.slice(0, -2)) : undefined) : undefined
    // “deutschsprachig”
    const tongue = /^(.{4,})sprachig(?:e|en|er|es)?$/.exec(key), speaks = tongue && book.get(tongue[1])
    if (speaks && tongues.has(speaks.en)) return { kind: 'words', en: `${speaks.en} speaking`, weak: false }
    for (const end of ['n', 'en', 'e', 's', 'es']) { const found = key.endsWith(end) && key.length - end.length > 3 && book.get(key.slice(0, -end.length)); if (found && found.kind === 'words') return found }
    for (let i = 4; i <= key.length - 4; i++) {
      const second = book.get(key.slice(i))
      if (second?.kind !== 'words') continue
      const first = [key.slice(0, i), key.slice(0, i).replace(/(?:s|n|es|en)$/, '')].map((k) => k.length > 3 ? book.get(k) : undefined).find((m) => m?.kind === 'words')
      if (first) return { kind: 'words', en: `${first.en} ${second.en}`, weak: false }
    }
  }

  /** @param {string} raw @param {string} lang */
  function readWith(raw, lang) {
    const tokens = [...raw.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({ said: m[0], key: plainKey(m[0]), at: m.index, end: m.index + m[0].length, comma: /^\s*,/.test(raw.slice(m.index + m[0].length)) }))
    const book = books[lang]
    const isIn = (/** @type {Meaning | undefined} */ m) => m?.kind === 'little' && m.en === 'in'
    const phrase = (/** @type {number} */ i, /** @type {number} */ n) => tokens.slice(i, i + n).map((t) => t.key).join(' ')
    /** The longest thing we know that starts here. @returns {{ n: number, meaning: Meaning } | undefined} */
    const known = (/** @type {number} */ i) => {
      for (let n = Math.min(6, tokens.length - i); n > 1; n--) { const meaning = book.get(phrase(i, n)); if (meaning) return { n, meaning } }
      const meaning = single(lang, tokens[i].key)
      return meaning && { n: 1, meaning }
    }
    /** A place that starts here: a name for it in this language, a country, or a town we know. */
    const place = (/** @type {number} */ i) => {
      for (let n = Math.min(5, tokens.length - i); n > 0; n--) {
        const key = phrase(i, n), meaning = book.get(key)
        if (meaning?.kind === 'places') return { n, name: meaning.en }
        if ((n > 1 || key.length > 3) && countryCode(key)) return { n, name: countryIn(key, /** @type {string} */ (countryCode(key))) }
        if ((towns.has(key) || famous(key)) && !(n === 1 && meaning)) return { n, name: raw.slice(tokens[i].at, tokens[i + n - 1].end) }
      }
    }
    const capital = (/** @type {number} */ i) => /^\p{Lu}/u.test(tokens[i].said)
    /** After “in” or “near”: the name, with the province or country behind it. `sure`: only a place we know.
     * @param {number} from @param {boolean} [sure] @returns {{ n: number, name: string } | undefined} */
    const whereAt = (from, sure) => {
      // “el centro de Toronto”, “la région de Peel”, “le nord de l'Ontario”. In “Los Ángeles” the article is part of the name.
      if (from < tokens.length && !place(from)) for (let n = 1; n <= Math.min(6, tokens.length - from - 1); n++) {
        const part = parts[lang].get(phrase(from, n))
        const at = part && !(part === '*' && capital(from)) ? whereAt(from + n, sure) : undefined
        if (part && at) return { n: n + at.n, name: partOf(part, at.name) }
      }
      /** @type {string[]} */
      const names = []
      let i = from
      for (let hit = i < tokens.length ? place(i) : undefined; hit; hit = i < tokens.length ? place(i) : undefined) {
        names.push(hit.name)
        i += hit.n
        // “en Lagos, en Nigeria”
        if (i + 1 < tokens.length && isIn(book.get(tokens[i].key)) && place(i + 1)) i++
      }
      // In French “à Québec” is the city and “au Québec” the province.
      if (lang === 'fr' && names[0] === 'Quebec' && !/(?:^|[^\p{L}])(?:au|du|le|province d[eu])\s*$/iu.test(raw.slice(0, tokens[from].at))) names[0] = 'Quebec City'
      if (names.length) return { n: i - from, name: names.join(', ') }
      if (sure) return
      // A town we don't know: what isn't a word of the language, or has a capital where only names do.
      const name = (/** @type {number} */ at) => at < tokens.length && !/^\d/.test(tokens[at].key) && (!known(at) || (lang !== 'de' && capital(at) && known(at)?.meaning.kind !== 'words'))
      while (i < from + 5 && name(i) && !(i > from && place(i))) i++
      if (i === from) return
      const rest = i < tokens.length ? place(i) : undefined
      return { n: i - from + (rest?.n ?? 0), name: [raw.slice(tokens[from].at, tokens[i - 1].end), rest?.name].filter(Boolean).join(', ') }
    }

    /** @type {string[]} */
    const english = []
    /** @type {Record<string, string>} */
    const said = {}
    let strong = 0, weak = 0, little = 0, unknown = 0, our = 0, sentence = 0, theirs = 0, where = ''
    const isWhere = (/** @type {string} */ name, word = 'in') => { where = where && where !== 'near me' ? `${where}, ${name}` : `${word} ${name}` }
    for (let i = 0; i < tokens.length;) {
      const hit = known(i), n = hit?.n ?? 1, typed = raw.slice(tokens[i].at, tokens[i + n - 1].end)
      const comma = tokens[i + n - 1].comma ? ',' : ''
      if (hit?.meaning.kind === 'little' && (hit.meaning.en === 'in' || hit.meaning.en === 'near')) {
        const word = hit.meaning.en
        little += n
        i += n
        // “en español”
        const next = i < tokens.length ? known(i) : undefined
        if (word === 'in' && next && tongues.has(next.meaning.en)) { english.push('in'); continue }
        const at = whereAt(i)
        // “En” is in many English texts, but not before a place.
        if (!hit.meaning.weak || accented(typed) || (at && plainKey(typed) === 'en')) theirs++
        if (at) { isWhere(at.name, word); i += at.n } else if (word === 'near') { where ||= 'near me'; sentence++ }
        continue
      }
      // “Sur la Côte-Nord”, “servicios en Toronto”
      const on = hit?.meaning.kind === 'little' && (hit.meaning.en === 'on' || hit.meaning.en === 'speaks') ? whereAt(i + n, true) : undefined
      if (on) {
        if (/^(?:servi|aten)/i.test(typed)) { english.push('services'); strong++ }
        little += n
        theirs++
        isWhere(on.name)
        i += n + on.n
        continue
      }
      i += n
      if (!hit) {
        const town = place(i - 1)
        if (town) { english.push(town.name + (tokens[i - 2 + town.n].comma ? ',' : '')); i += town.n - 1; continue }
        // Our own words in the middle of theirs (“terapeuta ADHD”) don't count either way.
        if (ours.has(tokens[i - 1].key)) our++
        else if (!/^\d+$/.test(tokens[i - 1].key)) unknown++
        english.push(typed + comma)
        continue
      }
      const { kind, en } = hit.meaning
      if (kind === 'little') {
        little += n
        if (!IN_NAMES.has(en)) sentence++
        if (!IN_NAMES.has(en) && (!hit.meaning.weak || accented(typed))) theirs++
        if (en === 'near me') where ||= en
        // “Deutsch spricht” is the other way round.
        else if (en === 'speaks' && tongues.has(english.at(-1) || '')) english.splice(-1, 0, en)
        else if (!LEFT_OUT.has(en)) english.push(en)
        continue
      }
      // An accent nobody types in English shows the language too (“thé”).
      if (hit.meaning.weak && !accented(typed)) weak += n; else if (kind === 'words') strong += n
      english.push(en + comma)
      if (kind === 'words') said[en] ??= typed
    }
    const plainEnglish = tokens.filter(({ key }) => ENGLISH.has(key) && book.get(key)?.weak !== false).length
    return { english, where, said, strong, weak, little, unknown, our, sentence, theirs, plainEnglish }
  }

  /** Chinese has no spaces: the longest word we know from each place on. @param {string} raw @returns {Reading | undefined} */
  function readChinese(raw) {
    const text = raw.normalize('NFKC'), book = books.zh
    /** @type {string[]} */
    const words = []
    /** @type {string[]} */
    const who = []
    /** @type {string[]} */
    const places = []
    /** @type {Record<string, string>} */
    const said = {}
    let near = '', known = 0, left = 0, rest = ''
    const flush = () => { if (rest.length > 1) { words.push(rest); left += rest.length } rest = '' }
    for (let i = 0; i < text.length;) {
      if (!HAN.test(text[i])) {
        flush()
        const run = /** @type {RegExpExecArray} */ (/^[^\p{Script=Han}]+/u.exec(text.slice(i)))[0]
        const name = run.replace(/[^\p{L}\p{N}' .-]+/gu, ' ').trim()
        if (name) { if (towns.has(plainKey(name)) || countryCode(name)) places.push(name); else words.push(name) }
        i += run.length
        continue
      }
      let n = Math.min(12, text.length - i)
      for (; n > 0; n--) {
        const part = text.slice(i, i + n), meaning = book.get(part), country = zhCountries.get(part)
        if (!meaning && !country) continue
        // “大多伦多” and “多伦多市中心”
        const big = parts.zh.get(`${rest}*`), named = country && meaning?.kind !== 'words' ? country : meaning?.kind === 'places' ? meaning.en : ''
        if (big && named) rest = ''
        flush()
        if (named) {
          const after = [...parts.zh.keys()].find((form) => text.startsWith(form, i + n)), part = big ?? parts.zh.get(after ?? '')
          places.push(part ? partOf(part, named) : named)
          if (after) n += after.length
        }
        else if (meaning?.kind === 'words') { (PEOPLE.has(meaning.en) ? who : words).push(meaning.en); said[meaning.en] ??= part }
        else if (meaning?.en === 'near me' || meaning?.en === 'near') near = 'near'
        else if (meaning && meaning.en !== 'in' && !LEFT_OUT.has(meaning.en)) words.push(meaning.en)
        known += n
        // “多伦多市”, “得克萨斯州”
        if (named && /^[市省州区區]/.test(text.slice(i + n))) n++
        break
      }
      if (n > 0) i += n; else rest += text[i++]
    }
    flush()
    if (!known || left > known) return
    // The province is said before the town, and who it is for before the help.
    const where = places.length ? `${near ? 'near' : 'in'} ${places.reverse().join(', ')}` : near && 'near me'
    return { text: [...words, who.length ? `for ${who.join(' and ')}` : '', where].filter(Boolean).join(' '), lang: 'zh', sure: Boolean(places.length || near || who.length || known > 5), said }
  }

  /**
   * What somebody typed, in English when it is in one of the six languages. English comes back as it was, and so does
   * a name (“Bibliothèque Aurélien-Doucet”): more of a search has to be known than not, or it has to ask for something.
   * @param {string} typed @param {string} [page] the language the page is in: a word in the same one is that word, not a name
   * @returns {Reading}
   */
  return function read(typed, page) {
    const raw = typed.normalize('NFC').replace(/[’‘`´]/g, "'"), same = { text: typed, sure: true, said: {} }
    if (!/\p{L}/u.test(raw)) return same
    if (HAN.test(raw)) return readChinese(raw) ?? same
    let best, most = 0
    for (const lang of LANGS) {
      if (lang === 'zh') continue
      const r = readWith(raw, lang)
      // Every word is one of the page's language: “pain” is bread on the French page.
      const mine = lang === page && !r.unknown && !r.our && Boolean(r.strong + r.weak)
      // “Yoga para mujeres”: the little words can show the language as well.
      if (!mine && (!(r.strong || (r.theirs && r.strong + r.weak)) || (r.strong + r.weak <= r.unknown && !r.sentence) || r.plainEnglish > r.strong + r.theirs)) continue
      const score = r.strong * 3 + r.weak + r.little + r.theirs - r.unknown * 2 + (r.where ? 2 : 0) + (mine ? 100 : 0)
      if (!best || score > most) { best = { ...r, lang, mine }; most = score }
    }
    const text = best && [...best.english, best.where].filter(Boolean).join(' ')
    if (!best || !text || plainKey(text) === plainKey(raw)) return same
    return { text, lang: best.lang, sure: best.mine || Boolean(best.sentence || best.where), said: best.said }
  }
}
