#!/usr/bin/env node
/**
 * Services and places across the United States for ResourceHub, chosen for what people there may need: mental health
 * and substance use treatment (SAMHSA), public libraries (IMLS), colleges and their disability services (IPEDS),
 * housing help (HUD), tribal and urban Indian health (IHS), and each state's members of national disability,
 * neurodivergence, LGBTQ+, Deaf, Black, Latino, Asian American and newcomer networks (scripts/data/us-networks/,
 * read from each network's own pages). Health centers are scripts/import-health-centers.mjs.
 *
 * Every listing is source_type 'open_data', so only searches about the United States read it (centersIn in
 * servicehub-mvp/lib/supabase/queries.ts, and STEP 113 in the database). Nothing comes from Google or Yelp.
 * Nothing says a place is accessible or reviewed: nobody here has checked. Listings are saved as pending.
 *
 *   node scripts/import-us-resources.mjs                    # dry run: download, check, count; nothing saved
 *   node scripts/import-us-resources.mjs --data DIR         # keep the downloads and checks in DIR
 *   node scripts/import-us-resources.mjs --apply            # save as pending (STEP 113 first)
 *   node scripts/import-us-resources.mjs --publish          # show these batches to everyone
 *
 * Insert only: a listing already saved is left as it is. To hide a batch again, set its status to 'rejected'
 * (UPDATE public.resources SET status = 'rejected' WHERE import_batch = 'us-treatment-2026-12').
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openSites, readCsv } from './import-health-centers.mjs'
import { readXlsx, unzip } from './us/files.mjs'
import { NETWORKS } from './us/networks.mjs'
import { COLLEGES, HOUSING, LIBRARIES, NETWORKS_BATCH, TREATMENT, TRIBAL, collegeRows, housingRows, libraryRows, networkRows, plain, treatmentRows, tribalRows } from './us/sources.mjs'

export const BATCHES = [NETWORKS_BATCH, TRIBAL.batch, TREATMENT.batch, HOUSING.batch, COLLEGES.batch, LIBRARIES.batch]
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const AGENT = { 'User-Agent': 'listing-import/1.0' }
const SOURCES = {
  libraries: 'https://www.imls.gov/sites/default/files/2026-06/pls_fy2024_csv.zip',
  colleges: 'https://nces.ed.gov/ipeds/datacenter/data/HD2024.zip',
  tribal: 'https://www.ihs.gov/sites/ihsoffices/themes/responsive2017/display_objects/documents/ihs_facilities.xlsx',
  housing: 'https://data.hud.gov/Housing_Counselor/search?AgencyName=&City=&State=',
  treatment: 'https://findtreatment.gov/locator/exportsAsJson/v2?sAddr=%22-98.5795,39.8283%22&limitType=2&limitValue=20000000&pageSize=2000',
}
const PLACES = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR GU VI AS MP'.split(' ')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function fetched(url, as = 'buffer') {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: AGENT, signal: AbortSignal.timeout(180000) })
      if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`)
      return as === 'json' ? await res.json() : Buffer.from(await res.arrayBuffer())
    } catch (e) {
      if (attempt === 3) throw e
      await sleep(5000 * attempt)
    }
  }
}

/** A file in the data folder, made the first time. */
async function kept(file, make) {
  if (!fs.existsSync(file)) {
    console.log(`Downloading ${path.basename(file)}`)
    const data = await make()
    fs.writeFileSync(`${file}.part`, data)
    fs.renameSync(`${file}.part`, file)
  }
  return fs.readFileSync(file)
}

const text = (buffer) => {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer) } catch { return buffer.toString('latin1') }
}
const inZip = (buffer, test) => {
  const found = [...unzip(buffer)].find(([name]) => test.test(name))
  if (!found) throw new Error(`The zip file has changed: nothing matches ${test}`)
  return found[1]
}

export async function download(dir) {
  fs.mkdirSync(dir, { recursive: true })
  const at = (name) => path.join(dir, name)
  const libraries = await kept(at('libraries.zip'), () => fetched(SOURCES.libraries))
  const colleges = await kept(at('colleges.zip'), () => fetched(SOURCES.colleges))
  // ihs.gov leaves a certificate out of its chain. curl fetches the missing one and still checks it; Node gives up.
  const tribal = await kept(at('tribal.xlsx'), () => execFileSync('curl', ['-sS', '--fail', '--max-time', '180', '-A', AGENT['User-Agent'], SOURCES.tribal], { maxBuffer: 50e6 }))
  const housing = await kept(at('housing.json'), async () => {
    const all = []
    for (const state of PLACES) { all.push(...await fetched(SOURCES.housing + state, 'json')); await sleep(500) }
    return JSON.stringify(all)
  })
  const treatment = await kept(at('treatment.json'), async () => {
    const all = []
    for (const type of ['mh', 'sa']) {
      for (let page = 1, pages = 1; page <= pages; page++) {
        const data = await fetched(`${SOURCES.treatment}&sType=${type}&page=${page}`, 'json')
        pages = data.totalPages
        all.push(...data.rows)
        await sleep(1000)
      }
    }
    return JSON.stringify(all)
  })
  return {
    libraries: { outlets: readCsv(text(inZip(libraries, /outlet.*\.csv$/i))), systems: readCsv(text(inZip(libraries, /_AE_.*\.csv$/i))) },
    colleges: readCsv(text(inZip(colleges, /^HD\d{4}\.csv$/i))),
    tribal: readXlsx(tribal).flat(),
    housing: JSON.parse(housing),
    treatment: JSON.parse(treatment),
  }
}

/** The members of each network, from the files in scripts/data/us-networks. */
export function networkLists(dir = path.join(ROOT, 'scripts/data/us-networks')) {
  if (!fs.existsSync(dir)) return {}
  return Object.fromEntries(fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
    .map((f) => [f.replace(/\.json$/, ''), JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))]))
}

export function build(data, lists, now) {
  return {
    networks: networkRows(NETWORKS, lists, now),
    tribal: tribalRows(data.tribal, now),
    treatment: treatmentRows(data.treatment, now),
    housing: housingRows(data.housing, now),
    colleges: collegeRows(data.colleges, now),
    libraries: libraryRows(data.libraries.outlets, data.libraries.systems, now),
  }
}

const streetKey = (r) => `${plain(r.name)}|${plain(r.location.address)}|${r.location.province}`
const postal = (r) => String(r.location.postal_code || '').slice(0, 5)
// The same name on the same street is one place when the postal code or the town agrees too.
const samePlace = (a, b) => (postal(a) && postal(a) === postal(b)) || plain(a.location.city) === plain(b.location.city)

/** What a second list says about a place already listed, added to the listing that stays. */
function also(kept, dropped) {
  // Every tag stays, above all the one that keeps Street View off a place where people live.
  kept.tags = [...new Set([...kept.tags, ...dropped.tags])]
  kept.age_ranges = [...new Set([...kept.age_ranges, ...dropped.age_ranges])]
  for (const field of ['phone', 'website', 'disability_services']) if (!kept.contact_info[field] && dropped.contact_info[field]) kept.contact_info[field] = dropped.contact_info[field]
  if (kept.location.lat === null && dropped.location.lat !== null && !kept.tags.includes('statewide')) Object.assign(kept.location, { lat: dropped.location.lat, lng: dropped.location.lng })
  if (kept.import_batch === dropped.import_batch) return
  const said = dropped.description.slice(0, dropped.description.lastIndexOf(' From ')).split(/\. (?=[A-Z])/)
    .map((s) => s.replace(/\.$/, '')).filter((s) => s && !kept.description.includes(s) && !/^(Ask about fees|Ask who can be seen|Serves people across)/.test(s))
  if (!said.length) return
  const at = kept.description.lastIndexOf(' From ')
  const joined = `${kept.description.slice(0, at)} ${said.join('. ')}. Also listed by ${dropped.source_attribution}.${kept.description.slice(at)}`
  if (joined.length <= 1500) kept.description = joined
}

/** One listing for a place two sources both have: the first (the networks, then the order of build) stays. */
export function withoutRepeats(sources) {
  const seen = new Map()
  let repeats = 0
  for (const source of Object.values(sources)) {
    source.rows = source.rows.filter((r) => {
      if (!r.location.address) return true
      const there = seen.get(streetKey(r)) || seen.set(streetKey(r), []).get(streetKey(r))
      const listed = there.find((k) => samePlace(k, r))
      if (!listed) { there.push(r); return true }
      also(listed, r)
      repeats++
      return false
    })
  }
  return repeats
}

/** A list that gives only a website is no use once the website is gone: how many were taken out. */
export function withoutUnreachable(source) {
  const listed = source.rows.length
  source.rows = source.rows.filter((r) => !NETWORKS[r.source_ref.split(':')[1]].onlyWithContact || r.contact_info.phone || r.contact_info.website)
  return listed - source.rows.length
}

/** Opens each website once (a few at a time), keeping the answers as it goes. */
async function checkWebsites(dir, urls) {
  const file = path.join(dir, 'websites.json')
  const found = new Map(fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [])
  const todo = [...new Set(urls)].filter((u) => u && !found.has(u))
  if (todo.length) console.log(`Opening ${todo.length.toLocaleString('en-CA')} websites once each`)
  for (let i = 0; i < todo.length; i += 500) {
    for (const [url, good] of await openSites(todo.slice(i, i + 500))) found.set(url, good)
    fs.writeFileSync(file, JSON.stringify([...found]))
    console.log(`  ${Math.min(i + 500, todo.length)} of ${todo.length}`)
  }
  return found
}

/** A map point for addresses that came without one, from the US Census Bureau's public geocoder. */
async function placeOnMap(dir, rows) {
  const file = path.join(dir, 'geocodes.json')
  const found = new Map(fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [])
  const csv = (s) => `"${String(s || '').replace(/"/g, '')}"`
  const need = rows.filter((r) => r.location.lat === null && r.location.address && r.location.city && !r.tags.includes('statewide') && !/^p\.?\s*o\.?\s*box/i.test(r.location.address))
  const todo = need.filter((r) => !found.has(r.source_ref))
  if (todo.length) console.log(`Finding ${todo.length.toLocaleString('en-CA')} addresses on the map (US Census geocoder)`)
  for (let i = 0; i < todo.length; i += 1000) {
    const batch = todo.slice(i, i + 1000)
    const form = new FormData()
    form.set('benchmark', 'Public_AR_Current')
    form.set('addressFile', new Blob([batch.map((r, n) => [n, csv(r.location.address), csv(r.location.city), r.location.province, r.location.postal_code?.slice(0, 5) || ''].join(',')).join('\n')], { type: 'text/csv' }), 'addresses.csv')
    const res = await fetch('https://geocoding.geo.census.gov/geocoder/locations/addressbatch', { method: 'POST', headers: AGENT, body: form, signal: AbortSignal.timeout(600000) })
    if (!res.ok) throw new Error(`The Census geocoder answered ${res.status}`)
    const answers = new Map(readCsv(`n,input,match,kind,matched,point,line,side\n${await res.text()}`).map((a) => [Number(a.n), a]))
    batch.forEach((r, n) => {
      const a = answers.get(n)
      const [lng, lat] = a?.match === 'Match' ? a.point.split(',').map(Number) : []
      found.set(r.source_ref, lat && lng ? [Math.round(lat * 1e6) / 1e6, Math.round(lng * 1e6) / 1e6] : null)
    })
    fs.writeFileSync(file, JSON.stringify([...found]))
    console.log(`  ${Math.min(i + 1000, todo.length)} of ${todo.length}`)
  }
  let placed = 0
  for (const r of need) {
    const at = found.get(r.source_ref)
    if (at) { [r.location.lat, r.location.lng] = at; placed++ }
  }
  return placed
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
function database() {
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

async function save(rows) {
  const db = database()
  // Without STEP 113 these would show up in every search, everywhere.
  const probe = await (await db('rpc/search_resource_page', { method: 'POST', body: { p: { limit: 1, source_types: ['open_data'], about: true } } })).json()
  if (!probe.leaves_out_open_data) throw new Error('STEP 113 is not in the database yet, so nothing was saved.')
  // Places ResourceHub already has at the same address, from the health center list.
  const have = new Set()
  for (let from = 0; ; from += 1000) {
    const page = await (await db(`resources?select=name,location&source_type=eq.open_data&order=id&offset=${from}&limit=1000`)).json()
    for (const r of page) have.add(streetKey({ name: r.name, location: r.location || {} }))
    if (page.length < 1000) break
  }
  const fresh = rows.filter((r) => !r.location.address || !have.has(streetKey(r)))
  console.log(`${rows.length - fresh.length} are already listed at the same address.`)
  let added = 0
  for (let i = 0; i < fresh.length; i += 500) {
    const res = await db('resources?on_conflict=source_ref&select=id', { method: 'POST', body: fresh.slice(i, i + 500), prefer: 'resolution=ignore-duplicates,return=representation' })
    added += (await res.json()).length
    process.stdout.write(`\r  ${Math.min(i + 500, fresh.length)} of ${fresh.length}, ${added} new`)
  }
  console.log(`\nSaved ${added} as pending. Show them with --publish.`)
}

async function publish() {
  const db = database()
  for (const batch of BATCHES) {
    const res = await db(`resources?import_batch=eq.${batch}&status=eq.pending`, { method: 'PATCH', body: { status: 'approved' }, prefer: 'return=minimal,count=exact' })
    console.log(`Published ${(res.headers.get('content-range') || '').split('/')[1]} from ${batch}.`)
  }
}

function report(sources, extra) {
  const many = (n) => n.toLocaleString('en-CA').padStart(8)
  const rows = Object.values(sources).flatMap((s) => s.rows)
  for (const [name, { rows: some, read, out }] of Object.entries(sources)) {
    console.log(`\n${name}: ${read.toLocaleString('en-CA')} read, ${some.length.toLocaleString('en-CA')} listings`)
    for (const [why, n] of Object.entries(out).sort((a, b) => b[1] - a[1])) console.log(`${many(n)}  left out: ${why}`)
    console.log(`${many(some.filter((r) => r.contact_info.phone).length)}  with a phone, ${some.filter((r) => r.contact_info.website).length.toLocaleString('en-CA')} with a website, ${some.filter((r) => r.location.lat !== null).length.toLocaleString('en-CA')} on the map`)
  }
  const said = (re) => rows.filter((r) => re.test(r.description)).length
  console.log(`\nIn all: ${rows.length.toLocaleString('en-CA')} listings in ${new Set(rows.map((r) => r.location.province)).size} states and territories`)
  for (const [n, what] of extra) console.log(`${many(n)}  ${what}`)
  for (const [re, what] of [[/sliding scale/i, 'say sliding scale fees'], [/sign language/i, 'offer sign language'], [/Spanish/, 'offer Spanish'], [/veteran/i, 'mention veterans'],
    [/blind|low vision/i, 'mention blindness or low vision'], [/autis/i, 'mention autism'], [/LGBTQ/, 'mention LGBTQ+'], [/Indigenous|tribal/i, 'are for or run by Indigenous people'],
    [/Black|African American/, 'mention Black or African American people']]) console.log(`${many(said(re))}  ${what}`)
  console.log(`${many(rows.filter((r) => r.tags.includes('residential_care')).length)}  where people stay, so they get no Street View`)
  console.log(`${many(rows.filter((r) => r.tags.includes('statewide')).length)}  serve a whole state`)
  const by = {}
  for (const r of rows) by[r.location.province] = (by[r.location.province] || 0) + 1
  console.log(`\nBy state: ${Object.entries(by).sort((a, b) => b[1] - a[1]).map(([s, n]) => `${s} ${n}`).join(', ')}`)
}

async function main() {
  const args = process.argv.slice(2)
  if (args.includes('--publish')) return publish()
  const dir = args.includes('--data') ? args[args.indexOf('--data') + 1] : path.join(os.tmpdir(), 'us-resources')
  const data = await download(dir)
  const sources = build(data, networkLists(), new Date().toISOString())
  const repeats = withoutRepeats(sources)
  let rows = Object.values(sources).flatMap((s) => s.rows)
  const sites = await checkWebsites(dir, rows.flatMap((r) => [r.contact_info.website, r.contact_info.disability_services]))
  let gone = 0
  for (const r of rows) for (const field of ['website', 'disability_services']) {
    const url = r.contact_info[field]
    if (url && sites.has(url)) {
      r.contact_info[field] = sites.get(url)
      if (!sites.get(url)) gone++
    }
  }
  for (const r of rows) if (r.tags.includes('prog_accessibility') && !r.contact_info.disability_services) {
    r.tags = r.tags.filter((t) => t !== 'prog_accessibility')
    r.description = r.description.replace(' It has a disability services page for students.', '')
    delete r.contact_info.disability_services
  }
  const unreachable = withoutUnreachable(sources.networks)
  rows = Object.values(sources).flatMap((s) => s.rows)
  const placed = await placeOnMap(dir, rows)
  report(sources, [[repeats, 'left out: the same name at the same address in two lists'], [gone, 'links that no longer open, removed'], [unreachable, 'left out: no phone and the website no longer opens'], [placed, 'found on the map by their address']])
  fs.writeFileSync(path.join(dir, 'us-resources.json'), JSON.stringify(rows))
  console.log(`\nAll of them, to look at: ${path.join(dir, 'us-resources.json')}`)
  if (args.includes('--apply')) await save(rows)
  else console.log('Dry run: nothing saved.')
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  // Some sites hold their connection open, which would keep Node running long after the work is done.
  main().then(() => process.exit(0)).catch((e) => { console.error(e.message); process.exit(1) })
}
