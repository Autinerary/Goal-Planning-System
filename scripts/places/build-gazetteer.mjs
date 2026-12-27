#!/usr/bin/env node
// The places ResourceHub's search understands by name ("a pool near Kitchener", "autism support in Durham Region"):
// Canada's cities, towns and universities, and Ontario's villages, suburbs, neighbourhoods and colleges, each with its map point, its population and
// the county or region it is in, from OpenStreetMap (© OpenStreetMap contributors, ODbL). Writes the same file for both
// web apps and the planner:
//   servicehub-mvp/lib/search/places.json, frontend/lib/search/places.json, backend/core/data/places.json
//
//   node scripts/places/build-gazetteer.mjs [a folder that keeps OpenStreetMap's answers between runs]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter']
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const PROVINCES = ['AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT']

// Names that are also everyday words in a search, found only when they follow "in" or "near" exactly.
const WORDS = new Set(['spanish', 'marathon', 'cobalt', 'emo', 'tiny', 'king', 'hope', 'mono', 'echo bay', 'iron bridge', 'red lake', 'sidney', 'beaumont'])
// Never a place, even then: "training in Outlook", "jobs in legal", "therapy in English".
const LEFT_OUT = new Set(['english', 'french', 'centre', 'downtown', 'island', 'beach', 'lakeshore', 'harbour', 'legal', 'outlook', 'unity', 'leader',
  'imperial', 'milestone', 'fortune', 'salvage', 'lawn', 'keels', 'tilting', 'paradise', 'carbon', 'bird', 'undefined', 'love', 'harmony', 'welcome', 'comfort', 'sharing'])
// Ontario neighbourhoods OpenStreetMap links to no Wikidata page, though people name them all the time.
const KNOWN_HOODS = new Set(['kensington market', 'mimico', 'parkdale', 'downsview', 'cooksville', 'meadowvale', 'high park', 'the danforth', 'queen west', 'little portugal',
  'junction triangle', 'islington', 'humber bay', 'port union', 'rouge', 'oak ridges', 'springdale', 'wortley village', 'durand', 'nepean', 'gloucester', 'flamborough'])
// Neighbourhoods and townships that share a name with somewhere bigger elsewhere, a person or an everyday word.
const NOT_HOODS = new Set(['university', 'skyline', 'fairplay', 'hope', 'emery', 'maple leaf', 'niagara', 'cornell', 'portsmouth', 'glendale', 'dixie', 'sheffield', 'strathcona', 'carlisle', 'uplands',
  'country place', 'city view', 'island park', 'harwood', 'palermo', 'mount pleasant', 'cloverdale', 'victoria square', 'st. clair', 'the nation', 'perry', 'loyalist', 'champlain', 'montague',
  'avalon', 'central park', 'city centre', 'qualicum', 'ambleside', 'redwood', 'rustic', 'junction area', 'stonebridge', 'pineview', 'ridgeview', 'parkway park'])
// “Near McMaster University”: Ontario's colleges and universities (lib/campus, from build-campuses.mjs), by the names people use,
// at their main campus.
const CAMPUSES = JSON.parse(readFileSync(join(ROOT, 'servicehub-mvp/lib/campus/campuses.json'), 'utf8')).institutions.filter((i) => i.campuses.length)
const MAIN = { 'University of Toronto': 'University of Toronto St. George', 'Conestoga College': 'Conestoga College - Doon Campus', 'Humber College': 'Humber Polytechnic', 'La Cité': 'Collège La Cité' }
const CALLED = {
  'University of Toronto': ['U of T', 'UofT'], 'Toronto Metropolitan University': ['TMU'], 'York University': ['York U'], 'McMaster University': ['McMaster'], 'Western University': ['UWO', 'University of Western Ontario'],
  'Wilfrid Laurier University': ['Laurier', 'Laurier University'], 'University of Waterloo': ['UWaterloo'], 'University of Ottawa': ['uOttawa', 'Ottawa University'], 'Ontario Tech University': ['Ontario Tech'],
  'OCAD University': ['OCAD'], 'Seneca Polytechnic': ['Seneca', 'Seneca College'], 'Humber College': ['Humber', 'Humber Polytechnic'], 'Sheridan College': ['Sheridan'], 'George Brown College': ['George Brown'],
  'Fanshawe College': ['Fanshawe'], 'Conestoga College': ['Conestoga'], 'Carleton University': ['Carleton'], 'Lakehead University': ['Lakehead'], "Queen's University": ["Queen's"], 'Trent University': ['Trent'],
}
// The universities and biggest colleges of the other provinces, as OpenStreetMap names them, with what people call them.
const ELSEWHERE = {
  QC: { 'McGill University': ['McGill', 'Université McGill'], 'Concordia University': ['Concordia', 'Université Concordia'], 'Université de Montréal': ['UdeM', 'University of Montreal'], 'Université du Québec à Montréal': ['UQAM'],
    'Université Laval': ['Laval University', 'ULaval'], 'Université de Sherbrooke': ['University of Sherbrooke', 'UdeS'], "Bishop's University": ["Bishop's"], 'Dawson College': [] },
  BC: { 'University of British Columbia': ['UBC'], 'Simon Fraser University': ['SFU'], 'University of Victoria': ['UVic'], 'British Columbia Institute of Technology': ['BCIT'], 'Langara College': ['Langara'], 'Douglas College': [],
    'Thompson Rivers University': ['TRU'], 'University of Northern British Columbia': ['UNBC'], 'Vancouver Island University': ['VIU'] },
  AB: { 'University of Alberta': ['U of A', 'UAlberta'], 'University of Calgary': ['U of C', 'UCalgary'], 'MacEwan University': ['MacEwan'], 'Mount Royal University': ['MRU'], 'University of Lethbridge': [],
    'Northern Alberta Institute of Technology': ['NAIT'], 'Southern Alberta Institute of Technology': ['SAIT'] },
  SK: { 'University of Saskatchewan': ['USask'], 'University of Regina': [] }, MB: { 'University of Manitoba': ['UManitoba'], 'University of Winnipeg': [] },
  NS: { 'Dalhousie University': ['Dalhousie', 'Dal'], "Saint Mary's University": ['SMU'], 'Acadia University': [], 'St. Francis Xavier University': ['StFX'] },
  NB: { 'University of New Brunswick': ['UNB'], 'Université de Moncton': ['University of Moncton'], 'Mount Allison University': ['Mount Allison'] },
  PE: { 'University of Prince Edward Island': ['UPEI'] }, NL: { 'Memorial University of Newfoundland': ['Memorial University', 'MUN'] },
}
// Those with campuses in several towns: about where the main one is.
const MAIN_AT = { 'Concordia University': [45.497, -73.579], 'Université de Montréal': [45.506, -73.614], 'Université du Québec à Montréal': [45.513, -73.56], 'University of British Columbia': [49.26, -123.246],
  'British Columbia Institute of Technology': [49.249, -123.002], 'University of New Brunswick': [45.948, -66.641], 'University of Manitoba': [49.8075, -97.133], 'Douglas College': [49.204, -122.913], 'Memorial University of Newfoundland': [47.573, -52.734],
  'University of Calgary': [51.076, -114.132], 'Thompson Rivers University': [50.672, -120.365] }
// Boroughs OpenStreetMap has no point for with a Wikidata link: [name, province, lat, lng, people, kind, region] (City of Toronto, 2021 census).
const ADDED = [['North York', 'ON', 43.7615, -79.4111, 644685, 'area', 'Toronto'], ['East York', 'ON', 43.6912, -79.3277, 118071, 'area', 'Toronto']]

// The county, region or district a town is in, in the words people use. In Ontario a city beside a county is counted with it.
const LEVEL = { ON: '6', BC: '6', QC: '5', NS: '5' }
const CITY_IN = {
  Windsor: 'Essex County', London: 'Middlesex County', 'St. Thomas': 'Elgin County', Brantford: 'Brant County', Guelph: 'Wellington County', Stratford: 'Perth County',
  'St. Marys': 'Perth County', Barrie: 'Simcoe County', Orillia: 'Simcoe County', Peterborough: 'Peterborough County', Belleville: 'Hastings County', 'Quinte West': 'Hastings County',
  Kingston: 'Frontenac County', Brockville: 'Leeds and Grenville', Gananoque: 'Leeds and Grenville', Prescott: 'Leeds and Grenville', 'Smiths Falls': 'Lanark County',
  Pembroke: 'Renfrew County', Cornwall: 'Stormont, Dundas and Glengarry', 'Pelee Township': 'Essex County',
}
const RENAMED = { 'Region of Waterloo': 'Waterloo Region', 'qathet Regional District': 'qathet', 'Capital Regional District': 'Capital Region' }
const plainRegion = (name) => CITY_IN[name] || RENAMED[name] || name
  .replace(/^Regional District of /, '').replace(/ (?:Regional District|Region|Regional Municipality|Counties|\((?:région administrative|MRC)\))$/, (end) => (end === ' Region' ? end : ''))
  .replace('Montréal', 'Montreal')

// Public servers are often busy: wait, and try the next one.
async function query(ql, attempt = 1) {
  const server = OVERPASS[(attempt - 1) % OVERPASS.length]
  let res
  try {
    res = await fetch(server, { method: 'POST', headers: { 'User-Agent': 'gazetteer-build/1.0', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ data: ql }) })
  } catch {
    res = { ok: false, status: 599 }
  }
  if (!res.ok) {
    if (res.status >= 429 && attempt < 9) { await sleep(attempt * 20000); return query(ql, attempt + 1) }
    throw new Error(`Overpass ${res.status}`)
  }
  // Out of time or memory still answers 200, with a remark: ask again.
  const json = await res.json().catch(() => ({ remark: 'error: not JSON' }))
  if (json.remark && /error|timed out|out of memory/i.test(json.remark)) {
    if (attempt < 9) { await sleep(attempt * 20000); return query(ql, attempt + 1) }
    throw new Error(`Overpass: ${json.remark}`)
  }
  return json.elements || []
}

// Each answer is kept, so a failed run picks up where it stopped.
const CACHE = process.argv[2] || join(tmpdir(), 'autinerary-gazetteer-v3')
mkdirSync(CACHE, { recursive: true })
async function kept(name, ql) {
  const file = join(CACHE, `${name}.json`)
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'))
  const elements = await query(ql)
  writeFileSync(file, JSON.stringify(elements))
  await sleep(4000)
  return elements
}

const places = new Map()
for (const code of PROVINCES) {
  const area = `area["ISO3166-2"="CA-${code}"]["admin_level"="4"]->.p;`
  const villages = code === 'ON' ? 'node["place"="village"](area.p);' : 'node["place"="village"]["population"](area.p);'
  // "out" with no modifier: tags and the map point.
  const towns = await kept(`towns-${code}`, `[out:json][timeout:300]; ${area} (node["place"~"^(city|town)$"](area.p); node["place"~"^(suburb|borough|city_district)$"]["wikidata"](area.p); ${villages}); out;`)
  // Each region, then the places in it.
  const regionOf = new Map()
  if (LEVEL[code]) {
    const inside = await kept(`in-${code}`, `[out:json][timeout:300]; ${area} rel(area.p)["boundary"="administrative"]["admin_level"~"^(5|6)$"]->.r;
foreach.r->.d( .d out tags; .d map_to_area->.a; node(area.a)["place"~"^(city|town|village|suburb|borough|city_district)$"]; out ids; );`)
    let region
    for (const el of inside) {
      if (el.type === 'relation') region = el.tags?.admin_level === LEVEL[code] && !/^Saugeen/.test(el.tags.name) ? plainRegion(el.tags.name) : undefined
      else if (region) regionOf.set(el.id, region)
    }
  }
  const ontario = code === 'ON'
  for (const el of towns) {
    const name = (el.tags?.['name:en'] || el.tags?.name || '').replace(/ First Nation$/, '').trim()
    const key = name.toLowerCase()
    if (!name || LEFT_OUT.has(key) || !/^[\p{Script=Latin}\p{M}\d .,'’/()-]+$/u.test(name) || typeof el.lat !== 'number' || typeof el.lon !== 'number') continue
    const pop = Number(String(el.tags.population || '').replace(/[^0-9]/g, '')) || 0
    const type = el.tags.place
    // A city or town counts on its own in a search ("dentist Calgary"); a village or a suburb only after "near", "in" or
    // "around" (lib/search/understand.ts). A small town elsewhere, or an everyday word, only when it is exactly what
    // follows them. A village shares its name with bigger places (Richmond, Athens): lib/search/towns.js needs its province.
    const kind = ['city', 'town'].includes(type) ? (WORDS.has(key) || (!ontario && type === 'town' && pop < 10000) ? 'small' : 'town')
      : type === 'village' ? (ontario && pop >= 1000 ? 'area' : 'village')
      : ontario ? 'area' : 'village'
    const id = `${key}|${code}`
    const prev = places.get(id)
    const rank = (p) => (p.kind === 'town' ? 4 : p.kind === 'small' ? 3 : p.kind === 'area' ? 2 : 1) * 1e8 + p.pop
    const row = { name, province: code, lat: Math.round(el.lat * 1e4) / 1e4, lng: Math.round(el.lon * 1e4) / 1e4, pop, kind, region: regionOf.get(el.id) || '' }
    if (!prev || rank(row) > rank(prev)) places.set(id, row)
  }
  const campus = (name, at) => { const id = `${name.toLowerCase()}|${code}`; if (!places.has(id)) places.set(id, { name, province: code, lat: Math.round(at.lat * 1e4) / 1e4, lng: Math.round(at.lng * 1e4) / 1e4, pop: 0, kind: 'hood', region: '' }) }
  if (ELSEWHERE[code]) {
    const found = await kept(`campuses-${code}`, `[out:json][timeout:180]; ${area} nwr["amenity"~"^(university|college)$"]["name"](area.p); out tags center;`)
    const plain = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').replace(/’/g, "'").toLowerCase()
    for (const [name, called] of Object.entries(ELSEWHERE[code])) {
      const main = MAIN_AT[name] && { lat: MAIN_AT[name][0], lng: MAIN_AT[name][1] }, far = (el) => Math.hypot(el.lat - main.lat, (el.lng - main.lng) * 0.7)
      const named = found.map((el) => ({ names: [el.tags.name, el.tags['name:en'], el.tags['official_name'], el.tags['alt_name'], el.tags['short_name']].filter(Boolean).map((t) => plain(t).replace(/^the /, '')), size: el.type === 'node' ? 0 : 1, lat: el.lat ?? el.center?.lat, lng: el.lon ?? el.center?.lon }))
        .filter((el) => el.names.some((n) => [name, ...called].map(plain).some((said) => n === said || n.startsWith(`${said} `))))
        .sort((a, b) => (main ? far(a) - far(b) : b.names.includes(plain(name)) - a.names.includes(plain(name)) || b.size - a.size))
      // About two kilometres.
      const at = main && !(named[0] && far(named[0]) < 0.02) ? main : named[0]
      if (!at) { console.log('not found', code, name); continue }
      for (const said of [name, ...called]) campus(said, at)
    }
  }
  // Toronto has over a hundred neighbourhoods people name (“food bank in Regent Park”), and Caledon is several towns with none of that name.
  if (ontario) {
    const hoods = await kept(`hoods-${code}`, `[out:json][timeout:300]; ${area} (node["place"~"^(neighbourhood|quarter|suburb)$"]["name"](area.p);); out;`)
    // The Glebe in Ottawa is drawn as an outline.
    for (const el of await kept(`hoods-drawn-${code}`, `[out:json][timeout:300]; ${area} (way["place"~"^(neighbourhood|quarter|suburb)$"]["name"](area.p); relation["place"~"^(neighbourhood|quarter|suburb)$"]["name"](area.p);); out tags center;`)) hoods.push({ ...el, lat: el.center.lat, lon: el.center.lon })
    const municipalities = await kept(`municipalities-${code}`, `[out:json][timeout:600]; ${area} rel(area.p)["boundary"="administrative"]["admin_level"="8"]->.r;
foreach.r->.d( .d out tags center; .d map_to_area->.a; node(area.a)["place"~"^(city|town|village|suburb|borough|city_district)$"]; out ids; );`)
    const byId = new Map(towns.map((el) => [el.id, el.tags?.['name:en'] || el.tags?.name]))
    let last
    for (const el of municipalities) {
      if (el.type !== 'relation') { if (last && byId.has(el.id)) { last.holds.push(byId.get(el.id)); last.region ||= regionOf.get(el.id) || '' } continue }
      const name = el.tags.name.replace(/^(?:City|Town|Township|Municipality|Village) of /i, '').replace(/ (?:Township|Municipality)$/, ''), key = name.toLowerCase()
      const pop = Number(String(el.tags.population || '').replace(/[^0-9]/g, '')) || 0
      last = undefined
      if (pop < 2000 || places.has(`${key}|${code}`) || LEFT_OUT.has(key) || NOT_HOODS.has(key) || !/^[\p{Script=Latin}\p{M}\d .,'’/–-]+$/u.test(name) || /^Greater /.test(name)) continue
      last = { name, province: code, lat: Math.round(el.center.lat * 1e4) / 1e4, lng: Math.round(el.center.lon * 1e4) / 1e4, pop, kind: pop >= 10000 && !WORDS.has(key) && !/^(?:lincoln|brock|tay|severn|selwyn|essa|wilmot)$/.test(key) ? 'area' : 'hood', region: '', holds: [] }
      places.set(`${key}|${code}`, last)
    }
    const inToronto = (el) => el.lat > 43.58 && el.lat < 43.86 && el.lon > -79.64 && el.lon < -79.11
    for (const el of hoods.sort((a, b) => inToronto(b) - inToronto(a))) {
      const name = el.tags['name:en'] || el.tags.name, key = name.toLowerCase(), region = regionOf.get(el.id) || ''
      if (!(el.tags.wikidata || KNOWN_HOODS.has(key)) || places.has(`${key}|${code}`) || LEFT_OUT.has(key) || NOT_HOODS.has(key)) continue
      // Cities of their own until 1998 to 2001.
      const kind = ['nepean', 'gloucester', 'flamborough'].includes(key) ? 'area' : 'hood'
      places.set(`${key}|${code}`, { name, province: code, lat: Math.round(el.lat * 1e4) / 1e4, lng: Math.round(el.lon * 1e4) / 1e4, pop: 0, kind, region })
    }
    for (const { name, campuses } of CAMPUSES) {
      const main = campuses.find((c) => c.name === (MAIN[name] || name)) || campuses[0]
      for (const said of [name, ...(CALLED[name] || [])]) campus(said, main)
      for (const one of campuses) if (/^University of Toronto /.test(one.name)) campus(one.name, one)
    }
  }
  console.log(code, towns.length, 'places')
}
for (const [name, province, lat, lng, pop, kind, region] of ADDED) if (!places.has(`${name.toLowerCase()}|${province}`)) places.set(`${name.toLowerCase()}|${province}`, { name, province, lat, lng, pop, kind, region })

// A neighbourhood never hides a town of the same name in another province. French names of Ontario places are left as OpenStreetMap has them.
const taken = new Set([...places.values()].filter((p) => p.kind !== 'hood' && p.kind !== 'village').map((p) => p.name.toLowerCase()))
const list = [...places.values()].filter((p) => p.kind !== 'hood' || !taken.has(p.name.toLowerCase())).sort((a, b) => b.pop - a.pop || a.name.localeCompare(b.name))
const out = JSON.stringify({
  attribution: '© OpenStreetMap contributors (ODbL), built by scripts/places/build-gazetteer.mjs',
  built: new Date().toISOString().slice(0, 10),
  places: list.map((p) => [p.name, p.province, p.lat, p.lng, p.pop, p.kind, ...(p.region || p.holds ? [p.region] : []), ...(p.holds ? [p.holds.join('|')] : [])]),
}).replace(/\],\[/g, '],\n[') + '\n'
for (const file of ['servicehub-mvp/lib/search/places.json', 'frontend/lib/search/places.json', 'backend/core/data/places.json']) writeFileSync(join(ROOT, file), out)
console.log('wrote', list.length, 'places; Ontario', list.filter((p) => p.province === 'ON').length, `(${Math.round(out.length / 1024)} KB)`)
