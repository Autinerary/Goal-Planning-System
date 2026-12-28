import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import React from 'react'
import runtime from 'react/jsx-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import * as pricing from './listingCost.js'
import * as tags from './filters/tags.ts'
import * as taxonomy from './filters/taxonomy.ts'
import * as words from './search/words.ts'
import * as support from './search/support.ts'
import * as worldPlace from './search/worldPlace.js'
import * as towns from './search/towns.js'
import * as team from './team.ts'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const provider = { source_type: 'operator', cost_source: 'listed', currency: 'CAD' }
const clinic = { id: 'example', name: 'Example Osteopath', category: 'Doctor', location: { city: 'Ottawa' }, status: 'approved' }
const ask = 'Cost not confirmed · ask the provider'
const seller = 'Price not confirmed · ask the seller'
const usd = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'USD' }).format(19.95)

test('independent deployments agree on cost provenance', () => {
  assert.equal(read('./listingCost.js'), read('../../frontend/lib/listingCost.js'))
})

test('approval, category, source freshness, a number and even imported listed costs are not offers', () => {
  const input = { ...clinic, ...provider, last_verified_at: '2026-01-01', source_url: 'https://example.invalid' }
  for (const origin of [
    ...[null, undefined, 'usual', 'scraped', 'estimated', 'unconfirmed', 'imported', 'unknown', 'LISTED'].map(cost_source => ({ cost_source })),
    ...[null, undefined, 'openstreetmap', 'open_data', 'scraped', 'other', 'community', 'news'].map(source_type => ({ source_type })),
    { source_ref: 'operator:example' }, { import_batch: 'curated-example' }, { sourceRef: 'osm:sample' }, { importBatch: 'loop-example' },
    { costSource: 'estimated' }, { sourceType: 'openstreetmap' },
  ]) {
    for (const cost of [{ cost_type: 'free' }, { price: 0 }, { cost_type: 'paid' }, { price: '19.95' }]) {
      const row = { ...input, ...origin, ...cost }
      assert.equal(pricing.listedCost(row), null)
      assert.equal(pricing.priceLabel(row), ask)
    }
  }
  for (const price of [null, '', ' ', false, [], {}, '0x0', '1e2', '-1', -1, NaN, Infinity, '4.567', '5 dollars']) {
    assert.equal(pricing.listedCost({ ...provider, price }), null)
  }
  for (const cost of [{ cost_type: 'free', price: 9 }, { cost_type: 'paid', price: '0.00' },
    { cost_type: 'free', price: ' ' }, { cost_type: 'anything', price: 0 }, { cost_type: 'free', costType: 'paid' }]) {
    assert.equal(pricing.listedCost({ ...provider, ...cost }), null)
  }
})

test('fees that go by income are neither free nor a price, and come after what is usually free', () => {
  const center = { category: 'Doctor', source_type: 'open_data', source_ref: 'hrsa:example', import_batch: 'us', tags: ['income_based_fees'], cost_type: null, price: null }
  const label = 'Fees based on income, ask first'
  assert.equal(pricing.priceLabel(center), label)
  assert.deepEqual(pricing.planCost(center), { price: null, costType: null, usualCost: 'income' })
  assert.equal(pricing.priceLabel(pricing.planCost(center)), label, 'and in a saved plan')
  assert.equal(pricing.fitsCost(center, 'free') || pricing.fitsCost(center, 'paid'), false)
  assert.equal(pricing.knownPrice(center), null)
  const park = { category: 'Park', cost_type: 'free' }, priced = { ...provider, price: 5, cost_type: 'paid' }
  const order = [clinic, priced, center, park].sort((a, b) => { const [x, y] = [pricing.costRank(a), pricing.costRank(b)]; return x[0] - y[0] || x[1] - y[1] })
  assert.deepEqual(order, [park, center, priced, clinic])
  // What a provider says it charges is better than a rule about its kind.
  assert.equal(pricing.priceLabel({ ...provider, cost_type: 'free', tags: ['income_based_fees'] }), 'Free')
})

test('real operator costs distinguish an explicit zero from a missing amount; no inferred currency', () => {
  assert.equal(pricing.priceLabel({ ...provider, cost_type: 'free', price: null }), 'Free')
  assert.equal(pricing.priceLabel({ ...provider, price: '0.00' }), 'Free')
  assert.equal(pricing.priceLabel({ ...provider, cost_type: 'paid' }), 'Paid · price not listed')
  assert.equal(pricing.priceLabel({ ...provider, price: '19.95', currency: 'USD' }), usd)
  assert.equal(pricing.priceLabel({ ...provider, price: 2.5 }), '$2.50')
  assert.equal(pricing.priceLabel({ ...provider, price: 2.5, currency: '???' }), '2.50 · confirm currency')
  assert.equal(pricing.priceLabel({ ...provider, tags: ['free_first_visit'] }), ask)
})

// Render the actual TSX in memory. Only presentation dependencies and synthetic
// data are supplied: no Next server, credentials, network or real catalogue.
const empty = () => null
function load(path, deps = {}, expose = '') {
  const source = read(path) + (expose ? `\nexport { ${expose} }` : '')
  const { outputText } = ts.transpileModule(source, { fileName: path, compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: false,
  } })
  const modules = {
    react: React, 'react/jsx-runtime': runtime, 'next/link': { default: 'a' }, 'lucide-react': new Proxy({}, { get: () => empty }),
    '@/lib/listingCost.js': pricing, '@/lib/filters/tags': tags, '@/lib/filters/taxonomy': taxonomy,
    '@/components/ui/safeUrl': { safeHref: () => null }, './CategoryIcon': { iconForCategory: () => empty },
    './GoogleMapsEmbed': { hasGoogleMapsEmbedKey: () => true }, '@/lib/maps/google-links': { isPrivatePlace: () => false, googleMapsHref: () => null },
    ...deps,
  }
  const result = {}
  new Function('exports', 'require', 'process', 'fetch', outputText)(result, id => modules[id] ?? { default: empty }, { env: {} }, () => assert.fail('network'))
  return result
}
const card = load('../components/resources/ResourceCard.tsx')
const detail = load('../components/resources/detail/ResourceContent.tsx')
const short = load('../components/agents/ShorthandView.tsx', { '@/components/resources/ResourceCard': card })
const render = (component, props) => renderToStaticMarkup(React.createElement(component, props))

test('Ottawa Doctor: cards, detail and shorthand never turn a category or import into a fee claim', () => {
  for (const fields of [
    { cost_source: 'usual', cost_type: 'free' }, { cost_source: 'usual', cost_type: 'paid', price: 123 },
    { source_type: 'openstreetmap', cost_type: 'free', price: 0 }, { import_batch: 'curated-sample', price: 123 },
  ]) {
    const resource = { ...clinic, ...provider, ...fields, source_attribution: 'Example credit', tags: ['free_first_visit', 'funding'], delivery: 'in_person' }
    const full = render(card.default, { resource })
    const page = render(detail.default, { resource })
    const brief = render(short.default, { resources: [resource] })
    for (const html of [full, page, brief]) {
      assert.match(html, /Cost not confirmed/)
      assert.match(html, /ask the provider/i)
      assert.doesNotMatch(html, /usually|\bfree\b|\bpaid\b|\$123/i)
    }
    for (const html of [full, page]) {
      assert.match(html, /Ask about first-visit fees/)
      assert.match(html, /Funding resources/)
    }
    assert.match(page, /coverage applies before booking/)
    assert.match(page, /Example credit/)
    assert.match(page, /In person/)
    assert.match(full, /Ottawa/)
  }
  assert.match(render(detail.default, { resource: clinic }), /Cost not confirmed/)
  for (const [fields, expected] of [[{ price: 0 }, 'Free'], [{ cost_type: 'paid' }, 'Paid · price not listed'],
    [{ price: '19.95', currency: 'USD' }, `Paid · ${usd}`]]) {
    const resource = { ...clinic, ...provider, ...fields }
    assert.equal(card.costLabel(resource), expected)
    assert.ok(render(card.default, { resource }).includes(expected))
    assert.ok(render(detail.default, { resource }).includes(expected))
  }
})

test('a first-visit tag is not a booking default or a provider promise on legacy calendar entries', () => {
  const resource = { ...clinic, tags: ['free_first_visit'], delivery: 'in_person' }
  const meeting = { type: 'phone', date: '2026-01-12', time: '10:00', freeFirstVisit: true }
  const path = '../components/team/MeetingPlanner.tsx'
  const planner = load(path, { '@/lib/team': team }, 'icsFor')
  for (const output of [render(planner.default, { resource }), render(planner.default, { resource, meeting }), planner.icsFor(meeting, resource)]) {
    assert.match(output, /Confirm first-visit fees/i)
    assert.doesNotMatch(output, /\bfree\b/i)
  }
  // Start the planner open, keeping all other initial states unchanged.
  let first = true
  const form = load(path, { '@/lib/team': team, react: { ...React, useState(value) {
    const initial = first ? true : value
    first = false
    return React.useState(initial)
  } } })
  const html = render(form.default, { resource })
  assert.match(html, /type="checkbox"/)
  assert.doesNotMatch(html, /type="checkbox"[^>]*\bchecked\b/)
})

const product = { id: 'sample', name: 'Sample item', category: 'test', source_type: 'vendor', currency: 'CAD', price: 20 }
const shop = {
  '@/lib/shop/categories': { shopCategory: () => ({ id: 'test', label: 'Sample category', icon: empty }) },
  '@/lib/shop/qualities': { qualitiesOf: () => [], valueLines: () => [] },
  '@/types/shop': load('../types/shop.ts', { '@/lib/shop/taxonomy.json': { default: { categories: [] } } }),
}

test('shop cards and product details use only vendor prices as offers or discount bases', async () => {
  const { ProductCard } = load('../app/shop/page.tsx', shop, 'ProductCard')
  const discounts = load('./shop/discounts.ts')
  const discount = { percent: 20, salePrice: null, code: 'EXAMPLE20', ends: '2026-11-30' }
  const calculated = []
  const detailFor = async (item, offer = discount) => {
    const page = load('../app/shop/[id]/page.tsx', {
      ...shop,
      '@/lib/supabase/server': { createClient: () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }) },
      '@/lib/shop/queries': { getProduct: () => item, getProductReviews: () => [] },
      '@/lib/shop/breakdown': { buildProductBreakdown: () => ({}), matchForProfile: () => null },
      '@/lib/shop/patterns': { buildProductPatterns: () => [] },
      '@/lib/shop/usersChoice': { usersChoiceFor: () => new Map() },
      '@/lib/shop/selling': { canBuyHere: () => true },
      '@/components/shop/ProductPurchasePanel': { default: () => 'Buy here' },
      '@/lib/shop/discounts': {
        ...discounts, activeDiscounts: () => new Map([[item.id, offer]]),
        discountedPrice(base, deal) { calculated.push(base); return discounts.discountedPrice(base, deal) },
      },
    })
    return renderToStaticMarkup(await page.default({ params: { id: item.id } }))
  }
  for (const fields of [{ source_type: 'community', price: 0 }, { source_type: 'operator' }, { price: null },
    { source_type: null }, { import_batch: 'products-example' }, { source_ref: 'operator:example' }]) {
    const item = { ...product, price_note: 'Free', ...fields }
    for (const html of [render(ProductCard, { product: item, choice: [] }), await detailFor(item)]) {
      assert.ok(html.includes(seller))
      assert.doesNotMatch(html, /\bfree\b|\$\d|% off|On sale|line-through|EXAMPLE20|Buy here/i)
    }
  }
  const zero = await detailFor({ ...product, price: 0 })
  assert.match(zero, />Free</)
  assert.doesNotMatch(zero, /% off|On sale|line-through|EXAMPLE20|Buy here/)
  assert.deepEqual(calculated, [])
  assert.match(render(ProductCard, { product, choice: [] }), /\$20\.00/)
  const html = await detailFor(product)
  assert.deepEqual(calculated, [20])
  for (const text of ['$20.00', '$16.00', '20% off', 'EXAMPLE20', 'Buy here']) assert.ok(html.includes(text))
  assert.doesNotMatch(await detailFor(product, { ...discount, percent: null, salePrice: 21 }), /On sale|line-through|EXAMPLE20/)
  assert.doesNotMatch(await detailFor({ ...product, price: 0.01 }, { ...discount, percent: 90 }), /Free|% off|line-through|EXAMPLE20/)
})

test('product evidence survives both search card projections, including a safe legacy fallback', async () => {
  const catalogue = [
    { ...product, price: 19.95, currency: 'USD' }, { ...product, id: 'zero', price: 0 },
    { ...product, id: 'suggested', source_type: 'community', price: 0 },
    { ...product, id: 'import', source_ref: 'operator:sample' }, { ...product, id: 'batch', import_batch: 'sample' },
  ]
  let legacy = false
  const server = { createClient: () => ({ from(table) {
    if (table === 'product_reviews') return { select: () => ({ in: () => ({ data: [] }) }) }
    assert.equal(table, 'products')
    return {
      select(columns) { this.fields = columns.split(',').map(s => s.trim()); return this },
      eq() { return this }, or() { return this }, order() { return this },
      limit(n) {
        if (legacy && this.fields.includes('source_type')) return { error: { message: 'Missing source_type' } }
        return { data: catalogue.slice(0, n).map(p => Object.fromEntries(this.fields.map(k => [k, p[k] ?? null]))) }
      },
    }
  } }) }
  const products = load('./search/products.ts', {
    '@/lib/supabase/server': server, '@/lib/search/words': words,
    '@/lib/cache/shared': { sharedCache: () => (_, get) => get(() => {}), cacheKey: JSON.stringify },
  })
  const noTowns = { './places.json': { default: { places: [] } } }
  const reading = { './words': words, './support': support, './kinds': load('./search/kinds.ts'), './worldPlace.js': worldPlace, ...noTowns,
    './townsHere': load('./search/townsHere.ts', { ...noTowns, './towns.js': towns }), './otherWordsHere': { readTyped: text => ({ text, sure: true, said: {} }) } }
  const { universalSearch } = load('./search/universal.ts', {
    '@/lib/supabase/server': server, './products': products, './words': words,
    './plan': load('./search/plan.ts', { ...reading, './understand': load('./search/understand.ts', reading) }),
  })
  const { ResultRow } = load('../app/search-all/page.tsx', { '@/lib/norms/taxonomy': { FILTER_NORM_GROUPS: [] } }, 'ResultRow')
  const shared = await products.searchProducts({ query: 'sample' })
  const all = await universalSearch('sample', { kinds: ['product'] })
  assert.deepEqual((await universalSearch('sample in Lagos Nigeria', { kinds: ['product'] })).products, [],
    'no price from a product without evidence for the requested place')
  for (const rows of [shared, all.products]) {
    assert.deepEqual(rows.map(row => row.price), [19.95, 0, null, null, null])
    assert.deepEqual(rows.map(row => pricing.priceLabel(row)), [usd, 'Free', seller, seller, seller])
    assert.doesNotMatch(JSON.stringify(rows), /source_ref|import_batch/)
  }
  assert.ok(render(ResultRow, { r: all.products[0] }).includes(usd))
  assert.ok(render(ResultRow, { r: all.products[2] }).includes(seller))
  legacy = true
  const older = await products.searchProducts({})
  assert.equal(older.length, catalogue.length)
  assert.ok(older.every(row => row.price === null && card.costLabel(row) === seller))
})