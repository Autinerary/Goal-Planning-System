import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import * as support from './support.ts'
import * as words from './words.ts'

const question = 'Black neurodivergent student support'
const required = support.supportNeeds(question)
const appropriate = { id: 'a', name: 'Learning centre', category: 'Support group', description: 'Peer support for Black students with ADHD', cost_type: 'free' }
const unrelated = [
  { id: '1', name: 'Blacksmith’s Bistro', category: 'Restaurant' },
  { id: '2', name: 'Black Forest Fine Dining', description: 'Student discount' },
  { id: '3', name: 'Black Dog Cafe', description: 'We support Black neurodivergent students' },
  { id: '4', name: 'Blacksmith Foundation', description: 'Neurodivergent student support' },
  { id: '5', name: 'Black Dog Foundation', description: 'Free ADHD support for students' },
  { id: '6', name: 'Community office', description: 'Support for Black students' },
  { id: '7', name: 'Dr. Black', category: 'Student support', description: 'ADHD assessments' },
]

test('requires audience, student, disability and service evidence together, not a name substring', () => {
  assert.deepEqual(required, ['black', 'student', 'neuro', 'support'])
  assert.deepEqual(support.supportNeeds('Support for neurodivergent BLACK students'), required)
  assert.deepEqual(support.supportNeeds('Blacksmith’s Bistro'), [])
  assert.deepEqual(support.supportNeeds('Black Dog Cafe'), [])
  for (const r of unrelated) assert.equal(support.matchesSupport(r, required), false, r.name)
  assert.ok(support.matchesSupport(appropriate, required))
  assert.ok(support.matchesSupport({ name: 'Black Neurodivergent Student Support' }, required))
  for (const description of ['Support for Black–neurodivergent students', 'Support for neurodivergent Black students', 'Peer support for Black and neurodivergent students']) {
    assert.ok(support.matchesSupport({ description }, required))
  }
  assert.equal(support.matchesSupport(appropriate, support.supportNeeds('Black autistic students')), false)
  const needs = support.supportNeeds('Black student with ADHD and no money')
  assert.ok(support.matchesSupport(appropriate, needs))
  assert.equal(support.matchesSupport({ ...appropriate, cost_type: 'paid' }, needs), false)
  assert.equal(support.matchesSupport({ ...appropriate, cost_source: 'usual' }, needs), false)
  assert.equal(support.matchesSupport({ ...appropriate, price: 45 }, needs), false)
  assert.equal(support.matchesSupport(appropriate, support.supportNeeds('', ['student_language'])), false)
  assert.ok(support.matchesSupport(appropriate, support.supportNeeds('', ['black_neuro_students', 'adhd_affordability'])))
})

test('the browser rejects a whole damaged or mismatched support page rather than displaying a partial count', () => {
  const valid = data => support.completeSearchPage(data, required, 1, 20)
  assert.ok(valid({ results: [], total: 0 }))
  assert.ok(valid({ results: [appropriate], total: 1, productCount: 0, page: 1, pageSize: 20 }))
  assert.ok(support.completeSearchPage({ results: [], total: 1 }, required, 2, 20))
  assert.ok(support.completeSearchPage({ results: [unrelated[0]], total: 1 }, [], 1, 20))
  const within = (distance, cost_source = 'listed') => support.completeSearchPage(
    { results: [{ ...appropriate, distance, cost_source }], total: 1 }, required, 1, 20, { maxDistance: 5, costType: 'free' })
  for (const distance of [0, 3.5, 5]) assert.ok(within(distance))
  for (const distance of [undefined, null, '3', -1, 5.01, Infinity]) assert.equal(within(distance), false)
  assert.equal(within(0, 'usual'), false)
  for (const row of [null, {}, { ...appropriate, id: '  ' }, { ...appropriate, name: '' }, { ...appropriate, kind: 'product' },
    { ...appropriate, category: [] }, { ...appropriate, description: {} }, ...unrelated]) {
    assert.equal(valid({ results: [row], total: 1 }), false)
  }
  for (const data of [null, {}, { total: 0 }, { total: 1, results: [] }, { total: -1, results: [] },
    { total: 2, results: [appropriate, appropriate] }, { total: 1, results: [appropriate], productCount: 1 },
    { total: 1, results: [appropriate], page: 2 }, { total: 1, results: [appropriate], pageSize: 50 }]) assert.equal(valid(data), false)
})

// Run the actual HTTP handler, word parser and search engine against a tiny
// catalogue. The fake database deliberately returns false positives, like
// the substring prefilter. No Next runtime, AI, auth or database connection.
function load(path, modules) {
  const src = readFileSync(new URL(path, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } })
  const exports = {}
  new Function('exports', 'require', outputText)(exports, id => modules[id] ?? {})
  return exports
}

test('normal, AI, exact and combined-filter searches count vetted rows before paging; no fallback calls', async t => {
  const near = { ...appropriate, location: { lat: 43.65, lng: -79.38 } }
  const far = { ...appropriate, id: 'b', location: { lat: 44.31, lng: -78.32 } }
  let catalogue = [...unrelated, near, far]
  let reportedCount, missingDetails = false, truncatePage = false
  const forbidden = []
  const unexpected = label => () => { forbidden.push(label); throw Error(label) }
  const client = {
    auth: { getUser: async () => ({ data: { user: null } }) },
    rpc: unexpected('ordinary RPC'),
    from(table) {
      const data = table === 'resources' ? catalogue : []
      return {
        select() { return this }, eq() { return this }, or() { return this }, order() { return this },
        in(key, ids) { return { data: missingDetails ? [] : data.filter(r => ids.includes(r[key])) } },
        range(from, to) {
          const count = table === 'resources' && reportedCount !== undefined ? reportedCount : data.length
          return { count, data: data.slice(from, to + 1 - (truncatePage && from > 0 ? 1 : 0)) }
        },
      }
    },
  }
  const server = { createClient: () => client }
  const deps = {
    './server': server, './admin': { createAdminClient: () => client }, '@/lib/supabase/server': server,
    '@/lib/search/support': support, '@/lib/search/words': words, './words': words,
    '@/lib/cache/shared': { sharedCache: () => (_, get) => get(), cacheKey: JSON.stringify },
    '@/lib/moderation/queue': { heldForReview: async () => new Set() },
    '@/lib/ratings/raterContext': { loadRaterContext: async () => new Map() },
    '@/lib/supabase/vector-queries': { semanticResourceSearch: unexpected('semantic') },
    '@/lib/search/products': { searchProducts: unexpected('products') },
    '@/lib/llm': { isLLMEnabled: unexpected('AI') }, './places.json': { default: [] },
    '@/lib/search/keywordFilters': { keywordGroupsFor: () => [] },
    '@/lib/filters/tags': { SERVICE_AGES: [], tagGroupsFor: () => [], wantsLocalGroups: () => false },
    'next/server': { NextResponse: Response },
  }
  const search = load('../supabase/queries.ts', deps)
  const { GET } = load('../../app/api/search/route.ts', { ...deps, '@/lib/supabase/queries': search, '@/lib/search/understand': load('./understand.ts', deps) })
  const request = args => GET({ nextUrl: { searchParams: new URLSearchParams({ q: question, include: 'products', ...args }) } })
  const run = async args => {
    const response = await request(args)
    assert.equal(response.status, 200)
    return response.json()
  }
  for (const mode of [{}, { exact: '1' }, { ai: '1', drop: 'norm:adhd' }, { q: '', conditions: 'black_neuro_students' }]) {
    const result = await run({ ...mode, pageSize: '1', page: '2' })
    assert.equal(result.total, 2)
    assert.deepEqual(result.results.map(r => r.id), ['b'])
  }
  assert.deepEqual((await run({ near: '43.87,-79.22', maxDistance: '50' })).results.map(r => r.id), ['a'])
  for (const near of ['', ',', '90.1,0']) {
    const response = await request({ near, maxDistance: '50' })
    assert.equal(response.status, 422)
    assert.equal((await response.json()).code, 'location_required')
  }
  catalogue = [{ ...appropriate, location: { lat: 0, lng: 0 } }, { ...far, location: null }]
  assert.deepEqual((await run({ near: '0,0', maxDistance: '5' })).results.map(r => r.id), ['a'])
  catalogue = [near, { ...far, price: 25 }, { ...near, id: 'c', cost_source: 'usual' }, { ...near, id: 'd', price: 0, cost_type: null }]
  assert.deepEqual((await run({ cost: 'free' })).results.map(r => r.id), ['a', 'd'])
  assert.deepEqual((await run({ cost: 'paid' })).results.map(r => r.id), ['b'])
  catalogue = unrelated
  assert.equal((await run({ ai: '1' })).total, 0)
  assert.deepEqual(await search.getSearchSuggestions(question), [])
  const log = t.mock.method(console, 'error', () => {})
  for (reportedCount of [0, null, catalogue.length + 1, 20_001]) assert.equal((await request({})).status, 500)
  reportedCount = undefined
  catalogue = [...Array.from({ length: 1000 }, (_, i) => ({ ...unrelated[0], id: `brand-${i}` })), near]
  assert.deepEqual((await run({})).results.map(r => r.id), ['a'], 'a valid service after the first candidate page still counts')
  truncatePage = true
  assert.equal((await request({})).status, 500, 'truncated second page is not zero matches')
  truncatePage = false
  catalogue = [near, near]
  assert.equal((await request({})).status, 500)
  catalogue = [near]
  missingDetails = true
  assert.equal((await request({})).status, 500)
  assert.equal(JSON.stringify(log.mock.calls.map(c => c.arguments)).includes(question), false)
  assert.deepEqual(forbidden, [])
})