import { anotherPlace, isRequest, listingPlace, partOfTown, placeKey, placeLabel, provinceName, road, sameArea, site, stateOfBigCity } from './worldPlace.js'
import { areas } from './areas.js'

/** Canadian towns by their map point (places.json, from OpenStreetMap). Most
 * listings here have a point and no town, so “in Ottawa” has to be worked out.
 * Server only: the list is too long to send to a browser. */

// Just over the border, so their listings aren't taken for the Canadian side's.
/** @type {[string, number, number, number][]} */
const abroad = [
  ['Ogdensburg', 44.6942, -75.4863, 10064], ['Massena', 44.9281, -74.8919, 10234], ['Watertown', 43.9748, -75.9108, 24685],
  ['International Falls', 48.6011, -93.4109, 5802], ['Plattsburgh', 44.6995, -73.4529, 19841], ['Bellingham', 48.7519, -122.4787, 91482],
  ['Blaine', 48.9937, -122.7471, 5884], ['Calais', 45.1886, -67.2786, 3079],
]
// Where the two sides are one city, the river decides: Detroit's centre is 2 km
// from Windsor's. [longitude, latitude] along the Detroit River, west to east.
const river = [[-83.15, 42.2], [-83.12, 42.24], [-83.1, 42.286], [-83.07, 42.313], [-83.045, 42.3255], [-83.02, 42.332],
  [-82.98, 42.337], [-82.95, 42.345], [-82.87, 42.36]]
/** @param {number} lat @param {number} lng */
function acrossTheRiver(lat, lng) {
  if (lat > 42 && lat < 42.75 && lng > -83.8 && lng < -82.87) {
    if (lng < river[0][0]) return 'Detroit'
    const i = river.findIndex(([x]) => x >= lng)
    if (i < 1) return
    const [[x1, y1], [x2, y2]] = [river[i - 1], river[i]]
    return lat > y1 + (y2 - y1) * (lng - x1) / (x2 - x1) ? 'Detroit' : undefined
  }
  if (lat > 42.75 && lat < 43.1 && lng > -82.7 && lng < -82.42) return 'Port Huron'
  if (lat > 42.7 && lat < 43.02 && lng > -78.909 && lng < -78.5) return 'Buffalo'
  if (lat >= 43.02 && lat < 43.25 && lng > -79.055 && lng < -78.7) return 'Niagara Falls'
  if (lat > 46.3 && lat < 46.503 && lng > -84.5 && lng < -84.2) return 'Sault Ste. Marie'
}
const REACH = 45 // km. Past this, a point belongs to no town we know.
const CLOSE = 8

const rad = Math.PI / 180
/** Good to a few metres at these distances, and much quicker than the full formula.
 * @param {number} lat @param {number} lng @param {number} lat2 @param {number} lng2 */
const apart = (lat, lng, lat2, lng2) => 111.19 * Math.hypot(lat2 - lat, (lng2 - lng) * Math.cos((lat + lat2) / 2 * rad))

/** “Saint Catharines” is St. Catharines, “St Johns” is St. John's, “the Pas” is The Pas, and “Yonge and Eglinton” is Yonge & Eglinton. @param {string} key */
const loose = key => key.replace(/\bsainte\b/g, 'ste').replace(/\bsaint\b/g, 'st').replace(/ s\b/g, 's').replace(/ and /g, ' ').replace(/^the /, '')
const BIG = 400_000

/** `part` is the county, region or district it is in; for a city like Ottawa, its own name. `holds`: the towns that make it up.
 * @typedef {{ name: string, key: string, region: string, country: string, lat: number, lng: number, pull: number, kind: string, part: string, holds?: Set<string> }} Town */
/** A county, a region or an area people name (“the GTA”). `whole`: it is made of whole provinces.
 * @typedef {{ name: string, regions: string[], whole: boolean, has: (town: Town) => boolean, town: Town }} Part */
/** @typedef {import('./worldPlace.js').PlaceScope} PlaceScope */
/** @param {(string | number | undefined)[][]} rows [name, province, lat, lng, population, kind, its county or region, the towns in it]
 * 'town': a city or town. 'small': a small town. 'area': a suburb, or a township with no town of its name (Caledon). 'hood': a
 * neighbourhood or a small township, only when nothing else has the name. 'village': many share a name with a bigger place, so
 * they need their province (scripts/places/build-gazetteer.mjs). */
export function townIndex(rows) {
  const known = rows.map(row => {
    const [name, region, lat, lng, people, kind, part = '', holds] = /** @type {[string, string, number, number, number, string, string?, string?]} */ (row)
    return { name, key: placeKey(name), region: region.toLowerCase(), country: 'CA', lat, lng, pull: Math.max(people, kind === 'village' ? 300 : 1500), kind, part, ...(holds && { holds: new Set(holds.split('|')) }) }
  })
  /** @type {Map<string, Town[]>} */
  const byName = new Map()
  for (const town of known) byName.set(loose(town.key), [...(byName.get(loose(town.key)) ?? []), town])
  /** @param {string} name @param {number} lat @param {number} lng @param {number} pull @returns {Town} */
  const foreign = (name, lat, lng, pull) => ({ name, key: placeKey(name), region: '', country: 'US', lat, lng, pull, kind: 'town', part: '' })
  const towns = [...known.filter(isTown), ...abroad.map(row => foreign(...row))]

  /** @type {Map<string, Part>} */
  const parts = new Map()
  /** @param {string} name @param {(town: Town) => boolean} has @param {string[]} names @param {boolean} [whole] */
  const addPart = (name, has, names, whole = false) => {
    const all = known.filter(has).sort((a, b) => Number(isTown(b)) - Number(isTown(a)) || b.pull - a.pull)
    if (!all.length) return
    const part = { name, regions: Array.from(new Set(all.map(t => t.region))), whole, has, town: all[0] }
    for (const said of [name, ...names].map(n => loose(placeKey(n)))) if (!parts.has(said)) parts.set(said, part)
  }
  for (const [name, covers, names] of areas) {
    const inIt = new Set(covers.replace('@', '').split('|')), whole = covers[0] === '@'
    addPart(name, whole ? t => inIt.has(t.region) : t => inIt.has(t.part), names?.split('|') ?? [], whole)
  }
  for (const each of new Set(known.filter(t => t.part).map(t => `${t.region}|${t.part}`))) {
    const [region, part] = each.split('|'), bare = part.replace(/ (?:Region|County|District)$/, '')
    addPart(part, t => t.part === part && t.region === region, ['region', 'county', 'district', 'regional municipality'].flatMap(kind => [`${bare} ${kind}`, `${kind} of ${bare}`]))
  }

  /** The town whose pull (its size over the distance squared) is strongest here:
   * Scarborough is Toronto, Port Credit is Mississauga.
   * @param {number} lat @param {number} lng @param {string} [country] when the listing says */
  function at(lat, lng, country) {
    const other = country === 'CA' ? undefined : acrossTheRiver(lat, lng)
    if (other) return foreign(other, lat, lng, 0)
    let best, most = 0
    for (const town of towns) {
      if (Math.abs(town.lat - lat) > 0.5 || (country && country !== town.country)) continue
      const km = apart(lat, lng, town.lat, town.lng)
      if (km > REACH) continue
      const pull = town.pull / Math.max(km, 0.5) ** 2
      if (pull > most) { best = town; most = pull }
    }
    return best
  }

  const first = (/** @type {Town} */ t) => t.kind === 'hood' ? 2 : t.region === 'on' && t.kind !== 'village' ? 0 : 1
  /** A Canadian town as typed. Several share a name (Kingston, Richmond): the
   * province given, then Ontario, then the largest. A village only with its province or country: Athens is one.
   * @param {{ city: string, region?: string, country?: string }} [scope] */
  function named(scope) {
    if (!scope?.city || (scope.country && scope.country !== 'CA')) return
    return (byName.get(loose(scope.city)) ?? []).filter(t => (!scope.region || t.region === scope.region) && (t.kind !== 'village' || scope.region || scope.country))
      .sort((a, b) => first(a) - first(b) || b.pull - a.pull)[0]
  }
  /** “Peel”, “Simcoe County”, “the Maritimes”, and “northern” with Ontario typed after it.
   * @param {{ city: string, region?: string, country?: string }} scope */
  function partNamed({ city, region, country }) {
    if (!city || (country && country !== 'CA')) return
    const part = parts.get(loose(city)) ?? (region || country ? parts.get(loose(`${city} ${region ? provinceName(region) : 'canada'}`)) : undefined)
    return part && (!region || part.regions.includes(region)) ? part : undefined
  }
  /** @param {PlaceScope} [scope] */
  const partIn = scope => scope?.area ? parts.get(loose(placeKey(scope.area))) : undefined

  /** The place somebody typed, as one we know: a town, an area, or the town in “downtown Toronto”, “the west end of
   * Ottawa”, “Kensington Market, Toronto” and “robotics Kingston” (a guess, so the rest is what to look for).
   * @param {PlaceScope} scope @returns {PlaceScope | undefined} */
  function place(scope) {
    const words = scope.city.split(' ')
    // “Parkdale, Toronto”, “Humber College in Toronto” and “Brampton, Peel Region”: the smaller one of the two.
    if (!named(scope) && !partNamed(scope)) for (let i = 1; i < words.length; i++) {
      const city = words.slice(0, i).join(' '), rest = words.slice(words[i] === 'in' ? i + 1 : i).join(' ')
      const inner = named({ ...scope, city }), outer = named({ ...scope, city: rest })
      if (inner && ((outer?.kind === 'town' && !/^(?:town|village)$/.test(inner.kind) && apart(inner.lat, inner.lng, outer.lat, outer.lng) < 40) ||
          partNamed({ ...scope, city: rest })?.has(inner))) return withTown(scope, city)
    }
    for (let n = words.length; n > 0; n--) for (let i = words.length - n; i >= 0; i--) {
      const city = words.slice(i, i + n).join(' '), before = words.slice(0, i), after = words.slice(i + n)
      const town = named({ ...scope, city }), part = partNamed({ ...scope, city })
      if (!town && !part) continue
      // “In Kingston Black therapist”: what comes after the town is what is needed, not where.
      const asked = isRequest(after) ? after : []
      const beside = [...before, ...(asked.length ? [] : after)].filter(w => !partOfTown.test(w))
      if (before.length && anotherPlace.test(before[i - 1])) continue
      if (after.length && !asked.length && !partOfTown.test(after[0]) && (road.test(after[0]) || (site.test(after[0]) && (town?.pull ?? 0) < BIG))) continue
      const terms = [scope.terms, ...asked, ...(scope.guess ? beside : [])].filter(Boolean).join(' ')
      const rest = { terms, ...(beside.length && !scope.guess && { beside: beside.join(' ') }) }
      // “In Durham” is the region of 700,000, not the village.
      if (part && (!town || part.name !== town.name)) {
        return { ...withTown(scope, ''), ...rest, area: part.name, country: 'CA', region: part.regions.length === 1 ? part.regions[0] : undefined, label: part.name }
      }
      if (n < words.length && (town?.kind === 'village' || (/^(?:small|hood)$/.test(town?.kind ?? '') && beside.length))) continue
      return { ...withTown(scope, city), ...rest }
    }
  }
  /** @param {PlaceScope} scope @param {string} city @returns {PlaceScope} */
  function withTown({ guess, ...scope }, city) {
    return { ...scope, city, label: placeLabel(city, scope.region, scope.country) }
  }
  /** Nothing knows that town. “Skate Ontario” is something to look for in Ontario, “March of Dimes Canada” is only
   * words, and “in Smallville, Ontario” is somewhere in Ontario. @param {PlaceScope} scope */
  const noTown = scope => !scope.region ? undefined : { ...withTown(scope, ''),
    ...(scope.guess ? { terms: [scope.terms, scope.city].filter(Boolean).join(' ') } : { beside: scope.city.split(' ').filter(w => !partOfTown.test(w)).join(' ') }) }

  // Outside Canada, only these mean ours: there is a Hamilton in New Zealand, a London in the UK and a Durham in both.
  const ours = /^(?:toronto|montreal|vancouver|calgary|ottawa|edmonton|winnipeg|mississauga|brampton|scarborough|saskatoon|regina)$/
  /** The place somebody means by a town typed with no country or province: the
   * one they live in, one of that name in their own province, or else the famous
   * one. “Sydney” from Cape Breton is not in Australia, and “Toronto” from Lagos is in Canada.
   * @param {import('./worldPlace.js').PlaceScope} scope
   * @param {{ city: string, region?: string, country?: string } | null} [home] @returns {import('./worldPlace.js').PlaceScope} */
  function meant(scope, home) {
    if (home?.country === 'GE' && scope.region === 'ga' && !scope.city) return { terms: scope.terms, city: '', country: 'GE', label: 'GE' }
    if (!home?.country || !scope.city || scope.region || (scope.country && !scope.assumed)) return scope
    const canada = home.country === 'CA'
    const local = canada && home.region ? named({ city: scope.city, region: home.region })?.region : undefined
    if (home.city !== scope.city && !local && (canada || scope.country)) return scope
    const known = canada ? undefined : place(scope)
    if (known && home.city !== scope.city && (known.area ? /Toronto|Vancouver|Montreal|Canada|Ontario/.test(known.area) : ours.test(known.city))) return scope
    const region = local || (canada ? home.region : undefined) || undefined
    return { terms: scope.terms, city: scope.city, country: home.country, region, label: placeLabel(scope.city, region, home.country) }
  }

  /** How a listing serves a place: in it, online, across the province or
   * country, or near it. Null when nothing says it does.
   * @param {PlaceScope} scope */
  function reach(scope) {
    const part = partIn(scope)
    const home = part?.town ?? named(scope)
    const country = scope.country || (home && 'CA')
    const regions = part?.regions ?? [scope.region || home?.region].filter(Boolean)
    // All of a city that is a region of its own (Kanata is in Ottawa, and Scarborough in Toronto), and a township's towns.
    const inside = part?.has ?? (home?.holds ? (/** @type {Town} */ t) => t.region === home.region && Boolean(home.holds?.has(t.name))
      : home && home.part === home.name ? (/** @type {Town} */ t) => t.part === home.part && t.region === home.region : undefined)
    /** @param {{ location?: unknown, delivery?: string | null, tags?: string[] | null }} row @returns {{ how: 'in' | 'online' | 'wide' | 'near', km?: number } | null} */
    return row => {
      const place = listingPlace(row.location ?? {})
      if (!place) return null
      const has = place.lat !== undefined && place.lng !== undefined
      const town = has ? at(Number(place.lat), Number(place.lng), place.country) : undefined
      const where = { ...place, country: place.country || town?.country, region: place.region || town?.region || '' }
      const km = home && has ? apart(home.lat, home.lng, Number(place.lat), Number(place.lng)) : undefined
      const sameRegion = !regions.length || !where.region || regions.includes(where.region)
      const theirs = town ?? (inside && where.city ? named({ city: where.city, region: where.region, country: where.country }) : undefined)
      const here = part?.whole ? Boolean(where.region) : (inside && theirs && inside(theirs)) ||
        (!part && home && (loose(where.city) === loose(home.key) || town === home || (km !== undefined && km <= CLOSE)))
      if (home ? here && sameRegion && (!where.country || where.country === 'CA') : sameArea(where, scope)) return { how: 'in', km }
      // A national organisation gives no place at all, and this directory is Canadian.
      if (country === 'CA' && !where.country && !where.region && !where.city && !has) return { how: 'wide' }
      if (!country || where.country !== country) return null
      // A state agency (tag 'statewide', scripts/import-us-resources.mjs) serves every town in its state or territory.
      if (row.tags?.includes('statewide') && country !== 'CA' && (country !== 'US' || (regions.length ? regions : [stateOfBigCity[scope.city]]).includes(where.region))) return { how: 'wide', km }
      if ((row.delivery === 'online' || row.delivery === 'both') && sameRegion) return { how: 'online', km }
      if (!where.city && !has && sameRegion) return { how: 'wide' }
      return km !== undefined && km <= 100 ? { how: 'near', km } : null
    }
  }
  /** @param {string} region */
  const largest = region => known.filter(t => t.region === region && isTown(t)).sort((a, b) => b.pull - a.pull)[0]
  /** Where near is measured from: the town, or the largest one of an area or a province. @param {PlaceScope} [scope] */
  const start = scope => partIn(scope)?.town ?? (scope?.city ? named(scope) : scope?.region && scope.country === 'CA' ? largest(scope.region) : undefined)
  /** What to call it, in words that are read as the same place again: “Kanata, ON”, “Peel Region, ON”, “Northern Ontario”. @param {PlaceScope} [scope] */
  function called(scope) {
    const part = partIn(scope), town = part ? undefined : named(scope)
    if (part) return part.regions.length === 1 && !/ontario|\bbc\b/i.test(part.name) ? `${part.name}, ${part.regions[0].toUpperCase()}` : part.name
    return town && `${town.name}, ${town.region.toUpperCase()}`
  }
  /** The box around an area's towns: [south, west, north, east]. @param {PlaceScope} [scope] */
  function box(scope) {
    const part = partIn(scope)
    if (!part) return
    const all = known.filter(part.has), lats = all.map(t => t.lat), lngs = all.map(t => t.lng), edge = 0.3
    return [Math.min(...lats) - edge, Math.min(...lngs) - edge, Math.max(...lats) + edge, Math.max(...lngs) + edge]
  }
  // Names that are clear with no “in” before them: “therapist GTA”, “Durham Region autism support”.
  const clear = /^(?:gta|gtha|muskoka|okanagan|niagara|halton|kawarthas|kootenays|maritimes|outaouais|monteregie|lanaudiere|estrie|laurentians|gaspesie)$/
  const areaNames = Array.from(parts).filter(([key, part]) => part.name !== part.town.name && (key.includes(' ') ? !/^(?:capital|(?:north|central) coast|peace river)/.test(key) : clear.test(key)))
    .map(([key, part]) => ({ key, name: part.name, province: part.regions.length === 1 ? part.regions[0].toUpperCase() : '', lat: part.town.lat, lng: part.town.lng }))
  return { at, named, meant, place, noTown, reach, start, called, box, areaNames }
}
/** @param {{ kind: string }} town a village, a suburb or a neighbourhood is only looked up by name */
function isTown({ kind }) { return kind === 'town' || kind === 'small' }
