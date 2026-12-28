// “People with your mix”: which saved norms are compared, never fewer than three stories, and nothing private in the
// answer, the page or an AI. Run: node --experimental-strip-types lib/mixStories.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { readdirSync, readFileSync } from 'node:fs'
import { createElement } from 'react'
import * as react from 'react'
import * as jsx from 'react/jsx-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import * as age from './age.ts'
import * as child from './childAccount.ts'

register('data:text/javascript,' + encodeURIComponent(`import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
export async function resolve(s,c,next) {
  try { return await next(s,c) } catch (e) { if (s.startsWith('.') && !/\\.[a-z]+$/.test(s)) return next(s+'.ts',c); throw e }
}
export async function load(url,c,next) {
  return url.endsWith('.json') ? { format:'module', shortCircuit:true, source:'export default '+readFileSync(fileURLToPath(url),'utf8') } : next(url,c)
}`))
const mix = await import('./mix.ts')
const { nearOf, storiesForMix, triosOf } = await import('./mixStories.ts')

const lived = (...ids) => ids.map((id) => ({ id, connection: 'lived' }))
const story = (helped = 'TEST: writing notes', firstStep = 'TEST: open the book') => ({ goal: 'TEST: practice', tried: 'One page', helped, didntHelp: '', outcome: 'I finished', firstStep, country: 'NG' })

/** The two things the database is asked: a person's saved norms, and which stories share some of three of them. */
function database(choices, answers = () => [], broken = {}) {
  const asked = []
  return { asked, from: (table) => {
    assert.equal(table, 'private_norms')
    let owner
    const query = { select: () => query, eq: (key, value) => { assert.equal(key, 'user_id'); owner = value; return query },
      maybeSingle: async () => broken.saved ?? { data: choices && { user_id: broken.owner ?? owner, choices }, error: null } }
    return query
  }, rpc: async (name, { viewer, picked, ...rest }) => {
    assert.equal(name, 'matching_path_experiences'); assert.equal(viewer, 'ada'); assert.deepEqual(rest, {})
    asked.push(picked)
    return broken.match ?? { data: answers(picked), error: null }
  } }
}
const rows = (n, shared, helped) => Array.from({ length: n }, () => ({ story: story(helped), shared }))

test('compares something you have, something you are and something in the way, the ones that matter most first', () => {
  assert.deepEqual(triosOf([...lived('black', 'english', 'rural'), { id: 'autism', connection: 'lived', impact: 'a_lot' }]), [['autism', 'black', 'rural']])
  const many = [{ id: 'dyslexia', connection: 'lived', impact: 'little' }, { id: 'adhd', connection: 'lived', impact: 'a_lot' }, ...lived('woman', 'south_asian', 'low_income', 'rural')]
  assert.deepEqual(triosOf(many), [['adhd', 'south_asian', 'low_income'], ['dyslexia', 'woman', 'rural']])
  assert.deepEqual(triosOf(lived('english', 'yoruba')), [['english', 'yoruba']]) // only when it is all there is
  assert.deepEqual(triosOf([]), [])
  assert.ok(triosOf(lived('autism', 'adhd', 'dyslexia', 'ocd', 'black', 'south_asian', 'woman', 'nonbinary', 'rural', 'low_income')).every((t) => t.length <= 3))
})

test('three real stories or none, and the closest match first', async () => {
  const choices = lived('autism', 'black', 'rural', 'adhd', 'woman', 'low_income')
  for (const n of [0, 1, 2]) {
    assert.deepEqual(await storiesForMix(database(choices, () => rows(n, 3)), 'ada'), { needsChoices: false, shared: 0, stories: [] }, `${n} look the same as none`)
  }
  const three = await storiesForMix(database(choices, () => rows(3, 1)), 'ada')
  assert.deepEqual(three, { needsChoices: false, shared: 1, stories: rows(3, 1).map((r) => r.story) })
  const db = database(choices, (picked) => (picked.includes('adhd') ? rows(4, 2, 'TEST: closer') : rows(5, 1)))
  const best = await storiesForMix(db, 'ada')
  assert.equal(best.shared, 2)
  assert.deepEqual(best.stories.map((s) => s.helped), Array(4).fill('TEST: closer'))
  // Only their own saved norms are asked about, three at a time. The answer never says which.
  assert.ok(db.asked.length <= 5 && db.asked.every((picked) => picked.length <= 3 && picked.every((id) => choices.some((c) => c.id === id))))
  assert.doesNotMatch(JSON.stringify(best), /autism|adhd|black|rural|woman|low_income|picked|choices"/)
})

test('nothing saved is not the same as nothing found, and neither is an answer that never came', async () => {
  for (const choices of [null, []]) {
    const db = database(choices)
    assert.deepEqual(await storiesForMix(db, 'ada'), { needsChoices: true, shared: 0, stories: [] })
    assert.deepEqual(db.asked, [])
  }
  const choices = lived('autism')
  for (const broken of [{ saved: { data: null, error: { message: 'down' } } }, { owner: 'someone else' }, { match: { data: null, error: { message: 'down' } } }, { match: { data: 'broken' } },
    { match: { data: [...rows(3, 1), { story: { ...story(), author: 'someone' }, shared: 1 }] } }, { match: { data: rows(3, 0) } }]) {
    await assert.rejects(storiesForMix(database(choices, undefined, broken), 'ada'), JSON.stringify(broken))
  }
  await assert.rejects(storiesForMix(database('broken'), 'ada'))
})

test('“near you” searches for what helped in our own words, and only when it is a service or a place', () => {
  for (const [helped, firstStep, words] of [
    ['A low cost ADHD therapist who was Black like me', 'Email one therapist', 'low cost Black ADHD therapy'],
    ['Studying at the library on quiet mornings', 'Pack a bag the night before', 'library'],
    ['Joining an online support group for autistic women', 'Say hello in the chat', 'autism support group'],
    // What helped comes before the step that led to it.
    ['An occupational therapist gave me ideas for noise', 'Ask my doctor for a referral', 'occupational therapy'],
    ['Getting out of the house', 'Look up when the pool opens', 'swim'],
    ['Un groupe de soutien pour adultes autistes', 'Envoyer un courriel', 'autism support group'],
    ['Writing notes on my phone', 'Open the notes app', null],
    ['Body doubling with my sister after work', 'Text her', null],
  ]) assert.equal(nearOf({ helped, firstStep }), words, helped)
  // A story's own words never go into the search.
  assert.equal(nearOf({ helped: 'Dr Zed Quux on Elm Street, a therapist', firstStep: 'Call Zed' }), 'therapy')
})

function load(file, deps) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } })
  const out = {}
  new Function('exports', 'require', outputText)(out, (id) => { assert.ok(Object.hasOwn(deps, id), `unexpected dependency: ${id}`); return deps[id] })
  return out
}
let user
const page = load('../app/components/PeopleWithYourMix.tsx', {
  react, 'react/jsx-runtime': jsx, 'next/link': { default: ({ children, prefetch, ...props }) => createElement('a', props, children) }, 'lucide-react': { ExternalLink: () => null },
  '@/lib/age': age, '@/lib/childAccount': child, '@/lib/mix': mix, '@/lib/backendTimeout': {}, '@/lib/serviceHub': { goHubHref: (path) => `/go/servicehub?next=${encodeURIComponent(path)}` },
  '../context/AuthContext': { useAuth: () => ({ supabaseUser: user }) },
})
const card = (answer) => renderToStaticMarkup(createElement(page.MixCard, { answer, retry() {} }))
const none = { needsChoices: false, shared: 0, stories: [], near: [], mine: null }

test('the card shows what helped and a search for it, or says plainly that there is nothing to show', () => {
  const html = card({ ...none, shared: 2, stories: [story('TEST: a tutor'), story('TEST: <b>notes</b>'), story('TEST: the library'), story('TEST: a fourth')], near: ['tutor', null, 'library', null] })
  assert.equal(html.match(/What helped</g).length, 3)
  assert.match(html, /Each of them shares at least two of your private norms\./)
  assert.match(html, /TEST: a tutor[\s\S]*TEST: &lt;b&gt;notes&lt;\/b&gt;[\s\S]*TEST: the library/)
  assert.deepEqual([...html.matchAll(/next=([^"]+)"/g)].map((m) => decodeURIComponent(m[1])), ['/search?q=tutor', '/search?q=library']) // no ai=1: no AI reads it
  assert.match(html, /href="\/path-market\?stories=mix"/)
  // What people wrote is never put through a translation; our own words are.
  for (const text of ['TEST: practice', 'TEST: a tutor']) assert.match(html, new RegExp(`translate="no" dir="auto"[^>]*>${text}`))
  assert.match(html, /<section[^>]* data-phrases/)

  const empty = card(none)
  assert.ok(empty.includes(mix.NONE_YET))
  assert.match(empty, /href="\/path-market\?stories=share"[^>]*>Share the first one</)
  assert.doesNotMatch(empty, /What helped</)
  assert.match(card({ ...none, mine: 'pending' }), /waiting for a person to check it/)
  assert.doesNotMatch(card({ ...none, mine: 'pending' }), /Share the first one/)
  assert.match(card({ ...none, needsChoices: true }), /href="\/profile\/settings#private-norms"/)
  assert.ok(card(null).includes(mix.NOT_CHECKED) && !card(null).includes(mix.NONE_YET))
  assert.match(card(undefined), /Checking for stories/)
})

test('only signed-in adults see it', () => {
  const shown = (who) => { user = who; return renderToStaticMarkup(createElement(page.default)) }
  const app = (born, more) => ({ id: 'ada', app_metadata: { date_of_birth: born }, user_metadata: {}, ...more })
  assert.match(shown(app('1990-04-02')), /Checking for stories/)
  for (const who of [null, undefined, app('1990-04-02', { is_anonymous: true }), { id: 'ada', app_metadata: { provider: 'anonymous', date_of_birth: '1990-04-02' } }, app('2015-05-05'),
    app('1990-04-02', { user_metadata: { managed_by_guardian: true } }), app(undefined, { user_metadata: { date_of_birth: '2015-05-05' } })]) assert.equal(shown(who), '', JSON.stringify(who))
  assert.match(shown(app(undefined)), /add your date of birth first[\s\S]*href="\/profile\/settings#birth-date"/)
})

test('only their own pages and the matching read private norms, and none of that can reach an AI', () => {
  const readers = []
  const walk = (dir) => { for (const f of readdirSync(new URL(dir, import.meta.url), { withFileTypes: true })) {
    if (f.isDirectory()) { if (f.name !== 'node_modules' && !f.name.startsWith('.')) walk(`${dir}${f.name}/`) }
    else if (/\.(?:tsx?|m?js|py)$/.test(f.name) && !/\.test\.mjs$/.test(f.name) && /from\(\s*['"`]private_norms|\bprivate_norms\b.*\btable\(|\btable\(.*\bprivate_norms\b/.test(readFileSync(new URL(dir + f.name, import.meta.url), 'utf8'))) readers.push(dir + f.name)
  } }
  for (const dir of ['../app/', '../lib/', '../../servicehub-mvp/app/', '../../servicehub-mvp/lib/', '../../backend/']) walk(dir)
  assert.deepEqual(readers.sort(), ['../../servicehub-mvp/app/api/me/private-norms/route.ts', '../app/api/me/private-norms/route.ts', '../app/api/path-experiences/route.ts', '../lib/mixStories.ts'])
  for (const file of [...readers, './mix.ts', '../app/components/PeopleWithYourMix.tsx']) {
    assert.doesNotMatch(readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, ''), /\bllm\b|cloudAi|openai|gemini|embedding|NEXT_PUBLIC_API_URL|api\/chat|deviceAi/i, file)
  }
})
