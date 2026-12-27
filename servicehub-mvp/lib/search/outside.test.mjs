import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { Script } from 'node:vm'
import ts from 'typescript'
import * as world from './worldPlace.js'

const file = path => fileURLToPath(new URL(path, import.meta.url))
const routeFile = file('../../app/api/search/outside/route.ts')
const sharedFile = file('./outside.ts')

// A mock must not quietly invent an export or incompatible guard signature.
test('outside search type-checks against the project without executing server modules', () => {
  const { config } = ts.readConfigFile(file('../../tsconfig.json'), ts.sys.readFile)
  const root = file('../../')
  const { options } = ts.parseJsonConfigFileContent(config, ts.sys, root)
  const files = [routeFile, sharedFile, file('../../components/search/OutsideSearch.tsx')]
  const host = ts.createCompilerHost(options)
  host.getCurrentDirectory = () => root
  const program = ts.createProgram(files, { ...options, noEmit: true }, host)
  for (const name of files) {
    const source = program.getSourceFile(name)
    assert.ok(source)
    const issues = [...program.getSyntacticDiagnostics(source), ...program.getSemanticDiagnostics(source)]
    assert.deepEqual(issues.map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')), [], name)
  }
})

// Execute the actual handlers and validators. No ambient process, network or module loader.
function compile(name) {
  const { outputText } = ts.transpileModule(readFileSync(name, 'utf8'), {
    fileName: name, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  return new Script(outputText, { filename: name })
}
const shared = {}
compile(sharedFile).runInNewContext({ exports: shared, URL, require: id => { assert.equal(id, './worldPlace.js'); return world } })
const route = compile(routeFile)
const input = { consent: true, topic: 'library', city: 'Montréal', country: 'CA' }
const country = { types: ['country'], shortText: 'CA' }
const city = { types: ['locality', 'political'], longText: 'MONTRE\u0301AL' }
const place = {
  types: ['library'], displayName: { text: 'Example library' }, addressComponents: [country, city],
  googleMapsUri: 'https://maps.google.com/?cid=1234', websiteUri: 'https://ignored.invalid',
}

function fixture() {
  const env = { RESOURCEHUB_OUTSIDE_SEARCH: 'on', GOOGLE_VERTEX_API_KEY: 'synthetic', GOOGLE_OUTSIDE_SEARCH_KEY: 'synthetic' }
  const user = { id: 'account-id', is_anonymous: false, app_metadata: { date_of_birth: '1980-01-01' },
    user_metadata: { history: 'not for a provider' } }
  const calls = []
  const s = { env, user, calls, vertex: true, noAi: false, child: false, provider: 'google',
    allowed: true, answer: { choice: 2 }, places: { places: [place] }, status: 200 }
  const db = { auth: { getUser: async () => {
    if (s.outage) throw new Error('private guard error')
    return { data: { user: s.user }, error: s.authError }
  } } }
  const modules = {
    'search/outside': shared,
    'supabase/server': { createClient: () => db },
    childAccount: { childsAccount: u => u === user ? s.child : true },
    noAiServer: { noAiFor: id => id === user.id ? s.noAi : true },
    cloudAi: { usesGoogle: () => s.vertex && s.provider === 'google' },
    rateLimit: { rateLimited(key, id) { calls.push('limit'); s.bucket = `${key}:${id}`; return !s.allowed } },
    llm: { completeJSON(...args) {
      calls.push('model')
      s.prompt = JSON.stringify(args)
      s.afterPrompt?.()
      if (s.modelError) throw new Error('private upstream error')
      return s.answer
    } },
  }
  const handlers = {}
  route.runInNewContext({
    exports: handlers, Response, AbortSignal, URL, TextDecoder, process: { env },
    require(id) {
      const key = id.replace(/^\.\.\/\.\.\/\.\.\/\.\.\/lib\//, '')
      assert.ok(Object.hasOwn(modules, key), `Unexpected dependency: ${id}`)
      return modules[key]
    },
    fetch(url, init) {
      calls.push('places')
      s.lookup = { url, ...init }
      return Response.json(s.places, { status: s.status })
    },
  })
  const endpoint = 'https://resourcehub.invalid/api/search/outside'
  s.get = headers => handlers.GET(new Request(endpoint, { headers }))
  s.post = (data = input, options = {}) => handlers.POST(new Request(endpoint, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data), ...options,
  }))
  return s
}

async function read(response, status = 200) {
  assert.equal(response.status, status)
  assert.match(response.headers.get('cache-control'), /no-store/)
  return response.json()
}

test('default GET is boolean-only; POST rechecks all guards, including a change since preview', async () => {
  for (const block of [
    s => delete s.env.RESOURCEHUB_OUTSIDE_SEARCH, s => { s.env.RESOURCEHUB_OUTSIDE_SEARCH = 'true' },
    s => { s.vertex = false }, s => { s.env.GOOGLE_OUTSIDE_SEARCH_KEY = ' ' },
    s => { delete s.env.GOOGLE_OUTSIDE_SEARCH_KEY; s.env.GOOGLE_PLACES_API_KEY = 'the key of the ratings' },
    s => { s.authError = new Error() }, s => { s.user = null }, s => { s.user.is_anonymous = true },
    s => delete s.user.is_anonymous,
    s => { s.user.app_metadata = {}; s.user.user_metadata = { adult_verified: true, dob: '1980-01-01' } },
    s => { s.user.app_metadata.date_of_birth = '1980-02-30' }, s => { s.user.app_metadata.provider = 'anonymous' },
    s => { s.env.PRIVATE_MODE = 'require' }, s => { s.env.GOOGLE_VERTEX_API_KEY = '' },
    s => { s.user.app_metadata.is_child = true }, s => { s.child = true },
    s => { s.user.user_metadata.no_ai = true }, s => { s.user.app_metadata.private_mode = true },
    s => { s.user.user_metadata.ai_provider = 'own-model' }, s => { s.user.user_metadata.ai_mode = 'private' },
    s => { s.noAi = true }, s => { s.noAi = undefined },
    s => { s.provider = 'own-model' }, s => { s.provider = 'private' },
  ]) {
    const s = fixture()
    assert.deepEqual(await read(await s.get()), { available: true })
    block(s)
    assert.deepEqual(await read(await s.get()), { available: false })
    assert.deepEqual(await read(await s.post(), 403), { error: 'unavailable' })
    assert.deepEqual(s.calls, [])
  }
})

test('only an explicit same-origin guidance check returns one safe next step, never account or location data', async () => {
  const headers = { 'x-outside-guidance':'1', 'sec-fetch-site':'same-origin' }
  for (const [reason, block] of [
    ['sign-in', s => { s.user = null }], ['sign-in', s => { s.user.is_anonymous = true }],
    ['birth-date', s => { s.user.app_metadata = {} }],
    ['review', s => { s.user.app_metadata.date_of_birth = '1980-02-30' }],
    ['review', s => { s.user.app_metadata = {}; s.user.user_metadata.date_of_birth = '1980-01-01' }],
    ['restricted', s => { s.child = true; s.user.app_metadata = {} }],
    ['restricted', s => { s.user.app_metadata.is_child = true }],
    ['settings', s => { s.user.user_metadata.own_model = true }],
    ['settings', s => { s.noAi = true; s.user.app_metadata = {} }],
    ['off', s => { delete s.env.GOOGLE_OUTSIDE_SEARCH_KEY; s.user.app_metadata = {} }],
  ]) {
    const s = fixture()
    assert.deepEqual(await read(await s.get(headers)), { available:true })
    block(s)
    assert.deepEqual(await read(await s.get(headers)), { available:false, reason })
    assert.deepEqual(await read(await s.get({ ...headers, 'sec-fetch-site':'cross-site' })), { available:false })
    assert.deepEqual(await read(await s.post(),403), { error:'unavailable' })
    assert.deepEqual(s.calls,[])
  }
})

test('consent, topic, ISO, municipality and account throttle precede any provider', async () => {
  const s = fixture()
  for (const patch of [
    { consent: false }, { consent: undefined }, { consent: 'yes' }, { query: 'private words' },
    { topic: 'constructor' }, { topic: 'raw query' }, { country: 'ZZ' }, { country: 'ca' },
    { country: 'VN' }, { country: 'CN' }, // Google Maps' own terms leave these out
    { city: '123 Main St' }, { city: 'Town, CA' }, { city: 'a@b.net' }, { city: 'b.net' }, { city: 'Town\nname' },
  ]) await read(await s.post({ ...input, ...patch }), 400)
  await read(await s.post(input, { body: ' '.repeat(1024) + JSON.stringify(input) }), 400)
  await read(await s.post(input, { headers: { 'content-type': 'application/json', origin: 'https://other.invalid' } }), 400)
  await read(await s.post(input, { headers: { 'content-type': 'application/json', 'x-no-ai': '1' } }), 403)
  s.allowed = false
  await read(await s.post(), 429)
  assert.equal(s.bucket, 'outside:account-id')
  assert.deepEqual(s.calls, ['limit'])
})

test('unavailable guards and cancelled model requests cannot start a Places lookup', async () => {
  const s = fixture()
  s.outage = true
  assert.deepEqual(await read(await s.get(), 503), { available: false })
  assert.deepEqual(await read(await s.post(), 503), { error: 'failed' })
  assert.deepEqual(s.calls, [])
  s.outage = false
  const controller = new AbortController()
  s.afterPrompt = () => controller.abort()
  await read(await s.post(input, { signal: controller.signal }), 502)
  assert.deepEqual(s.calls, ['limit', 'model'])
})

test('only general wording goes to Gemini, only an attested lookup to Places, only a name, its town and Maps source back', async () => {
  const s = fixture()
  const badUrls = ['http://maps.google.com/?cid=4', 'https://maps.google.com.example/?cid=5',
    'https://www.google.com/url?q=https://bad.invalid', 'https://maps.google.com@bad.invalid/?cid=2',
    'https://www.google.com/maps/place/X?next=https://bad.invalid']
  s.places.places = [
    ...badUrls.map(googleMapsUri => ({ ...place, googleMapsUri })),
    // No country, another country, or two of them.
    ...[ undefined, [], [city], [city, { ...country, shortText: 'US' }], [city, country, { ...country, shortText: 'US' }],
    ].map(addressComponents => ({ ...place, addressComponents, googleMapsUri: 'https://maps.google.com/?cid=9' })),
    ...['CLOSED_PERMANENTLY', 'CLOSED_TEMPORARILY', 'FUTURE_OPENING'].map(businessStatus =>
      ({ ...place, businessStatus, googleMapsUri: 'https://maps.google.com/?cid=8' })),
    { ...place, types: ['park'], googleMapsUri: 'https://maps.google.com/?cid=10' },
    { ...place, attributions: [{}], googleMapsUri: 'https://maps.google.com/?cid=11' }, place, place,
  ]
  assert.deepEqual(await read(await s.post()), {
    results: [{ name: 'Example library', where: city.longText, mapsUrl: place.googleMapsUri }],
  })
  assert.deepEqual(s.calls, ['limit', 'model', 'places'])
  assert.match(s.prompt, /library/)
  assert.doesNotMatch(s.prompt, /Montréal|CA|account-id|not for a provider|Example library|synthetic/)
  assert.equal(s.lookup.url, 'https://places.googleapis.com/v1/places:searchText')
  assert.equal(s.lookup.method, 'POST')
  assert.equal(s.lookup.cache, 'no-store')
  assert.equal(s.lookup.redirect, 'error')
  // Nothing in a dearer price band, and no address, phone number, photo or review.
  assert.equal(s.lookup.headers['X-Goog-FieldMask'],
    'places.displayName,places.addressComponents,places.googleMapsUri,places.types,places.businessStatus,places.attributions')
  assert.deepEqual(JSON.parse(s.lookup.body), {
    textQuery: 'community library in Montréal, CA', regionCode: 'CA', includedType: 'library',
    strictTypeFiltering: true, pageSize: 5,
  })
})

// The address parts Google gave for real places on 27 December 2026, in the order it gave them.
test('a place counts by its country, and shows the town Google gives, however its country writes addresses', () => {
  const part = (longText, ...types) => ({ longText, types })
  const where = (code, name, ...parts) => shared.hitsIn({ places: [{
    ...place, businessStatus: 'OPERATIONAL', addressComponents: [...parts, { longText: name, shortText: code, types: ['country', 'political'] }],
  }] }, { ...input, country: code }).map(hit => hit.where).join()
  const region = name => part(name, 'administrative_area_level_1', 'political')
  assert.equal(where('KE', 'Kenya', { longText: 'Kilimani Dagoreti North' }, part('Kilimani', 'sublocality_level_1', 'sublocality'),
    part('Nairobi', 'locality'), region('Nairobi County')), 'Nairobi, Nairobi County')
  assert.equal(where('JP', 'Japan', part('Minamiazabu', 'sublocality_level_2', 'sublocality'), part('Minato City', 'locality'), region('Tokyo')), 'Minato City, Tokyo')
  assert.equal(where('BR', 'Brazil', part('Vila Mariana', 'sublocality_level_1', 'sublocality'), part('São Paulo', 'administrative_area_level_2'), region('São Paulo')),
    'Vila Mariana, São Paulo')
  assert.equal(where('MX', 'Mexico', part('Buenavista', 'sublocality_level_1'), part('Ciudad de México', 'locality'), region('Ciudad de México')), 'Ciudad de México')
  assert.equal(where('AU', 'Australia', part('Petersham', 'locality'), part('Inner West Council', 'administrative_area_level_2'), region('New South Wales')),
    'Petersham, New South Wales')
  assert.equal(where('US', 'United States', part('Brooklyn', 'sublocality_level_1'), part('Kings County', 'administrative_area_level_2'), region('New York')), 'Brooklyn, New York')
  assert.equal(where('GB', 'United Kingdom', part('Richmond', 'postal_town'), part('Greater London', 'administrative_area_level_2'), region('England')), 'Richmond, England')
  // Nothing to name but the country, and text that isn't a name.
  assert.equal(where('SG', 'Singapore'), '')
  assert.equal(where('KE', 'Kenya', part('<b>Nairobi</b>', 'locality'), part('Nai\u202erobi', 'postal_town'), region('Nairobi County')), 'Nairobi County')
  for (const name of ['St. John’s', "St. John's", 'Washington D.C', 'Stratford-upon-Avon', 'São Paulo', 'القاهرة', '東京'])
    assert.equal(shared.isCity(name), name !== 'Washington D.C', name)
  for (const hit of [{ name: 'x', mapsUrl: place.googleMapsUri }, { name: 'x', where: 1, mapsUrl: place.googleMapsUri },
    { name: 'x', where: 'a\nb', mapsUrl: place.googleMapsUri }, { name: ' ', where: '', mapsUrl: place.googleMapsUri }])
    assert.equal(shared.isHit(hit), false)
})

test('free text, model failures and Places failures never become suggestions or zero matches', async () => {
  for (const answer of [null, 'library', { choice: 0 }, { choice: '2' }, { choice: 1, name: 'invented' }]) {
    const s = fixture()
    s.answer = answer
    assert.deepEqual(await read(await s.post(), 502), { error: 'failed' })
    assert.deepEqual(s.calls, ['limit', 'model'])
  }
  const s = fixture()
  s.modelError = true
  assert.deepEqual(await read(await s.post(), 502), { error: 'failed' })
  s.modelError = false
  s.status = 503
  await read(await s.post(), 502)
  s.status = 429 // the day's limit at Google
  assert.deepEqual(await read(await s.post(), 429), { error: 'limited' })
  s.status = 200
  s.places = { error: { message: 'hidden' } }
  await read(await s.post(), 502)
  s.places = { places: [{ ...place, addressComponents: [city] }] }
  assert.deepEqual(await read(await s.post()), { results: [] })
  s.places = {}
  assert.deepEqual(await read(await s.post()), { results: [] })
})