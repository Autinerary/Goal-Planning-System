#!/usr/bin/env node
/**
 * US health center sites, from the federal government's own list, for ResourceHub.
 *
 * Source: the Health Resources and Services Administration (HRSA), "Health Center Service Delivery and Look-Alike
 * Sites", https://data.hrsa.gov/data/download (public, a new file every day, no key). HRSA's column guide says an
 * Active site is "currently open for business". By law their discounts go by what a patient can pay, and nobody is
 * refused for not being able to (42 U.S.C. 254b(k)(3)(G), https://www.law.cornell.edu/uscode/text/42/254b), so every
 * listing says "Fees based on income, ask first" (the income_based_fees tag) and never a price or "free".
 *
 * Kept: the name, address, map point, phone, website and source. Nothing about what a place is like: no listing here
 * is called autism-friendly or reviewed, because nobody has checked. A site with no website of its own gets the one
 * the same health center gives for its other sites. Each website is opened once, and one that no longer exists is
 * dropped (one in twelve, in December 2026).
 *
 * Left out, and counted: closed sites, the same place listed twice, sites with no address, sites in jails, offices
 * with no care, pharmacies, sites at domestic violence shelters, whose address shouldn't be passed around, and sites
 * where people live (shelters, rescue missions, care homes, supportive housing), which are mostly for those staying
 * there and whose building shouldn't get a picture.
 *
 * Listings are source_type 'open_data'. Searches read them only for a place in the United States (centersIn in
 * servicehub-mvp/lib/supabase/queries.ts, and STEP 113 in the database), so they never bury anything else.
 *
 *   node scripts/import-health-centers.mjs                    # dry run: download, count, show a sample
 *   node scripts/import-health-centers.mjs --file sites.csv   # the same, from a file already downloaded
 *   node scripts/import-health-centers.mjs --apply            # save them as pending (STEP 113 first)
 *   node scripts/import-health-centers.mjs --publish          # show this batch to everyone
 *
 * Insert only: a site already in ResourceHub is left as it is. To hide the batch again, set its status to 'rejected'
 * (UPDATE public.resources SET status = 'rejected' WHERE import_batch = 'us-health-centers-2026-12').
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const FILE = 'https://data.hrsa.gov/DataDownload/DD_Files/Health_Center_Service_Delivery_and_LookAlike_Sites.csv'
export const BATCH = 'us-health-centers-2026-12'
const PAGE = 'https://data.hrsa.gov/data/download'
const CREDIT = 'Health Resources and Services Administration (HRSA), US government'

/** Territories and freely associated states are countries of their own here (lib/search/worldPlace.js). */
export const COUNTRY = { PR: 'Puerto Rico', GU: 'Guam', VI: 'U.S. Virgin Islands', AS: 'American Samoa', MP: 'Northern Mariana Islands',
  FM: 'Micronesia', PW: 'Palau', MH: 'Marshall Islands' }

/** A CSV file as objects, with quoted commas, quotes and line breaks. */
export function readCsv(text) {
  const rows = [[]]
  let cell = '', quoted = false
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c !== '"') cell += c
      else if (text[i + 1] === '"') { cell += '"'; i++ } else quoted = false
    } else if (c === '"') quoted = true
    else if (c === ',') { rows.at(-1).push(cell); cell = '' }
    else if (c === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]) }
    else if (c !== '\r') cell += c
  }
  if (cell || rows.at(-1).length) rows.at(-1).push(cell)
  const [head, ...body] = rows
  return body.filter((r) => r.length > 1).map((r) => Object.fromEntries(head.map((name, i) => [name, (r[i] ?? '').replace(/\s+/g, ' ').trim()])))
}

/** Each column this uses, by a short name. A renamed column stops the import instead of leaving a field empty. */
const COLUMNS = {
  id: 'BPHC Assigned Number', center: 'Health Center Number', org: 'Health Center Name', name: 'Site Name', address: 'Site Address', city: 'Site City',
  state: 'Site State Abbreviation', county: 'Complete County Name', zip: 'Site Postal Code', phone: 'Site Telephone Number', web: 'Site Web Address', hours: 'Operating Hours per Week',
  status: 'Site Status Description', kind: 'Health Center Type Description', setting: 'Health Center Service Delivery Site Location Setting Description',
  type: 'Health Center Location Type Description', lng: 'Geocoding Artifact Address Primary X Coordinate', lat: 'Geocoding Artifact Address Primary Y Coordinate',
  asOf: 'Data Warehouse Record Create Date',
}
export function sitesOf(records) {
  const missing = Object.values(COLUMNS).filter((name) => !(name in (records[0] || {})))
  if (missing.length) throw new Error(`The file has changed. Missing: ${missing.join(', ')}`)
  return records.map((r) => Object.fromEntries(Object.entries(COLUMNS).map(([key, name]) => [key, r[name]])))
}

const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** The web address as a link, or null for "N/A", an email address or a note. */
export function website(raw) {
  const said = raw.trim().replace(/\\/g, '/').replace(/^(?:https?:?\/*\s*|\/\/)/i, (start) => (/^http:/i.test(start) ? 'http://' : 'https://')).split(/\s/)[0]
  const url = /^https?:\/\//.test(said) ? said : `https://${said}`
  return /^https?:\/\/(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?:[/?#]\S*)?$/i.test(url) ? url.replace(/^(https?:\/\/)([^/?#]+)/, (_, start, host) => start + host.toLowerCase()) : null
}

/** How a name written all in capitals is written elsewhere in the same file: "LA CASA" as "La Casa", and "YWCA" as it is.
 *  A longer word seen nowhere else is an ordinary word, not initials. */
export function namesIn(sites) {
  const forms = new Map()
  const count = (text) => {
    for (const word of text.match(/[\p{L}’']+/gu) || []) {
      const all = forms.get(word.toUpperCase()) || new Map()
      forms.set(word.toUpperCase(), all.set(word, (all.get(word) || 0) + 1))
    }
  }
  const shouted = (text) => text === text.toUpperCase()
  for (const { name, org, city } of sites) for (const text of [name, org, city]) if (text && !shouted(text)) count(text)
  const usual = (word) => forms.has(word) ? [...forms.get(word)].sort((a, b) => b[1] - a[1])[0][0]
    : word.length > 4 && /[AEIOUY]/.test(word) ? word[0] + word.slice(1).toLowerCase() : word
  return (text) => (shouted(text) ? text.replace(/[\p{L}’']+/gu, (word, at) => {
    const form = usual(word)
    // "Of" and "and" start with a capital only at the beginning.
    return at === 0 ? form[0].toUpperCase() + form.slice(1) : form
  }) : text)
}

/** The number as the list gives it. Null for a placeholder (“0000000000”), and “x0” is no extension. */
export const phoneOf = (raw) => (/^[2-9]\d\d-?[2-9]\d\d-?\d{4}\b/.test(raw) ? raw.replace(/\s*x0*$/i, '') : null)

const HEALTH = /health|clinic|medical|medicine|\bcare\b|dental|dentist|\bmed\b|doctor|physician|pediatric|wellness|hospital|pharmacy|salud|cl[ií]nica|counsel|therap|psychiatr|vision|midwi|obgyn|ob gyn|family practice/i
/** Words that name no place on their own: "Mobile Dental Unit #2", "Main Site", "Family Health Center". */
const NO_NAME = /\b(?:mobile|unit|van|bus|clinic|dental|medical|medicine|health|healthcare|care|cent(?:er|re)|main|site|office|program|services?|vision|school|based|family|community|primary|urgent|adult|behavioral|wellness|pediatrics?|child(?:ren)?|wom[ae]n|department|the|of|and|at|for|no|number|\d+|[a-z])\b/g
/** The site's name, and who runs it when the name alone wouldn't say what the place is ("PS 75", "Mobile Unit 1"). */
export function titleOf(name, org) {
  const clear = HEALTH.test(name) && plain(name).replace(NO_NAME, '').trim()
  return (clear || plain(name).includes(plain(org)) ? name : `${name} (${org})`).slice(0, 200)
}

/** The address that opens for each website, or null when there is no such site any more. A site that only refuses a
 *  script, or is slow, may still open for people, so it stays. */
export async function openSites(urls, ask = fetch) {
  const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Safari/537.36'
  const answer = async (url) => {
    try {
      const res = await ask(url, { redirect: 'follow', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) })
      await res.body?.cancel()
      return res.status === 404 || res.status === 410 ? 'gone' : 'opens'
    } catch (e) {
      const code = String(e?.cause?.code || e?.name || '')
      return /ENOTFOUND|EAI_NODATA/.test(code) ? 'no site' : /ERR_TLS_CERT_ALTNAME|HANDSHAKE|ECONNRESET|ECONNREFUSED/.test(code) ? 'not secure' : 'opens'
    }
  }
  const found = new Map(), queue = [...new Set(urls)]
  await Promise.all(Array.from({ length: 20 }, async () => {
    for (let url; (url = queue.shift());) {
      const { hostname } = new URL(url)
      const other = hostname.startsWith('www.') ? hostname.slice(4) : `www.${hostname}`
      let good = null
      for (const next of new Set([url, url.replace(/^https:/, 'http:'), `https://${hostname}/`, `https://${other}/`])) {
        if (await answer(next) === 'opens') { good = next; break }
      }
      found.set(url, good)
    }
  }))
  return found
}

const CLOSED = /^decommission|\b(?:closed|do not use|inactive|terminated)\b/i
const JAIL = /\b(?:jail|detention|corrections?|correctional|prison|probation)\b/i
const OFFICE = /(?:\bbilling office|\badmin(?:istrati(?:on|ve))?(?: (?:site|offices?|building))?)$|^admin(?:istrati(?:on|ve))?(?: offices?)? - /i
// "Greenwood Pharmacy", not "Medical Clinic and Pharmacy".
const JOIN = '(?:\\band\\b|[&/,+])'
const PHARMACY = new RegExp(`^(?!.*${JOIN}\\s*(?:\\S+\\s+){0,2}pharmacy)(?!.*pharmacy\\s*${JOIN})[^(]*pharmacy`, 'i')
const VIOLENCE = /domestic violence|family violence|battered|women['’]?s shelter|safe ?house\b/i
/** A clinic where people live. “Public housing” sites serve the neighbourhood too, and “Mission” alone is a place. */
const LIVED_IN = /\bshelter(?:house)?\b|\bsafe ?haven\b|\b(?:rescue|city|gospel|union|midnight|garden|olive branch|open door) mission\b|\bnursing homes?\b|\bassisted living\b|\bsenior living\b|\bsupportive hous|\bhousing and supportive\b|\btransitional (?:living|housing)\b|\btemporary housing\b|\bhousing (?:first|camp)\b|\bprovidence house\b|\bhour children\b|\bdowntown women['’]?s center\b|\bbreakthrough women\b/i

/** Why a site isn't listed, or null. */
export function leftOut(site) {
  if (site.status !== 'Active' || CLOSED.test(site.name)) return 'closed'
  if (site.kind !== 'Service Site' || (OFFICE.test(site.name) && !/&|\/|\band\b|service/i.test(site.name))) return 'an office, not a place for care'
  if (/domestic violence/i.test(site.setting) || VIOLENCE.test(site.name)) return 'at a domestic violence shelter'
  if (LIVED_IN.test(site.name)) return 'where people live (a shelter, care home or supportive housing)'
  if (JAIL.test(site.name)) return 'in a jail or a probation office'
  if (PHARMACY.test(site.name)) return 'a pharmacy on its own'
  if (!site.address || !site.city || !/^[A-Z]{2}$/.test(site.state) || site.state === 'XX' || !Number(site.lat) || !Number(site.lng)) return 'no address'
  return null
}

const street = (address) => plain(address.replace(/,?\s*(?:#|\b(?:ste|suite|unit|apt|bldg|building|rm|room|fl|floor)\b).*$/i, ''))
const digits = (phone) => phone.replace(/\D/g, '').slice(0, 10)
const sameName = (name) => plain(name).replace(/\b(?:inc|llc|corp|corporation|incorporated|dba|\w*\d\w*)\b/g, '').replace(/\s+/g, ' ').trim()

/** The same place listed more than once: a name twice at one address (one program or two), one phone for several rooms
 *  or vans there, or every van a health center parks at one place. The first, best one stays. */
export function withoutRepeats(sites) {
  const best = (s) => [{ Permanent: 0, Seasonal: 1, Mobile: 2 }[s.type] ?? 1, website(s.web) ? 0 : 1, -Number(s.hours || 0), s.name.length, s.id]
  const order = (a, b) => { const [x, y] = [best(a), best(b)]; const i = x.findIndex((v, n) => v !== y[n]); return i < 0 ? 0 : x[i] < y[i] ? -1 : 1 }
  const at = new Map()
  for (const s of sites) {
    const key = [street(s.address), plain(s.city), s.state].join('|')
    at.set(key, [...(at.get(key) || []), s])
  }
  const kept = new Set()
  for (const group of at.values()) {
    const seen = new Set()
    for (const s of [...group].sort(order)) {
      const org = plain(s.org)
      const keys = [`name ${sameName(s.name) || org}`, digits(s.phone) && `phone ${org} ${digits(s.phone)}`, s.type === 'Mobile' && `van ${org}`].filter(Boolean)
      if (keys.some((k) => seen.has(k))) continue
      kept.add(s)
      // A building's own line says nothing about vans: only a van stands for the health center's other vans there.
      for (const k of keys) seen.add(k)
    }
  }
  return sites.filter((s) => kept.has(s))
}

const DENTAL = /dental|dentist|\boral health/i, MENTAL = /behavioral|mental health|counsel|psychiatr|psycholog/i
const ELSE = '(?:medical|medicine|health|primary(?: care)?|pediatrics?|children|family|women|behavioral(?: health)?|vision|optometry|pharmacy|wic)'
const MIXED = new RegExp(`medical dental|dental medical|(?:medical|medicine|pediatrics?|primary care)\\s*${JOIN}\\s*(?:\\w+\\s+){0,3}(?:dental|dentist)|${ELSE}\\s*${JOIN}+\\s*(?:and\\s+|&\\s*)?(?:dental|oral)|(?:dental|oral health)(?: (?:clinic|care|services?|office|center))?\\s*${JOIN}+\\s*(?:and\\s+|&\\s*)?${ELSE}`, 'i')
/** Which of ResourceHub's categories a site's name shows: "Centreville Dental Office" is a dentist, and "Medical & Dental
 *  Center" is more than that. "Behavioral health" is counselling and other mental health care. */
export function categoryOf(name) {
  if (DENTAL.test(name)) return MIXED.test(name) ? 'Doctor' : 'Dentist'
  return MENTAL.test(name) && !/\b(?:medical|medicine|primary|pediatrics?|optometry|vision|pharmacy|women|wic|family (?:health|practice))\b/i.test(name) ? 'Therapist' : 'Doctor'
}

/** One site as a ResourceHub listing. */
export function toRow(site, { written, siteOf, now }) {
  const name = written(site.name), org = written(site.org).replace(/^(.*?),?((?: inc\.?)?),? the$/i, (_, rest, inc) => `The ${rest}${inc && ', Inc.'}`)
  const category = categoryOf(name)
  const school = /school/i.test(site.setting)
  const country = COUNTRY[site.state] || 'United States'
  return {
    name: titleOf(name, org),
    description: [
      `${{ Dentist: 'Dental care', Therapist: 'Mental health care' }[category] ?? 'Health services'} from a community health center: ${org.replace(/\.?$/, '.')}`,
      'Fees based on income. Ask what you would pay before you book.',
      school && 'In a school, so ask who can use it.',
      site.type === 'Mobile' && 'A mobile clinic, so ask where it will be.',
      site.type === 'Seasonal' && 'Open for part of the year.',
      'From the US government’s list of health centers. Nobody here has reviewed it yet.',
    ].filter(Boolean).join(' '),
    category,
    // The county too: “Cook County”, and New York's boroughs, where an address in Queens says “Jamaica”.
    location: { address: written(site.address), city: written(site.city), county: /determined/i.test(site.county) ? null : site.county || null, province: site.state, postal_code: site.zip || null, country, lat: Number(site.lat), lng: Number(site.lng) },
    contact_info: { phone: phoneOf(site.phone), email: null, website: siteOf(site) },
    status: 'pending',
    // Neither free nor a price: what somebody pays depends on their income.
    cost_type: null, cost_source: null, price: null, currency: 'USD',
    delivery: 'in_person',
    tags: ['income_based_fees', ...(school ? ['in_a_school'] : [])],
    source_type: 'open_data',
    source_ref: `hrsa:${site.id}`,
    source_url: PAGE,
    source_attribution: CREDIT,
    last_verified_at: now,
    is_first_party: false,
    image_url: null, image_is_generic: false, image_attribution: null,
    import_batch: BATCH,
  }
}

/** The whole file as listings, and how many were left out and why. */
export function healthCenters(records) {
  const sites = sitesOf(records)
  const out = {}
  const open = sites.filter((site) => {
    const why = leftOut(site)
    if (why) out[why] = (out[why] || 0) + 1
    return !why
  })
  const once = withoutRepeats(open)
  if (open.length > once.length) out['the same place twice'] = open.length - once.length
  // A health center's website: the one most of its sites give.
  const webs = new Map()
  for (const s of sites) if (website(s.web)) {
    const all = webs.get(s.center) || new Map()
    webs.set(s.center, all.set(website(s.web), (all.get(website(s.web)) || 0) + 1))
  }
  let shared = 0
  const siteOf = (s) => {
    if (website(s.web)) return website(s.web)
    const main = [...(webs.get(s.center) || [])].sort((a, b) => b[1] - a[1])[0]?.[0]
    if (main) shared++
    return main ?? null
  }
  const [month, day, year] = (sites[0]?.asOf || '').split('/')
  const now = new Date(`${year}-${month}-${day}T12:00:00Z`).toISOString()
  const written = namesIn(sites)
  const rows = once.map((site) => toRow(site, { written, siteOf, now }))
  return { rows, read: sites.length, out, shared, asOf: now.slice(0, 10) }
}

function loadEnv() {
  for (const f of ['backend/.env', 'servicehub-mvp/.env.local', '.env']) {
    if (!fs.existsSync(f)) continue
    for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
    }
  }
}

/** The database, with the server's key. */
async function database() {
  loadEnv()
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Missing Supabase credentials')
  return async (where, { method = 'GET', body, prefer } = {}) => {
    const res = await fetch(`${url}/rest/v1/${where}`, { method, body: body && JSON.stringify(body),
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(prefer && { Prefer: prefer }) } })
    if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`)
    return res
  }
}
const counted = (res) => Number((res.headers.get('content-range') || '').split('/')[1])

async function main() {
  const args = process.argv.slice(2)
  const file = args.includes('--file') ? args[args.indexOf('--file') + 1] : null
  const batch = `resources?import_batch=eq.${BATCH}`

  if (args.includes('--publish')) {
    const db = await database()
    const res = await db(`${batch}&status=eq.pending`, { method: 'PATCH', body: { status: 'approved' }, prefer: 'return=minimal,count=exact' })
    console.log(`Published ${counted(res)} health centers.`)
    return
  }

  let text
  if (file) text = fs.readFileSync(file, 'utf8')
  else {
    const res = await fetch(FILE, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; listing-import/1.0)' } })
    if (!res.ok) throw new Error(`data.hrsa.gov answered ${res.status}`)
    text = await res.text()
  }
  const { rows, read, out, shared, asOf } = healthCenters(readCsv(text))
  // Kept for the day, so --apply saves what the dry run showed.
  const checked = path.join(os.tmpdir(), `health-center-sites-${asOf}.json`)
  const urls = [...new Set(rows.map((r) => r.contact_info.website).filter(Boolean))]
  if (!fs.existsSync(checked)) {
    console.log(`Opening ${urls.length.toLocaleString('en-CA')} websites once each (a few minutes)`)
    fs.writeFileSync(checked, JSON.stringify([...await openSites(urls)]))
  }
  const opens = new Map(JSON.parse(fs.readFileSync(checked, 'utf8')))
  const gone = rows.filter((r) => r.contact_info.website && opens.get(r.contact_info.website) === null).length
  for (const r of rows) r.contact_info.website = r.contact_info.website && (opens.get(r.contact_info.website) ?? null)
  const many = (n) => n.toLocaleString('en-CA').padStart(8)
  const by = (of) => Object.entries(rows.reduce((all, r) => ({ ...all, [of(r)]: (all[of(r)] || 0) + 1 }), {})).sort((a, b) => b[1] - a[1])
  console.log(`US health center sites, HRSA's list of ${asOf}${args.includes('--apply') ? '' : ' (dry run, nothing saved)'}\n`)
  console.log(`${many(read)}  sites in the file`)
  for (const [why, n] of Object.entries(out).sort((a, b) => b[1] - a[1])) console.log(`${many(n)}  left out: ${why}`)
  console.log(`${many(rows.length)}  listings to save\n`)
  console.log(`${many(rows.filter((r) => r.contact_info.phone).length)}  with a phone number`)
  console.log(`${many(rows.filter((r) => r.contact_info.website).length)}  with a website (${shared.toLocaleString('en-CA')} had none of their own and got their health center's)`)
  console.log(`${many(gone)}  whose website no longer exists, so without one`)
  console.log(`${many(rows.filter((r) => r.category === 'Dentist').length)}  dental clinics`)
  console.log(`${many(rows.filter((r) => r.category === 'Therapist').length)}  for mental health care`)
  console.log(`${many(rows.filter((r) => r.tags.includes('in_a_school')).length)}  in a school, and say so`)
  console.log(`${many(rows.filter((r) => r.description.includes('mobile clinic')).length)}  mobile clinics`)
  console.log(`${many(new Set(rows.map((r) => `${r.location.city}|${r.location.province}`)).size)}  cities and towns\n`)
  console.log(`By state: ${by((r) => r.location.province).map(([s, n]) => `${s} ${n}`).join(', ')}\n`)
  console.log(`Largest cities: ${by((r) => `${r.location.city}, ${r.location.province}`).slice(0, 12).map(([s, n]) => `${s} ${n}`).join('; ')}\n`)
  const saved = path.join(os.tmpdir(), 'health-centers.json')
  fs.writeFileSync(saved, JSON.stringify(rows))
  console.log(`All of them, to look at: ${saved}`)
  if (!args.includes('--apply')) return

  const db = await database()
  // Without STEP 113 these would show up in every search, everywhere.
  const probe = await (await db('rpc/search_resource_page', { method: 'POST', body: { p: { limit: 1, source_types: ['open_data'], about: true } } })).json()
  if (!probe.leaves_out_open_data) throw new Error('STEP 113 is not in the database yet, so nothing was saved.')
  let added = 0
  for (let i = 0; i < rows.length; i += 500) {
    const res = await db('resources?on_conflict=source_ref&select=id', { method: 'POST', body: rows.slice(i, i + 500), prefer: 'resolution=ignore-duplicates,return=representation' })
    added += (await res.json()).length
    process.stdout.write(`\r  ${Math.min(i + 500, rows.length)} of ${rows.length}, ${added} new`)
  }
  console.log(`\nSaved ${added} as pending. ${rows.length - added} were already in ResourceHub. Show them with --publish.`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  main().catch((e) => { console.error(e.message); process.exit(1) })
}
