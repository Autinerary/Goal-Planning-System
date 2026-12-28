/**
 * Each US source as ResourceHub listings (scripts/import-us-resources.mjs). Only what the source says: no listing
 * is called accessible, friendly or reviewed, because nobody here has checked any of them.
 */
import { createHash } from 'node:crypto'
import { COUNTRY, website } from '../import-health-centers.mjs'
import { readable, usPhone } from './files.mjs'

export const STATES = Object.fromEntries(('AL Alabama;AK Alaska;AZ Arizona;AR Arkansas;CA California;CO Colorado;CT Connecticut;DE Delaware;DC the District of Columbia;FL Florida;GA Georgia;' +
  'HI Hawaii;ID Idaho;IL Illinois;IN Indiana;IA Iowa;KS Kansas;KY Kentucky;LA Louisiana;ME Maine;MD Maryland;MA Massachusetts;MI Michigan;MN Minnesota;MS Mississippi;MO Missouri;' +
  'MT Montana;NE Nebraska;NV Nevada;NH New Hampshire;NJ New Jersey;NM New Mexico;NY New York;NC North Carolina;ND North Dakota;OH Ohio;OK Oklahoma;OR Oregon;PA Pennsylvania;' +
  'RI Rhode Island;SC South Carolina;SD South Dakota;TN Tennessee;TX Texas;UT Utah;VT Vermont;VA Virginia;WA Washington;WV West Virginia;WI Wisconsin;WY Wyoming;PR Puerto Rico;' +
  'GU Guam;VI the U.S. Virgin Islands;AS American Samoa;MP the Northern Mariana Islands;FM Micronesia;PW Palau;MH the Marshall Islands').split(';').map((s) => [s.slice(0, 2), s.slice(3)]))

export const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const short = (s) => createHash('sha1').update(s).digest('hex').slice(0, 16)
const zip5 = (s) => String(s || '').trim().match(/^\d{5}(?:-\d{4})?/)?.[0] || null
const point = (lat, lng) => {
  const a = Number(lat), b = Number(lng)
  return lat !== '' && lng !== '' && lat != null && lng != null && Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180 && (a || b)
    ? { lat: Math.round(a * 1e6) / 1e6, lng: Math.round(b * 1e6) / 1e6 } : { lat: null, lng: null }
}
const sentence = (parts) => parts.filter(Boolean).join(' ')
const list = (items) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items[0] || '')
const unique = (items) => [...new Set(items)]

export const VIOLENCE = /domestic violence|family violence|battered|women['’]?s shelter|safe ?house\b/i
export const JAIL = /\b(?:jail|detention|corrections?|correctional|prison|probation)\b/i

/** One listing, with every column, so a batch of them can be saved together. */
export function listing({ name, description, category, address = null, city = null, county = null, state, zip = null, lat = null, lng = null,
  phone = null, web = null, contact = {}, tags = [], ages = [], delivery = 'in_person', cost = null, ref, sourceUrl, credit, batch }, now) {
  return {
    name: name.slice(0, 200),
    description: description.slice(0, 1500),
    category,
    location: { address, city, county, province: state, postal_code: zip, country: COUNTRY[state] || 'United States', ...point(lat, lng) },
    contact_info: { phone, email: null, website: web, ...contact },
    status: 'pending',
    cost_type: cost, cost_source: null, price: null, currency: 'USD',
    delivery,
    tags: unique(tags),
    age_ranges: unique(ages),
    source_type: 'open_data',
    source_ref: ref,
    source_url: sourceUrl,
    source_attribution: credit,
    last_verified_at: now,
    is_first_party: false,
    image_url: null, image_is_generic: false, image_attribution: null,
    import_batch: batch,
  }
}

/** Left-out reasons, counted. */
function counter() {
  const out = {}
  return { out, drop: (why) => { out[why] = (out[why] || 0) + 1; return false } }
}

// ---------------------------------------------------------------------------
// Mental health and substance use treatment: SAMHSA's FindTreatment.gov

export const TREATMENT = { batch: 'us-treatment-2026-12', url: 'https://findtreatment.gov/', credit: 'SAMHSA (US government), FindTreatment.gov' }

const PROGRAMS = [
  [/^Veterans$/, 'veterans'], [/^Active duty military$/, 'active duty military'], [/military families/, 'military families'],
  [/experienced trauma/, 'trauma'], [/PTSD/, 'PTSD'], [/eating disorders/, 'eating disorders'], [/first-episode psychosis/, 'first-episode psychosis'],
  [/serious mental illness/, 'serious mental illness'], [/serious emotional disturbance/, 'children and teens with serious emotional disturbance'],
  [/traumatic brain injury/, 'brain injury'], [/Alzheimer/, 'dementia'], [/Pregnant/, 'pregnant and postpartum women'],
  [/^Adult women$/, 'women'], [/^Adult men$/, 'men'], [/HIV or AIDS/, 'people with HIV or AIDS'],
  [/intimate partner violence/, 'people who have lived through partner violence'], [/sexual abuse/, 'survivors of sexual abuse'],
  [/Criminal justice/, 'people involved with the justice system'],
]
const AGES = { 'Children/Adolescents': ['children_5_8', 'preteens_9_12', 'teens_13_17'], 'Young Adults': ['young_adults_18_30'], Adults: ['adults_30_45', 'adults_45_65'], Seniors: ['seniors_65_plus'] }
const AGE_WORDS = { 'Children/Adolescents': 'children and teens', 'Young Adults': 'young adults', Adults: 'adults', Seniors: 'older adults' }

/** Every facility once, with what the mental health and the substance use lists each say about it. */
export function facilities(records) {
  const byStreet = new Map(), found = []
  for (const r of records) {
    const street = [`${r.name1 || ''} ${r.name2 || ''}`, r.street1, r.state].map(plain).join('|')
    const there = byStreet.get(street) || byStreet.set(street, []).get(street)
    // One place is often written twice, with the next town's name or a second postal code.
    let f = there.find((o) => zip5(o.zip) === zip5(r.zip) || plain(o.city) === plain(r.city))
    if (!f) {
      f = { ...r, key: [r.name1, r.name2, r.street1, String(r.zip || '').slice(0, 5), r.city].map(plain).join('|'), says: new Map() }
      there.push(f)
      found.push(f)
    }
    for (const s of r.services || []) {
      const all = f.says.get(s.f2) || f.says.set(s.f2, new Set()).get(s.f2)
      for (const v of String(s.f3 || '').split(';')) if (v.trim()) all.add(v.trim())
    }
  }
  return found
}

export function treatmentRows(records, now) {
  const { out, drop } = counter()
  const all = facilities(records)
  const rows = []
  for (const f of all) {
    const name = sentence([f.name1, f.name2]).replace(/\s+/g, ' ').trim()
    const street = [f.street1, f.street2].map((s) => String(s || '').trim()).filter(Boolean).join(', ')
    if (VIOLENCE.test(name)) { drop('at a domestic violence shelter'); continue }
    if (JAIL.test(name)) { drop('in a jail or a probation office'); continue }
    if (!street) { drop('no street address given'); continue }
    if (!name || !f.city || !/^[A-Z]{2}$/.test(f.state || '')) { drop('no name or town'); continue }
    const says = (code) => [...(f.says.get(code) || [])]
    const care = says('TC'), settings = says('SET'), types = says('FT')
    const substance = care.some((c) => /substance use treatment/i.test(c) && !/co-occurring/i.test(c))
    const mental = care.some((c) => /mental health treatment/i.test(c))
    const outpatient = settings.some((s) => /outpatient|partial|day treatment/i.test(s))
    const inpatient = settings.some((s) => /hospital inpatient/i.test(s))
    const residential = settings.some((s) => /residential/i.test(s))
    const sober = care.some((c) => /transitional housing|sober home|halfway/i.test(c))
    const hospital = types.some((t) => /psychiatric hospital|state hospital|general hospital|Veterans Affairs Medical Center/i.test(t)) || (inpatient && !outpatient && !residential)
    const stays = (!outpatient && (inpatient || residential)) || (sober && !outpatient)
    const where = list([outpatient && 'outpatient care', settings.some((s) => /partial|day treatment/i.test(s)) && 'day programs',
      residential && 'residential care', inpatient && 'hospital inpatient care'].filter(Boolean))
    const ages = says('AGE')
    const therapy = [['Individual psychotherapy', 'individual'], ['Group therapy', 'group'], ['Couples/family therapy', 'family and couples']]
      .filter(([v]) => says('TAP').includes(v)).map(([, w]) => w)
    const sliding = says('PYAS').some((v) => /sliding fee/i.test(v))
    const help = says('PYAS').some((v) => /payment assistance/i.test(v))
    const pays = [['Medicaid', /^Medicaid$/], ['Medicare', /^Medicare$/], ['private insurance', /^Private health insurance$/], ['military insurance', /military insurance/i]]
      .filter(([, re]) => says('PAY').some((v) => re.test(v))).map(([w]) => w)
    const signs = says('SL').some((v) => /sign language/i.test(v))
    const tongues = unique([...says('SL').filter((v) => v === 'Spanish'), ...says('OL').map((v) => v.replace(/^Any Chinese Language$/i, 'Chinese'))])
    const native = says('SL').some((v) => /American Indian|Alaska Native/i.test(v))
    const programs = unique(says('SG').flatMap((v) => PROGRAMS.filter(([re]) => re.test(v)).map(([, w]) => w)))
    const by = says('FOP')
    const description = sentence([
      `${mental && substance ? 'Mental health and substance use treatment' : substance ? 'Substance use treatment' : 'Mental health treatment'}${where ? `: ${where}` : ''}.`,
      sober && 'Includes transitional housing or a sober home.',
      ages.length && `For ${list(Object.keys(AGE_WORDS).filter((a) => ages.includes(a)).map((a) => AGE_WORDS[a]))}.`,
      therapy.length && `Offers ${list(therapy)} therapy.`,
      sliding ? 'Sliding scale fees, based on income.' : help && 'Payment help may be available, so ask.',
      pays.length && `Takes ${list(pays)}.`,
      signs && 'Sign language services for Deaf and hard of hearing people.',
      tongues.length && `Services in ${list(tongues)}.`,
      native && 'Services in Indigenous (American Indian or Alaska Native) languages.',
      programs.length && `Programs for: ${programs.join('; ')}.`,
      says('EMS').some((v) => /walk-in/i.test(v)) && 'Walk-in psychiatric emergency care.',
      by.some((v) => /Tribal government/i.test(v)) && 'Run by an Indigenous tribal government.',
      by.some((v) => /Veterans Affairs/i.test(v)) && 'Run by the US Department of Veterans Affairs.',
      'From SAMHSA’s FindTreatment.gov, the US government’s list. Nobody here has reviewed it yet.',
    ])
    rows.push(listing({
      name: readable(name), description, category: hospital ? 'Doctor' : 'Therapist',
      address: readable(street), city: readable(f.city), state: f.state, zip: zip5(f.zip), lat: f.latitude, lng: f.longitude,
      phone: usPhone(f.phone), web: website(String(f.website || '')),
      tags: [sliding && 'income_based_fees', stays && 'residential_care'].filter(Boolean),
      ages: ages.flatMap((a) => AGES[a] || []),
      delivery: says('TAP').some((v) => /telehealth|telemedicine/i.test(v)) ? 'both' : 'in_person',
      ref: `samhsa:${short(f.key)}`, sourceUrl: TREATMENT.url, credit: TREATMENT.credit, batch: TREATMENT.batch,
    }, now))
  }
  return { rows, read: all.length, out }
}

// ---------------------------------------------------------------------------
// Public libraries: the Institute of Museum and Library Services' Public Libraries Survey

export const LIBRARIES = { batch: 'us-libraries-2026-12', url: 'https://www.imls.gov/research-evaluation/surveys/public-libraries-survey-pls', credit: 'Institute of Museum and Library Services (US government), Public Libraries Survey FY2024' }

export function libraryRows(outlets, systems, now) {
  const { out, drop } = counter()
  const systemOf = new Map(systems.map((s) => [s.FSCSKEY, s.LIBNAME]))
  const rows = []
  for (const o of outlets) {
    if (!['CE', 'BR'].includes(o.C_OUT_TY)) { drop('a bookmobile or books by mail'); continue }
    if (o.STATSTRU === '23') { drop('temporarily closed'); continue }
    const state = o.STABR
    if (!o.ADDRESS || !o.CITY || !/^[A-Z]{2}$/.test(state) || o.ADDRESS.startsWith('-')) { drop('no address'); continue }
    const system = readable(systemOf.get(o.FSCSKEY) || '')
    let name = readable(o.LIBNAME)
    if (!/librar|bibliot/i.test(name) && system) name = `${name} (${system})`
    const weekly = Number(o.HOURS) > 0 && Number(o.WKS_OPEN) > 0 ? Math.round(Number(o.HOURS) / Number(o.WKS_OPEN)) : 0
    const county = o.CNTY && !o.CNTY.startsWith('-') ? readable(o.CNTY) : ''
    const main = o.C_OUT_TY === 'CE'
    rows.push(listing({
      name,
      description: sentence([
        `A public library${system && plain(system) !== plain(name) ? `: the ${main ? 'main library' : 'branch'} of ${system.replace(/\.$/, '')}` : ''}.`,
        weekly > 0 && weekly <= 168 && `Open about ${weekly} hours a week in 2024.`,
        'From the US government’s Public Libraries Survey. Nobody here has reviewed it yet.',
      ]),
      category: 'Community Center',
      address: readable(o.ADDRESS), city: readable(o.CITY), county: county && `${county}${state === 'LA' ? ' Parish' : ['AK', 'PR', 'DC'].includes(state) ? '' : ' County'}`,
      state, zip: zip5(o.ZIP), lat: o.LATITUDE, lng: o.LONGITUD, phone: usPhone(o.PHONE),
      ref: `imls:${o.FSCSKEY}-${o.FSCS_SEQ}`, sourceUrl: LIBRARIES.url, credit: LIBRARIES.credit, batch: LIBRARIES.batch,
    }, now))
  }
  return { rows, read: outlets.length, out }
}

// ---------------------------------------------------------------------------
// Colleges and universities: the US Department of Education's IPEDS directory

export const COLLEGES = { batch: 'us-colleges-2026-12', url: 'https://nces.ed.gov/ipeds/datacenter/DataFiles.aspx', credit: 'US Department of Education, National Center for Education Statistics, IPEDS 2024' }
const CONTROL = { 1: 'public', 2: 'private nonprofit', 3: 'private for-profit' }

export function collegeRows(records, now) {
  const { out, drop } = counter()
  const rows = []
  for (const c of records) {
    if (c.CYACTIVE !== '1' || (c.DEATHYR && c.DEATHYR !== '-2')) { drop('closed or not active'); continue }
    if (!['1', '2'].includes(c.ICLEVEL)) { drop('programs shorter than two years'); continue }
    if (!['1', '2', '3', '4', '5', '6'].includes(c.SECTOR)) { drop('an office, not a college'); continue }
    if (!c.ADDR || !c.CITY) { drop('no address'); continue }
    const two = c.ICLEVEL === '2', control = CONTROL[c.CONTROL] || ''
    const disability = website(c.DISAURL || '')
    const university = /universit/i.test(c.INSTNM)
    rows.push(listing({
      name: c.INSTNM,
      description: sentence([
        `A ${control ? `${control} ` : ''}${two ? 'two-year college' : university ? 'university' : 'four-year college'}.`,
        // What the federal law that names them says they are for.
        c.HBCU === '1' && 'A historically Black college or university (HBCU): its mission is educating Black students.',
        c.TRIBAL === '1' && 'A tribal college or university, for American Indian and Alaska Native (Indigenous) students and others.',
        disability && 'It has a disability services page for students.',
        'From the US Department of Education’s list of colleges. Nobody here has reviewed it yet.',
      ]),
      category: 'School',
      address: readable(c.ADDR), city: readable(c.CITY), county: c.COUNTYNM && !c.COUNTYNM.startsWith('-') ? c.COUNTYNM : null,
      state: c.STABBR, zip: zip5(c.ZIP), lat: c.LATITUDE, lng: c.LONGITUD, phone: usPhone(c.GENTELE), web: website(c.WEBADDR || ''),
      contact: disability ? { disability_services: disability } : {},
      tags: [...(two ? ['edu_college', c.CONTROL === '1' && 'edu_community_college'] : [university ? 'edu_university' : 'edu_college', 'edu_undergraduate']),
        disability && 'prog_accessibility'].filter(Boolean),
      ref: `ipeds:${c.UNITID}`, sourceUrl: COLLEGES.url, credit: COLLEGES.credit, batch: COLLEGES.batch,
    }, now))
  }
  return { rows, read: records.length, out }
}

// ---------------------------------------------------------------------------
// Housing help: HUD's list of housing counselling agencies

export const HOUSING = { batch: 'us-housing-help-2026-12', url: 'https://answers.hud.gov/housingcounseling/s/', credit: 'US Department of Housing and Urban Development (HUD)' }
// What each HUD service code helps with. No “counselling”: a search for a therapist would bring these up.
const HOUSING_HELP = [['renting', ['RHC', 'RHW']], ['mortgage trouble', ['DFC', 'DFW', 'LM']], ['buying a home', ['PPC', 'PPW']], ['budgeting and credit', ['FBC', 'FBW']],
  ['homelessness', ['HMC']], ['home repairs', ['HIC']], ['reverse mortgages', ['RMC']], ['fair housing', ['FHW']], ['unfair lending', ['PLW']], ['moving', ['DRC']]]
const HUD_LANGUAGES = { ARA: 'Arabic', CAM: 'Cambodian', CAN: 'Cantonese', CHI: 'Mandarin', CRE: 'Creole', CZE: 'Czech', FAR: 'Farsi', FRE: 'French', GER: 'German',
  HIN: 'Hindi', HMO: 'Hmong', IND: 'Indonesian', ITA: 'Italian', KOR: 'Korean', POL: 'Polish', POR: 'Portuguese', RUS: 'Russian', SPA: 'Spanish', SWA: 'Swahili', TUR: 'Turkish', UKR: 'Ukrainian', VIE: 'Vietnamese' }

export function housingRows(records, now) {
  const { out, drop } = counter()
  const seen = new Set()
  const rows = []
  for (const a of records) {
    // HUD gives no meaning for "C"; "A" and "P" are the agencies in its program.
    if (!['A', 'P'].includes(a.agc_STATUS)) { drop('not marked active'); continue }
    const name = readable(String(a.nme || '').trim())
    if (VIOLENCE.test(name)) { drop('at a domestic violence shelter'); continue }
    const street = [a.adr1, a.adr2].map((s) => String(s || '').trim()).filter((s) => s && !/^n\/?a$/i.test(s)).join(', ')
    if (!name || !street || !a.city || !a.statecd) { drop('no address'); continue }
    const key = `${plain(name)}|${plain(street)}`
    if (seen.has(key)) { drop('the same place twice'); continue }
    seen.add(key)
    const codes = new Set(String(a.services || '').split(','))
    const helps = HOUSING_HELP.filter(([, of]) => of.some((c) => codes.has(c))).map(([word]) => word)
    const spoken = String(a.languages || '').split(',')
    const tongues = spoken.map((c) => HUD_LANGUAGES[c]).filter(Boolean)
    rows.push(listing({
      name,
      description: sentence([
        `Housing help from an agency in HUD’s program${helps.length ? `: ${list(helps)}` : ''}.`,
        tongues.length && `Services in ${list(tongues)}.`,
        spoken.includes('ASL') && 'Services in American Sign Language.',
        a.migrantwkrs_IND === 'Y' && 'Helps migrant workers.',
        'Ask about fees.',
        'From the US government’s list of HUD agencies. Nobody here has reviewed it yet.',
      ]),
      category: 'Social Services',
      address: readable(street), city: readable(String(a.city)), state: a.statecd, zip: zip5(a.zipcd), lat: a.agc_ADDR_LATITUDE, lng: a.agc_ADDR_LONGITUDE,
      phone: usPhone(a.phone1), web: website(/^n\/?a$|^none$/i.test(a.weburl || '') ? '' : String(a.weburl || '')),
      ref: `hud:${a.agcid}`, sourceUrl: HOUSING.url, credit: HOUSING.credit, batch: HOUSING.batch,
    }, now))
  }
  return { rows, read: records.length, out }
}

// ---------------------------------------------------------------------------
// Tribal and urban Indian health: the Indian Health Service's list of facilities

export const TRIBAL = { batch: 'us-tribal-health-2026-12', url: 'https://www.ihs.gov/ihsoffices/', credit: 'Indian Health Service (US government)' }
const RUN_BY = { I: 'run by the Indian Health Service', T: 'run by a tribe', U: 'an urban Indian health program' }

export function tribalRows(records, now) {
  const { out, drop } = counter()
  const rows = [], seen = new Set()
  for (const r of records) {
    const name = String(r['FACILITY NAME'] || '').trim()
    const type = String(r['FACILITY TYPE'] || '').trim()
    if (!name) continue
    if (/^administration$|boarding school|referral care only|^elder care$/i.test(type)) { drop('an office, or where people live'); continue }
    if (VIOLENCE.test(name)) { drop('at a domestic violence shelter'); continue }
    if (JAIL.test(name)) { drop('in a jail or a probation office'); continue }
    const street = String(r.STREET || '').trim()
    if (!street || !r.CITY || !r.STATE) { drop('no address'); continue }
    const key = `${plain(name)}|${plain(street)}`
    if (seen.has(key)) { drop('the same place twice'); continue }
    seen.add(key)
    const substance = /alcohol|substance/i.test(type), mind = substance || /behavioral|psychiatric/i.test(type)
    const beds = Number(r['BED COUNT'] || 0)
    const stays = /psychiatric inpatient/i.test(type) || /residential|youth (?:regional )?treatment|recovery (?:home|house|lodge)|healing lodge/i.test(name) || (beds > 0 && (substance || /rehabilitation/i.test(type)))
    const category = /dental/i.test(type) ? 'Dentist' : mind && !/psychiatric/i.test(type) ? 'Therapist' : 'Doctor'
    const what = /hospital|psychiatric/i.test(type) ? 'A hospital' : category === 'Dentist' ? 'Dental care' : substance ? 'Alcohol and substance use treatment'
      : mind ? 'Mental health care' : /school/i.test(type) ? 'A health center in a school' : 'Health care'
    const run = RUN_BY[r['ITU CODE']] || ''
    rows.push(listing({
      name: readable(name),
      description: sentence([
        `${what} for American Indian and Alaska Native (Indigenous) people${run ? `, ${run}` : ''}.`,
        /school/i.test(type) && 'In a school, so ask who can use it.',
        'Ask who can be seen.',
        'From the Indian Health Service’s list of facilities. Nobody here has reviewed it yet.',
      ]),
      category,
      address: readable(street), city: readable(String(r.CITY)), state: String(r.STATE).trim(), zip: zip5(r.ZIP), lat: r.LATITUDE, lng: r.LONGITUDE,
      phone: usPhone(r.PHONE), web: website(String(r['WEBSITE URL'] || '')),
      tags: [stays && 'residential_care', /school/i.test(type) && 'in_a_school'].filter(Boolean),
      ref: `ihs:${short(key)}`, sourceUrl: TRIBAL.url, credit: TRIBAL.credit, batch: TRIBAL.batch,
    }, now))
  }
  return { rows, read: records.filter((r) => r['FACILITY NAME']).length, out }
}

// ---------------------------------------------------------------------------
// National networks' own lists of their members in each state (scripts/data/us-networks/)

export const NETWORKS_BATCH = 'us-networks-2026-12'

export function networkRows(networks, lists, now) {
  const { out, drop } = counter()
  const rows = [], seen = new Set()
  let read = 0
  for (const [id, entries] of Object.entries(lists)) {
    const net = networks[id]
    if (!net) throw new Error(`No description for the ${id} list`)
    for (const e of entries) {
      read++
      const name = String(e.name || '').trim()
      const state = String(e.state || '').trim().toUpperCase()
      if (!name || !STATES[state]) { drop('no name or state'); continue }
      if (VIOLENCE.test(name)) { drop('at a domestic violence shelter'); continue }
      const key = `${plain(name)}|${state}|${plain(e.city)}`
      if (seen.has(key)) { drop('the same place twice'); continue }
      seen.add(key)
      const statewide = typeof net.statewide === 'function' ? net.statewide(name, state, e) : Boolean(net.statewide)
      const facts = (Array.isArray(e.facts) ? e.facts : []).map((f) => String(f).replace(/\s+/g, ' ').trim())
        .filter((f) => f && f.length <= 200 && !/https?:|@|<|\$/.test(f) && !net.hide?.test(f)).slice(0, 3)
      // Where the network names the area itself ("Serves: Ohio"), that line stands instead of ours.
      const area = (e.facts || []).some((f) => /^Serves(:| all of )/.test(f))
      rows.push(listing({
        name,
        description: sentence([
          net.about(STATES[state], e),
          ...facts.map((f) => f.replace(/([^.!?])$/, '$1.')),
          statewide && !area && `Serves people across ${STATES[state]}.`,
          `From ${net.from}. Nobody here has reviewed it yet.`,
        ]),
        category: net.category,
        address: e.address ? String(e.address).trim() : null, city: e.city ? readable(String(e.city).trim()) : null, state, zip: zip5(e.zip),
        // A state agency serves everywhere in its state, so it has no point on the map that would keep it to one town.
        ...(statewide ? {} : point(e.lat, e.lng)),
        phone: usPhone(e.phone), web: website(String(e.website || '')),
        tags: [...(net.tags || []), statewide && 'statewide'].filter(Boolean),
        cost: (typeof net.cost === 'function' ? net.cost(e) : net.cost) || null,
        ref: `us-net:${id}:${short(key)}`, sourceUrl: website(String(e.source_url || '')) || net.url, credit: net.from, batch: NETWORKS_BATCH,
      }, now))
    }
  }
  return { rows, read, out }
}
