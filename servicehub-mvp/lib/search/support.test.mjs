import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import * as support from './support.ts'
import * as words from './words.ts'

const question = 'Black neurodivergent student support'
const required = support.supportNeeds(question)
const appropriate = { id: 'a', name: 'Learning centre', category: 'Support group', description: 'Peer support for Black students with ADHD', cost_type: 'free', source_type: 'operator', cost_source: 'listed' }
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
  assert.equal(valid({ results: [{ ...appropriate, name: 'Study Inn' }], total: 1 }), false)
  assert.equal(support.completeSearchPage({ results: [appropriate], total: 1 }, required, 1, 20,
    { scope: support.placeScope('support in Lagos Nigeria') }), false)
  for (const row of [null, {}, { ...appropriate, id: '  ' }, { ...appropriate, name: '' }, { ...appropriate, kind: 'product' },
    { ...appropriate, category: [] }, { ...appropriate, description: {} }, ...unrelated]) {
    assert.equal(valid({ results: [row], total: 1 }), false)
  }
  for (const data of [null, {}, { total: 0 }, { total: 1, results: [] }, { total: -1, results: [] },
    { total: 2, results: [appropriate, appropriate] }, { total: 1, results: [appropriate], productCount: 1 },
    { total: 1, results: [appropriate], page: 2 }, { total: 1, results: [appropriate], pageSize: 50 }]) assert.equal(valid(data), false)
})

test('a distance limit alone requires measured, in-range listings and a complete page', () => {
  const library = { id: 'library', name: 'Town library', distance: 0 }
  const valid = (row, maxDistance = 0, total = 1) => support.completeSearchPage(
    { results: [row], total }, [], 1, 20, { maxDistance })
  assert.ok(valid(library))
  assert.ok(valid({ ...library, distance: 2 }, 2))
  for (const distance of [undefined, null, '0', -1, 0.01, Infinity]) assert.equal(valid({ ...library, distance }), false)
  assert.equal(valid({ ...library, kind: 'product' }), false)
  assert.equal(valid(library, 0, 2), false)
})

test('a numeric price limit alone needs a confirmed amount, not an estimate or missing price', () => {
  const valid = (row, limits) => support.completeSearchPage({ results: [row], total: 1 }, [], 1, 20, limits)
  const paid = { ...appropriate, cost_type: 'paid', price: 5 }
  assert.ok(valid(appropriate, { maxPrice: 0 }))
  assert.ok(valid(paid, { minPrice: 5, maxPrice: 5 }))
  assert.equal(valid(paid, { maxPrice: 0 }), false)
  assert.equal(valid({ ...paid, price: null }, { minPrice: 1 }), false)
  assert.equal(valid({ ...appropriate, cost_source: 'usual' }, { maxPrice: 0 }), false)
})

test('geography uses structured evidence across countries, and is independent of identity and audience', () => {
  for (const [q, city, country] of [['in Cape Town, South Africa', 'cape town', 'ZA'], ['near Christchurch New Zealand', 'christchurch', 'NZ'],
    ['em São Paulo Brasil', 'sao paulo', 'BR'], ['in Kofu Japan', 'kofu', 'JP'], ['in 新宿区 日本', '新宿区', 'JP'],
    ['in London England', 'london', 'GB'], ['in Port Harcourt Nigeria', 'port harcourt', 'NG'], ['in Medellín Colombia', 'medellin', 'CO']]) {
    const scope = support.placeScope(`ADHD help ${q}`)
    assert.deepEqual([scope?.city, scope?.country], [city, country], q)
    assert.ok(support.coversPlace({city, country}, scope))
    for (const bad of [{ city }, {city, country: 'Canada'}, {city: 'Markham', country}, null]) assert.ok(!support.coversPlace(bad, scope))
  }
  assert.ok(!support.placeScope('a walk near me'))
  assert.ok(!support.placeScope('help in person'))
  const accepts = (q, row) => support.matchesSupport(row, support.supportNeeds(q))
  assert.ok(accepts('TMU academic accommodation support', { name: 'Toronto Metropolitan University Academic Accommodation Support' }))
  assert.ok(!accepts('TMU academic accommodation support', { name: 'TMU Inn', description: 'Academic accommodation support' }))
  assert.ok(!accepts('academic accommodation support', {name: 'Riverside hotel', description: 'academic accommodation'}))
  assert.ok(!accepts('doctor in Ottawa', { name: 'Osteopath', category: 'clinic' }))
  const therapy = { ...appropriate, name: 'ADHD Therapy', category: 'Clinic' }
  assert.ok(accepts('low-cost ADHD therapy in Toronto', therapy))
  for (const change of [{ import_batch:'osm' }, { cost_source: 'usual' }, { source_type: 'community' }, { source_type: null }, { price: 300 }]) {
    assert.ok(!accepts('low-cost ADHD therapy in Toronto', { ...therapy, ...change }))
  }
  const siblings = { name: 'ADHD support group for siblings aged 4–18' }
  assert.ok(!accepts('ADHD support group for me', siblings))
  assert.ok(accepts('ADHD support group for siblings', siblings))
})

test('a place is not the next sentence, a pronoun or the first non-location cue', () => {
  for (const [query, city, country] of [
    ['I need ADHD support in Lagos Nigeria. I cannot afford an assessment and have a long commute', 'lagos', 'NG'],
    ['ADHD support in Lagos, NG for adults', 'lagos', 'NG'],
    ['Help in person in Lagos Nigeria', 'lagos', 'NG'],
    ['Support near me in London, England, please', 'london', 'GB'],
    ['Find a clinic in the US', '', 'US'], ['ADHD support in US', '', 'US'],
    ['Support in the United States for students', '', 'US'], ['Support in Mumbai, IN', 'mumbai', 'IN'],
    ['Support in London ON', 'london', 'CA'], ['Support in Port of Spain, Trinidad and Tobago', 'port of spain', 'TT'],
  ]) {
    const scope = support.placeScope(query)
    assert.deepEqual([scope?.city, scope?.country], [city, country], query)
    assert.ok(!support.coversPlace({ city: 'Markham', country: 'Canada' }, scope), query)
  }
  for (const q of ['a pool near us', 'help in the morning', 'support in person']) assert.equal(support.placeScope(q), undefined, q)
  assert.equal(support.coversPlace({ city: 'London', country: 'UK', country_code: 'CA' }, support.placeScope('in London England')), false)
  for (const [query, city, state, country] of [['support in Sydney NSW Australia', 'Sydney', 'NSW', 'AU'],
    ['New York, NY, US', 'New York', 'NY', 'US']]) {
    const scope = support.placeScope(query)
    assert.ok(support.coversPlace({ city, state, country }, scope))
    assert.ok(!support.coversPlace({ city, state: 'other', country }, scope))
    assert.ok(!support.coversPlace({ city, state, country: 'Canada' }, scope))
  }
})

test('activities are not support clinics and self-support is not restricted to relatives or children', () => {
  const pool = 'quiet pool in Kitchener for an adult with ADHD'
  assert.deepEqual(support.supportNeeds(pool), [])
  assert.deepEqual(support.supportNeeds('a quiet pool for my autistic son near Kitchener'), [])
  assert.deepEqual(support.supportNeeds('autismo São Paulo Brasil'), ['autism', 'support'])
  const self = support.supportNeeds('ADHD support in Lagos Nigeria')
  for (const row of [{ name: 'ADHD support group for siblings of all ages' }, { name: 'ADHD support group', age_ranges: ['teens_13_17'] },
    { name: 'ADHD support group', tags: ['parent_support'] }]) assert.equal(support.matchesSupport(row, self), false)
  assert.ok(support.matchesSupport({ name: 'ADHD support group for adults', description: 'Led by parents.' }, support.supportNeeds('ADHD support group for adults')))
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
  let details
  let useFilters = false, allowProfile = false
  const forbidden = []
  const unexpected = label => () => { forbidden.push(label); throw Error(label) }
  let user = null
  const client = {
    auth: { getUser: async () => ({ data: { user } }) },
    rpc: unexpected('ordinary RPC'),
    from(table) {
      if (table === 'profiles' && !allowProfile) return unexpected('foreign search read the saved Markham location')()
      let data = table === 'resources' ? catalogue.map(r => ({ status: 'approved', ...r })) : []
      return {
        select() { return this }, order() { return this }, single() { return { data: user } },
        eq(key, value) { if (useFilters) data = data.filter(r => r[key] === value); return this },
        or(filter) {
          if (!useFilters) return this
          // Each call is an AND; within a group any column/stem may match.
          const clauses = filter.split(',').map(term => {
            const match = /^(name|description|category)\.ilike\.%([^%]*)%$/.exec(term)
            assert.ok(match, term)
            return row => row[match[1]]?.toLowerCase().includes(match[2])
          })
          data = data.filter(row => clauses.some(test => test(row)))
          return this
        },
        in(key, ids) { return { data: missingDetails ? [] : data.filter(r => ids.includes(r[key])).map(r => details?.[r.id] ?? r) } },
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
  catalogue = [near, { ...far, cost_type: 'paid', price: 25 }, { ...near, id: 'c', cost_source: 'usual' }, { ...near, id: 'd', price: 0, cost_type: null },
    { ...near, id: 'e', import_batch: 'bulk' }, { ...near, id: 'f', source_type: 'community' }]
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
  missingDetails = false
  user = { id: 'synthetic', location: { city: 'Markham', country: 'Canada' } }
  for (const [q, city, country] of [
    ['ADHD support in Lagos Nigeria', 'Lagos', 'NG'], ['autism support in Lagos Nigeria', 'Lagos', 'Nigeria'],
    ['ADHD support in London England', 'London', 'UK'], ['ADHD support group in Mumbai India', 'Mumbai', 'India'],
    ['ADHD support in New York', 'New York', 'USA'], ['autism services in Sydney Australia', 'Sydney', 'AU'],
    ['autismo São Paulo Brasil', 'Sao Paulo', 'Brazil'],
  ]) {
    const right = { id: 'right', name: 'ADHD and autism support group', location: {city, country} }
    const wrong = { ...right, id: 'wrong', location: {city, province: 'Ontario', country: 'Canada'} }
    for (const mode of [{}, { ai: '1' }, { exact: '1' }, { drop: 'place', near: '43,-79' }]) {
      catalogue = [wrong, { ...wrong, id: 'missing', location:null }]
      assert.equal((await run({ q, ...mode })).total, 0, q)
      catalogue.push(right)
      const hit = await run({ q, ...mode, pageSize: '1' })
      assert.equal(hit.total, 1, q)
      assert.deepEqual(hit.results.map(r => r.id), ['right'], q)
      assert.ok(!hit.understood?.place)
    }
    assert.deepEqual(await search.getSearchSuggestions(q), [])
    assert.equal((await request({ q, maxDistance: '30' })).status, 422)
  }
  assert.equal(JSON.stringify(log.mock.calls.map(c => c.arguments)).includes(question), false)
  useFilters = true
  for (const [q, name, city, country] of [
    ['quiet pool in Kitchener for an adult with ADHD', 'Quiet swimming pool', 'Kitchener', 'CA'],
    ['ADHD support in Lagos Nigeria. I cannot afford an assessment and have a long commute', 'ADHD support', 'Lagos', 'NG'],
    ['autism support in Lagos Nigeria', 'Autistic peer support', 'Lagos', 'NG'],
    ['ADHD support in London England', 'ADHD support group', 'London', 'GB'],
    ['ADHD support group in Mumbai India', 'ADHD support group', 'Mumbai', 'IN'],
    ['ADHD support in New York', 'ADHD support group', 'New York', 'US'],
    ['autism services in Sydney Australia', 'Autism services', 'Sydney', 'AU'],
    ['autismo São Paulo Brasil', 'Apoio para autismo', 'São Paulo', 'BR'],
    ['low-cost ADHD therapy in Toronto', 'ADHD counselling', 'Toronto', 'Canada'],
    ['doctor in Ottawa', 'Family Medicine', 'Ottawa', 'Canada'],
    ['TMU academic accommodation support in Toronto Canada', 'Toronto Metropolitan University Disability Services', 'Toronto', 'CA'],
  ]) {
    const hit = { id: 'correct', name, location: { city, country }, source_type: 'operator', cost_type: 'free', cost_source: 'listed' }
    catalogue = [hit, { ...hit, id: 'old', status: 'rejected' }, { ...hit, id: 'elsewhere', location: { city: 'Markham', country: 'CA' } },
      { ...hit, id: 'unrelated', name: 'Hotel and pool supplies', location: { city: 'Ottawa', country: 'CA' } }]
    assert.deepEqual((await run({ q })).results.map(r => r.id), ['correct'], q)
  }
  allowProfile = true
  user.location = { city: 'Lagos', country: 'Nigeria', lat: 6.5, lng: 3.4 }
  const home = { id: 'home', name: 'ADHD support group', location: user.location }
  catalogue = [home, { ...home, id: 'away', location: { city: 'Toronto', country: 'CA' } }, { ...home, id: 'unknown', location: null }]
  for (const q of ['ADHD support', 'ADHD support near me']) {
    const page = await run({ q })
    assert.deepEqual(page.results.map(r => r.id), ['home'], q)
    assert.equal(page.you.country, 'Nigeria')
  }
  assert.deepEqual((await run({ q: 'ADHD support in Toronto Canada' })).results.map(r => r.id), ['away'])
  assert.deepEqual((await run({ q: 'ADHD support', maxDistance: '0' })).results.map(r => r.id), ['home'])

  const library = { id: 'central', name: 'Town library', location: { lat: 0, lng: 0 } }
  catalogue = [library, { ...library, id: 'nearby', location: { lat: 0.01, lng: 0 } },
    { ...library, id: 'unknown', location: null }, { ...library, id: 'far', location: user.location }]
  const radius = { q: 'library', maxDistance: '0' }
  assert.deepEqual((await run(radius)).results.map(r => r.id), ['far'], 'a saved point is used when none is specified')
  assert.equal((await request({ ...radius, near: '180,0' })).status, 422, 'a broken origin must not fall back to a different place')
  for (const exact of ['1', '']) {
    const hit = await run({ ...radius, near: '0,0', ai: '1', exact })
    assert.deepEqual(hit.results.map(r => [r.id, r.distance]), [['central', 0]])
    assert.deepEqual([hit.total, hit.radiusKm, hit.nearCount], [1, 0, 1])
    const page = await run({ ...radius, near: '0,0', maxDistance: '2', pageSize: '1', page: '2', exact })
    assert.deepEqual([page.total, ...page.results.map(r => r.id)], [2, 'nearby'])
  }
  user = null
  const noOrigin = await request(radius)
  assert.equal(noOrigin.status, 422, 'an ordinary radius search needs a valid starting point')
  assert.equal((await noOrigin.json()).code, 'location_required')
  details = { central: { ...library, location: { lat: 5, lng: 0 } } }
  assert.equal((await request({ ...radius, near: '0,0' })).status, 500, 'a changed map point invalidates the page')
  useFilters = false
  catalogue = [appropriate]
  details = { a: { ...appropriate, cost_type: 'paid', price: 10 } }
  assert.equal((await request({ q: '', maxPrice: '0' })).status, 500, 'a price change invalidates the page')
  assert.deepEqual(forbidden, [])
})