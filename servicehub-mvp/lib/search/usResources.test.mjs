// The US lists (scripts/import-us-resources.mjs): what becomes a listing, and who a search shows it to.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readable, usPhone, readXlsx, unzip } from '../../../scripts/us/files.mjs'
import { collegeRows, housingRows, libraryRows, networkRows, treatmentRows, tribalRows } from '../../../scripts/us/sources.mjs'
import { NETWORKS } from '../../../scripts/us/networks.mjs'
import { withoutRepeats, withoutUnreachable } from '../../../scripts/import-us-resources.mjs'
import { isPrivatePlace } from '../maps/google-links.ts'
import { missingNeeds, supportNeeds } from './support.ts'
import { directory, everyPlace } from './standIn.mjs'

const now = '2026-12-28T00:00:00.000Z'
// Made-up records, in the shape each source publishes.
const facility = (name1, extra = {}) => ({ name1, name2: '', street1: '1 Test St', city: 'Houston', state: 'TX', zip: '77002', phone: '713-555-0100', website: 'https://made-up.example/',
  latitude: '29.75', longitude: '-95.36', services: [], ...extra })
const says = (...pairs) => pairs.map(([f2, f3]) => ({ f2, f3 }))
const clinic = facility('MADE-UP COUNSELING CENTER', { services: says(['TC', 'Mental health treatment'], ['SET', 'Outpatient'], ['PYAS', 'Sliding fee scale (fee is based on income and other factors)'],
  ['SL', 'Sign language services for the deaf and hard of hearing; Spanish'], ['SG', 'Veterans; Persons with eating disorders'], ['AGE', 'Young Adults; Seniors'],
  ['TAP', 'Group therapy; Telemedicine/telehealth therapy'], ['PAY', 'Medicaid; Private health insurance; Cash or self-payment']) })
const home = facility('Made-up Recovery House', { street1: '2 Test St', services: says(['TC', 'Substance use treatment'], ['SET', 'Residential/24-hour residential']) })
const treatment = treatmentRows([clinic, { ...clinic, services: says(['TC', 'Substance use treatment']) }, home,
  facility('Made-up Women’s Shelter Program', { street1: '3 Test St' }), facility('Made-up Probation Program', { street1: '4 Test St' }), facility('Made-up Telehealth', { street1: '' })], now)

test('a treatment facility says only what the list says, once, and left out places are counted', () => {
  assert.equal(treatment.read, 5, 'the two lists of one facility are one')
  assert.deepEqual(treatment.out, { 'at a domestic violence shelter': 1, 'in a jail or a probation office': 1, 'no street address given': 1 })
  const [first, second] = treatment.rows
  assert.equal(first.name, 'Made-Up Counseling Center')
  assert.equal(first.category, 'Therapist')
  assert.match(first.description, /^Mental health and substance use treatment: outpatient care\. For young adults and older adults\. Offers group therapy\./)
  assert.match(first.description, /Sliding scale fees, based on income\. Takes Medicaid and private insurance\./)
  assert.match(first.description, /Sign language services for Deaf and hard of hearing people\. Services in Spanish\./)
  assert.match(first.description, /Programs for: veterans; eating disorders\./)
  assert.match(first.description, /Nobody here has reviewed it yet\.$/)
  assert.doesNotMatch(first.description, /friendly|accessible|verified|recommended|\bfree\b/i)
  assert.deepEqual([first.tags, first.delivery, first.age_ranges], [['income_based_fees'], 'both', ['young_adults_18_30', 'seniors_65_plus']])
  assert.deepEqual([first.status, first.cost_type, first.price, first.source_type, first.location.country, first.location.lat], ['pending', null, null, 'open_data', 'United States', 29.75])
  assert.equal(first.contact_info.phone, '713-555-0100')
  // A place people stay in is marked, so nothing points a camera at its door.
  assert.deepEqual(second.tags, ['residential_care'])
  assert.ok(isPrivatePlace(second.category, second.tags))
  assert.ok(!isPrivatePlace(first.category, first.tags))
})

test('libraries: bookmobiles and closed ones are left out, and capitals are written properly', () => {
  const outlet = { C_OUT_TY: 'BR', STATSTRU: '00', STABR: 'LA', ADDRESS: '541 ROSS STREET', CITY: 'MCNEIL', ZIP: '70000', CNTY: 'ST. TAMMANY', PHONE: '9855550100', LIBNAME: 'EASTSIDE BRANCH',
    HOURS: '2000', WKS_OPEN: '50', LATITUDE: '30.1', LONGITUD: '-90.1', FSCSKEY: 'LA0001', FSCS_SEQ: '002' }
  const { rows, out } = libraryRows([outlet, { ...outlet, C_OUT_TY: 'BS' }, { ...outlet, STATSTRU: '23' }], [{ FSCSKEY: 'LA0001', LIBNAME: 'MADE-UP PARISH LIBRARY' }], now)
  assert.deepEqual(out, { 'a bookmobile or books by mail': 1, 'temporarily closed': 1 })
  assert.deepEqual([rows[0].name, rows[0].location.address, rows[0].location.city, rows[0].location.county, rows[0].contact_info.phone],
    ['Eastside Branch (Made-Up Parish Library)', '541 Ross Street', 'McNeil', 'St. Tammany Parish', '985-555-0100'])
  assert.match(rows[0].description, /^A public library: the branch of Made-Up Parish Library\. Open about 40 hours a week in 2024\./)
  assert.equal(readable('J.C. PENNEY NHS OF THE 1ST ST NW'), 'J.C. Penney NHS of the 1st St NW')
  assert.equal(usPhone('971-274-3757; 503-953-6598 (Intake)'), '971-274-3757')
  assert.equal(usPhone('000-000-0000'), null)
})

test('colleges keep their disability services page, and say what they are', () => {
  const college = { CYACTIVE: '1', DEATHYR: '-2', ICLEVEL: '1', SECTOR: '2', CONTROL: '2', HBCU: '1', TRIBAL: '2', INSTNM: 'Made-up University', ADDR: '1 College Way', CITY: 'Atlanta',
    STABBR: 'GA', ZIP: '30314', GENTELE: '4045550100', WEBADDR: 'www.made-up.edu/', DISAURL: 'www.made-up.edu/disability', LATITUDE: '33.75', LONGITUD: '-84.41', COUNTYNM: 'Fulton County', UNITID: '1' }
  const { rows, out } = collegeRows([college, { ...college, CYACTIVE: '3' }, { ...college, ICLEVEL: '3' }], now)
  assert.deepEqual(out, { 'closed or not active': 1, 'programs shorter than two years': 1 })
  assert.match(rows[0].description, /^A private nonprofit university\. A historically Black college or university \(HBCU\): its mission is educating Black students\. It has a disability services page/)
  assert.equal(rows[0].contact_info.disability_services, 'https://www.made-up.edu/disability')
  assert.ok(rows[0].tags.includes('prog_accessibility'))
  assert.equal(missingNeeds(rows[0], ['black']).length, 0)
})

test('housing help never says counselling, so a search for a therapist doesn’t bring it up', () => {
  const agency = { agc_STATUS: 'A', nme: 'MADE-UP HOUSING CENTER', adr1: '1 Test St', adr2: null, city: 'Washington', statecd: 'DC', zipcd: '20002', phone1: '202-555-0100', weburl: 'N/A',
    services: 'RHC,DFC,HMC', languages: 'ENG,SPA,ASL', agc_ADDR_LATITUDE: '38.9', agc_ADDR_LONGITUDE: '-77.0', agcid: '1' }
  const { rows, out } = housingRows([agency, { ...agency, agc_STATUS: 'C' }, { ...agency }], now)
  assert.deepEqual(out, { 'not marked active': 1, 'the same place twice': 1 })
  assert.equal(rows[0].description, 'Housing help from an agency in HUD’s program: renting, mortgage trouble and homelessness. Services in Spanish. Services in American Sign Language. ' +
    'Ask about fees. From the US government’s list of HUD agencies. Nobody here has reviewed it yet.')
  assert.doesNotMatch(rows[0].description, /counsel/i)
  assert.equal(rows[0].contact_info.website, null)
})

test('tribal health listings say who they are for, and offices are left out', () => {
  const site = { 'FACILITY NAME': 'Made-up Health Center', 'FACILITY TYPE': 'Health Center', STREET: '100 Test Road', CITY: 'Tulsa', STATE: 'OK', ZIP: '74103', PHONE: '918-555-0100',
    'ITU CODE': 'T', 'BED COUNT': '0', LATITUDE: '36.15', LONGITUDE: '-95.99', 'WEBSITE URL': '' }
  const { rows, out } = tribalRows([site, { ...site, 'FACILITY NAME': 'Made-up Healing Lodge', 'FACILITY TYPE': 'Alcohol Substance Abuse Treatment Facilities', STREET: '2 Test Road', 'BED COUNT': '12' },
    { ...site, 'FACILITY TYPE': 'Administration', STREET: '3 Test Road' }, { 'FACILITY NAME': '' }], now)
  assert.deepEqual(out, { 'an office, or where people live': 1 })
  assert.match(rows[0].description, /^Health care for American Indian and Alaska Native \(Indigenous\) people, run by a tribe\./)
  assert.ok(rows[1].tags.includes('residential_care'))
  assert.equal(missingNeeds(rows[0], ['indigenous']).length, 0)
})

const networks = networkRows(NETWORKS, {
  autismsociety: [{ name: 'Autism Society of Texas', state: 'TX', city: 'Austin', address: '1 Made-up Ln', phone: '512-555-0100', website: 'https://made-up.example/', source_url: 'https://autismsociety.org/',
    facts: ['Offers information and referral services for autistic people', 'Email us at someone@made-up.example'] }],
  capacd: [{ name: 'Made-up Asian Services Center', state: 'TX', city: 'Houston', address: '2 Made-up Ln', phone: null, website: null, facts: [] }],
  ndrn: [{ name: 'Disability Rights Made-up', state: 'TX', city: 'Austin', facts: [] }, { name: 'Made-up Women’s Shelter', state: 'TX', city: 'Austin' },
    { name: 'Made-up Client Assistance Program', state: 'TX', city: 'Austin', facts: ['Client Assistance Program (CAP) agency'] }],
  tourette: [{ name: 'TAA Texas Support Group', state: 'TX', facts: [] }, { name: 'TAA North Metro Support Group', state: 'TX', facts: [] }],
  iocdf: [{ name: 'OCD Made-up', state: 'TX', facts: ['Area served: the state of Texas.'] }, { name: 'OCD Made-up Bay', state: 'TX', facts: ['Area served: three counties.'] }],
  gigis: [{ name: 'GiGi’s Playhouse Made-up', state: 'TX', city: 'Austin', facts: ['Offers free programs to people with Down syndrome.'] }],
}, now)
const listed = (name) => networks.rows.find(r => r.name === name)

test('network listings are one sentence about the network and the facts their pages gave', () => {
  assert.deepEqual(networks.out, { 'at a domestic violence shelter': 1 })
  const [austin, houston, rights] = networks.rows
  assert.equal(austin.description, 'An Autism Society affiliate in Texas: information and referral, support, education and advocacy for autistic people and their families. Offers information and referral services for autistic people. ' +
    'Serves people across Texas. From the Autism Society of America. Nobody here has reviewed it yet.')
  assert.deepEqual(austin.tags, ['statewide'])
  assert.deepEqual([austin.location.lat, austin.location.lng], [null, null])
  assert.ok(!houston.tags.includes('statewide'))
  assert.ok(rights.tags.includes('statewide'))
  assert.equal(missingNeeds(houston, ['asian']).length, 0)
  assert.ok(supportNeeds('help for African American families').includes('black'))
  const asked = supportNeeds('help for American Indian families')
  assert.ok(asked.includes('indigenous') && !asked.includes('south_asian'), asked.join())
  assert.ok(supportNeeds('help for Indian families').includes('south_asian'))
})

test('each network says what that office does and where it serves', () => {
  assert.match(listed('Made-up Client Assistance Program').description, /^The Client Assistance Program in Texas/)
  assert.match(listed('Disability Rights Made-up').description, /^The protection and advocacy agency/)
  assert.deepEqual(['TAA Texas Support Group', 'TAA North Metro Support Group', 'OCD Made-up', 'OCD Made-up Bay'].map(n => listed(n).tags.includes('statewide')), [true, false, true, false])
  assert.equal(listed('GiGi’s Playhouse Made-up').cost_type, 'free')
})

test('a parent center whose website has gone is left out, since it gave nothing else', () => {
  const two = networkRows(NETWORKS, { parentcenters: [{ name: 'Made-up Parent Center', state: 'TX', website: 'https://made-up.example/' }, { name: 'Gone Parent Center', state: 'TX' }],
    pflag: [{ name: 'PFLAG Made-up', state: 'TX', city: 'Austin' }] }, now)
  assert.equal(withoutUnreachable(two), 1)
  assert.deepEqual(two.rows.map(r => r.name), ['Made-up Parent Center', 'PFLAG Made-up'])
})

test('the same place in two lists is listed once, saying what both lists say', () => {
  const listing = (batch, city, zip, description, tags, more = {}) => ({ name: 'Made-up Community Agency', import_batch: batch, source_attribution: `the ${batch} list`, tags, age_ranges: [],
    location: { address: '2 Made-up Ln', city, province: 'TX', postal_code: zip, lat: null, lng: null }, contact_info: { phone: null, website: null }, description, ...more })
  const agency = listing('networks', 'Austin', '78701', 'A Community Action Agency in Texas. From the Community Action Partnership. Nobody here has reviewed it yet.', [])
  const housing = listing('housing', 'Austin', '78701', 'Housing help from an agency in HUD’s program: renting. Ask about fees. From the list. Nobody here has reviewed it yet.',
    ['residential_care'], { contact_info: { phone: '512-555-0100', website: null } })
  // The same name and street in another town, with another postal code: a second place.
  const elsewhere = listing('housing', 'Houston', '77002', 'Housing help. From the list. Nobody here has reviewed it yet.', [])
  const sources = { networks: { rows: [agency] }, housing: { rows: [housing, elsewhere] } }
  assert.equal(withoutRepeats(sources), 1)
  assert.deepEqual(sources.housing.rows, [elsewhere])
  assert.equal(agency.description, 'A Community Action Agency in Texas. Housing help from an agency in HUD’s program: renting. Also listed by the housing list. From the Community Action Partnership. Nobody here has reviewed it yet.')
  assert.deepEqual([agency.tags, agency.contact_info.phone], [['residential_care'], '512-555-0100'])
})

// Beside one of ours, in Toronto.
const ours = [{ id: 'toronto', name: 'Example Autism Support Group', category: 'Support Group', description: 'Peer support for autistic adults.', source_type: 'operator',
  location: { city: 'Toronto', province: 'ON', country: 'Canada', lat: 43.65, lng: -79.38 } }]
const saved = [...treatment.rows, ...networks.rows].map(r => ({ ...r, id: r.source_ref, status: 'approved', created_at: now }))
function withUs() {
  const d = directory(everyPlace)
  d.state.rows = [...ours, ...saved]
  return d
}
const names = found => found.results.map(r => r.name)

test('a state agency is found from any town in its state, and nowhere else', async () => {
  const { run } = withUs()
  assert.ok(names(await run({ q: 'autism support in Houston' })).includes('Autism Society of Texas'))
  assert.ok(names(await run({ q: 'autism support in Austin' })).includes('Autism Society of Texas'))
  assert.ok(!names(await run({ q: 'autism support in Chicago' })).includes('Autism Society of Texas'))
  assert.ok(!names(await run({ q: 'autism support in Toronto' })).some(n => /Texas|Made-up/.test(n)))
  assert.ok(names(await run({ q: 'autism support in Toronto' })).includes('Example Autism Support Group'))
  // Sliding scale and sign language, as the facility says.
  assert.deepEqual(names(await run({ q: 'sign language therapist in Houston with no insurance' })), ['Made-Up Counseling Center'])
})
