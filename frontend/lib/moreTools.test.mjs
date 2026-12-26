import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'
import { hubPool } from './hubPool.ts'
import * as milestoneTools from './milestoneTools.ts'
import * as moreTools from './moreTools.ts'

const { costRank, priceLabel } = milestoneTools
const { localServices, personPlace, rankMore, serviceArea, toPlanTool } = moreTools
const step = { name: 'Find study coaching' }
const hubUrl = 'https://hub.example/'
const options = place => ({ place, hubUrl, ratings: new Map(), norms: [], exclude: new Set(), limit: 10, student: false, reachable: () => true })
const row = (id, extra = {}) => ({
  id, name: 'Study coaching', description: 'Weekly study coaching', category: 'Organization', tags: [],
  status: 'approved', cost_type: null, price: null, ...extra,
})
const direct = { source_type: 'operator', cost_source: 'listed', currency: 'GBP' }

test('only proven offers get a cost rank and a price on the added tool', () => {
  const pool = [
    row('backfilled', { ...direct, cost_type: 'free', price: 0, source_ref: 'operator:imported' }),
    row('pennies', { ...direct, price: '0.01', import_batch: 'curated-import' }),
    row('guess', { ...direct, cost_source: 'usual', cost_type: 'free' }),
    row('contradictory', { ...direct, cost_type: 'free', price: 8 }),
    row('unattributed', { price: 0 }),
    row('paid', { ...direct, cost_type: 'paid' }),
    row('listed', { ...direct, price: '12.25', website: 'https://unchecked.example' }),
    row('vendor', { kind: 'product', source_type: 'vendor', price: '3.50', currency: 'EUR' }),
    row('free', { ...direct, cost_type: 'free' }),
    row('pending', { ...direct, status: 'pending', price: 0 }),
  ]
  const tools = rankMore(pool, step, options(null))
  assert.deepEqual(tools.map(t => t.resourceId), ['free', 'vendor', 'listed', 'paid', 'backfilled', 'pennies', 'guess', 'contradictory', 'unattributed'])
  assert.deepEqual(tools.slice(0, 4).map(costRank), [[0, 0], [1, 3.5], [1, 12.25], [2, 0]])
  assert.equal(priceLabel(tools[0]), 'Free')
  assert.equal(tools[1].sourceType, 'vendor')
  assert.equal(tools[1].currency, 'EUR')
  assert.equal(tools[2].url, `${hubUrl}resources/listed`)
  assert.equal(tools[2].costSource, 'listed')
  assert.equal(tools[2].currency, 'GBP')
  assert.equal(priceLabel(tools[3]), 'Paid · price not listed')
  for (const t of tools.slice(4)) {
    assert.deepEqual(costRank(t), [3, 0])
    assert.equal(t.price, null)
    assert.equal(t.costType, null)
    assert.equal(priceLabel(t), 'Cost not confirmed · ask the provider')
  }
  assert.doesNotMatch(JSON.stringify(tools), /source_?ref|import_?batch|unchecked\.example/i)
  assert.equal(rankMore(pool, step, { ...options(null), limit: 1 })[0].resourceId, 'free')
})

test('both approved resource queries load the origin evidence before caching prices', async () => {
  const resources = [
    row('real', { ...direct, price: '12.25' }),
    row('ref', { ...direct, source_ref: 'operator:example', price: 0, cost_type: 'free' }),
    row('batch', { ...direct, import_batch: 'batch-id', price: '0.01', cost_type: 'paid' }),
    row('unapproved', { ...direct, status: 'pending', price: 0 }),
    row('rated', { ...direct, source_type: 'open_data', source_ref: 'data:example', price: 0 }),
    row('removed', { ...direct, source_type: 'open_data', status: 'rejected', price: 0 }),
  ]
  const admin = { from(table) {
    if (table === 'ratings') return { select: () => ({ range: () => ({ data: ['rated', 'removed'].map(resource_id => ({ resource_id, overall_score: 4 })) }) }) }
    assert.equal(table, 'resources')
    let data = resources
    return {
      select(columns) {
        const keys = columns.split(',').map(s => s.trim())
        assert.deepEqual(new Set(keys), new Set(('id name description category tags age_ranges cost_type cost_source price currency ' +
          'contact_info is_first_party location geo_lat geo_lng delivery status source_url source_type source_ref import_batch').split(' ')))
        data = data.map(r => Object.fromEntries(keys.map(k => [k, r[k] ?? null])))
        return this
      },
      eq(k, v) { data = data.filter(r => r[k] === v); return this },
      limit(n) { return { data: data.slice(0, n) } },
      in(k, ids) { return { data: data.filter(r => ids.includes(r[k])) } },
    }
  } }
  const { pool, ratings } = await hubPool(admin)
  assert.deepEqual(pool.map(r => r.id), ['real', 'ref', 'batch', 'rated'])
  assert.equal(pool[1].source_ref, 'operator:example')
  assert.equal(pool[2].import_batch, 'batch-id')
  assert.equal(pool[3].source_type, 'open_data')
  assert.equal(ratings.get('rated').count, 1)
  assert.deepEqual(pool.map(r => [r.price, r.cost_type]), [[12.25, 'paid'], [null, null], [null, null], [null, null]])
  const tools = pool.map(r => toPlanTool(r, hubUrl))
  assert.equal(tools[0].currency, 'GBP')
  assert.deepEqual(tools.map(costRank), [[1, 12.25], [3, 0], [3, 0], [3, 0]])
  assert.doesNotMatch(JSON.stringify(tools), /source_?ref|import_?batch|data:example|batch-id/i)
})

const england = { city: 'London', country: 'England', lat: 51.5, lng: -0.12 }
const ontario = { city: 'London', province: 'ON', country: 'Canada' }
const london = row('gb', { location: { city: 'London', region: 'England', country_code: 'GB' } })
const canadian = row('ca', { location: { city: 'London', province: 'Ontario' } })

function expectMatches(pool, place, ids, limit = 10) {
  const opts = { ...options(place), limit }
  assert.deepEqual(localServices(pool, step, opts).map(r => r.id), ids)
  assert.deepEqual(rankMore(pool, step, opts).map(t => t.resourceId), ids)
}

test('country and region checks precede distance, delivery and shortlist limits', () => {
  const wrong = Array.from({ length: 12 }, (_, i) => row(`wrong-${i}`, {
    ...direct, price: 0, location: i % 2 ? ontario : canadian.location,
    delivery: i % 3 ? 'in_person' : 'online', geo_lat: england.lat, geo_lng: england.lng,
  }))
  const place = personPlace(null, england)
  expectMatches([...wrong, london], place, ['gb'], 1)
  for (const r of wrong) assert.equal(serviceArea(r, place), 'broader')
  assert.equal(serviceArea(london, place), 'nearby')
  expectMatches([london, canadian], personPlace(ontario, england), ['ca'])
  expectMatches([london, canadian], { city: 'London', province: 'England' }, ['gb'])
  expectMatches([london, canadian], { city: 'London', province: 'ON' }, ['ca'])
  const brazil = { city: 'São Paulo', state: 'SP', country: 'Brasil' }
  const same = row('br', { location: { municipality: 'Sao Paulo', state: 'SP', countryCode: 'BR' } })
  expectMatches([same, row('different', { location: { ...brazil, state: 'RJ' } })], brazil, ['br'])
  assert.equal(serviceArea(same, brazil), 'nearby')
})

test('unknown or contradictory addresses do not establish local or national eligibility', () => {
  const uncertain = [null, {}, { city: 'London' }, { country: 'GB' }, { city: 'London', country: 'unknown' },
    { ...england, province: 'Ontario' }, { ...england, countryCode: 'CA' }]
    .map((location, i) => row(`unknown-${i}`, { location, geo_lat: england.lat, geo_lng: england.lng }))
  expectMatches(uncertain, england, [])
  for (const r of uncertain) assert.equal(serviceArea(r, england), 'broader')
  expectMatches([canadian, london], { ...england, country: 'unknown' }, [])
  expectMatches([canadian, london], personPlace({ ...england, country: 123 }, ontario), [])
  const remote = row('online', { delivery: 'online', location: { country: 'United Kingdom' } })
  expectMatches([remote, row('missing', { delivery: 'online' })], england, ['online'])
  assert.equal(serviceArea(remote, england), 'online')
  assert.equal(serviceArea(row('unscoped'), null), 'broader')
  assert.equal(serviceArea(row('unscoped'), { city: 'London', province: 'ON' }), 'broader')
})

test('both path routes use the account or saved place, even for the plan’s sixth pick', async () => {
  const id = n => `00000000-0000-4000-8000-00000000000${n}`
  const base = milestoneTools.toolsFromRecs(Array.from({ length: 6 }, (_, i) => ({
    id: `sh_${id(i + 1)}`, name: 'Study coaching', ...direct, price: i === 5 ? '0.01' : 0,
  })), step)
  const pool = [
    { ...canadian, id: id(6), ...direct, price: 0, source_ref: 'operator:imported' },
    { ...london, id: id(7), ...direct, price: '12.25', website: 'https://unchecked.example' },
  ]
  const user = { id: 'owner' }
  const payload = { userProfile: { location: england }, toolEdits: { study: { removed: [id(1)], added: [] } } }
  let profile = null, saved
  const admin = { from(table) {
    assert.equal(table, 'profiles')
    return {
      select() { return this },
      eq(k, value) { assert.deepEqual([k, value], ['id', user.id]); return this },
      maybeSingle: () => ({ data: profile }),
    }
  } }
  const modules = {
    'next/server': { NextResponse: Response }, '@/lib/milestoneTools': milestoneTools, '@/lib/moreTools': moreTools,
    '@/lib/supabase/admin': { createAdminClient: () => admin },
    '@/lib/supabase/server': { createServerSupabase: () => ({ auth: { getUser: () => ({ data: { user } }) } }) },
    '@/lib/activePath': {
      activePathRow: () => ({ path_id: 'p', payload }), planMilestones: () => [{ ...step, id: 'study' }], planTools: () => base,
      updateActivePath: (_admin, _owner, _path, change) => (saved = change(payload)),
    },
    '@/lib/hubPool': { hubPool: () => ({ pool, ratings: new Map() }) },
    '@/lib/requests': { isPlace: () => false, howToRequest: () => 'email' },
    '@/lib/signups': { SIGNUP_ON: true }, '@/lib/signupServer': { userFrom: () => user },
  }
  const load = name => {
    const source = readFileSync(new URL(`../app/api/me/path/${name}/route.ts`, import.meta.url), 'utf8')
    const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } })
    const route = {}
    new Function('exports', 'require', outputText)(route, key => { assert.ok(Object.hasOwn(modules, key), key); return modules[key] })
    return route
  }
  const { GET } = load('services'), { POST } = load('tools')
  for (const [account, expected, price] of [[null, id(7), 12.25], [{ location: ontario }, id(6), null]]) {
    profile = account
    const services = await (await GET({ nextUrl: new URL('https://example.invalid/?milestone=study') })).json()
    assert.deepEqual(services.services.map(s => [s.id, s.area]), [[expected, 'nearby']])
    const result = await (await POST({ json: async () => ({ action: 'more', milestoneId: 'study' }) })).json()
    assert.equal(result.added.resourceId, expected)
    assert.equal(result.added.price, price)
    assert.equal(saved.toolEdits.study.added[0].price, price)
    assert.deepEqual(saved.toolEdits.study.removed, [id(1)])
    assert.doesNotMatch(JSON.stringify([services, result]), /unchecked\.example|operator:imported|"lat"|"lng"/)
  }
})