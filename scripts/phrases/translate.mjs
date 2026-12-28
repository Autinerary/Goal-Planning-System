// Translates what is still in English into the six other languages, with Google's Gemini (docs/languages.md).
//   GOOGLE_VERTEX_API_KEY=… node --experimental-strip-types scripts/phrases/translate.mjs            the new phrases, each read twice
//   … translate.mjs --count                                                                       only count them
//   … translate.mjs --review                                                                      read them all again
//   … translate.mjs --joined                                                                      read the sentences shown in pieces, as a whole
//   … --like 'Life Stats'   --only es,fr                                                          only some phrases or languages
// Only the app's own words are sent, never anything a person wrote. Writes lib/phrases/<language>.json in both apps.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { collect, ROOT, sentences } from './collect.mjs'
import { fault, KEEP } from './check.mjs'
import { translatePhrase } from '../../frontend/lib/i18n.ts'
import { catalog } from '../../servicehub-mvp/lib/language.ts'

const args = process.argv.slice(2)
const has = (name) => args.includes(name)
const value = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1] }
const APPS = ['frontend', 'servicehub-mvp']
const LANGUAGES = {
  es: ['Spanish', 'neutral Spanish that works in Latin America and Spain. Address the person as “tú” (never “usted”, “vos” or “vosotros”).'],
  fr: ['French', 'French that works in Canada and France. Address the person as “vous”. Use ’ for apostrophes, « » for quotation marks, and a space before : ; ! ?'],
  zh: ['Simplified Chinese', 'Simplified Chinese (简体中文). Address the person as “你”. Use full-width punctuation in sentences, and “ ” for quotation marks.'],
  de: ['German', 'German. Address the person as “du” (small d). Use „ “ for quotation marks.'],
  it: ['Italian', 'Italian. Address the person as “tu”. Use ’ for apostrophes and “ ” for quotation marks.'],
  pt: ['Brazilian Portuguese', 'Brazilian Portuguese. Address the person as “você”.'],
}
const only = (value('--only') || Object.keys(LANGUAGES).join()).split(',')
const MODEL = value('--model') || 'google/gemini-3.8-flash'
const URL_ = 'https://aiplatform.us.rep.googleapis.com/v1/projects/autinerary-ai/locations/us/endpoints/openapi/chat/completions'
const PRICE = { in: 0.83 / 1e6, out: 4.13 / 1e6 }

const file = (app, lang) => join(ROOT, app, 'lib/phrases', `${lang}.json`)
const read = (f, none) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : none)
const SKIPPED = join(ROOT, 'scripts/phrases/skipped.json')
const skipped = new Set(read(SKIPPED, []))
const done = Object.fromEntries(Object.keys(LANGUAGES).map((l) => [l, new Map(APPS.flatMap((a) => Object.entries(read(file(a, l), {})).map(([t, said]) => [t, said.replace(/\{=/g, '{')])))]))

// ---------------------------------------------------------------- what is needed
const inBook = {
  frontend: (t) => ['es', 'fr', 'zh', 'de', 'it', 'pt'].some((l) => translatePhrase(l, t) !== t),
  'servicehub-mvp': (t) => Object.hasOwn(catalog, t),
}
/** “Community's” and “Community’s” are one phrase to the phrase book, so one translation is enough. */
const oneOfEach = (list) => { const seen = new Set(); return list.filter(([t]) => { const k = t.replace(/[’‘]/g, "'").replace(/…/g, '...'); return !seen.has(k) && seen.add(k) }) }
const needed = Object.fromEntries(APPS.map((app) => [app, oneOfEach([...collect(app)].filter(([t]) => !inBook[app](t) && !skipped.has(t)))]))
const all = new Map([...needed.frontend, ...needed['servicehub-mvp']].map(([t, m]) => [t, m]))

/** The words both books already use, so “Milestones” is the same word everywhere. */
// What the app's own words mean, and the one word for each. In order: es, fr, zh, de, it, pt.
const TERMS = {
  'norm (who a person is and what their life is like: a condition, an identity, a background. Never a rule or a standard)': ['circunstancia', 'situation', '个人情况', 'Lebensumstand, plural Lebensumstände', 'circostanza', 'circunstância'],
  'agent (an AI helper)': ['agente', 'agent', '助手', 'Assistent', 'agente', 'agente'],
  'crew (the six AI helpers together)': ['equipo', 'équipe', '小队', 'Team', 'squadra', 'equipe'],
  'listing (a service or place in the directory)': ['ficha', 'fiche', '条目', 'Eintrag', 'scheda', 'ficha'],
  'path (the person’s plan, step by step)': ['camino', 'parcours', '路径', 'Weg', 'percorso', 'caminho'],
  step: ['paso', 'étape', '步骤', 'Schritt', 'passo', 'passo'],
  milestone: ['hito', 'étape', '里程碑', 'Meilenstein', 'traguardo', 'marco'],
  'race (one goal, seen as a race)': ['carrera', 'course', '赛程', 'Etappe', 'tappa', 'etapa'],
  'journal entry': ['entrada del diario', 'entrée du journal', '日志', 'Tagebucheintrag', 'voce del diario', 'entrada do diário'],
  'check-in (how the person is today)': ['registro del día', 'point du jour', '每日记录', 'Tagescheck', 'punto della giornata', 'registro do dia'],
  'support team': ['equipo de apoyo', 'équipe de soutien', '支持团队', 'Unterstützungsteam', 'squadra di supporto', 'equipe de apoio'],
  'accommodations (changes at school or work for a disabled person, not housing)': ['ajustes razonables', 'mesures d’adaptation', '合理便利', 'Nachteilsausgleich', 'adattamenti ragionevoli', 'adaptações razoáveis'],
  caregiver: ['persona cuidadora', 'personne aidante', '照护者', 'betreuende Person', 'caregiver', 'pessoa cuidadora'],
  newcomer: ['persona recién llegada', 'personne nouvellement arrivée', '新移民', 'neu zugewanderte Person', 'persona appena arrivata', 'pessoa recém-chegada'],
  neurodivergent: ['neurodivergente', 'neurodivergent', '神经多样性', 'neurodivergent', 'neurodivergente', 'neurodivergente'],
  'autistic, autism': ['autista, autismo', 'autiste, autisme', '自闭症', 'autistisch, Autismus', 'autistico, autismo', 'autista, autismo'],
  'condition (a diagnosis, never a requirement)': ['condición', 'condition', '状况', 'Diagnose', 'condizione', 'condição'],
  'match (what fits the person)': ['coincidencia', 'correspondance', '匹配', 'Treffer', 'corrispondenza', 'correspondência'],
  'Quick Note to Self, Quick Note (a short private note)': ['Nota rápida para mí', 'Note rapide pour moi', '给自己的随手记', 'Kurznotiz für mich', 'Nota rapida per me', 'Nota rápida para mim'],
  'Life Stats (a page: how things are going in each part of life)': ['Estadísticas de vida', 'Statistiques de vie', '生活统计', 'Lebensstatistik', 'Statistiche di vita', 'Estatísticas de vida'],
  'Community’s Choice, Community\'s Choice (the resource people vote for each month)': ['Elección de la comunidad', 'Choix de la communauté', '社区之选', 'Wahl der Community', 'Scelta della community', 'Escolha da comunidade'],
  'Dream Land (the place a race leads to)': ['Tierra de los sueños', 'Pays des rêves', '梦想之地', 'Traumland', 'Terra dei sogni', 'Terra dos sonhos'],
  'Spot Guides, Spot Guide (people who check new places; a name)': ['Spot Guides', 'Spot Guides', 'Spot Guides', 'Spot Guides', 'Spot Guides', 'Spot Guides'],
  'Reels (a page: a short slideshow of the person’s progress)': ['Reels', 'Reels', '短片', 'Reels', 'Reel', 'Reels'],
  'starter kit': ['guía de inicio', 'guide de démarrage', '入门指南', 'Einstiegshilfe', 'guida introduttiva', 'guia inicial'],
  'locs (hair worn in locks; never a word meaning “dirty” or “dread”, where the language has another)': ['rastas', 'locs', '锁辫', 'Locs', 'locs', 'dreads'],
}
function glossary(lang) {
  const column = Object.keys(LANGUAGES).indexOf(lang)
  const words = new Map(Object.entries(TERMS).map(([en, row]) => [en, row[column]]))
  for (const t of Object.keys(catalog)) if (t.split(' ').length <= 4 && !/[{.?!]/.test(t)) words.set(t, catalog[t][lang])
  for (const t of [...collect('frontend').keys()]) if (t.split(' ').length <= 4 && !/[{.?!]/.test(t)) { const s = translatePhrase(lang, t); if (s !== t) words.set(t, s) }
  return words
}

// ---------------------------------------------------------------- asking
let spent = 0, asked = 0
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
async function ask(system, user, thinking) {
  for (let tries = 0; ; tries++) {
    const res = await fetch(URL_, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GOOGLE_VERTEX_API_KEY },
      body: JSON.stringify({ model: MODEL, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], max_tokens: 24000, temperature: 0.2, reasoning_effort: thinking, response_format: { type: 'json_object' } }),
      signal: AbortSignal.timeout(180_000),
    }).catch((e) => ({ ok: false, status: 0, text: async () => String(e) }))
    if (res.ok) {
      const body = await res.json(), use = body.usage || {}
      asked++
      spent += (use.prompt_tokens || 0) * PRICE.in + ((use.completion_tokens || 0) + (use.completion_tokens_details?.reasoning_tokens || 0)) * PRICE.out
      try { return JSON.parse(String(body.choices?.[0]?.message?.content ?? '').replace(/^```(?:json)?\s*|\s*```$/g, '')) } catch { /* asked again */ }
    } else if (res.status && res.status !== 429 && res.status < 500) throw new Error(`${res.status} ${(await res.text()).slice(0, 300)}`)
    if (tries >= 5) throw new Error(`no answer after ${tries + 1} tries (${res.status})`)
    await wait(1500 * 2 ** tries + Math.random() * 1000)
  }
}

const RULES = (lang) => `You write the ${LANGUAGES[lang][0]} words of Autinerary: Hurtle, a planning app, and ResourceHub, a directory of services. Both are for neurodivergent people (autistic, with ADHD, and others), their families and people who face extra barriers. Many are tired, anxious or new to the country.
Write ${LANGUAGES[lang][1]}
- Say exactly what the English says, in short, plain, warm words. Add nothing, leave nothing out, promise nothing more. No idioms.
- Buttons, labels and menu items: as short as the English. The usual word that apps use in this language.
- Keep as they are: values like {0} and {1} (move them to where the language needs them; with “{0} place” the number is 1, with “{0} places” it is any other), numbers, ___, emoji, arrows, web and email addresses, and the names ${KEEP.join(', ')} (the last six are the AI helpers’ names). Names of organisations, products and laws stay in English unless they have an official name in this language.
- Respectful words for disability, as current community use has them. Avoid wording that assumes the reader's gender: rephrase where you can.
- "sentence" shows the whole sentence that a line is one piece of; {…} stands for a value or a link's own text. The pieces are shown one after another in the English order, so write each piece to read well there, and start it with a capital only if it starts the sentence. A piece keeps the punctuation it starts or ends with.
- Medical, legal and safety words must be exact.`

const pack = (batch) => JSON.stringify(Object.fromEntries(batch.map(([t, m], i) => [i + 1, { en: t, ...(m.context && { sentence: m.context }), page: m.file.replace(/\/page\.tsx$|\.(tsx?|js)$/g, '') }])), null, 0)
function terms(lang, batch, words) {
  const text = ` ${batch.map(([t]) => t).join(' \n ').toLowerCase()} `
  return [...words].filter(([en]) => en.length > 3 && en.split(' (')[0].split(', ').some((w) => text.includes(w.toLowerCase()))).sort((a, b) => b[0].length - a[0].length).slice(0, 70).map(([en, said]) => `${en} = ${said}`).join('\n')
}

async function translate(lang, batch, words) {
  const system = `${RULES(lang)}
- If a line isn't something an app shows or reads out to a person (an instruction to an AI model, a list of search words, a code, a file or colour name), answer "" for it.
Words already used in the app, to use again:
${terms(lang, batch, words)}

Answer with JSON only: {"1": "…", "2": "…"}, one answer for every line.`
  const got = await ask(system, pack(batch), 'low')
  const again = []
  batch.forEach(([t, m], i) => {
    const said = got[i + 1]
    if (said === '') return blank.set(t, (blank.get(t) || 0) + 1)
    const wrong = fault(lang, t, said)
    if (wrong) again.push([t, m, said, wrong]); else done[lang].set(t, said.trim())
  })
  if (again.length) {
    const fixed = await ask(system, `${pack(again)}\n\nYour first answers had a fault:\n${again.map(([, , said, wrong], i) => `${i + 1}: ${JSON.stringify(said)} ${wrong}`).join('\n')}`, 'low')
    again.forEach(([t], i) => { const said = fixed[i + 1]; const wrong = fault(lang, t, said); if (wrong) faults.push([lang, t, said, wrong]); else done[lang].set(t, said.trim()) })
  }
}

async function review(lang, batch, words) {
  const pairs = batch.filter(([t]) => done[lang].has(t))
  if (!pairs.length) return
  const system = `${RULES(lang)}
You are the second reader. Each line has the English "en" and the ${LANGUAGES[lang][0]} "now". Find only real faults: a changed or missing meaning, a wrong word for this app, a piece that doesn't fit its sentence, wrong grammar or agreement, the wrong form of address, a wrong capital, clumsy or translated-sounding wording, disrespectful wording. Leave good ones alone.
Words the app uses:
${terms(lang, batch, words)}

Answer with JSON only: {"3": "the corrected ${LANGUAGES[lang][0]}"}, with just the lines that need it. {} when all are good.`
  const got = await ask(system, JSON.stringify(Object.fromEntries(pairs.map(([t, m], i) => [i + 1, { en: t, now: done[lang].get(t), ...(m.context && { sentence: m.context }) }]))), 'low')
  for (const [n, said] of Object.entries(got)) {
    const pair = pairs[+n - 1]
    if (!pair || typeof said !== 'string' || said.trim() === done[lang].get(pair[0]) || fault(lang, pair[0], said)) continue
    changed.push([lang, pair[0], done[lang].get(pair[0]), said.trim()])
    done[lang].set(pair[0], said.trim())
  }
}

// A sentence around a link or a value is shown in pieces, in the English order: does it still read well as a whole?
const said = { frontend: (l, t) => { const s = translatePhrase(l, t.trim()); return s === t.trim() ? done[l].get(t.trim()) : s }, 'servicehub-mvp': (l, t) => catalog[t.trim()]?.[l] ?? done[l].get(t.trim()) }
/** Two texts or more, where at least one goes on in the next piece. */
const inPieces = () => APPS.flatMap((app) => sentences(app).filter(({ parts }) => parts.filter((p) => p !== null && /\p{L}/u.test(p)).length > 1 &&
  parts.some((p, i) => p !== null && i + 1 < parts.length && !/[.!?:”)]\s*$/.test(p) && (parts[i + 1] === null ? parts.slice(i + 2).some((n) => n !== null && /^\s*\p{Ll}/u.test(n)) : /^\s*[\p{Ll}{]/u.test(parts[i + 1]) || /\p{L}[,;]?\s*$/u.test(p) && i > 0))).map((s) => ({ ...s, app })))
async function joined(lang, batch, words) {
  const rows = batch.map((s) => ({ ...s, texts: s.parts.filter((p) => p !== null && /\p{L}/u.test(p)).map((p) => p.trim()) })).filter((s) => s.texts.every((t) => said[s.app](lang, t)))
  if (!rows.length) return
  const whole = (s, of) => s.parts.map((p) => (p === null ? '…' : /\p{L}/u.test(p) ? p.replace(p.trim(), () => `[${of(p.trim())}]`) : p)).join(' ').replace(/ {2,}/g, ' ')
  const system = `${RULES(lang)}
You are the last reader. Each line is a sentence that the page shows in pieces, because a link or a value (…) stands in the middle. The pieces keep the English order. "en" is the English with each piece in [brackets], "now" is the same in ${LANGUAGES[lang][0]}.
Read "now" as one sentence, without the brackets. Pick only the lines that are wrong as a whole: broken grammar, words said twice or missing, a verb or a case that doesn't fit, a doubled or missing full stop. Leave the good ones out, also when you would word them differently.
For a wrong line, give all its pieces again, as many as there are and in the same order, so that the whole sentence is right. A word may move from one piece to the next one, but no piece may be empty, and a link's own piece must still say what the link is. A piece ends with a full stop only where the English one does.
Words the app uses:
${terms(lang, rows.flatMap((s) => s.texts.map((t) => [t])), words)}

Answer with JSON only: {"3": ["first piece", "second piece"]}. {} when all are good.`
  const got = await ask(system, JSON.stringify(Object.fromEntries(rows.map((s, i) => [i + 1, { en: whole(s, (t) => t), now: whole(s, (t) => said[s.app](lang, t)) }]))), 'low')
  for (const [n, pieces] of Object.entries(got)) {
    const s = rows[+n - 1]
    if (!s || !Array.isArray(pieces) || pieces.length !== s.texts.length) continue
    const better = s.texts.map((t, i) => [t, String(pieces[i]).trim()]).filter(([t, p]) => p !== said[s.app](lang, t))
    if (!better.length) continue
    const wrong = better.map(([t, p]) => fault(lang, t, p)).find(Boolean)
    // A piece that is also used somewhere else can't change for this sentence alone: rewrite the English instead.
    const shared = better.filter(([t]) => (all.get(t)?.uses ?? 9) > 1)
    const row = [lang, s.app, s.file, whole(s, (t) => t), whole(s, (t) => said[s.app](lang, t)), better]
    if (wrong) faults.push([...row, wrong])
    else if (shared.length) stuck.push([...row, shared.map(([t]) => t)])
    else { for (const [t, p] of better) done[lang].set(t, p); changed.push([lang, row[3], row[4], whole(s, (t) => said[s.app](lang, t))]) }
  }
}

function batches(list) {
  const out = []
  let now = [], size = 0
  for (const one of list) {
    const n = one.parts ? one.parts.join(' ').split(' ').length * 2 : one[0].split(' ').length + (one[1].context ? 12 : 0)
    if (now.length && (now.length >= 45 || size + n > 750)) { out.push(now); now = []; size = 0 }
    now.push(one); size += n
  }
  return now.length ? [...out, now] : out
}

function save() {
  for (const app of APPS) {
    mkdirSync(join(ROOT, app, 'lib/phrases'), { recursive: true })
    for (const lang of Object.keys(LANGUAGES)) {
      const mine = needed[app].filter(([t]) => done[lang].has(t)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      // A name keeps its mark: “{=0}” (lib/phrases.js).
      const marked = ([t, { theirs }]) => [t, done[lang].get(t).replace(/\{(\d+)\}/g, (value, n) => (theirs.includes(+n) ? `{=${n}}` : value))]
      writeFileSync(file(app, lang), `${JSON.stringify(Object.fromEntries(mine.map(marked)), null, 0).replace(/","/g, '",\n"')}\n`)
    }
  }
  writeFileSync(SKIPPED, `${JSON.stringify([...skipped].sort(), null, 1)}\n`)
}

const blank = new Map(), faults = [], changed = [], stuck = []
async function run(jobs) {
  let next = 0, failed = 0
  await Promise.all(Array.from({ length: Number(value('--at-once') || 16) }, async () => {
    while (next < jobs.length) {
      const n = next++
      await jobs[n]().catch((e) => { failed++; console.log('batch failed:', e.message.slice(0, 200)) })
      if ((n + 1) % 40 === 0) { save(); console.log(`${n + 1} of ${jobs.length}, US$${spent.toFixed(2)}`) }
    }
  }))
  // Three or more languages say it isn't for people to read.
  for (const [t, n] of blank) if (n >= Math.min(3, only.length)) { skipped.add(t); for (const l of Object.keys(LANGUAGES)) done[l].delete(t) }
  save()
  return failed
}
async function main() {
  const like = value('--like') && new RegExp(value('--like'), 'm')
  const wanted = [...all].filter(([t, m]) => !like || like.test(`${t}\n${m.file}`))
  const lists = Object.fromEntries(only.map((l) => [l, has('--review') ? wanted : wanted.filter(([t]) => !done[l].has(t))]))
  console.log(APPS.map((a) => `${a}: ${needed[a].length} phrases beside the phrase book`).join(', '), `| ${all.size} different,`, [...all.keys()].join(' ').split(/\s+/).length, 'words')
  console.log(has('--review') ? 'to read again:' : 'to translate:', Object.entries(lists).map(([l, m]) => `${l} ${m.length}`).join(', '))
  if (has('--count')) return
  if (!process.env.GOOGLE_VERTEX_API_KEY) throw new Error('GOOGLE_VERTEX_API_KEY is not set')
  const limit = Number(value('--limit') || 1e9), started = Date.now()
  const words = Object.fromEntries(only.map((l) => [l, glossary(l)]))
  const whole = inPieces().filter((s) => !like || like.test(`${s.parts.join(' ')}\n${s.file}`))
  const jobs = (work) => only.flatMap((lang) => batches(work === joined ? whole : lists[lang]).slice(0, limit).map((b) => () => work(lang, b, words[lang])))
  let failed = has('--review') || has('--joined') ? 0 : await run(jobs(translate))
  failed += await run(jobs(has('--joined') ? joined : review))
  console.log(`done: ${asked} answers, ${failed} batches failed, ${faults.length} answers not usable, ${changed.length} corrected by the second reader, ${stuck.length ? `${stuck.length} sentences to rewrite in English, ` : ''}${blank.size} left blank by some, US$${spent.toFixed(2)}, ${Math.round((Date.now() - started) / 1000)} s`)
  writeFileSync(value('--log') || '/tmp/phrases-log.json', JSON.stringify({ faults, changed, stuck, blank: [...blank] }, null, 1))
}
if (process.argv[1].endsWith('translate.mjs')) await main()
