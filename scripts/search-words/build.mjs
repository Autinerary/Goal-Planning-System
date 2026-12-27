// Writes lib/search/otherWords.json in both apps: how people type what they look for in six other languages (docs/languages.md).
//   GOOGLE_VERTEX_API_KEY=… node scripts/search-words/build.mjs             the words in english.mjs that have no answer yet
//   … build.mjs --again                                                    ask for all of them again
//   node scripts/search-words/build.mjs --tidy                             only sort out the file, after a change in fixed.mjs or little.mjs
//   … --texts listings.json                                               also see which words are everyday English (a list of {name, description})
// Only the words in english.mjs are sent to Google's Gemini, never a search anybody typed. Each answer is read by it a second time.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PLACES, TONGUES, WORDS } from './english.mjs'
import { ENGLISH_TOO, FIXED, NAMED } from './fixed.mjs'
import { LITTLE, PARTS } from './little.mjs'
import { plainKey } from '../../servicehub-mvp/lib/search/otherWords.js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const OUT = ['servicehub-mvp', 'frontend'].map((app) => join(ROOT, app, 'lib/search/otherWords.json'))
const LANGUAGES = { es: 'Spanish (Latin America and Spain)', fr: 'French (Canada and France)', zh: 'Chinese: Simplified and Traditional characters, with the words used in mainland China, Hong Kong and Taiwan', de: 'German', it: 'Italian', pt: 'Portuguese (Brazil and Portugal)' }
const LANGS = Object.keys(LANGUAGES)
const tidyOnly = process.argv.includes('--tidy'), again = process.argv.includes('--again')
const had = existsSync(OUT[0]) && !again ? JSON.parse(readFileSync(OUT[0], 'utf8')) : { words: {}, places: {} }

// ---------------------------------------------------------------- asking
const URL_ = 'https://aiplatform.us.rep.googleapis.com/v1/projects/autinerary-ai/locations/us/endpoints/openapi/chat/completions'
let spent = 0
async function ask(system, user) {
  for (let tries = 0; ; tries++) {
    const res = await fetch(URL_, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GOOGLE_VERTEX_API_KEY },
      body: JSON.stringify({ model: 'google/gemini-3.8-flash', messages: [{ role: 'system', content: system }, { role: 'user', content: user }], max_tokens: 24000, temperature: 0.2, reasoning_effort: 'low', response_format: { type: 'json_object' } }),
      signal: AbortSignal.timeout(180_000),
    }).catch((e) => ({ ok: false, status: 0, text: async () => String(e) }))
    if (res.ok) {
      const body = await res.json(), use = body.usage || {}
      spent += (use.prompt_tokens || 0) * 0.83e-6 + ((use.completion_tokens || 0) + (use.completion_tokens_details?.reasoning_tokens || 0)) * 4.13e-6
      try { return JSON.parse(String(body.choices?.[0]?.message?.content ?? '').replace(/^```(?:json)?\s*|\s*```$/g, '')) } catch { /* asked again */ }
    } else if (res.status && res.status !== 429 && res.status < 500) throw new Error(`${res.status} ${(await res.text()).slice(0, 300)}`)
    if (tries >= 5) throw new Error(`no answer (${res.status})`)
    await new Promise((r) => setTimeout(r, 1500 * 2 ** tries))
  }
}
const about = (lang) => `ResourceHub is a directory of services, places and products for neurodivergent and disabled people, newcomers and their families, mostly in Canada. People type what they need in a search box, in ${LANGUAGES[lang]}.`
const HOW = {
  words: `For every English search word, list how people type the same thing in this language: the usual word first, then the other everyday words for it, singular and plural, masculine and feminine (also the forms with -x, -e or * only if they are common), abbreviations, and regional words. At most 12, each at most 5 words long. Small letters, except where the language needs a capital. No explanations.
Leave out a word that people would more often type for something else, and a word so general that it says nothing about this meaning.`,
  places: 'For every place, list its names in this language when they differ from the English name (accents count as a difference). An empty list when people just use the English name. For Chinese give every usual name, in Simplified and Traditional characters.',
}
async function answers(lang, kind, entries) {
  const lines = JSON.stringify(Object.fromEntries(entries.map(([, note], i) => [i + 1, note])))
  const system = `${about(lang)}\n${HOW[kind]}\nAnswer with JSON only: {"1": ["…", "…"], "2": ["…"]}, one list for every line.`
  const first = await ask(system, lines)
  const second = await ask(`${about(lang)}\nSomebody made the lists below for these English lines. The task was: ${HOW[kind]}\nRead every list as a native speaker. Take out what doesn't mean the English, or would mostly be typed for something else. Add everyday words and forms that are missing. Keep the most usual one first.\nAnswer with JSON only: the whole corrected lists, {"1": ["…"], "2": ["…"]}.`,
    JSON.stringify(Object.fromEntries(entries.map(([, note], i) => [i + 1, { english: note, list: first[i + 1] || [] }]))))
  return entries.map(([en], i) => [en, (Array.isArray(second[i + 1]) ? second[i + 1] : Array.isArray(first[i + 1]) ? first[i + 1] : []).filter((t) => typeof t === 'string')])
}

const bare = (t) => t.replace(/ \(.*\)$/, '')
const wanted = {
  words: [...WORDS.map((t) => [bare(t), t]), ...Object.keys(FIXED).filter((t) => !WORDS.some((w) => bare(w) === t)).map((t) => [t, null])],
  places: [...PLACES.provinces.map((t) => [t, `${t} (a province or territory of Canada)`]), ...PLACES.cities.map((t) => [t, `${t} (a city)`])],
}
const got = Object.fromEntries(Object.keys(wanted).map((kind) => [kind, Object.fromEntries(wanted[kind].map(([en]) => [en, Object.fromEntries(LANGS.map((l, i) => [l, had[kind]?.[en]?.[i]?.split('|').filter(Boolean)]))]))]))
if (!tidyOnly) {
  const jobs = []
  for (const kind of Object.keys(wanted)) for (const lang of LANGS) {
    const open = wanted[kind].filter(([en, note]) => note && got[kind][en][lang] === undefined)
    for (let i = 0; i < open.length; i += 40) jobs.push([lang, kind, open.slice(i, i + 40)])
  }
  let left = jobs.length
  await Promise.all(Array.from({ length: 16 }, async () => {
    for (let job = jobs.pop(); job; job = jobs.pop()) {
      const [lang, kind, entries] = job
      try { for (const [en, forms] of await answers(lang, kind, entries)) got[kind][en][lang] = forms } catch (e) { console.log('failed', lang, kind, e.message.slice(0, 160)) }
      if (--left % 20 === 0) console.log(`${left} left, US$${spent.toFixed(2)}`)
    }
  }))
}

// ---------------------------------------------------------------- one meaning for each word
const HAN = /\p{Script=Han}/u
for (const lang of LANGS) {
  const owner = new Map()
  for (const row of Object.values(LITTLE)) for (const form of row[LANGS.indexOf(lang)].split('|')) if (plainKey(form)) owner.set(plainKey(form), null)
  for (const [en, row] of Object.entries(FIXED)) for (const form of row[LANGS.indexOf(lang)].replace(/’/g, "'").split('|')) if (plainKey(form)) owner.set(plainKey(form), { kind: 'words', en, form, rank: -1 })
  // The usual word for something wins over a side meaning, then the word that comes first in english.mjs.
  for (const kind of ['words', 'places']) wanted[kind].forEach(([en], line) => (got[kind][en][lang] || []).forEach((form, rank) => {
    const key = plainKey(form)
    if (!key || key.split(' ').length > 6 || (lang === 'zh') !== HAN.test(form)) return
    const place = { kind, en, form, rank: Math.min(rank, 3), line }
    const other = owner.get(key)
    if (other === null) return // a little word first
    if (!other || (kind === other.kind && place.rank < other.rank)) owner.set(key, place)
  }))
  for (const kind of Object.keys(wanted)) for (const [en] of wanted[kind]) got[kind][en][lang] = []
  for (const { kind, en, form } of [...owner.values()].filter(Boolean)) got[kind][en][lang].push(form.trim())
}

// Words that are English too (“pain” is bread in French): alone they don't show which language somebody is typing in.
// An English word is one in the dictionary that our listings or the words of our own pages use, or one that listings use all the time.
const file = process.argv[process.argv.indexOf('--texts') + 1], texts = process.argv.includes('--texts') ? JSON.parse(readFileSync(file, 'utf8')) : null
const also = new Set(texts ? [] : had.also), byHand = new Set(ENGLISH_TOO)
if (texts) {
  const seen = new Map(), dictionary = new Set(readFileSync('/usr/share/dict/words', 'utf8').toLowerCase().split('\n'))
  const FRENCH = / (de la|des|et|les|pour|du|le|aux|est|une) /g
  for (const { name, description } of texts) {
    const all = `${name} ${description || ''}`
    // A word with an accent isn't English, also when it is in the name of 90 libraries.
    if ((` ${plainKey(all)} `.match(FRENCH) || []).length < 2) for (const w of new Set(plainKey(all.normalize('NFC').replace(/[\p{L}\p{N}]+/gu, (w) => (/\p{M}/u.test(w.normalize('NFD')) ? ' ' : w))).split(' '))) seen.set(w, (seen.get(w) || 0) + 1)
  }
  const ours = new Set(wanted.words.flatMap(([en]) => plainKey(en).split(' ')))
  // Our own sentences, without names and slots.
  const pages = new Set(['servicehub-mvp', 'frontend'].flatMap((app) => Object.keys(JSON.parse(readFileSync(join(ROOT, app, 'lib/phrases/es.json'), 'utf8'))))
    .flatMap((t) => t.replace(/\{[^}]*\}/g, ' ').match(/(?<![\p{L}\p{N}])\p{Ll}+(?![\p{L}\p{N}])/gu) || []).map(plainKey))
  const known = (w) => [w, w.replace(/s$/, ''), w.replace(/es$/, '')].some((x) => dictionary.has(x))
  const english = (w) => ours.has(w) || byHand.has(w) || (seen.get(w) || 0) >= 60 || ((seen.get(w) || 0) >= 3 || pages.has(w)) && known(w)
  for (const lang of LANGS) if (lang !== 'zh') for (const key of [...wanted.words.flatMap(([en]) => got.words[en][lang]), ...Object.values(LITTLE).flatMap((row) => row[LANGS.indexOf(lang)].split('|'))].map(plainKey)) if (key.split(' ').every(english)) also.add(key)
}

const out = {
  about: 'How people type what they look for in other languages. In order: es, fr, zh, de, it, pt. Written by scripts/search-words/build.mjs (translated by AI). To correct a word, change it here and run build.mjs --tidy.',
  words: Object.fromEntries(wanted.words.map(([en]) => [en, LANGS.map((l) => got.words[en][l].join('|'))])),
  places: { ...Object.fromEntries(wanted.places.map(([en]) => [en, LANGS.map((l) => got.places[en][l].join('|'))])), ...NAMED },
  little: Object.fromEntries(Object.entries(LITTLE).map(([en, row]) => [en, row.map((t) => t.replace(/’/g, "'"))])),
  parts: Object.fromEntries(Object.entries(PARTS).map(([en, row]) => [en, row.map((t) => t.replace(/’/g, "'"))])),
  tongues: TONGUES,
  also: [...also].sort(),
}
const text = JSON.stringify(out, null, 0).replace(/\],"/g, '],\n"').replace(/\},"(words|little|parts|places|tongues|also)"/g, '},\n"$1"')
for (const file of OUT) writeFileSync(file, `${text}\n`)
console.log(`${Object.keys(out.words).length} words, ${LANGS.map((l) => `${l} ${Object.values(got.words).reduce((n, w) => n + w[l].length, 0)}`).join(', ')} | ${also.size} of them are English too${spent ? ` | US$${spent.toFixed(2)}` : ''}`)
