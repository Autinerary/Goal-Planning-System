import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import * as support from './support.ts'
import * as words from './words.ts'
import * as listingCost from '../listingCost.js'
import * as worldPlace from './worldPlace.js'
import * as townsJs from './towns.js'
import * as otherWordsJs from './otherWords.js'
import * as areasJs from './areas.js'

// For the tests: the real search handler, word reader and queries, against a small directory.
// The stand-in database reads the same filters the app sends (PostgREST's), and
// has the search function (STEP 77, 78 and 113). No Next runtime, AI, sign-in or network.
export const otherWordsJson = JSON.parse(readFileSync(new URL('./otherWords.json', import.meta.url), 'utf8'))
export function load(path, modules) {
  const src = readFileSync(new URL(path, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } })
  const exports = {}
  new Function('exports', 'require', outputText)(exports, id => {
    if (!(id in modules)) throw new Error(`${path} asked for ${id}`)
    return modules[id]
  })
  return exports
}
const column = (row, name) => {
  if (name === 'geo_lat' || name === 'geo_lng') return row.location?.[name === 'geo_lat' ? 'lat' : 'lng'] ?? null
  // As province_key (STEP 77) keeps them: "ON", and "il" for Illinois.
  if (name === 'geo_province') { const p = row.location?.province ?? null; return p && !/^(?:AB|BC|MB|NB|NL|NS|NT|NU|ON|PE|QC|SK|YT)$/.test(p) ? p.toLowerCase() : p }
  if (name.startsWith('location->>')) return row.location?.[name.slice(11)] ?? null
  return row[name] ?? null
}
const like = pattern => new RegExp(`^${pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '[^]*').replace(/_/g, '[^]')}$`, 'i')
const list = value => value.replace(/^\(|\)$/g, '').split(',').map(v => v.replace(/^"|"$/g, ''))
/** One PostgREST condition, or a group of them. */
function condition(term) {
  const group = /^(and|or)\((.*)\)$/s.exec(term)
  if (group) { const parts = split(group[2]).map(condition); return row => parts[group[1] === 'and' ? 'every' : 'some'](test => test(row)) }
  const [, name, not, op, value] = /^([\w>-]+)\.(not\.)?(ilike|is|eq|neq|in|cs|gte|lte)\.(.*)$/s.exec(term) ?? assert.fail(`unread filter: ${term}`)
  const test = { ilike: v => typeof v === 'string' && like(value.replace(/^"|"$/g, '')).test(v), is: v => v === null, eq: v => String(v) === value,
    neq: v => v !== null && String(v) !== value, in: v => list(value).includes(v), cs: v => Array.isArray(v) && list(value.replace(/^\{|\}$/g, '')).every(x => v.includes(x)), gte: v => v !== null && v >= Number(value), lte: v => v !== null && v <= Number(value) }[op]
  return row => test(column(row, name)) !== Boolean(not)
}
function split(filter) {
  const parts = ['']
  let depth = 0
  for (const c of filter) {
    if (c === ',' && !depth) { parts.push(''); continue }
    depth += c === '(' ? 1 : c === ')' ? -1 : 0
    parts[parts.length - 1] += c
  }
  return parts
}
export const km = (a, b) => 6371 * 2 * Math.asin(Math.sqrt(Math.sin((b.lat - a.lat) * Math.PI / 360) ** 2 +
  Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin((b.lng - a.lng) * Math.PI / 360) ** 2))

export const fewPlaces = { places: [['Toronto', 'ON', 43.65, -79.38, 2794356, 'town'], ['Ottawa', 'ON', 45.42, -75.69, 1017449, 'town'],
  ['Kitchener', 'ON', 43.45, -80.49, 256885, 'town'], ['Markham', 'ON', 43.86, -79.34, 338503, 'town'], ['Vancouver', 'BC', 49.26, -123.11, 662248, 'town'],
  ['London', 'ON', 42.98, -81.25, 422324, 'town'], ['Sydney', 'NS', 46.14, -60.19, 29904, 'town']] }
export const at = Object.fromEntries(fewPlaces.places.map(([name, province, lat, lng]) => [name, { lat, lng, province }]))

export const everyPlace = JSON.parse(readFileSync(new URL('./places.json', import.meta.url), 'utf8'))
export function directory(places = fewPlaces) {
  const state = { rows: [], user: null, profile: false, details: {}, noDetails: false, counted: undefined, short: false, noFunction: false, local: false, busy: 0, calls: [], forbidden: [] }
  const unexpected = label => () => { state.forbidden.push(label); throw Error(label) }
  const approved = () => state.rows.map(r => ({ status: 'approved', ...r }))
  const client = {
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    async rpc(name, args) {
      state.calls.push(name)
      if (name === 'resource_categories') return { data: [...new Set(approved().map(r => r.category).filter(Boolean))] }
      assert.equal(name, 'search_resource_page')
      if (state.noFunction) return { error: { code: 'PGRST202' } }
      const { groups, categories, tag_groups = [], cost_type, min_price, max_price, near_first, lat, lng, radius_km, max_km, sort, offset, limit } = args.p
      const text = r => `${r.name || ''} ${r.description || ''} ${r.category || ''}`.toLowerCase()
      const found = approved().filter(r => r.status === 'approved' && (!args.p.allowed || args.p.allowed.includes(r.id)) && groups.every(g => g.some(t => text(r).includes(t))) &&
        (!categories || categories.some(c => c.toLowerCase() === r.category?.toLowerCase())) && (!cost_type || r.cost_type === cost_type) &&
        (min_price == null || r.price >= min_price) && (max_price == null || r.price == null || r.price <= max_price) &&
        tag_groups.every(g => g.some(t => r.tags?.includes(t))))
        .map(r => ({ id: r.id, price: r.price ?? null, avg: r.stars ?? 0, n: r.votes ?? 0, center: r.source_type === 'open_data', distance: lat != null && r.location?.lat != null ? km({ lat, lng }, r.location) : null }))
        // STEP 113: the US list of health centers only within 100 km, and only when asked for.
        .filter(r => !r.center || (args.p.open_data && r.distance != null && r.distance <= 100))
        // As in STEP 78: a distance limit keeps the places with no map point.
        .filter(r => max_km == null || r.distance == null || r.distance <= max_km)
      const last = (a, b, way) => a == null || b == null ? Number(a == null) - Number(b == null) : (a - b) * way
      const by = { cost: (a, b, way) => last(a.price, b.price, way), distance: (a, b) => last(a.distance, b.distance, 1), reviews: (a, b, way) => (a.n - b.n) * way,
        rating: (a, b, way) => (a.avg - b.avg) * way || b.n - a.n, relevance: () => 0 }
      const rules = [...(near_first ? [{ key: 'distance' }] : []), ...sort]
      found.sort((a, b) => rules.reduce((order, { key, direction }) => order || by[key](a, b, direction === 'asc' ? 1 : -1), 0) || (a.id < b.id ? -1 : 1))
      return { data: { total: found.length, near_count: found.filter(r => r.distance != null && r.distance <= radius_km).length, rows: found.slice(offset, offset + Math.min(limit, 100)) } }
    },
    from(table) {
      state.calls.push(table)
      if (table === 'profiles' && !state.profile) return unexpected('read the saved place')()
      let data = table === 'resources' ? approved() : []
      let head = false, asked
      const keep = test => { data = data.filter(test); return query }
      const query = {
        select: (columns, options) => { head = Boolean(options?.head); return query },
        order: () => query, limit: n => { asked = [0, n - 1]; return query }, abortSignal: () => query,
        single: () => ({ data: state.user }), eq: (key, value) => keep(r => column(r, key) === value),
        or: filter => { const parts = split(filter).map(condition); return keep(r => parts.some(test => test(r))) },
        not: (key, op, value) => keep(r => !condition(`${key}.${op}.${value}`)(r) || column(r, key) === null),
        ilike: (key, pattern) => keep(r => like(pattern).test(column(r, key) || '')),
        gt: (key, value) => keep(r => r[key] != null && r[key] > value), gte: (key, value) => keep(r => r[key] >= value),
        overlaps: (key, values) => keep(r => (r[key] || []).some(v => values.includes(v))),
        in: (key, values) => { details = key === 'id' && table === 'resources'; return keep(r => values.includes(column(r, key))) },
        range: (from, to) => { asked = [from, to]; return query },
        then(done) {
          if (state.busy > 0 && table === 'resources') { state.busy--; return done({ data: null, error: { code: '57014' } }) }
          if (head) return done({ data: null, error: null, count: state.counted !== undefined ? state.counted : data.length })
          let rows = asked ? data.slice(asked[0], asked[1] + 1) : data
          if (state.short && asked?.[0] > 0) rows = rows.slice(1)
          if (details && !asked) rows = state.noDetails ? [] : rows.map(r => ({ ...r, ...state.details[r.id] }))
          return done({ data: rows, error: null, count: data.length })
        },
      }
      let details = false
      return query
    },
  }
  const server = { createClient: () => client }
  const kinds = load('./kinds.ts', {})
  const townsHere = load('./townsHere.ts', { './places.json': { default: places }, './towns.js': townsJs })
  const otherWordsHere = load('./otherWordsHere.ts', { './otherWords.json': { default: otherWordsJson }, './places.json': { default: places }, './areas.js': areasJs, './otherWords.js': otherWordsJs })
  const noCache = { sharedCache: () => (_, get) => get(), cacheKey: JSON.stringify }
  const deps = {
    './server': server, './admin': { createAdminClient: () => client }, '@/lib/supabase/server': server,
    '@/lib/search/support': support, './support': support, '@/lib/search/words': words, './words': words,
    '@/lib/search/worldPlace.js': worldPlace, './worldPlace.js': worldPlace, '@/lib/listingCost.js': listingCost,
    '@/lib/search/townsHere': townsHere, './townsHere': townsHere, './otherWordsHere': otherWordsHere, '@/lib/search/otherWords.js': otherWordsJs, './kinds': kinds, './places.json': { default: places },
    '@/lib/cache/shared': noCache, '@/lib/moderation/queue': { heldForReview: async () => new Set() },
    '@/lib/ratings/raterContext': { loadRaterContext: async () => new Map(), MIN_BREAKDOWN_GROUP: 5 },
    '@/lib/places/province': load('../places/province.ts', {}), '@/lib/search/conditions': load('./conditions.ts', {}), '@/lib/search/lifeAreas': load('./lifeAreas.ts', {}),
    '@/lib/waits': {}, '@/lib/trust/relationship': {}, '@/lib/team': { teamStates: async () => ({}) },
    '@/lib/supabase/vector-queries': { semanticResourceSearch: unexpected('semantic') }, '@/lib/search/products': { searchProducts: unexpected('products') },
    '@/lib/search/tidbitCommentaries': { wantsTidbitCommentaries: () => false }, '@/lib/rateLimit': { rateLimited: () => false, clientIp: () => '' },
    '@/lib/llm': { isLLMEnabled: unexpected('AI') }, '@/lib/shop/categories': { isShopFilterId: () => false }, '@/lib/filters/taxonomy': {},
    '@/lib/search/keywordFilters': { keywordGroupsFor: () => [], isActivity: () => false },
    '@/lib/filters/tags': { SERVICE_AGES: [], tagGroupsFor: () => [], wantsLocalGroups: () => state.local }, 'next/server': { NextResponse: Response },
  }
  deps['./understand'] = load('./understand.ts', deps)
  deps['@/lib/search/plan'] = load('./plan.ts', deps)
  deps['@/lib/supabase/queries'] = load('../supabase/queries.ts', deps)
  const { GET } = load('../../app/api/search/route.ts', deps)
  const request = args => GET({ nextUrl: { searchParams: new URLSearchParams(args) }, cookies: { get: () => (state.language ? { value: state.language } : undefined) } })
  const run = async args => {
    const response = await request(args)
    assert.equal(response.status, 200, JSON.stringify(args))
    return response.json()
  }
  return { state, request, run, plan: deps['@/lib/search/plan'].planSearch, ids: async args => (await run(args)).results.map(r => r.id), suggest: deps['@/lib/supabase/queries'].getSearchSuggestions }
}
