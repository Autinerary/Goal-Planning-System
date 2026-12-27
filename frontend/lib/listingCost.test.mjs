import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { cleanEdits, costLabel, priceLabel, toolsFromRecs, visibleTools } from './milestoneTools.ts'
import { labelsFor } from './resourceLabels.ts'
import { whereOf } from './moreTools.ts'
import { eventEnded } from './search/events.js'
import { tagLabel } from './filters/tags.ts'

const direct = { cost_source: 'listed', source_type: 'operator', currency: 'CAD' }
const provider = { costSource: 'listed', sourceType: 'operator', currency: 'CAD' }
const ask = 'Cost not confirmed · ask the provider'
const usd = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'USD' }).format(19.95)

test('saved suggestions and edits without current labels cannot turn a guess into a price', () => {
  for (const evidence of [
    { costType: 'free' }, { cost_type: 'paid' }, { price: 0 }, { price: '8.25' },
    { ...direct, cost_type: 'free', cost_source: 'usual', price: 0 },
    { ...provider, costType: 'paid', costSource: 'estimated', price: '8.25' },
    { ...provider, costType: 'free', sourceType: 'openstreetmap' },
    { ...direct, price: 0, source_ref: 'operator:example' },
    { ...direct, price: 15, importBatch: 'sample' },
    { ...provider, price: 0, sourceRef: 'osm:sample' },
    { ...provider, price: 15, import_batch: 'curated-example' },
    { ...provider, price: 0, cost_source: 'usual' },
    { ...direct, price: 0, sourceType: 'scraped' },
    { ...direct, price: 0, cost_type: 'free', costType: 'paid' },
  ]) {
    const raw = Object.freeze({ id: 'example', name: 'Ottawa osteopath', category: 'Doctor', ...evidence })
    const [base] = toolsFromRecs([raw])
    const [added] = visibleTools([], cleanEdits({ added: [raw] }))
    for (const tool of [raw, base, added]) {
      assert.equal(costLabel(tool), null)
      assert.equal(priceLabel(tool), ask)
    }
  }
})

test('both plan spellings preserve a real listing cost and its currency', () => {
  for (const fields of [direct, provider]) {
    const saved = data => toolsFromRecs([{ id: 'example', name: 'A service', ...fields, ...data }])[0]
    assert.equal(priceLabel(saved({ cost_type: 'free' })), 'Free')
    assert.equal(priceLabel(saved({ costType: 'paid' })), 'Paid · price not listed')
    assert.equal(priceLabel(saved({ price: '19.95', currency: 'USD' })), usd)
  }
  const [product] = toolsFromRecs([{ name: 'A product', type: 'product', sourceType: 'vendor', price: 0 }])
  assert.equal(priceLabel(product), 'Free')
})

test('public labels select origin evidence, preserve helpful details and never restore unsafe raw fields', async () => {
  const data = [
    { ...direct, cost_type: 'free', cost_source: 'usual', tags: ['free_first_visit', 'funding'], delivery: 'both',
      location: { city: 'Ottawa', province: 'ON', lat: 45.42, lng: -75.69 } },
    { ...direct, cost_type: 'free', price: 0, source_type: 'openstreetmap' },
    { ...direct, cost_type: 'paid', price: 150, import_batch: 'curated-example' },
    { ...direct, cost_type: 'free', price: 0, source_ref: 'operator:example' },
    { ...direct, cost_type: 'free', price: 12 },
    { ...direct, cost_type: 'free', price: null },
    { ...direct, cost_type: 'paid', price: '19.95', currency: 'USD' },
    { ...direct, cost_type: 'free', status: 'pending' },
  ].map((row, i) => ({ id: `00000000-0000-4000-8000-00000000000${i}`, status: 'approved', category: 'Doctor', ...row }))
  const ids = data.map(row => row.id)
  const admin = {
    from(table) {
      if (table === 'ratings') return { select: () => ({ in: () => ({ limit: () => ({ data: [{ resource_id: ids[0], barrier_scores: { adhd: 4 } }] }) }) }) }
      assert.equal(table, 'resources')
      return {
        select(columns) { this.keys = columns.split(',').map(k => k.trim()); return this },
        eq(key, value) { this.rows = data.filter(row => row[key] === value); return this },
        in(key, values) {
          assert.deepEqual(values, ids)
          return { data: this.rows.filter(r => values.includes(r[key])).map(r => Object.fromEntries(this.keys.map(k => [k, r[k] ?? null]))) }
        },
      }
    },
  }
  const source = readFileSync(new URL('../app/api/resources/labels/route.ts', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } })
  const modules = {
    'next/server': { NextResponse: Response }, '@/lib/supabase/admin': { createAdminClient: () => admin },
    '@/lib/filters/tags': { tagLabel }, '@/lib/resourceLabels': { labelsFor }, '@/lib/moreTools': { whereOf },
    '@/lib/search/events.js': { eventEnded },
  }
  const route = {}
  new Function('exports', 'require', outputText)(route, key => modules[key])
  const response = await route.GET({ nextUrl: { searchParams: new URLSearchParams({ ids: [...ids, ids[0], 'bad'].join(',') }) } })
  assert.equal(response.status, 200)
  const { labels } = await response.json()
  assert.deepEqual(Object.keys(labels), ids.slice(0, -1))
  const first = labels[ids[0]]
  assert.deepEqual([first.place, first.online, labels[ids[1]].place, labels[ids[1]].online], ['Ottawa, ON', true, null, false])
  assert.deepEqual(first.tags, ['Ask about first-visit fees', 'Funding resources'])
  assert.deepEqual(first.norms, ['ADHD'])
  for (const id of ids.slice(0, 5)) {
    const label = labels[id]
    assert.equal(label.cost, null)
    assert.equal(label.costType, null)
    assert.equal(label.price, null)
    assert.equal(priceLabel(label), ask)
  }
  assert.equal(priceLabel(labels[ids[5]]), 'Free')
  assert.equal(labels[ids[6]].cost, 'Paid')
  assert.equal(priceLabel(labels[ids[6]]), usd)
  assert.doesNotMatch(JSON.stringify(labels), /operator:example|curated-example|source_?ref|import_?batch|45\.42|"lat"/i)
})