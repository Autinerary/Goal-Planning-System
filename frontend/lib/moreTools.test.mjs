import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'
import { hubPool } from './hubPool.ts'
import * as milestoneTools from './milestoneTools.ts'
import * as moreTools from './moreTools.ts'
import { US_STATES } from './usStates.js'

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

test('only proven offers get a price on the added tool; “usually free” is a rank and a label, never a price', () => {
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
  assert.deepEqual(tools.map(t => [t.resourceId, ...costRank(t)]), [
    ['free', 0, 0], ['backfilled', 1, 0], ['guess', 1, 0], ['vendor', 2, 3.5], ['listed', 2, 12.25], ['paid', 3, 0],
    ['pennies', 4, 0], ['contradictory', 4, 0], ['unattributed', 4, 0],
  ])
  const by = Object.fromEntries(tools.map(t => [t.resourceId, t]))
  assert.equal(priceLabel(by.free), 'Free')
  assert.equal(by.vendor.sourceType, 'vendor')
  assert.equal(by.vendor.currency, 'EUR')
  assert.equal(by.listed.url, `${hubUrl}resources/listed`)
  assert.equal(by.listed.costSource, 'listed')
  assert.equal(by.listed.currency, 'GBP')
  assert.equal(priceLabel(by.paid), 'Paid · price not listed')
  for (const [ids, label] of [[['backfilled', 'guess'], 'Usually free, check first'],
    [['pennies', 'contradictory', 'unattributed'], 'Cost not confirmed · ask the provider']]) {
    for (const t of ids.map(id => by[id])) {
      assert.equal(t.price, null)
      assert.equal(t.costType, null)
      assert.equal(priceLabel(t), label)
    }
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
  assert.deepEqual(tools.map(costRank), [[2, 12.25], [1, 0], [3, 0], [4, 0]])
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

test('a state written two ways is one state, and a town decides where nothing else can', () => {
  // As the planner has it (backend/tests/test_tool_place.py).
  const at = (city, province, country, extra) => row(`${city}-${province}`, { delivery: 'in_person', location: { city, province, country }, ...extra })
  const area = (listing, place) => rankMore([listing], step, options(place)).length ? serviceArea(listing, place) : null
  const newYork = { city: 'New York', province: 'New York', country: 'United States', lat: 40.71, lng: -74.01 }
  assert.equal(area(at('New York', 'NY', 'US'), newYork), 'nearby')
  assert.equal(area(at('Newark', 'NJ', 'US', { geo_lat: 40.74, geo_lng: -74.17 }), newYork), null, 'another state')
  assert.equal(area(at('Detroit', 'MI'), { city: 'Detroit', province: 'Michigan', country: 'United States' }), 'nearby', 'the state and no country')
  assert.equal(area(at('Detroit', 'MI'), { city: 'Windsor', province: 'ON' }), null)
  assert.equal(area(at('Sydney', 'NSW', 'Australia'), { city: 'Sydney', province: 'New South Wales', country: 'Australia' }), 'nearby')
  assert.equal(area(at('Parramatta', 'NSW', 'Australia', { geo_lat: -33.81, geo_lng: 151 }), { city: 'Sydney', province: 'New South Wales', country: 'Australia', lat: -33.87, lng: 151.21 }), 'nearby')
  assert.equal(area(at('Dubbo', 'NSW', 'Australia', { geo_lat: -32.24, geo_lng: 148.6 }), { city: 'Sydney', province: 'New South Wales', country: 'Australia', lat: -33.87, lng: 151.21 }), null)
  const planner = JSON.parse(readFileSync(new URL('../../backend/core/data/us_states.json', import.meta.url), 'utf8'))
  assert.deepEqual(US_STATES, planner)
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

test('near, online and country-wide services count, and with no place saved only what works from anywhere', () => {
  // The planner has the same cases (backend/tests/test_tool_grounding.py).
  const centres = { toronto: [43.65, -79.38], mississauga: [43.59, -79.64], ottawa: [45.42, -75.69], barrie: [44.39, -79.69] }
  const townOf = ({ city, country }) => country === 'CA' && centres[city] ? { lat: centres[city][0], lng: centres[city][1], region: 'ON' } : undefined
  const at = (city, province, delivery, extra) => ({ delivery, location: { city, province }, ...extra })
  const pool = [
    row('near', at('Toronto', 'Ontario', 'in_person')), row('far', at('Ottawa', 'Ontario', 'in_person')),
    row('far-online', at('Ottawa', 'Ontario', 'both')), row('other-province', at('Vancouver', 'BC', 'online')),
    row('anywhere', { delivery: 'online', location: { country: 'Canada' } }), row('province-wide', { location: { province: 'ON' } }),
    row('country-wide', { location: { country: 'Canada' } }), row('abroad', { delivery: 'online', location: { country: 'US' } }),
  ]
  const found = place => Object.fromEntries(pool.map(r => [r.id, rankMore([r], step, { ...options(place), townOf })[0] && serviceArea(r, place, townOf)]).filter(([, area]) => area))
  const inOntario = { near: 'nearby', 'far-online': 'online', anywhere: 'online', 'province-wide': 'broader', 'country-wide': 'broader' }
  assert.deepEqual(found({ city: 'Mississauga', province: 'ON' }), inOntario)
  // Only a city and a country: the town list gives the province, so nothing from BC.
  assert.deepEqual(found({ city: 'Mississauga', country: 'Canada' }), inOntario)
  assert.deepEqual(found({ city: 'Barrie', province: 'ON', lat: 44.39, lng: -79.69 }), { ...inOntario, near: 'broader' })
  for (const nowhere of [null, {}, { city: '' }]) {
    assert.deepEqual(found(nowhere), { 'far-online': 'online', 'other-province': 'online', anywhere: 'online', 'country-wide': 'broader', abroad: 'online' })
  }
  // A town that could be in two countries is not enough for “in your town”.
  assert.equal(found({ city: 'Toronto' }).near, undefined)
  // A place that contradicts itself still gets nothing.
  assert.deepEqual(found({ city: 'Toronto', province: 'Ontario', country: 'GB' }), {})
  // Where each one is goes with it; the person's own place never does.
  const added = rankMore(pool, step, { ...options({ city: 'Mississauga', province: 'ON', lat: 43.59, lng: -79.64 }), townOf })
  assert.deepEqual(added.filter(t => t.resourceId !== 'province-wide').map(t => [t.resourceId, t.place, t.online]), [
    ['near', 'Toronto, Ontario', false], ['far-online', 'Ottawa, Ontario', true], ['anywhere', 'Canada', true], ['country-wide', 'Canada', false]])
  assert.doesNotMatch(JSON.stringify(added), /Mississauga|43\.59|"(lat|lng|area|wide|delivery)"/)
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
    '@/lib/islandPlan': { islandPlan: () => ({ steps:[{ ...step,id:'study' }] }) },
    '@/lib/directoryAnswer': { directoryForStep: () => null, homePlace: () => undefined },
    '@/lib/hubSearch': { hubSearch: () => assert.fail('not a directory step') },
    '@/lib/requests': { isPlace: () => false, howToRequest: () => 'email' },
    '@/lib/signups': { SIGNUP_ON: true }, '@/lib/signupServer': { userFrom: () => user }, '@/lib/townCentre': { townOf: () => undefined },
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