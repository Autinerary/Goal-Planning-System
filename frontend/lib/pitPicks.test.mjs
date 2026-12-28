// The Pit Stop's picks: ResourceHub listings that mention what the plan says gets in the way, each with why, and only
// called matched when they are. Run: node --experimental-strip-types lib/pitPicks.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import * as react from 'react'
import * as jsx from 'react/jsx-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

register('data:text/javascript,' + encodeURIComponent(`import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
export async function resolve(s,c,next) { try { return await next(s,c) } catch (e) { if (s.startsWith('.') && !/\\.[a-z]+$/.test(s)) return next(s+'.ts',c); throw e } }
export async function load(url,c,next) {
  return url.endsWith('.json') ? { format:'module', shortCircuit:true, source:'export default '+readFileSync(fileURLToPath(url),'utf8') } : next(url,c)
}`))
const { pitPicks, planNeeds } = await import('./pitPicks.ts')

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const listing = (n, name, description, more = {}) => ({ id: id(n), name, description, status: 'approved', category: 'Therapist', location: { city: 'Toronto', country: 'Canada' }, reach: 'in',
  cost_type: 'paid', cost_source: 'listed', source_type: 'operator', tags: [], ...more })
const rows = [
  listing(1, 'Calm Minds Therapy', 'Therapy for adults with ADHD and anxiety.'),
  listing(2, 'Focus Coaching', 'ADHD coaching online.', { reach: 'online', cost_type: 'free' }),
  listing(3, 'General Dentist', 'Teeth cleaning.'),
  listing(4, 'Anxiety Circle', 'A free peer group for anxiety.', { cost_type: 'free' }),
  listing(5, 'Call 416-555-0100', 'ADHD'), listing(6, 'Old ADHD group', 'ADHD support', { status: 'pending' }),
  listing(7, 'ADHD camp', 'ADHD day camp for children.', { age_ranges: ['children_5_8'] }),
  listing(8, 'City Art Gallery', 'A sensory map for visitors with ADHD.', { category: 'Museum' }),
]
const goods = [{ id: id(20), name: 'Time timer', description: 'A visual timer many people with ADHD use.', price: 30, currency: 'CAD' },
  { id: id(21), name: 'Desk lamp', description: 'A lamp.', category: 'ADHD', price: 10, currency: 'CAD' }]
function hub({ down = false } = {}) {
  const asked = []
  return { asked, search: async (params) => {
    asked.push(params)
    if (down) throw new Error('down')
    if (params.include === 'products') return { results: [], products: goods }
    const needs = params.needs.split(',')
    return { results: rows.filter((r) => needs.every((n) => n === 'cost' ? r.cost_type === 'free' : `${r.name} ${r.description}`.toLowerCase().includes(n))), total: 0 }
  } }
}

test('the plan’s norms become what a listing can mention, and nothing else', () => {
  assert.deepEqual(planNeeds(['ADHD', 'Anxiety', 'AuDHD', 'Limited Income', 'Physical Impairment', 'LGBTQ+']), ['adhd', 'anxiety', 'autism', 'cost', 'mobility', 'lgbtq'])
  assert.deepEqual(planNeeds(['Gender', 'First Generation', 7, null]), [], 'nothing a listing can be checked for')
  assert.deepEqual(planNeeds(undefined), [])
})

test('each pick mentions what the plan lists and says why, with fixed words and the town only', async () => {
  const { search, asked } = hub()
  const found = await pitPicks(search, planNeeds(['ADHD', 'Anxiety', 'Limited Income']), 'Toronto, ON')
  assert.deepEqual(found.basis, ['ADHD', 'anxiety', 'low cost'])
  assert.deepEqual(found.picks.filter((p) => p.kind === 'service').map((p) => [p.name, p.mentions, p.cost, p.online, p.town]), [
    ['Focus Coaching', ['ADHD'], 'Free', true, undefined],
    ['Anxiety Circle', ['anxiety'], 'Free', undefined, 'Toronto'],
  ], 'free ones first for someone on a low income')
  assert.deepEqual(found.picks.filter((p) => p.kind === 'product').map((p) => [p.name, p.mentions]), [['Time timer', ['ADHD']]], 'a shelf label alone isn’t a reason')
  for (const params of asked) {
    assert.deepEqual(Object.keys(params).filter((k) => !['q', 'needs', 'pageSize', 'online', 'include'].includes(k)), [])
    assert.match(params.q ?? '', /^(?:in Toronto, ON|ADHD|anxiety)?$/)
  }
  // Without the free listings, the rest, at their price.
  const paid = await pitPicks(hub().search, ['adhd'], 'Toronto, ON')
  assert.deepEqual(paid.picks.map((p) => p.name), ['Calm Minds Therapy', 'Focus Coaching', 'Time timer'])
  assert.deepEqual(paid.picks[0].mentions, ['ADHD'])
})

test('nothing to match on asks nothing, and a search that fails is not “nothing matches”', async () => {
  const quiet = hub()
  assert.deepEqual(await pitPicks(quiet.search, []), { basis: [], picks: [] })
  assert.deepEqual(quiet.asked, [])
  await assert.rejects(pitPicks(hub({ down: true }).search, ['adhd']))
})

test('the route reads their own plan and town, never private norms', async () => {
  const code = readFileSync(new URL('../app/api/pit-stop/route.ts', import.meta.url), 'utf8')
  assert.doesNotMatch(code + readFileSync(new URL('./pitPicks.ts', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, ''), /private_norms|service_role|createAdminClient|llm|openai|gemini/i)
  let user = null, sent
  const route = {}
  const deps = { 'next/server': { NextResponse: Response }, '@/lib/supabase/server': { createServerSupabase: () => ({ auth: { getUser: async () => ({ data: { user } }) },
    from: (table) => { assert.equal(table, 'profiles'); const q = { select: () => q, eq: (k, v) => { assert.equal(v, 'ada'); return q }, maybeSingle: async () => ({ data: { location: { city: 'Toronto', province: 'ON' } } }) }; return q } }) },
  '@/lib/activePath': { activePathRow: async (_, owner) => { assert.equal(owner, 'ada'); return { payload: { userProfile: { barrierTypes: ['ADHD'], audience: 'self' } } } } },
  '@/lib/directoryAnswer': { homePlace: () => 'Toronto, ON' }, '@/lib/hubSearch': { hubSearch: 'search' },
  '@/lib/pitPicks': { planNeeds, pitPicks: async (...args) => { sent = args; return { basis: ['ADHD'], picks: [] } } } }
  new Function('exports', 'require', ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(route, (name) => deps[name] ?? assert.fail(name))
  assert.equal((await route.GET()).status, 401)
  user = { id: 'ada', is_anonymous: true }
  assert.equal((await route.GET()).status, 401)
  user = { id: 'ada' }
  const got = await (await route.GET()).json()
  assert.deepEqual([got.owner, got.plan, got.basis], ['ada', true, ['ADHD']])
  assert.deepEqual(sent, ['search', ['adhd'], 'Toronto, ON', undefined])
})

test('the shelf calls picks matched only when they are', async () => {
  const load = (file, deps) => { const out = {}; new Function('exports', 'require', ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'),
    { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText)(out, (name) => deps[name] ?? assert.fail(name)); return out }
  const shelf = load('../app/components/PitPicks.tsx', { react, 'react/jsx-runtime': jsx, 'next/link': { default: 'a' }, 'lucide-react': { ExternalLink: () => null },
    '@/lib/serviceHub': { goHubHref: (path) => `/go?next=${encodeURIComponent(path)}` }, '../context/AuthContext': { useAuth: () => ({}) } })
  const show = (answer, signedIn = true, query = '') => renderToStaticMarkup(createElement(shelf.Shelf, { signedIn, answer, query, retry() {} }))
  const matched = await pitPicks(hub().search, ['adhd'], 'Toronto, ON')
  const html = show({ ...matched, owner: 'ada', plan: true })
  assert.match(html, /Matched to your plan/)
  assert.match(html, /<span>Mentions:<\/span> <span><span>ADHD<\/span><\/span>/)
  assert.match(html, /next=%2Fresources%2F/)
  assert.match(html, /next=%2Fshop%2F/)
  assert.match(show({ ...matched, owner: 'ada', plan: true }, true, 'calm'), /Calm Minds[^]*$/)
  assert.doesNotMatch(show({ ...matched, owner: 'ada', plan: true }, true, 'calm'), /Focus Coaching/)
  for (const answer of [{ basis: [], picks: [], plan: true }, { basis: [], picks: [], plan: false }, { basis: ['ADHD'], picks: [], plan: true }, null, undefined]) {
    const plain = show(answer && { ...answer, owner: 'ada' })
    assert.doesNotMatch(plain, /Matched to your plan|personali[sz]ed/i)
  }
  assert.doesNotMatch(show(undefined, false), /Matched/)
  assert.match(show(null), /couldn’t check[^]*Try again/)
  // The page claims nothing more than the shelf does, and the default list has no paid therapy app.
  assert.doesNotMatch(readFileSync(new URL('../app/pit-stop/PitStop.tsx', import.meta.url), 'utf8'), /personali[sz]ed|pit_stop_tools/i)
  assert.doesNotMatch(readFileSync(new URL('../../backend/core/autogen_orchestrator.py', import.meta.url), 'utf8'), /betterhelp/i)
})
