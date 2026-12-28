import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import * as support from './support.ts'
import * as words from './words.ts'
import * as listingCost from '../listingCost.js'
import * as worldPlace from './worldPlace.js'
import * as townsJs from './towns.js'
import * as otherWordsJs from './otherWords.js'
import * as areasJs from './areas.js'

const { priceLabel } = listingCost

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
  assert.ok(support.matchesSupport({ ...appropriate, cost_source: 'usual' }, needs), 'usually free: its label says to check first')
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
  assert.ok(within(0, 'usual'))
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

test('a price limit needs an amount, or a kind of place that is usually free; never a missing price', () => {
  const valid = (row, limits) => support.completeSearchPage({ results: [row], total: 1 }, [], 1, 20, limits)
  const paid = { ...appropriate, cost_type: 'paid', price: 5 }
  assert.ok(valid(appropriate, { maxPrice: 0 }))
  assert.ok(valid(paid, { minPrice: 5, maxPrice: 5 }))
  assert.equal(valid(paid, { maxPrice: 0 }), false)
  assert.equal(valid({ ...paid, price: null }, { minPrice: 1 }), false)
  assert.ok(valid({ ...appropriate, cost_source: 'usual' }, { maxPrice: 0 }))
  assert.equal(valid({ ...appropriate, cost_source: 'usual', category: 'Doctor' }, { maxPrice: 0 }), false, 'a doctor is never assumed free')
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
  // “Usually free, check first” is worth showing for low cost. A price, or a kind of place that charges, isn't.
  for (const change of [{ import_batch:'osm' }, { cost_source: 'usual' }, { source_type: 'community' }, { source_type: null }]) {
    assert.ok(accepts('low-cost ADHD therapy in Toronto', { ...therapy, ...change }))
    assert.equal(priceLabel({ ...therapy, ...change }), 'Usually free, check first')
  }
  for (const change of [{ price: 300 }, { cost_type: 'paid' }, { cost_type: null }]) assert.ok(!accepts('low-cost ADHD therapy in Toronto', { ...therapy, ...change }))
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

test('a town typed without “in” starts after what is looked for, and a name is never a town', () => {
  for (const [query, terms, city, region, guess] of [
    ['free food bank Vancouver BC', 'free food bank', 'vancouver', 'bc'], ['Food Bank Vancouver BC', 'food bank', 'vancouver', 'bc', true],
    ['dentist Calgary Alberta', 'dentist', 'calgary', 'ab'], ['dentist, Calgary, Alberta', 'dentist', 'calgary', 'ab'],
    ['robotics Kingston ON', 'robotics', 'kingston', 'on'], ['ABA Markham Ontario', 'aba', 'markham', 'on', true],
    ['swimming lessons Niagara-on-the-Lake Ontario', 'swimming lessons', 'niagara on the lake', 'on'],
    ["housing help St. John's NL", 'housing help', 'st john s', 'nl'], ['Grand Bank NL', '', 'grand bank', 'nl', true], ['Toronto, Ontario', '', 'toronto', 'on', true],
    ['food bank Ontario', 'food bank', '', 'on'], ['dentist Alberta', 'dentist', '', 'ab'], ['jobs BC', 'jobs', '', 'bc'],
    ['Autism Nova Scotia', 'autism', '', 'ns'], ['Community Living Ontario', 'community living', '', 'on'], ['yoga Quebec', 'yoga', '', 'qc'],
  ]) {
    const scope = support.placeScope(query)
    assert.deepEqual([scope?.terms, scope?.city, scope?.region, scope?.guess], [terms, city, region, guess], query)
  }
  for (const [query, terms, city, country] of [['ADHD coach Lagos Nigeria', 'adhd coach', 'lagos', 'NG'], ['tutor New Delhi India', 'tutor', 'new delhi', 'IN'],
    ['autismo São Paulo Brasil', 'autismo', 'sao paulo', 'BR'], ['New York, NY, US', '', 'new york', 'US']]) {
    const scope = support.placeScope(query)
    assert.deepEqual([scope?.terms, scope?.city, scope?.country], [terms, city, country], query)
  }
  for (const q of ['Autism Canada', 'disability support Canada', 'Community Living Toronto', 'Kids Help Phone']) assert.equal(support.placeScope(q), undefined, q)
})

test('what follows “in” isn’t always a place', () => {
  for (const q of ['walk-in clinic', 'walk in clinic', 'drop-in centre', 'drop‑in programs', 'live-in caregiver', 'in home support', 'in-home care', 'day program in the community',
    'ADHD in women', 'ADHD in adults', 'autism in girls', 'anxiety in teens', 'trauma in childhood', 'women in crisis', 'people in distress', 'jobs in retail', 'jobs in IT', 'jobs in HR', 'jobs in healthcare', 'work in tech',
    'help in school', 'help in English', 'clinic in Mandarin', 'classes in the evening', 'help in finding work', 'interested in art', 'doctor near work', 'help near campus', 'training in first aid', 'moving in together', 'support in my area']) {
    assert.equal(support.placeScope(q), undefined, q)
  }
  // The first one that is a place still counts.
  for (const [q, city, terms] of [['walk-in clinic in Toronto', 'toronto', 'walk in clinic'], ['drop-in child care in Hamilton', 'hamilton', 'drop in child care'], ['ADHD in women near Ottawa', 'ottawa', 'adhd in women'], ['jobs in IT in Halifax', 'halifax', 'jobs in it']]) {
    const scope = support.placeScope(q)
    assert.deepEqual([scope?.city, scope?.terms], [city, terms], q)
  }
})

test('a province or a state is read as people write it, and its code isn’t another country’s', () => {
  for (const [q, city, region, country] of [
    ['help in Vancouver, B.C.', 'vancouver', 'bc', 'CA'], ['help in Toronto, Ont.', 'toronto', 'on', 'CA'], ['jobs in PEI', '', 'pe', 'CA'], ['help in Newfoundland', '', 'nl', 'CA'], ['help in Quebec City', 'quebec', 'qc', 'CA'],
    ['help in Boston, MA', 'boston', 'ma', 'US'], ['help in Chicago, IL', 'chicago', 'il', 'US'], ['help in Austin TX', 'austin', 'tx', 'US'], ['help in Portland, Oregon', 'portland', 'or', 'US'], ['help in Atlanta, Georgia', 'atlanta', 'ga', 'US'], ['help in NYC', 'new york', undefined, 'US'],
    ['help in Tbilisi, Georgia', 'tbilisi', undefined, 'GE'], ['help in Mumbai, IN', 'mumbai', undefined, 'IN'], ['help in Casablanca, MA', 'casablanca', undefined, 'MA'], ['help in Port of Spain', 'port of spain', undefined, 'TT'],
    ['help in downtown Chicago', 'chicago', undefined, 'US'], ['help in Victoria Island, Lagos', 'lagos', undefined, 'NG'], ['help in Fort Saskatchewan', 'fort saskatchewan', undefined, undefined], ['help in Vancouver Island', 'vancouver island', undefined, undefined],
  ]) {
    const scope = support.placeScope(q)
    assert.deepEqual([scope?.city, scope?.region, scope?.country], [city, region, country], q)
  }
})

// What a person says next is never part of the place (the list of 27 December 2026).
const afterPlace = [
  ['Black therapist for ADHD in Atlanta no insurance', 'atlanta', undefined, 'US'], ['I live in Houston and I have no insurance, I need an ADHD assessment', 'houston', undefined, 'US'],
  ['BLACK THERAPIST IN ATLANTA NO INSURANCE', 'atlanta', undefined, 'US'], ['therapist in atlanta uninsured', 'atlanta', undefined, 'US'], ['therapist in Atlanta (no insurance)', 'atlanta', undefined, 'US'],
  ['therapist in Atlanta - not insured', 'atlanta', undefined, 'US'], ['therapist in Atlanta, Georgia without health insurance', 'atlanta', 'ga', 'US'], ['clinic in Decatur, GA no insurance', 'decatur', 'ga', 'US'],
  ['clinic in decatur ga uninsured', 'decatur', 'ga', 'US'], ['help in Houston TX 77002', 'houston', 'tx', 'US'], ['therapist in Atlanta Black owned', 'atlanta', undefined, 'US'], ['therapist in Atlanta weekend appointments', 'atlanta', undefined, 'US'],
  ['therapist in Atlanta mostly evenings', 'atlanta', undefined, 'US'], ['THERAPIST IN ATLANTA IN PERSON', 'atlanta', undefined, 'US'], ['therapist in Atlanta near Emory', 'atlanta', undefined, 'US'], ["therapist in Houston's north side", 'houston', undefined, 'US'],
  ['clinic in Lagos, Nigeria no insurance', 'lagos', undefined, 'NG'], ['clinic in the US no insurance', '', undefined, 'US'], ['clinic in Texas, USA', '', 'tx', 'US'], ['clinic in New York State', '', 'ny', 'US'], ['clinic in New York City no insurance', 'new york city', undefined, 'US'],
  ['clinic in Washington DC no insurance', 'washington', undefined, 'US'], ['clinic in Georgia no insurance', '', 'ga', 'US'], ['clinic in the Republic of Georgia', '', undefined, 'GE'], ['terapia em São Paulo no Brasil', 'sao paulo', undefined, 'BR'],
  // With no “in”.
  ['Black therapist Atlanta no insurance', 'atlanta', undefined, 'US'], ['ADHD coach Houston TX evenings', 'houston', 'tx', 'US'], ['Houston ADHD assessment', 'houston', undefined, 'US'], ['Chicago low cost clinic', 'chicago', undefined, 'US'],
  ['therapist for my son Houston no insurance', 'houston', undefined, 'US'], ['I moved to Houston and need a therapist', 'houston', undefined, 'US'],
]

test('what somebody needs, said straight after a place, never hides the place', () => {
  for (const [q, city, region, country] of afterPlace) {
    const scope = support.placeScope(q)
    assert.deepEqual([scope?.city, scope?.region, scope?.country], [city, region, country], q)
  }
  assert.equal(support.placeScope(afterPlace[0][0]).terms, 'black therapist for adhd no insurance')
  // The place's own name still goes on: these are towns, not Perth, Miami or Vancouver.
  for (const [q, city] of [['help in Perth Amboy', 'perth amboy'], ['help in Santiago de Compostela', 'santiago de compostela'], ['help in Miami Beach', 'miami beach'], ["help in Val-d'Or", 'val d or'], ['help in Come By Chance', 'come by chance'],
    ['help in Natashquan Indian Reserve No. 1', 'natashquan indian reserve no 1'], ['help in New York Presbyterian', 'new york presbyterian']]) assert.equal(support.placeScope(q)?.city, city, q)
  // Nor is a person, a name or a restaurant a place.
  for (const q of ['My friend Jordan needs ADHD support', 'my child Georgia has ADHD', 'My son Chad needs help with autism', 'Athens Restaurant', 'Oxford Learning Centre', 'Geneva Centre for Autism', 'KW Counselling Services',
    'Canada Disability Benefit', 'moving to a group home', 'Kids Help Phone is not open']) assert.equal(support.placeScope(q), undefined, q)
  assert.equal(support.placeScope('programs for people new to Canada in Toronto').city, 'toronto')
  const towns = townsJs.townIndex(everyPlace.places)
  for (const [q, name, terms, beside] of [['autism assessment in Toronto without insurance', 'Toronto, ON', 'autism assessment without insurance'], ['in Kingston Black therapist', 'Kingston, ON', 'black therapist'], ['in Kingston library', 'Kingston, ON', 'library'],
    ['the rent in Toronto is too high, I need housing help', 'Toronto, ON', 'the rent is too high i need housing help'], ['help in Hunt Club no insurance', 'Hunt Club, ON', 'help no insurance'], ['help in Union Station, Toronto', 'Toronto, ON', 'help', 'union station']]) {
    const place = towns.place(support.placeScope(q))
    assert.deepEqual([towns.called(place), place.terms, place.beside], [name, terms, beside], q)
  }
  assert.deepEqual(towns.meant(support.placeScope('help in Georgia'), { city: 'tbilisi', country: 'GE' }).country, 'GE', 'the country, for somebody who lives there')
})

test('no insurance is asking about the price', () => {
  for (const said of ['no insurance', 'without insurance', 'uninsured', 'not insured', 'no health insurance', 'without any medical insurance', "I don't have insurance", 'I dont have health insurance', 'we do not have coverage', "I'm not insured",
    "my insurance won't cover it", "my insurance doesn't pay", 'I lost my insurance', 'no OHIP', 'without a health card', 'underinsured']) {
    const needs = support.supportNeeds(`ADHD therapist in Toronto, ${said}`)
    assert.deepEqual([...needs].sort(), ['adhd', 'cost', 'therapy'], said)
    // Every word of it was used, and what a listing lacks is a lower price.
    assert.deepEqual(support.needWords(`ADHD therapist, ${said}`, needs).sort(), ['ADHD', 'low cost', 'therapist'], said)
  }
  for (const said of ['who takes my insurance', 'covered by insurance', 'with insurance', 'insurance']) assert.ok(!support.supportNeeds(`ADHD therapist, ${said}`).includes('cost'), said)
  assert.deepEqual([...support.wordsUsed('I live in Houston and I have no insurance, I need an ADHD assessment', ['cost', 'adhd', 'support'])].sort(), ['adhd', 'assessment', 'insurance', 'no'])
})

test('a part of a town is that town, and the areas people name are known', () => {
  const towns = townsJs.townIndex(everyPlace.places)
  const called = q => { const scope = support.placeScope(`help ${q}`), place = scope && towns.place(scope); return place && [towns.called(place), place.beside] }
  for (const [q, name, beside] of [
    ['in downtown Toronto', 'Toronto, ON'], ['in the west end of Ottawa', 'Ottawa, ON'], ['in east Vancouver', 'Vancouver, BC'], ['in the Toronto area', 'Greater Toronto Area, ON'], ['in the GTA', 'Greater Toronto Area, ON'],
    ['in Peel', 'Peel Region, ON'], ['in the Region of Peel', 'Peel Region, ON'], ['in Durham Region', 'Durham Region, ON'], ['in Muskoka', 'Muskoka, ON'], ['in Kitchener-Waterloo', 'Waterloo Region, ON'], ['in KW', 'Waterloo Region, ON'],
    ['in Northern Ontario', 'Northern Ontario'], ['in the Maritimes', 'The Maritimes'], ['in Western Canada', 'Western Canada'], ['in the Lower Mainland', 'Lower Mainland, BC'], ['in Vancouver Island', 'Vancouver Island, BC'],
    ['in Caledon', 'Caledon, ON'], ['in Scarborough, Toronto', 'Scarborough, ON'], ['in Regent Park, Toronto', 'Regent Park, ON'], ['in Brampton, Peel Region', 'Brampton, ON'], ['near Jane and Finch', 'Jane and Finch, ON'],
    ['near McMaster University', 'McMaster University, ON'], ['near Humber College in Toronto', 'Humber College, ON'], ['near U of T', 'U of T, ON'], ['near McGill', 'McGill, QC'], ['near UBC', 'UBC, BC'],
    ['near the University of Alberta', 'University of Alberta, AB'], ['near the University of British Columbia, Vancouver', 'University of British Columbia, BC'], ['near the Glebe', 'The Glebe, ON'],
    ['in Saint Catharines', 'St. Catharines, ON'], ["in St John's", "St. John's, NL"], ['in the Pas', 'The Pas, MB'], ['in Athens, Ontario', 'Athens, ON'], ['in Union Station, Toronto', 'Toronto, ON', 'union station'], ['in Kingston and Belleville', 'Kingston, ON', 'belleville'],
    // Streets, stations and schools named after a town.
    ['near Dundas Street'], ['near Queen and Dundas'], ['near Victoria Park'], ['near Union Station'], ['in Atlantic City'], ['in welding'], ['in Smallville'],
  ]) assert.deepEqual(called(q), name && [name, beside], q)
  // Every place in the list is itself when typed with its province.
  const lost = everyPlace.places.filter(([name, province]) => { const scope = support.placeScope(`help in ${name}, ${province}`); return !scope || !towns.place(scope) })
  assert.ok(lost.length < 8, lost.map(row => row[0]).join(', '))
  // The label is read again as the same place: the chats send it to the search.
  for (const { key } of towns.areaNames) {
    const label = towns.called(towns.place({ city: key, terms: '', label: '' })), again = support.placeScope(`in ${label}`)
    assert.equal(again && towns.called(towns.place(again)), label, key)
  }
  // Abroad, a town of ours is meant only when there is no other well-known one.
  for (const [q, home, country] of [['in Toronto', 'NG', undefined], ['in downtown Toronto', 'GB', undefined], ['in the GTA', 'IN', undefined], ['in Hamilton', 'NZ', 'NZ'], ['in Durham', 'GB', 'GB'], ['in London', 'GB', 'GB']]) {
    assert.equal(towns.meant(support.placeScope(`help ${q}`), { city: 'elsewhere', country: home }).country, country, `${q} from ${home}`)
  }
})

test('a need is read from what was typed, and a listing for somebody else is never a match', () => {
  for (const [typed, needs] of [
    ['Black therapist in Toronto', ['therapy', 'black']],
    ['family doctor in Ottawa who speaks Arabic', ['doctor', 'speaks:arabic']],
    // A woman describing herself hasn't asked for a women's service.
    ['Black woman with ADHD who cannot pay full price', ['cost', 'black', 'adhd', 'support']], ['ADHD group for women', ['women', 'adhd', 'group']], ['support group in Vancouver', ['group', 'support']], ['group home for autistic adults in Ottawa', ['autism', 'support']],
    ['speech therapist in Hamilton', ['speech']], ['massage therapist', []], ['therapy dog', []],
    ['library in Ottawa, Ontario', []], ['Jewish community centre', ['jewish']],
    // Where it is isn't who it is for.
    ['therapist near York University', ['therapy']], ['therapist in Blind River', ['therapy']], ['student therapist near York University', ['therapy', 'student']], ['therapist for blind students', ['therapy', 'student', 'blind']],
  ]) assert.deepEqual([...support.supportNeeds(typed)].sort(), [...needs].sort(), typed)
  const missing = (row, needs) => support.missingNeeds(row, needs)
  const clinic = { name: 'Oak Street Psychology', category: 'Therapist', description: 'ADHD assessments and counselling' }
  assert.deepEqual(missing(clinic, ['therapy', 'black', 'adhd']), ['black'])
  assert.deepEqual(support.needWords('Black therapist who speaks Arabic', ['black', 'speaks:arabic', 'cost']), ['Black', 'Arabic', 'low cost'])
  for (const row of [{ name: 'Jenny Craig', category: 'Therapist' }, { name: 'WW Studio', category: 'Therapist' }, { name: 'Study Inn', category: 'Hotel' }]) {
    assert.equal(missing(row, ['therapy']), null, row.name)
  }
  assert.equal(missing({ name: 'ADHD support group for parents' }, ['adhd', 'support']), null)
  assert.deepEqual(missing({ name: 'Pacific Plastic Surgery Group' }, support.supportNeeds('support group in Vancouver')), ['support'])
  assert.ok(support.isNeed('black') && support.isNeed('speaks:arabic'))
  for (const id of ['constructor', 'speaks:', 'speaks:klingon', '', null]) assert.equal(support.isNeed(id), false)
})

// ── The real search handler, word reader and queries, against a small directory ──
// The stand-in database reads the same filters the app sends (PostgREST's), and
// has the search function (STEP 77/78). No Next runtime, AI, sign-in or network.
const otherWordsJson = JSON.parse(readFileSync(new URL('./otherWords.json', import.meta.url), 'utf8'))
function load(path, modules) {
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
  if (name === 'geo_province') return row.location?.province ?? null
  if (name.startsWith('location->>')) return row.location?.[name.slice(11)] ?? null
  return row[name] ?? null
}
const like = pattern => new RegExp(`^${pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '[^]*').replace(/_/g, '[^]')}$`, 'i')
const list = value => value.replace(/^\(|\)$/g, '').split(',').map(v => v.replace(/^"|"$/g, ''))
/** One PostgREST condition, or a group of them. */
function condition(term) {
  const group = /^(and|or)\((.*)\)$/s.exec(term)
  if (group) { const parts = split(group[2]).map(condition); return row => parts[group[1] === 'and' ? 'every' : 'some'](test => test(row)) }
  const [, name, not, op, value] = /^([\w>-]+)\.(not\.)?(ilike|is|eq|neq|in|gte|lte)\.(.*)$/s.exec(term) ?? assert.fail(`unread filter: ${term}`)
  const test = { ilike: v => typeof v === 'string' && like(value.replace(/^"|"$/g, '')).test(v), is: v => v === null, eq: v => String(v) === value,
    neq: v => v !== null && String(v) !== value, in: v => list(value).includes(v), gte: v => v !== null && v >= Number(value), lte: v => v !== null && v <= Number(value) }[op]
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
const km = (a, b) => 6371 * 2 * Math.asin(Math.sqrt(Math.sin((b.lat - a.lat) * Math.PI / 360) ** 2 +
  Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin((b.lng - a.lng) * Math.PI / 360) ** 2))

const fewPlaces = { places: [['Toronto', 'ON', 43.65, -79.38, 2794356, 'town'], ['Ottawa', 'ON', 45.42, -75.69, 1017449, 'town'],
  ['Kitchener', 'ON', 43.45, -80.49, 256885, 'town'], ['Markham', 'ON', 43.86, -79.34, 338503, 'town'], ['Vancouver', 'BC', 49.26, -123.11, 662248, 'town'],
  ['London', 'ON', 42.98, -81.25, 422324, 'town'], ['Sydney', 'NS', 46.14, -60.19, 29904, 'town']] }
const at = Object.fromEntries(fewPlaces.places.map(([name, province, lat, lng]) => [name, { lat, lng, province }]))

const everyPlace = JSON.parse(readFileSync(new URL('./places.json', import.meta.url), 'utf8'))
function directory(places = fewPlaces) {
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
        .map(r => ({ id: r.id, price: r.price ?? null, avg: r.stars ?? 0, n: r.votes ?? 0, distance: lat != null && r.location?.lat != null ? km({ lat, lng }, r.location) : null }))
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

test('walk-in clinics need affirmative evidence, with other clinics explicitly labelled', async () => {
  const { state, run } = directory()
  const clinic = { name: 'Central Clinic', category: 'Clinic', location: at.Toronto }
  state.rows = [
    { ...clinic, id: 'silent', votes: 120 }, { ...clinic, id: 'no', description: 'We do not accept walk-ins.' },
    { ...clinic, id: 'old', name: 'Former Walk-In Clinic', description: 'Now by appointment only.' },
    { ...clinic, id: 'yes', description: 'Walk-ins welcome on weekdays.' },
    { ...clinic, id: 'fr', name: 'Clinique sans rendez-vous' }, { id:'not-care', name:'Walk-in Food Bank', location: at.Toronto },
  ]
  for (const args of [{ q:'Walk-in clinic' }, { q:'walk in clinic in Toronto' }, { q:'clinique sans rendez-vous' }, { q:'clinic in Toronto, ON', needs:'walkin' }]) {
    const result = await run(args)
    assert.deepEqual(result.results.map(r => r.id).sort(), ['fr','yes'], JSON.stringify(args))
    assert.equal(result.total, 2)
    assert.deepEqual(result.closest?.map(r=>r.id), ['silent'], JSON.stringify({ args, understood:result.understood }))
    assert.match(result.closest[0].missing.join(' '), /walk[ -]?in|sans rendez/i)
  }
  assert.deepEqual(support.supportNeeds('a walk in the park'), [])
  assert.ok(!support.supportNeeds('food bank that takes walk-ins').includes('walkin'))
  for (const description of ['No appointment needed. Walk-ins welcome.', 'We see people without an appointment.']) {
    assert.deepEqual(support.missingNeeds({ ...clinic, description }, ['walkin']), [], description)
  }
  for (const description of ['Walk-ins are currently not available.', 'Walk-ins are no longer accepted.',
    'Please do not visit without an appointment.', 'Pas de consultations sans rendez-vous.']) {
    assert.equal(support.missingNeeds({ ...clinic, description }, ['walkin']), null, description)
  }
  state.rows = [...Array.from({length:45},(_,i)=>({...clinic,id:`c${i}`})), { ...clinic,id:'only', name:'Walk In Clinic' }]
  const first = await run({ q:'Walk-in clinic', pageSize:'1' })
  assert.equal(first.results[0].id, 'only')
  assert.ok(first.closest.every(r=>r.missing.length))
})

test('event dates use the final occurrence and keep the whole last day, ignoring service history', () => {
  const cases = JSON.parse(readFileSync(new URL('../../../backend/tests/data/event_dates.json', import.meta.url), 'utf8'))
  for (const [day, ended, name, description] of cases) {
    assert.equal(support.eventEnded({ name, description, created_at:'2010-01-02', started_on:'2019-01-02' }, new Date(day)), ended, `${day}: ${description}`)
  }
})

test('a price or distance limit keeps a clinic search on checked listings even at zero', async () => {
  const { state, ids } = directory()
  const clinic = { name: 'Walk-in Clinic', category: 'Doctor', location: at.Toronto, cost_type: 'free', cost_source: 'listed', source_type: 'operator' }
  state.rows = [{ ...clinic, id: 'listed', category: 'Clinic' }, { ...clinic, id: 'unknown', cost_source: 'usual' }]
  const q = 'Find me a clinic'
  for (const limit of [{ cost: 'free' }, { maxPrice: '0' }]) {
    assert.deepEqual(await ids({ q, ai: '1', ...limit }), ['listed'])
    assert.deepEqual(await ids({ q: 'walk-in clinic', ...limit }), ['listed'])
  }
  const near = `${at.Toronto.lat},${at.Toronto.lng}`
  assert.deepEqual((await ids({ q, near, ai: '1', maxDistance: '0' })).sort(), ['listed', 'unknown'])
  assert.deepEqual(state.forbidden, [])
})

test('ended events stay out of counts, later pages, closest matches and current detail rows', async t => {
  const { state, run, request } = directory()
  const past = { ...appropriate, id:'a', name:'Annual ADHD Conference', description:'Peer support for Black students with ADHD. The conference is on October 24-25, 2020 at the college.' }
  const open = { ...past, id:'b', description:past.description.replace('2020','2099') }
  const service = { ...appropriate, id:'c', description:appropriate.description + '. Founded October 24, 2020.' }
  state.rows = [past, open, service]
  for (const args of [{ q:question }, { categories:appropriate.category }, { q:'conference', exact:'1', maxPrice:'10' }]) {
    const first = await run({ ...args, pageSize:'1' })
    assert.equal(first.total, args.q === 'conference' ? 1 : 2, JSON.stringify(args))
    assert.notEqual(first.results[0].id, 'a')
    if (first.total === 2) {
      const second = await run({ ...args, pageSize:'1', page:'2' })
      assert.equal(second.total, 2)
      assert.deepEqual([first.results[0].id, second.results[0].id].sort(), ['b','c'])
    }
  }
  state.rows = [{ ...past, description:past.description.replace('Black ',''), location:at.Toronto }]
  const result = await run({ q:'support for a Black student with ADHD in Toronto' })
  assert.equal(result.total,0)
  assert.equal(result.closest, undefined)
  state.rows = [open]; state.details.b = {description:past.description}
  t.mock.method(console, 'error', () => {})
  assert.equal((await request({ q:question })).status, 500, 'a changed listing invalidates a checked page')
})

test('a mix of needs counts checked listings before paging, and calls no AI, semantic or product search', async t => {
  const { state, run, request, ids, suggest } = directory()
  const near = { ...appropriate, location: { lat: 43.65, lng: -79.38 } }
  const far = { ...appropriate, id: 'b', location: { lat: 44.31, lng: -78.32 } }
  state.rows = [...unrelated, near, far]
  const asked = { q: question, include: 'products' }
  for (const mode of [{}, { ai: '1', drop: 'norm:adhd' }, { q: '', conditions: 'black_neuro_students' }, { q: 'Black students ADHD support', exact: '1' }]) {
    const result = await run({ ...asked, ...mode, pageSize: '1', page: '2' })
    assert.equal(result.total, 2)
    assert.equal(result.checked, true)
    assert.deepEqual(result.results.map(r => r.id), ['b'])
  }
  assert.equal((await run({ ...asked, exact: '1' })).total, 0, 'the exact words: nothing says “neurodivergent”')
  assert.deepEqual(await ids({ ...asked, near: '43.87,-79.22', maxDistance: '50' }), ['a'])
  for (const near of ['', ',', '90.1,0']) {
    const response = await request({ ...asked, near, maxDistance: '50' })
    assert.equal(response.status, 422)
    assert.equal((await response.json()).code, 'location_required')
  }
  state.rows = [near, { ...far, cost_type: 'paid', price: 25 }, { ...near, id: 'c', cost_source: 'usual' }, { ...near, id: 'd', price: 0, cost_type: null }, { ...near, id: 'e', cost_type: null }]
  assert.deepEqual(await ids({ ...asked, cost: 'free' }), ['a', 'c', 'd'], 'usually free counts, and its label says to check')
  assert.deepEqual(await ids({ ...asked, cost: 'paid' }), ['b'])
  state.rows = unrelated
  assert.equal((await run({ ...asked, ai: '1' })).total, 0)
  assert.deepEqual(await suggest(question), [])
  // Counting or reading that doesn't add up is a failure, never “nothing found”.
  const log = t.mock.method(console, 'error', () => {})
  state.rows = [...Array.from({ length: 1000 }, (_, i) => ({ id: `brand-${i}`, name: 'Blacksmith student support office' })), near]
  assert.deepEqual(await ids(asked), ['a'], 'a service after the first thousand rows still counts')
  for (const count of [0, null, 1003]) { state.counted = count; assert.equal((await request(asked)).status, 500, String(count)) }
  state.counted = 20_001
  const tooMany = await request(asked)
  assert.deepEqual([tooMany.status, await tooMany.json()], [422, { code: 'too_many' }], 'too many to check says so')
  state.counted = undefined
  state.short = true
  assert.equal((await request(asked)).status, 500, 'a cut second page')
  state.short = false
  state.rows = [near, near]
  assert.equal((await request(asked)).status, 500, 'the same listing twice')
  state.rows = [near]
  state.noDetails = true
  assert.equal((await request(asked)).status, 500, 'a listing withdrawn since')
  state.noDetails = false
  state.details = { a: { cost_type: 'paid', price: 10 } }
  assert.equal((await request({ ...asked, cost: 'free' })).status, 500, 'a price changed since')
  state.details = {}
  state.busy = 1
  assert.deepEqual(await ids(asked), ['a'], 'a read the database stopped is asked once more')
  assert.equal(JSON.stringify(log.mock.calls.map(c => c.arguments)).includes(question), false, 'what was typed is not logged')
  assert.deepEqual(state.forbidden, [])
})

test('a place abroad never gets Canadian listings, or anything from a saved place', async () => {
  const { state, run, request, ids } = directory()
  state.user = { id: 'synthetic', location: { city: 'Markham', country: 'Canada' } }
  for (const [q, city, country] of [
    ['ADHD support in Lagos Nigeria', 'Lagos', 'NG'], ['autism support in Lagos Nigeria', 'Lagos', 'Nigeria'],
    ['ADHD support in London England', 'London', 'UK'], ['ADHD support group in Mumbai India', 'Mumbai', 'India'],
    ['ADHD support in New York, US', 'New York', 'USA'], ['autism services in Sydney Australia', 'Sydney', 'AU'],
    ['autismo São Paulo Brasil', 'Sao Paulo', 'Brazil'],
  ]) {
    const right = { id: 'right', name: 'ADHD and autism support group', description: 'Services for adults. Autismo.', cost_type: 'free', cost_source: 'usual', location: { city, country } }
    const wrong = [{ ...right, id: 'wrong', location: { city, province: 'ON', country: 'Canada' } }, { ...right, id: 'unknown', location: null }]
    for (const mode of [{}, { ai: '1' }, { exact: '1' }, { drop: 'place', near: '43,-79' }]) {
      state.rows = wrong
      const none = await run({ q, ...mode })
      assert.deepEqual([none.total, none.closest], [0, undefined], q)
      state.rows = [...wrong, right]
      assert.deepEqual(await ids({ q, ...mode, pageSize: '1' }), ['right'], q)
    }
    assert.equal((await request({ q, maxDistance: '30' })).status, 422)
  }
  assert.deepEqual(await ids({ q: 'autism support in São Paulo, Brasil. I cannot afford an assessment and have a long commute' }), ['right'])
  assert.deepEqual(state.forbidden, [])
  // Without a place, the saved one decides; a place typed goes before it.
  state.profile = true
  state.user.location = { city: 'Lagos', country: 'Nigeria', lat: 6.5, lng: 3.4 }
  const home = { id: 'home', name: 'ADHD support group', location: state.user.location }
  state.rows = [home, { ...home, id: 'away', location: { city: 'Toronto', country: 'CA' } }, { ...home, id: 'unknown', location: null }]
  for (const q of ['ADHD support', 'ADHD support near me']) assert.deepEqual(await ids({ q }), ['home'], q)
  assert.equal((await run({ q: 'ADHD support' })).you.country, 'Nigeria')
  assert.deepEqual(await ids({ q: 'ADHD support in Toronto Canada' }), ['away', 'unknown'], 'one with no place at all serves all of Canada')
  assert.deepEqual(await ids({ q: 'ADHD support', maxDistance: '0' }), ['home'])
})

test('the two searches with no insurance look in Atlanta and Houston, and leave no word unchecked', async () => {
  const { state, run } = directory()
  const therapist = { name: 'Peachtree Counselling', category: 'Therapist', description: 'Black therapists who work with adults with ADHD. Sliding scale.' }
  const assessor = { name: 'Bayou Assessments', category: 'Therapist', description: 'ADHD assessment and support. Fees based on income.' }
  state.rows = [{ ...therapist, id: 'canada', location: at.Toronto }, { ...assessor, id: 'canada-2', location: at.Toronto }, { ...therapist, id: 'nowhere' },
    { ...therapist, id: 'atlanta', location: { city: 'Atlanta', state: 'GA', country: 'US' } }, { ...therapist, id: 'dear', description: 'Black therapists. ADHD.', location: { city: 'Atlanta', state: 'GA', country: 'US' } },
    { ...assessor, id: 'houston', location: { city: 'Houston', state: 'TX', country: 'US' } }]
  for (const [q, id, place] of [['Black therapist for ADHD in Atlanta no insurance', 'atlanta', 'Atlanta, United States'],
    ['I live in Houston and I have no insurance, I need an ADHD assessment', 'houston', 'Houston, United States']]) for (const mode of [{}, { ai: '1' }]) {
    const page = await run({ q, ...mode })
    assert.deepEqual([page.results.map(r => r.id), page.scope.country, page.you.place, page.you.lost, page.unused ?? []], [[id], 'US', place, undefined, []], q)
    if (id === 'atlanta') assert.deepEqual(page.closest.map(r => [r.id, r.missing]), [['dear', ['low cost']]])
  }
  // The same in the six other languages.
  for (const q of ['terapeuta negra para TDAH en Atlanta sin seguro', 'thérapeute noire pour le TDAH à Atlanta sans assurance', '亚特兰大 黑人治疗师 多动症 没有保险', 'Schwarze Therapeutin für ADHS in Atlanta ohne Versicherung',
    'terapeuta nera per ADHD ad Atlanta senza assicurazione', 'terapeuta negra para TDAH em Atlanta sem seguro']) {
    const page = await run({ q })
    assert.deepEqual([page.results.map(r => r.id), page.you.place, page.unused ?? []], [['atlanta'], 'Atlanta, United States', []], q)
  }
  for (const q of ['Vivo en Houston y no tengo seguro, necesito una evaluación de TDAH', 'J’habite à Houston et je n’ai pas d’assurance, j’ai besoin d’une évaluation du TDAH', '我住在休斯顿，没有保险，需要多动症评估',
    'Ich wohne in Houston und habe keine Versicherung, ich brauche eine ADHS-Diagnose', 'Vivo a Houston e non ho l’assicurazione, ho bisogno di una valutazione ADHD', 'Moro em Houston e não tenho plano de saúde, preciso de uma avaliação de TDAH']) {
    const page = await run({ q })
    assert.deepEqual([page.results.map(r => r.id), page.you.place, page.unused ?? []], [['houston'], 'Houston, United States', []], q)
  }
  // A dentist has to be a dentist, and the closest ones say what they don't.
  const dentist = { name: 'King Street Dental', category: 'Doctor', location: at.Toronto }
  state.rows = [{ ...dentist, id: 'dentist' }, { ...dentist, id: 'fair', description: 'Sliding scale' }, { id: 'other', name: 'Low Sensory Mornings', category: 'Recreation', description: 'Low cost', location: at.Toronto }]
  for (const q of ['low cost dentist in Toronto', 'dentist in Toronto no insurance']) {
    const page = await run({ q })
    assert.deepEqual([page.results.map(r => r.id), page.closest.map(r => [r.id, r.missing]), page.unused ?? []], [['fair'], [['dentist', ['low cost']]], []], q)
  }
  assert.deepEqual(state.forbidden.filter(label => label !== 'AI'), [])
})

test('few or no full matches: the closest ones, and what each doesn’t mention', async () => {
  const { state, run, ids } = directory()
  const therapist = { id: 't1', name: 'Oak Street Psychology', category: 'Therapist', description: 'ADHD assessments and counselling', location: at.Toronto }
  const black = { id: 'm', name: 'Black Health Alliance', category: 'Community Center', description: 'Wellness for the Black community', location: at.Toronto }
  state.rows = [therapist, black, { ...therapist, id: 'far', location: at.Markham }, { ...therapist, id: 'west', location: at.Vancouver },
    { id: 'diet', name: 'Jenny Craig', category: 'Therapist', location: at.Toronto }, { id: 'bar', name: 'Black Community Bistro', category: 'Restaurant', location: at.Toronto },
    { id: 'kids', name: 'Psychology for children aged 4–12', category: 'Therapist', location: at.Toronto }]
  const page = await run({ q: 'Black therapist in Toronto' })
  assert.deepEqual([page.total, page.results, page.scope.city, page.scope.region], [0, [], 'toronto', 'on'])
  const close = Object.fromEntries(page.closest.map(r => [r.id, r.missing]))
  assert.deepEqual([close.t1, close.m, close.far], [['Black'], ['therapist'], ['Black']])
  for (const id of ['west', 'diet', 'bar']) assert.ok(!(id in close), id)
  // The chats ask with needs worked out by rule, and nothing typed.
  assert.deepEqual((await run({ q: 'in Toronto, ON', needs: 'black,therapy,made up' })).closest.map(r => r.id).sort(), page.closest.map(r => r.id).sort())
  // One that has it all is a match, and comes before the closest.
  state.rows.push({ ...therapist, id: 'both', description: 'Counselling by Black therapists' })
  assert.deepEqual(await ids({ q: 'Black therapist in Toronto' }), ['both'])
  // “Who speaks Arabic” is kept, and said when nothing mentions it.
  state.rows = [{ id: 'd', name: 'Rideau Family Medicine', category: 'Doctor', description: 'Family medicine', location: at.Ottawa }]
  const doctor = await run({ q: 'family doctor in Ottawa who speaks Arabic' })
  assert.deepEqual([doctor.total, doctor.closest[0].missing], [0, ['Arabic']])
})

test('an ordinary search near a Canadian town lists the nearest first, and a town alone lists what is around it', async () => {
  const { state, run, request, ids } = directory()
  const library = { name: 'Public Library', category: 'Library', cost_type: 'free', cost_source: 'usual' }
  state.rows = [{ ...library, id: 'van', location: at.Vancouver }, { ...library, id: 'ott', location: at.Ottawa }, { ...library, id: 'tor', location: at.Toronto },
    { id: 'cafe', name: 'Bean Café', category: 'Café', cost_type: 'paid', cost_source: 'usual', location: at.Ottawa }, { id: 'doc', name: 'Dr. Lee', category: 'Doctor', cost_type: 'free', cost_source: 'usual', location: at.Ottawa }]
  for (const noFunction of [false, true]) {
    state.noFunction = noFunction
    const page = await run({ q: 'library in Ottawa, Ontario' })
    assert.deepEqual([page.results.map(r => r.id), page.nearCount, page.you.place, page.checked], [['ott', 'tor', 'van'], 1, 'Ottawa, ON', false])
    assert.deepEqual((await ids({ q: 'Ottawa, Ontario' })).sort(), ['cafe', 'doc', 'ott'], 'only what is around it')
    // Free, Paid and a price limit work, with and without words.
    assert.deepEqual(await ids({ q: 'library in Ottawa, Ontario', cost: 'free' }), ['ott', 'tor', 'van'])
    assert.deepEqual((await ids({ cost: 'free' })).sort(), ['ott', 'tor', 'van'], 'a doctor is never “usually free”')
    assert.deepEqual(await ids({ cost: 'paid' }), ['cafe'])
    assert.deepEqual((await ids({ maxPrice: '20' })).sort(), ['ott', 'tor', 'van'])
    assert.deepEqual(await ids({ near: '45.42,-75.69', maxDistance: '10', q: 'library' }), ['ott'])
    assert.equal((await request({ q: 'library', maxDistance: '10' })).status, 422, 'a distance needs a place to start from')
    assert.equal((await request({ q: 'library', near: '180,0', maxDistance: '10' })).status, 422)
  }
  assert.deepEqual(state.forbidden, [])
})

/** Every page of a search, joined: complete, with nothing twice. */
async function everyPage(run, args) {
  const rows = []
  for (let page = 1; ; page++) {
    const data = await run({ ...args, page: String(page) })
    const { maxPrice, maxDistance } = args
    assert.ok(support.completeSearchPage(data, [], page, 20, { scope: data.scope, ...(maxPrice && { maxPrice: Number(maxPrice) }), ...(maxDistance && { maxDistance: Number(maxDistance) }) }), `page ${page}`)
    rows.push(...data.results)
    if (rows.length >= data.total) { assert.equal(new Set(rows.map(r => r.id)).size, data.total); return rows }
  }
}
// Points a fixed number of km east of Toronto.
const east = away => ({ lat: 43.65, lng: -79.38 + away / 80.5 })
const nearToronto = { near: '43.65,-79.38', nearName: 'Toronto' }

test('a distance limit works in every order, however many places have no map point or how many match', async () => {
  const { state, run } = directory()
  const cafe = { name: 'Bean Café', category: 'Café', cost_type: 'paid', cost_source: 'usual' }
  state.rows = [
    ...Array.from({ length: 1290 }, (_, i) => ({ ...cafe, id: `near-${String(i).padStart(4, '0')}`, location: east(1 + (i * 7919) % 1290 / 1290 * 20), ...(i % 97 === 0 && { stars: 1 + i % 5, votes: 1 }) })),
    ...Array.from({ length: 30 }, (_, i) => ({ ...cafe, id: `loved-${i}`, stars: 5, votes: 9 })), ...Array.from({ length: 40 }, (_, i) => ({ ...cafe, id: `quiet-${i}` })),
    { ...cafe, id: 'far', stars: 5, votes: 9, location: at.Ottawa },
  ]
  // More than can be read one by one.
  state.counted = 9400
  for (const sort of ['rating:desc', 'reviews:desc', 'rating:asc', 'distance:asc', 'distance', 'relevance:desc', '']) {
    const rows = await everyPage(run, { ...nearToronto, maxDistance: '25', ...(sort && { sort }) })
    assert.equal(rows.length, 1290, sort)
    assert.ok(rows.every(r => r.id.startsWith('near-')), sort)
    const key = { rating: r => r.averageRating, reviews: r => r.ratingCount, distance: r => -r.distance, relevance: () => 0, '': r => -r.distance }[sort.split(':')[0]]
    const way = sort === 'rating:asc' ? 1 : -1
    assert.ok(rows.every((r, i) => !i || (key(r) - key(rows[i - 1])) * way >= 0), `${sort} in order`)
    // Equal places come nearest first.
    if (sort === 'rating:desc') assert.ok(rows.every((r, i) => !i || r.averageRating !== rows[i - 1].averageRating || r.distance >= rows[i - 1].distance))
  }
})

test('“up to $20” puts prices and usually free places in one order', async () => {
  const { state, run } = directory()
  state.rows = [
    ...[['ott', 8, at.Ottawa], ['tor', 10, east(3.5)], ['van', 20, at.Vancouver], ['mid', 18, east(12.5)], ['none', 15, null]].map(([id, price, location]) =>
      ({ id: `priced-${id}`, name: 'Social club', category: 'Support Group', cost_type: 'paid', cost_source: 'listed', price, location })),
    ...Array.from({ length: 47 }, (_, i) => ({ id: `park-${i}`, name: 'Green Park', category: 'Park', cost_type: 'free', cost_source: 'usual', location: i < 45 ? east(i + 1) : at.Vancouver })),
    { id: 'dear', name: 'Social club', category: 'Support Group', cost_type: 'paid', cost_source: 'listed', price: 21, location: east(1) },
  ]
  const place = id => ids.indexOf(id)
  let ids = (await everyPage(run, { ...nearToronto, maxPrice: '20' })).map(r => r.id)
  assert.equal(ids.length, 52)
  assert.deepEqual(ids.slice(0, 5), ['park-0', 'park-1', 'park-2', 'priced-tor', 'park-3'], 'nearest first, whatever it costs')
  assert.ok(place('priced-mid') === 13 && place('priced-ott') > place('park-44') && place('priced-ott') < place('priced-van'))
  ids = (await everyPage(run, { ...nearToronto, maxPrice: '20', maxDistance: '30' })).map(r => r.id)
  assert.deepEqual([ids.length, place('priced-ott'), place('priced-none')], [32, -1, -1])
  ids = (await everyPage(run, { ...nearToronto, maxPrice: '20', sort: 'cost:asc' })).map(r => r.id)
  assert.deepEqual(ids.slice(-5), ['priced-ott', 'priced-tor', 'priced-none', 'priced-mid', 'priced-van'], 'cheapest first')
  ids = (await everyPage(run, { ...nearToronto, minPrice: '9', maxPrice: '20', sort: 'cost:desc' })).map(r => r.id)
  assert.deepEqual(ids, ['priced-van', 'priced-mid', 'priced-none', 'priced-tor'])
})

test('too many in a province: the ones around its largest town, and never the next province’s', async () => {
  const { state, run, request } = directory()
  const cafe = { name: 'Bean Café', category: 'Café', cost_type: 'paid', cost_source: 'usual' }
  state.rows = [...Array.from({ length: 1100 }, (_, i) => ({ ...cafe, id: `ont-${i}`, location: { ...(i < 45 ? east(i % 20) : at.Ottawa), province: 'ON' } })),
    { ...cafe, id: 'van', stars: 5, votes: 9, location: at.Vancouver }, { ...cafe, id: 'none', stars: 5, votes: 9 }]
  state.counted = 7000
  for (const sort of ['', 'rating:desc']) {
    const first = await run({ q: 'cafés in Ontario', sort })
    assert.deepEqual([first.total, first.you.place, first.checked, first.scope.region], [45, 'Toronto, ON', true, 'on'], sort)
    assert.ok((await everyPage(run, { q: 'cafés in Ontario', sort })).every(r => r.id.startsWith('ont-')), sort)
  }
  // With no way to narrow it, it says there are too many. That isn't “nothing found”.
  state.noFunction = true
  state.rows = state.rows.map((r, i) => ({ ...r, location: east(i % 20) }))
  const answer = await request({ q: 'cafés', ...nearToronto, maxDistance: '50' })
  assert.deepEqual([answer.status, await answer.json()], [422, { code: 'too_many' }])
})

test('one that names Toronto and has no map point is near Toronto', async () => {
  const { state, run } = directory()
  const centre = { name: 'Learning centre', category: 'Support Group', description: 'ADHD support', delivery: 'in_person' }
  state.rows = [
    { ...centre, id: 'pin', location: east(30) }, { ...centre, id: 'named', location: { city: 'Toronto', province: 'ON' } }, { ...centre, id: 'national' },
    { ...centre, id: 'ottawa', location: { city: 'Ottawa', province: 'ON' } }, { ...centre, id: 'province', location: { province: 'ON' } }, { ...centre, id: 'far', location: at.Vancouver },
  ]
  state.user = { id: 'synthetic', location: { city: 'Toronto', province: 'ON', country: 'Canada', ...at.Toronto, province: 'ON' } }
  state.profile = true
  // Ordered by the database, and checked listing by listing.
  for (const q of ['learning', 'ADHD support']) {
    const page = await run({ q })
    assert.deepEqual([page.results.map(r => r.id), page.nearCount], [['named', 'pin', 'ottawa', 'province', 'national', 'far'], 2], q)
    assert.equal(page.results[0].distance, undefined, 'never shown as a distance')
    assert.deepEqual((await run({ q, pageSize: '2', page: '2' })).results.map(r => r.id), ['ottawa', 'province'])
  }
  // A limit still needs a measured place.
  assert.deepEqual((await run({ q: 'learning', ...nearToronto, maxDistance: '50' })).results.map(r => r.id), ['pin'])
})

test('“local” community groups are the town’s, or near the person where we know no town', async () => {
  const { state, ids } = directory()
  const group = { name: 'Neighbours', category: 'Support Group', tags: ['community_group'] }
  state.local = true
  state.rows = [{ ...group, id: 'tor', location: { city: 'Toronto', province: 'ON' } }, { ...group, id: 'van', location: at.Vancouver }, { ...group, id: 'uk', location: { city: 'London', country: 'UK', lat: 51.51, lng: -0.1 } }]
  assert.deepEqual(await ids({ near: '43.66,-79.39' }), ['tor'], 'no map point, but it names the city')
  assert.deepEqual(await ids({ near: '51.5,-0.12' }), ['uk'], 'London, England has no town of ours: 30 km')
  assert.deepEqual(await ids({ near: '6.5,3.4' }), [], 'none in Canada for a person in Lagos')
})

test('a town typed without “in” is one we know, or one a listing names, or not a town', async () => {
  const { state, run, plan } = directory()
  const read = async (q, listed = false) => { const p = await plan(q, { listed: async () => listed }); return [p.place, p.typed, p.hasPlace, p.names] }
  assert.deepEqual(await read('ABA Markham Ontario'), ['Markham, ON', 'aba', true, ['aba', 'ABA Markham Ontario']])
  assert.deepEqual(await read('Meals on Wheels Toronto Ontario'), ['Toronto, ON', 'meals on wheels', true, ['meals on wheels', 'Meals on Wheels Toronto Ontario']])
  assert.deepEqual((await read('Elora Ontario', true)).slice(0, 3), ['Elora, Ontario', '', true])
  assert.deepEqual((await read('Skate Ontario')).slice(0, 3), ['Ontario', 'skate', true])
  assert.deepEqual(await read('March of Dimes Canada'), [undefined, 'March of Dimes Canada', false, ['March of Dimes Canada']])
  assert.deepEqual((await read('a doctor in Elora, Ontario', true)).slice(0, 3), ['Elora, Ontario', 'a doctor', true])
  assert.deepEqual((await read('a doctor in Elora, Ontario')).slice(0, 3), ['Ontario', 'a doctor', true], 'nobody has heard of it, so it is somewhere in Ontario')
  assert.deepEqual((await plan('a doctor in Elora, Ontario', { listed: async () => false })).unused, ['Elora'], 'and the page says that wasn’t checked')

  const inOntario = { location: { province: 'ON' } }
  state.rows = [{ id: 'elora', name: 'Elora Library', category: 'Library', location: { city: 'Elora', province: 'ON' } }, { id: 'food', name: 'Good Neighbour Food Bank', category: 'Food Support', ...inOntario },
    { id: 'skate', name: 'Skate Ontario', category: 'Recreation', ...inOntario }, { id: 'bc', name: 'Food Bank', category: 'Food Support', location: { province: 'BC' } },
    { id: 'social', name: 'Social Group (Autism Nova Scotia)', category: 'Support Group', description: 'autistic adults', location: { province: 'NS' } },
    { id: 'other', name: 'Autism support', category: 'Support Group', description: 'autistic adults', location: { province: 'NS' } }]
  for (const [q, ids, place] of [['Elora Ontario', ['elora'], 'Elora, Ontario'], ['food bank Ontario', ['food'], 'Ontario'], ['Skate Ontario', ['skate'], 'Ontario'], ['Autism Nova Scotia', ['social', 'other'], 'Nova Scotia']]) {
    const page = await run({ q })
    assert.deepEqual([page.results.map(r => r.id), page.you.place, page.you.placeTyped], [ids, place, true], q)
  }
})

test('listings in an area, all of a city, and around a campus; and a name we don’t know has to be in the listing', async () => {
  const { state, run, ids } = directory(everyPlace)
  const point = name => { const [, province, lat, lng] = everyPlace.places.find(p => p[0] === name); return { lat, lng, province } }
  const clinic = { name: 'Clinic', category: 'Therapist', description: 'ADHD therapy' }
  const pool = { name: 'Pool', category: 'Swimming', description: 'Swimming lessons' }
  const where = { tor: 'Toronto', scar: 'Scarborough', miss: 'Mississauga', bram: 'Brampton', bolton: 'Bolton', ham: 'Hamilton', ott: 'Ottawa', kan: 'Kanata', gat: 'Gatineau', van: 'Vancouver', sur: 'Surrey', hal: 'Halifax' }
  const inThese = { gta: ['bolton', 'bram', 'miss', 'scar', 'tor'], peel: ['bolton', 'bram', 'miss'] }
  for (const row of [clinic, pool]) {
    state.rows = Object.entries(where).map(([id, name]) => ({ ...row, id, location: point(name) }))
    const what = row === clinic ? 'ADHD therapy' : 'swimming'
    for (const [q, expected, place] of [['in the GTA', inThese.gta, 'Greater Toronto Area, ON'], ['in Peel', inThese.peel, 'Peel Region, ON'], ['in the Lower Mainland', ['sur', 'van'], 'Lower Mainland, BC'], ['in the Maritimes', ['hal'], 'The Maritimes'], ['in Caledon', ['bolton'], 'Caledon, ON']]) {
      const page = await run({ q: `${what} ${q}` })
      const found = page.checked ? page.results : page.results.filter(r => r.distance <= 20)
      assert.deepEqual([found.map(r => r.id).sort(), page.you.place, page.you.placeTyped], [expected, place, true], `${what} ${q}`)
    }
  }
  // Kanata is in Ottawa, and what is near McMaster is in Hamilton.
  state.rows = Object.entries(where).map(([id, name]) => ({ ...clinic, id, location: point(name) }))
  assert.deepEqual((await ids({ q: 'ADHD therapy in Ottawa' })).sort(), ['kan', 'ott'])
  assert.deepEqual((await ids({ q: 'ADHD therapy in downtown Toronto' })).sort(), ['scar', 'tor'])
  const campus = await run({ q: 'ADHD therapy near McMaster University' })
  assert.deepEqual([campus.results.map(r => r.id), campus.scope.around], [['ham'], true])
  // How far it is says something from a campus, but not from the largest town of a region.
  assert.ok(campus.results[0].distance < 10)
  assert.deepEqual((await run({ q: 'ADHD therapy in the GTA' })).results.map(r => r.distance), Array(5).fill(undefined))
  // “Jobs in welding” has to mention welding. So does a town abroad that we don't know, so Canada's services are never shown as if they were there.
  state.rows = [{ id: 'weld', name: 'Trades Hub', category: 'Employment', description: 'Jobs in welding and carpentry', location: point('Toronto') }, { id: 'jobs', name: 'Job Centre', category: 'Employment', description: 'Jobs', location: point('Toronto') },
    { ...clinic, id: 'tor', location: point('Toronto') }, { ...clinic, id: 'national' }]
  for (const [q, expected, lost] of [['jobs in welding', ['weld'], 'welding'], ['ADHD therapy in Nkoranza', [], 'Nkoranza'], ['swimming near Nkoranza', [], 'Nkoranza'], ['ADHD therapy in Nkoranza, Ghana', [], undefined], ['jobs in Smallville, Canada', [], 'Smallville']]) {
    const page = await run({ q })
    assert.deepEqual([page.results.map(r => r.id), page.closest, page.you.lost, page.you.placeTyped], [expected, undefined, lost, !lost], q)
  }
  assert.deepEqual(state.forbidden, [])
})

test('a town typed with no country is the person’s own, then one in their province, then the famous one', async () => {
  const { state, run, ids } = directory()
  const library = { name: 'Public Library', category: 'Library' }
  state.rows = [{ ...library, id: 'ns', location: { ...at.Sydney, city: 'Sydney' } }, { ...library, id: 'au', location: { city: 'Sydney', country: 'Australia', lat: -33.87, lng: 151.2 } }]
  const asked = { q: 'library in Sydney' }
  state.user = null
  assert.deepEqual([(await ids(asked)), (await run(asked)).you.country], [['au'], 'AU'], 'nobody signed in')
  state.profile = true
  for (const [location, first, country] of [
    [{ city: 'Sydney', province: 'NS', country: 'Canada' }, 'ns', 'CA'], [{ city: 'Halifax', province: 'Nova Scotia' }, 'ns', 'CA'],
    [{ city: 'Toronto', province: 'Ontario', country: 'Canada' }, 'au', 'AU'], [{ city: 'Sydney', province: 'New South Wales', country: 'Australia' }, 'au', 'AU'],
    [{ city: 'Sydney', country: 'United Kingdom' }, undefined, 'GB'],
  ]) {
    state.user = { id: 'synthetic', location }
    const page = await run(asked)
    assert.deepEqual([page.results[0]?.id, page.you.country], [first, country], JSON.stringify(location))
  }
  // Typed in full, where they live doesn't matter, and isn't read.
  state.profile = false
  assert.deepEqual(await ids({ q: 'library in Sydney, Australia' }), ['au'])
  assert.deepEqual(state.forbidden, [])
})

test('a search in another language finds what the English one does, and says what it searched for', async () => {
  const { state, run, ids } = directory()
  const inToronto = { city: 'Toronto', province: 'ON', country: 'Canada' }
  state.rows = [
    { id: 'black', name: 'Bloor Counselling', category: 'Therapist', description: 'A Black therapist for adults with ADHD', location: inToronto },
    { id: 'plain', name: 'Queen Counselling', category: 'Therapist', description: 'Therapy for adults', location: inToronto },
    { id: 'library', name: 'Lillian H. Smith', category: 'Library', location: inToronto },
    { id: 'biblio', name: 'Bibliothèque Gabrielle-Roy', category: 'Community Center', location: at.Montreal ?? { city: 'Montreal', province: 'QC', country: 'Canada' } },
    { id: 'casa', name: 'La Casa', category: 'Restaurant', location: inToronto }, { id: 'jobs', name: 'Job Skills', category: 'Employment', location: inToronto },
  ]
  for (const q of ['terapeuta negra con TDAH en Toronto', 'thérapeute noire avec un TDAH à Toronto', '多伦多有多动症的黑人治疗师', 'Schwarze Therapeutin mit ADHS in Toronto', 'terapeuta nera con ADHD a Toronto', 'terapeuta negra com TDAH em Toronto']) {
    const page = await run({ q })
    assert.deepEqual([page.results.map((r) => r.id), page.you.place, page.checked], [['black'], 'Toronto, ON', true], q)
    assert.match(page.read, /therapist/, q)
  }
  // What a close one lacks is said in the person's own words, and so is what wasn't checked.
  const near = await run({ q: 'terapeuta negra con ansiedad en Toronto' })
  assert.deepEqual(near.closest.map((r) => [r.id, r.missing]), [['black', ['ansiedad']]])
  // English stays as it was typed, without a word about it.
  for (const q of ['Black therapist in Toronto', 'library in Toronto']) assert.equal((await run({ q })).read, undefined, q)
  // Quebec's libraries say so only in French, whichever language is typed.
  for (const q of ['library in Montreal', 'bibliothèque à Montréal', '蒙特利尔的图书馆']) assert.deepEqual((await run({ q })).results.map((r) => r.id).slice(0, 1), ['biblio'], q)
  // A listing's own name is looked for as it is; in a sentence, or on a Spanish page, the word is a word.
  assert.equal((await run({ q: 'La Casa' })).read, undefined)
  assert.equal((await run({ q: 'busco una casa' })).read, 'housing')
  state.language = 'es'
  assert.equal((await run({ q: 'casa' })).read, 'housing')
  // “Search the exact words instead”.
  const exact = await run({ q: 'terapeuta en Toronto', exact: '1' })
  assert.deepEqual([exact.read, exact.results.map((r) => r.id)], [undefined, []])
  assert.ok(!state.forbidden.includes('AI'))
})

test('a restaurant is no food bank', async () => {
  const { state, ids } = directory()
  state.rows = [{ id: 'dinner', name: 'Family Style Meals', category: 'Restaurant', description: '' }, { id: 'bank', name: 'Daily Bread', category: 'Food Support', description: '' }, { id: 'wheels', name: 'Meals on Wheels', category: 'Senior Care', description: '' }]
  assert.deepEqual((await ids({ q: 'food bank' })).sort(), ['bank', 'wheels'])
})

test('anxiety isn’t in Shaanxi', async () => {
  const { state, ids } = directory()
  state.rows = [{ id: 'noodles', name: 'Shaanxi Restaurant', category: 'Restaurant', description: '' }, { id: 'clinic', name: 'Bay Street Clinic', category: 'Therapist', description: 'Help with anxiety' }]
  for (const search of [{ q: 'anxiety' }, { q: 'anxious' }, { q: 'help with anxiety' }, { q: 'ansiedad en adultos' }]) assert.deepEqual(await ids(search), ['clinic'], JSON.stringify(search))
})

test('career counselling is about work, not therapy', async () => {
  const { plan } = directory()
  for (const q of ['career counselling near me', 'employment counsellor in Toronto']) assert.doesNotMatch(JSON.stringify(await plan(q)), /therap/i, q)
  assert.deepEqual((await plan('counselling in Toronto')).support, ['therapy'])
})
