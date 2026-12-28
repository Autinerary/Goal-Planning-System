import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { register } from 'node:module'
import { test } from 'node:test'

register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(s, c, next) {
    try { return await next(s, c) } catch (e) {
      if (s.startsWith('.') && !/\\.[a-z]+$/.test(s)) return next(s + '.ts', c)
      throw e
    }
  }`))
const { DIRECTORIES } = await import('./directories.ts')
const { nextForStep, nextSteps } = await import('./nextSteps.ts')
const { isNeed, placeScope, supportNeeds } = await import('./support.ts')

const steps = (q, kind) => {
  const place = placeScope(q)
  const { directories, groups } = nextSteps(supportNeeds(q), { country: place?.country, region: place?.region }, kind)
  return [directories.map((d) => d.name), groups.map((d) => d.name)]
}

test('every address is a link we can show, for a country and a need that exist', () => {
  const names = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' })
  assert.equal(new Set(DIRECTORIES.map((d) => d.url)).size, DIRECTORIES.length)
  for (const d of DIRECTORIES) {
    assert.ok(d.url.startsWith('https://'), d.name)
    assert.ok(d.note.length <= 125 && d.note.endsWith('.'), d.name)
    for (const c of d.countries || []) assert.ok(/^[A-Z]{2}$/.test(c) && names.of(c), `${d.name} ${c}`)
    for (const id of [...(d.for || []), ...(d.finds || []), ...(d.only || []).flat()]) assert.ok(isNeed(id), `${d.name} ${id}`)
    if (d.kind === 'group') assert.ok(d.only && !d.countries, d.name)
  }
})

test('the searches that ended with nothing in December 2026 end somewhere useful', () => {
  assert.deepEqual(steps('Black therapist in Toronto, Ontario')[0].slice(0, 2), ['Healing in Colour', 'Black Therapist List'])
  const [lists, groups] = steps('Black woman with ADHD who can’t pay full price, therapist in Toronto, Ontario')
  assert.deepEqual(lists.slice(0, 2), ['Healing in Colour', 'Affordable Therapy Network'])
  assert.equal(groups[0], 'ADHD Babes')
  assert.deepEqual(steps('Family doctor in Ottawa, Ontario who speaks Arabic'), [['Ontario’s list of doctors (CPSO)', 'Health Care Connect', '211 Ontario'], []])
  for (const city of ['Lagos, Nigeria', 'London, UK', 'Mumbai, India', 'New York, US', 'Sydney, Australia', 'São Paulo, Brazil']) {
    const [near, online] = steps(`ADHD support group in ${city}`)
    assert.ok(near.length >= 2 && online.length === 2, `${city}: ${near} / ${online}`)
  }
  assert.ok(steps('ADHD support group in Lagos, Nigeria')[0].includes('Lagos MiND providers'))
})

test('Find a Health Center, for low-cost care anywhere in the US and nowhere else', () => {
  const url = 'https://findahealthcenter.hrsa.gov/'
  const shown = (q, kind) => { const place = placeScope(q); return nextSteps(supportNeeds(q), { country: place?.country, region: place?.region }, kind).directories.map((d) => d.url) }
  assert.equal(shown('low cost clinic in Chicago', 'doctor')[0], url)
  for (const [q, kind] of [['Black therapist for ADHD in Atlanta no insurance'], ['I live in Houston and I have no insurance, I need an ADHD assessment', 'diagnosis'],
    ['low cost dentist in Chicago', 'dentist'], ['doctor in Texas, no insurance', 'doctor'], ['Latina therapist in Miami who speaks Spanish no insurance'], ['low cost clinic in San Juan, Puerto Rico', 'doctor']])
    assert.ok(shown(q, kind).includes(url), q)
  // Not without a word about the price, nor for a pool, a home or somebody in Canada.
  for (const [q, kind] of [['doctor in Chicago', 'doctor'], ['low cost pool in Chicago', 'swimming'], ['affordable housing in Chicago', 'housing'], ['low cost clinic in Toronto, Ontario', 'doctor'],
    ['low cost clinic in Lagos, Nigeria', 'doctor']]) assert.ok(!shown(q, kind).includes(url), q)
})

test('with no insurance, the message asks about the price, who somebody is and what they have', () => {
  const message = (q, kind) => nextSteps(supportNeeds(q), placeScope(q), kind).message
  assert.equal(message('Black therapist for ADHD in Atlanta no insurance'),
    'Hi, I’m looking for therapy. Do you have someone who works with Black clients? Do you work with people with ADHD? What does it cost, and do you have a lower price? Thank you.')
  assert.equal(message('I live in Houston and I have no insurance, I need an ADHD assessment', 'diagnosis'),
    'Hi, I’m looking for an assessment. Do you work with people with ADHD? What does it cost, and do you have a lower price? Thank you.')
  // For Atlanta, not Canada: nothing here is only Canadian.
  const { directories } = nextSteps(supportNeeds('Black therapist for ADHD in Atlanta no insurance'), placeScope('in Atlanta no insurance'))
  assert.ok(directories.length >= 3 && directories.every((d) => !d.countries || d.countries.includes('US')), directories.map((d) => d.name).join(', '))
})

test('nothing made for somebody else, and no adult forum for a child', () => {
  for (const q of ['ADHD support in New York, US', 'doctor in Ottawa, Ontario', 'low cost therapist in Toronto, Ontario']) {
    assert.ok(!steps(q).flat().some((name) => /LGBTQ|Rainbow|Asian|IMANA|Black|Wellness/.test(name)), `${q}: ${steps(q)}`)
  }
  assert.deepEqual(steps('ADHD support for my child in Toronto, Ontario')[1], ['ADHD Parents Together (CHADD)'])
  assert.deepEqual(steps('autism support for my child in Toronto, Ontario')[1], ['National Autistic Society community'])
  // A list of doctors is no use for therapy, or a therapist for someone looking for a library.
  assert.ok(!steps('therapist in Toronto, Ontario')[0].some((name) => /doctors|Health Care Connect/.test(name)))
  assert.deepEqual(steps('library in Toronto, Ontario', 'library'), [['211 Ontario'], []])
  assert.deepEqual(steps('affordable housing help in Toronto, Ontario', 'housing')[0], ['211 Ontario'])
})

test('a step no service fits still leads somewhere, unless there is nothing to say', () => {
  const lagos = 'Lagos, Lagos State, Nigeria'
  const { message, links } = nextForStep('Find a therapist who understands ADHD', lagos)
  assert.equal(message, 'Hi, I’m looking for therapy. Do you work with people with ADHD? Thank you.')
  assert.deepEqual(links.slice(0, 2).map((l) => l.name), ['Neurodivergent Practitioners', 'Lagos MiND providers'])
  assert.equal(links.length, 3)
  assert.match(nextForStep('Meet other autistic adults', lagos).message, /Do you work with autistic people\?/)
  // No mental-health line for a bus trip, and no job help for a day at work.
  assert.deepEqual(nextForStep('Practise the bus trip', lagos), { message: undefined, links: [] })
  assert.equal(nextForStep('Plan breaks at work', lagos).message, undefined)
  assert.deepEqual(nextForStep('Find affordable housing', lagos).links, [])
  assert.deepEqual(nextForStep('Practise the bus trip', 'Toronto, Ontario, Canada').links.map((l) => l.name), ['211 Ontario'])
})

test('a browser that can’t read a lookbehind can still load these files', () => {
  // Safari before 16.4 refuses the whole file. Only the server loads these.
  const server = /\/(?:api|node_modules)\/|\/(?:cloudAi|geocode)\.ts$|\.test\./
  for (const app of ['../../../frontend', '../..']) {
    for (const folder of ['app', 'lib', 'components', 'hooks']) {
      const root = new URL(`${app}/${folder}/`, import.meta.url)
      if (!existsSync(root)) continue
      for (const file of readdirSync(root, { recursive: true })) {
        const path = `/${folder}/${file}`
        if (!/\.(?:[jt]sx?|mjs)$/.test(path) || server.test(path)) continue
        // A comment may name one.
        const code = readFileSync(new URL(file, root), 'utf8').replace(/^\s*(?:\/\/|\*).*$/gm, '')
        assert.doesNotMatch(code, /\(\?<[=!]/, path)
      }
    }
  }
  const place = (q) => placeScope(q)?.label
  assert.equal(place('therapist in St. John’s, Newfoundland and Labrador. I need it soon'), place('therapist in St John’s, Newfoundland and Labrador'))
  assert.equal(placeScope('ADHD support in Austin, U.S. for adults').country, 'US')
  assert.equal(placeScope('a doctor in Montréal. I speak French').city, 'montreal')
})

test('a place is written the way it is spelled, however it was typed', async () => {
  const { placeTitle } = await import('./worldPlace.js')
  assert.equal(placeScope('therapist in houston TX').label, 'Houston, TX, US')
  assert.equal(placeScope('CLINIC IN LAGOS, NIGERIA').label, 'Lagos, NG')
  for (const name of ['Port of Spain', 'Stratford-upon-Avon', 'Fond du Lac', 'La Jolla', 'St. John’s', "O'Fallon", "Coeur d'Alene", "D'Iberville"]) {
    assert.equal(placeTitle(name.toLowerCase()), name)
  }
})
