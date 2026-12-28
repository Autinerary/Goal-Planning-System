// The US government's list of health centers: what the import keeps, and who a search shows them to.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { healthCenters, openSites, readCsv, titleOf } from '../../../scripts/import-health-centers.mjs'
import { priceLabel } from '../listingCost.js'
import { telHref } from '../../components/ui/safeUrl.ts'
import { directory, everyPlace } from './standIn.mjs'

// Rows as HRSA publishes them (27 December 2026, a few of the columns), and three made up, marked so, for what we leave out.
const HEAD = ['BPHC Assigned Number', 'Health Center Number', 'Health Center Name', 'Site Name', 'Site Address', 'Site City', 'Site State Abbreviation', 'Complete County Name',
  'Site Postal Code', 'Site Telephone Number', 'Site Web Address', 'Operating Hours per Week', 'Site Status Description', 'Health Center Type Description',
  'Health Center Service Delivery Site Location Setting Description', 'Health Center Location Type Description',
  'Geocoding Artifact Address Primary X Coordinate', 'Geocoding Artifact Address Primary Y Coordinate', 'Data Warehouse Record Create Date']
const active = ['Active', 'Service Site'], alone = ['Freestanding', 'Permanent'], day = '12/27/2026'
const sites = [
  ['BPS-H80-008136', 'H80CS00115', 'ERIE FAMILY HEALTH CENTER', 'Erie Clemente Wildcats Student Health Center', '1147 N Western Ave', 'Chicago', 'IL', 'Cook County', '60622-2992', '773-394-8821', 'www.eriefamilyhealth.org', '40.50', ...active, 'Co-located with School', 'Seasonal', '-87.68615052', '41.90248882', day],
  ['BPS-H80-018675', 'H80CS00215', 'TAPESTRY 360 HEALTH', 'Tapestry 360 Health - Kilmer', '6700 N Greenview Ave', 'Chicago', 'IL', 'Cook County', '60626-5799', '773-366-7704', 'https://tap360health.org/', '40.00', ...active, 'Co-located with School', 'Permanent', '-87.66849806', '42.00391555', day],
  ['BPS-H80-024735', 'H80CS00109', 'TCA HEALTH, INC. NFP', 'Mobile Student Health Clinic, Parking Lot B', '1029 E 130th St', 'Chicago', 'IL', 'Cook County', '60628-6908', '773-995-6300', 'www.tcahealth.org', '30.00', ...active, 'Unknown', 'Mobile', '-87.59555698', '41.65962900', day],
  ['BPS-H80-037644', 'H80CS00109', 'TCA HEALTH, INC. NFP', 'Mobile Oral Health Unit', '1029 E 130th St', 'Chicago', 'IL', 'Cook County', '60628-6908', '773-995-6300', '', '10.00', ...active, 'Unknown', 'Mobile', '-87.59555698', '41.65962900', day],
  ['BPS-H80-029780', 'H80CS00116', 'ALIVIO MEDICAL CENTER, INC', 'Alivio Medical Center Dental at 63rd St.', '4255 W 63rd St', 'Chicago', 'IL', 'Cook County', '60629-5041', '773-254-1400', 'www.aliviomedicalcenter.org', '40.00', ...active, ...alone, '-87.72976131', '41.77833351', day],
  ['BPS-H80-033773', 'H80CS00324', 'University of Illinois', 'UI Health Mile Square Health Center Back of the Yards', '4634 S Bishop St', 'Chicago', 'IL', 'Cook County', '60609-3240', '312-355-5645', '', '40.00', ...active, ...alone, '-87.66179782', '41.80942300', day],
  ['BPS-H80-000121', 'H80CS00597', 'COMMUNITY HEALTHCARE NETWORK, INC.', 'Queens Health Center Site', 'Sutphin Blvd', 'Jamaica', 'NY', 'Queens County', '11435-5435', '718-657-7088', 'www.chnnyc.org', '47.00', ...active, ...alone, '-73.79949974', '40.69311590', day],
  ['BPS-H80-007901', 'H80CS00253', 'Central Jersey Medical Center Inc.', 'Central Jersey Medical Center', '275 Hobart St', 'Perth Amboy', 'NJ', 'Middlesex County', '08861-3396', '732-376-9333', 'www.jrmc.us', '62.00', ...active, ...alone, '-74.26992903', '40.50819699', day],
  ['BPS-H80-013660', 'H80CS00253', 'Central Jersey Medical Center Inc.', 'Central Jersey Medical Center Mobile Van 2', '275 Hobart St', 'Perth Amboy', 'NJ', 'Middlesex County', '08861-3396', '732-376-9333', 'www.jrmc.us', '8.00', ...active, 'Unknown', 'Mobile', '-74.26992903', '40.50819699', day],
  ['BPS-H80-003523', 'H80CS00182', 'MIAMI BEACH COMMUNITY HEALTH CENTER INC', 'Beverly Press Health Center', '1221 71st St', 'Miami Beach', 'FL', 'Miami-Dade County', '33141-3647', '305-538-8835', 'miamibeachhealth.org', '52.00', ...active, ...alone, '-80.13201594', '25.85468631', day],
  ['BPS-H80-014723', 'H80CS00695', 'HPM FOUNDATION, INC', 'HPM Foundation Inc. Culebra', 'BOLE BUILDINGDR. PEDRO MARQUEZ ST. FINAL', 'Culebra', 'PR', 'Culebra Municipio', '00775', '787-268-4171 x0000', 'healthpromed.org', '45.00', ...active, ...alone, '-65.29158400', '18.31349099', day],
  ['BPS-H80-037872', 'H80CS00390', 'FAMILY MEDICAL CENTER OF MICHIGAN, INC.', 'Family Medical Center - Noble Elementary-Middle School', '8646 Fullerton St', 'Detroit', 'MI', 'Wayne County', '48238-3033', '313-873-0377', '', '24.00', ...active, 'Co-located with School', 'Permanent', '-83.15602153', '42.38083792', day],
  ['BPS-H80-035969', 'H80CS06629', 'PEACH TREE HEALTHCARE', 'Peach Tree Yuba County Probation', '120 5th St', 'Marysville', 'CA', 'Yuba County', '95901-5734', '530-749-7535', '', '16.00', ...active, ...alone, '-121.58571881', '39.14038526', day],
  ['BPS-H80-034066', 'H80CS00076', 'KEYSTONE RURAL HEALTH CENTER', 'Keystone Agricultural Worker Program - Berks Co.', '1981 State Hill Rd', 'Reading', 'PA', 'Berks County', '19610-1605', '610-372-5001', '', '47.50', ...active, ...alone, '-75.97526277', '40.33917654', day],
  ['made-up-1', 'made-up', 'Made-up Health', 'Made-up Clinic - CLOSED', '1 Test St', 'Chicago', 'IL', 'Cook County', '60601', '312-555-0100', '', '0', ...active, ...alone, '-87.6', '41.8', day],
  ['made-up-2', 'made-up', 'Made-up Health', 'Made-up Pharmacy', '2 Test St', 'Chicago', 'IL', 'Cook County', '60601', '312-555-0101', '', '40', ...active, ...alone, '-87.6', '41.8', day],
  ['made-up-3', 'made-up', 'Made-up Health', 'Made-up Clinic', '3 Test St', 'Chicago', 'IL', 'Cook County', '60601', '312-555-0102', '', '40', ...active, 'Domestic Violence Shelter', 'Permanent', '-87.6', '41.8', day],
  ['made-up-4', 'made-up', 'Made-up Health', 'Made-up Men’s Shelter Clinic', '4 Test St', 'Chicago', 'IL', 'Cook County', '60601', '312-555-0103', '', '40', ...active, ...alone, '-87.6', '41.8', day],
  ['made-up-5', 'made-up', 'Made-up Health', 'Made-up Nursing Home', '5 Test St', 'Chicago', 'IL', 'Cook County', '60601', '312-555-0104', '', '40', ...active, ...alone, '-87.6', '41.8', day],
  ['made-up-6', 'made-up', 'Made-up Health', 'Mission Hills Public Housing Clinic', '6 Test St', 'Boise', 'ID', 'Ada County', '83702', '208-555-0105', '', '40', ...active, ...alone, '-116.202', '43.615', day],
]
const csv = [HEAD, ...sites].map(row => row.map(cell => (/[",]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell)).join(',')).join('\r\n') + '\r\n'
const { rows, out, read, asOf } = healthCenters(readCsv('\ufeff' + csv))
const named = part => rows.find(r => r.name.includes(part)) ?? assert.fail(part)

test('the import keeps the name, address, phone, website and source, and says fees go by income', () => {
  assert.equal(read, sites.length)
  assert.equal(asOf, '2026-12-27')
  const kilmer = named('Kilmer')
  assert.deepEqual([kilmer.name, kilmer.location.address, kilmer.location.city, kilmer.location.province, kilmer.location.country, kilmer.location.postal_code],
    ['Tapestry 360 Health - Kilmer', '6700 N Greenview Ave', 'Chicago', 'IL', 'United States', '60626-5799'])
  assert.deepEqual(kilmer.contact_info, { phone: '773-366-7704', email: null, website: 'https://tap360health.org/' })
  assert.match(kilmer.source_url, /^https:\/\/data\.hrsa\.gov\//)
  assert.match(kilmer.source_attribution, /HRSA/)
  assert.equal(kilmer.source_ref, 'hrsa:BPS-H80-018675')
  assert.equal(named('Culebra').location.country, 'Puerto Rico')
  assert.equal(named('Culebra').contact_info.phone, '787-268-4171', '“x0000” is no extension')
  // Saved as pending, with no price: neither free nor an amount.
  for (const r of rows) {
    assert.deepEqual([r.status, r.price, r.cost_type, r.source_type], ['pending', null, null, 'open_data'])
    assert.equal(priceLabel(r), 'Fees based on income, ask first')
    assert.match(r.description, /Fees based on income/)
    // Nobody has checked what these places are like.
    assert.doesNotMatch(`${r.name} ${r.description} ${r.tags}`, /autis|neuro|friendly|adhd|rated|verified|recommended|\bfree\b/i)
    assert.match(r.description, /Nobody here has reviewed it yet\./)
  }
})

test('closed sites, repeats, pharmacies, jails and shelters are left out, and counted', () => {
  assert.deepEqual(out, { closed: 1, 'in a jail or a probation office': 1, 'a pharmacy on its own': 1, 'at a domestic violence shelter': 1,
    'where people live (a shelter, care home or supportive housing)': 2, 'the same place twice': 2 })
  assert.equal(rows.length, read - 8)
  assert.ok(named('Mission Hills'), 'a place called Mission, and public housing, stay')
  assert.ok(!rows.some(r => /made-up|Van 2|Probation/i.test(r.name)))
  // A file whose columns changed stops the import rather than saving listings with no phone.
  assert.throws(() => healthCenters(readCsv(csv.replace('Site Telephone Number', 'Phone'))), /Missing: Site Telephone Number/)
})

test('a dentist is a dentist, and a name that says nothing gets the health center’s', () => {
  assert.equal(named('Alivio').category, 'Dentist')
  assert.equal(named('Mile Square').category, 'Doctor')
  assert.equal(titleOf('PS 75', 'Example Health'), 'PS 75 (Example Health)')
  assert.equal(titleOf('Beverly Press Health Center', 'Miami Beach Community Health Center'), 'Beverly Press Health Center')
})

test('a website that no longer exists is dropped, and one that only refuses a script stays', async () => {
  const answers = { 'https://gone.example/': 404, 'https://busy.example/': 403, 'https://moved.example/old': 404, 'https://moved.example/': 200 }
  const found = await openSites(['https://gone.example/', 'https://busy.example/', 'https://moved.example/old'], async url => {
    if (!(url in answers)) throw Object.assign(new Error('fetch failed'), { cause: { code: 'ENOTFOUND' } })
    return { status: answers[url], body: null }
  })
  assert.deepEqual(Object.fromEntries(found), { 'https://gone.example/': null, 'https://busy.example/': 'https://busy.example/', 'https://moved.example/old': 'https://moved.example/' })
})

test('a phone link dials the extension, and only the first of two numbers', () => {
  assert.equal(telHref('334-874-7428 x2'), 'tel:334-874-7428,2')
  assert.equal(telHref('+1 416-555-0100; +1 416-555-0101'), 'tel:+1 416-555-0100')
  assert.equal(telHref('416-555-0100'), 'tel:416-555-0100')
})

// Beside them, the kinds of listing we already have.
const ours = [
  { id: 'toronto', name: 'Example Low Cost Clinic', category: 'Doctor', description: 'A walk-in clinic with low cost care.', source_type: 'operator', location: { city: 'Toronto', province: 'ON', country: 'Canada', lat: 43.65, lng: -79.38 } },
  { id: 'windsor', name: 'Example Windsor Clinic', category: 'Doctor', description: 'A clinic with low cost care.', source_type: 'operator', location: { city: 'Windsor', province: 'ON', country: 'Canada', lat: 42.31, lng: -83.04 } },
  { id: 'legal', name: 'Example Legal Clinic', category: 'Community Group', description: 'Low cost legal help.', source_type: 'operator', location: { city: 'Toronto', province: 'ON', country: 'Canada', lat: 43.66, lng: -79.39 } },
]
const saved = rows.map(r => ({ ...r, id: r.source_ref, status: 'approved', created_at: '2026-12-27T00:00:00Z' }))
function withCenters() {
  const d = directory(everyPlace)
  d.state.rows = [...ours, ...saved]
  return d
}
const cities = found => [...new Set(found.results.map(r => r.location.city))]

test('“low cost clinic in Chicago” shows real places in Chicago', async () => {
  const { run } = withCenters()
  const found = await run({ q: 'low cost clinic in Chicago' })
  assert.equal(found.total, 4)
  assert.deepEqual(cities(found), ['Chicago'])
  assert.deepEqual(found.unused, [])
  assert.ok(found.results.every(r => r.source_type === 'open_data' && r.contact_info.phone && r.location.address))
  assert.equal(priceLabel(found.results[0]), 'Fees based on income, ask first')
  // Not free, and no amount to compare with a limit.
  assert.equal((await run({ q: 'clinic in Chicago', cost: 'free' })).total, 0)
  // One inside a school is mostly for its students, so the others come first.
  assert.deepEqual(found.results.map(r => r.tags.includes('in_a_school')), [false, false, true, true])
  assert.deepEqual((await run({ q: 'dentist in Chicago no insurance' })).results.map(r => r.name), ['Alivio Medical Center Dental at 63rd St.'])
})

test('a county, a borough and a town of its own are found', async () => {
  const { run } = withCenters()
  for (const [q, city] of [['clinic in Cook County', 'Chicago'], ['clinic in Queens', 'Jamaica'], ['clinic in New York', 'Jamaica'], ['low cost clinic in Perth Amboy', 'Perth Amboy'],
    ['low cost clinic in Miami Beach', 'Miami Beach'], ['clinic in Illinois', 'Chicago'], ['low cost clinic in Culebra, Puerto Rico', 'Culebra']])
    assert.deepEqual(cities(await run({ q })), [city], q)
})

test('nobody in Canada is sent across the border, and nothing we had is buried', async () => {
  const { state, run, ids, suggest } = withCenters()
  assert.deepEqual(await ids({ q: 'low cost clinic in Toronto' }), ['toronto'], 'and a legal clinic has no doctor')
  assert.ok((await ids({ q: 'low cost legal clinic in Toronto' })).includes('legal'), 'unless that is what they ask for')
  assert.deepEqual(await ids({ q: 'low cost clinic in Windsor, Ontario' }), ['windsor'])
  assert.deepEqual((await ids({ near: '42.31,-83.04', nearName: 'Windsor', q: 'clinic', maxDistance: '50' })), ['windsor'], 'Detroit is 10 km away')
  assert.deepEqual(await ids({ q: 'low cost clinic' }), ['toronto', 'windsor'])
  // Nor all of the US at once: too many to check. The page shows directories for it.
  assert.deepEqual(await ids({ q: 'low cost clinic in the United States' }), [])
  // With no place typed, only ours: 16,500 places in the US would bury them.
  const everywhere = await run({ q: 'clinic' })
  assert.ok(everywhere.results.length && everywhere.results.every(r => r.source_type !== 'open_data'))
  assert.ok(!(await suggest('Alivio')).length)
  // “Reading” is a town in Pennsylvania, and something to get help with.
  assert.equal((await run({ q: 'low cost help in reading' })).you.placeTyped, false)
  assert.deepEqual(cities(await run({ q: 'low cost clinic in Reading' })), ['Reading'])
  // Around a point in the US, they are there.
  state.calls.length = 0
  assert.deepEqual(cities(await run({ near: '41.88,-87.63', nearName: 'Chicago', q: 'clinic', maxDistance: '40' })), ['Chicago'])
})

test('somebody whose profile says Chicago gets Chicago without typing it, and no other town', async () => {
  const { state, run } = withCenters()
  state.profile = true
  state.user = { id: 'u', location: { city: 'Chicago', province: 'IL', country: 'United States', lat: 41.88, lng: -87.63 } }
  const found = await run({ q: 'low cost clinic' })
  assert.deepEqual(cities(found), ['Chicago'])
  assert.equal(found.scope.city, 'chicago')
  assert.equal(found.you.savedCountry, 'US')
})
