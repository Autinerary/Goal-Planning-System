import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { geocodeLocation } from './geocode.ts'

const real = globalThis.fetch
let answer, asked = []
globalThis.fetch = async (url, init) => { asked.push([String(url), init]); const a = answer; if (a instanceof Error) throw a; return new Response(JSON.stringify(a.body), { status: a.status ?? 200 }) }

test('a typed city comes back with its province and country, as the map names it', async () => {
  // Real answers from the map service, 26 December 2026.
  for (const [typed, address, expected] of [
    [{ city: 'toronto on' }, { city: 'Toronto', state: 'Ontario', country: 'Canada' }, ['Toronto', 'Ontario', 'Canada']],
    [{ city: 'London' }, { city: 'Greater London', state: 'England', country: 'United Kingdom' }, ['London', 'England', 'United Kingdom']],
    [{ city: 'London, Ontario' }, { city: 'London', state: 'Ontario', country: 'Canada' }, ['London', 'Ontario', 'Canada']],
    [{ city: 'Montréal' }, { city: 'Montreal', state: 'Quebec', country: 'Canada' }, ['Montreal', 'Quebec', 'Canada']],
    [{ city: 'Scarborough, Ontario' }, { city: 'Toronto', suburb: 'Scarborough', state: 'Ontario', country: 'Canada' }, ['Scarborough', 'Ontario', 'Canada']],
    [{ city: 'Lagos' }, { city: 'Lagos', state: 'Lagos State', country: 'Nigeria' }, ['Lagos', 'Lagos', 'Nigeria']],
    [{ city: 'Bloemfontein' }, { city: 'Bloemfontein', state: 'Free State', country: 'South Africa' }, ['Bloemfontein', 'Free State', 'South Africa']],
    [{ city: 'Singapore' }, { country: 'Singapore' }, ['Singapore', '', 'Singapore']],
    [{ city: 'Ottawa', province: 'ON', country: 'Canada' }, undefined, ['Ottawa', 'ON', 'Canada']],
  ]) {
    answer = { body: [{ lat: '43.65', lon: '-79.38', address }] }
    const found = await geocodeLocation(typed)
    assert.deepEqual([found.city, found.province, found.country, found.lat, found.lng], [...expected, 43.65, -79.38], typed.city)
  }
  assert.match(asked[0][0], /q=toronto%20on/)
  answer = { body: [] }
  assert.equal(await geocodeLocation({ city: 'Nowhereville' }), null)
  answer = new Error('offline')
  assert.equal(await geocodeLocation({ city: 'Toronto' }), null)
})

test('both apps look places up the same way', () => {
  const rules = path => {
    const source = readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
    const match = source.match(/const key = [\s\S]*?\n}\n/)
    assert.ok(match, `Missing place rules in ${path}`)
    return match[0]
  }
  assert.equal(rules('./geocode.ts'), rules('../../servicehub-mvp/lib/geocode.ts'))
})

test('nobody is asked for a town they gave, or when it could not be read', async () => {
  const load = () => import(`./savedLocation.ts?${Math.random()}`)
  const place = { city: 'Toronto', province: 'Ontario', country: 'Canada' }
  let lib = await load()
  asked = []
  answer = { body: { location: null } }
  assert.equal(await lib.savedLocation('ada'), null)
  assert.equal(await lib.savedLocation('ada'), null)
  assert.equal(asked.length, 1, 'one read, however many lists ask')
  answer = { body: { saved: true, location: place } }
  assert.deepEqual(await lib.saveLocation({ city: 'toronto' }), { place, error: '' })
  assert.deepEqual(await lib.savedLocation('ada'), place, 'read again once it changed')
  answer = { body: { location: { ...place, city: 'Ottawa' } } }
  assert.equal((await lib.savedLocation('ada')).city, 'Toronto')
  assert.equal((await lib.savedLocation('bo')).city, 'Ottawa', 'the next person on this computer has their own')
  assert.equal(lib.placeText({ ...place, province: '' }), 'Toronto, Canada')
  assert.equal(lib.placeText({ city: 'Lagos', province: 'Lagos', country: 'Nigeria' }), 'Lagos, Nigeria')
  lib = await load()
  for (const a of [{ status: 500, body: {} }, new Error('offline')]) { answer = a; assert.equal(await lib.savedLocation('ada'), undefined) }
  answer = { body: { location: place } }
  assert.deepEqual(await lib.savedLocation('ada'), place, 'a failed read is asked again')
  answer = { status: 422, body: { error: 'x' } }
  assert.match((await lib.saveLocation({ city: 'Xyz' })).error, /couldn’t find that place/)
  answer = new Error('offline')
  assert.match((await lib.saveLocation({ city: 'Xyz' })).error, /reach the server/)
  globalThis.fetch = real
})
