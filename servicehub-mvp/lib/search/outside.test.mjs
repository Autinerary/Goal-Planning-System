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
  const env = { RESOURCEHUB_OUTSIDE_SEARCH: 'on', GOOGLE_VERTEX_API_KEY: 'synthetic', GOOGLE_PLACES_API_KEY: 'synthetic' }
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
  s.get = () => handlers.GET(new Request(endpoint))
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

test('GET is boolean-only; POST rechecks all guards, including a change since preview', async () => {
  for (const block of [
    s => delete s.env.RESOURCEHUB_OUTSIDE_SEARCH, s => { s.env.RESOURCEHUB_OUTSIDE_SEARCH = 'true' },
    s => { s.vertex = false }, s => { s.env.GOOGLE_PLACES_API_KEY = ' ' },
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

test('consent, topic, ISO, municipality and account throttle precede any provider', async () => {
  const s = fixture()
  for (const patch of [
    { consent: false }, { consent: undefined }, { consent: 'yes' }, { query: 'private words' },
    { topic: 'constructor' }, { topic: 'raw query' }, { country: 'ZZ' }, { country: 'ca' },
    { country: 'VN' }, { country: 'CN' }, // Google Maps' own terms leave these out
    { city: '123 Main St' }, { city: 'Town, CA' }, { city: 'a@b.net' }, { city: 'Town\nname' },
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

test('only general wording goes to Gemini, only an attested lookup to Places, only a name and Maps source back', async () => {
  const s = fixture()
  const badUrls = ['http://maps.google.com/?cid=4', 'https://maps.google.com.example/?cid=5',
    'https://www.google.com/url?q=https://bad.invalid', 'https://maps.google.com@bad.invalid/?cid=2',
    'https://www.google.com/maps/place/X?next=https://bad.invalid']
  s.places.places = [
    ...badUrls.map(googleMapsUri => ({ ...place, googleMapsUri })),
    ...[ [city], [country], [city, { ...country, shortText: 'US' }],
      [country, { ...city, longText: 'Montréal Nord' }], [country, { ...city, types: ['sublocality'] }],
    ].map(addressComponents => ({ ...place, addressComponents, googleMapsUri: 'https://maps.google.com/?cid=9' })),
    { ...place, types: ['park'], googleMapsUri: 'https://maps.google.com/?cid=10' },
    { ...place, attributions: [{}], googleMapsUri: 'https://maps.google.com/?cid=11' }, place, place,
  ]
  assert.deepEqual(await read(await s.post()), { results: [{ name: 'Example library', mapsUrl: place.googleMapsUri }] })
  assert.deepEqual(s.calls, ['limit', 'model', 'places'])
  assert.match(s.prompt, /library/)
  assert.doesNotMatch(s.prompt, /Montréal|CA|account-id|not for a provider|Example library|synthetic/)
  assert.equal(s.lookup.url, 'https://places.googleapis.com/v1/places:searchText')
  assert.equal(s.lookup.method, 'POST')
  assert.equal(s.lookup.cache, 'no-store')
  assert.equal(s.lookup.redirect, 'error')
  assert.deepEqual(JSON.parse(s.lookup.body), {
    textQuery: 'community library in Montréal, CA', regionCode: 'CA', includedType: 'library',
    strictTypeFiltering: true, pageSize: 5,
  })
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