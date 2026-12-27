import { placeKey, listingPlace, placeLabel, sameArea } from './worldPlace.js'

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

/** @typedef {{ name: string, key: string, region: string, country: string, lat: number, lng: number, pull: number, area: boolean }} Town */
/** @param {[string, string, number, number, number, string][]} rows [name, province, lat, lng, population, 'town' | 'area'] */
export function townIndex(rows) {
  /** @type {Town[]} */
  const known = rows.map(([name, region, lat, lng, people, kind]) =>
    ({ name, key: placeKey(name), region: region.toLowerCase(), country: 'CA', lat, lng, pull: Math.max(people, 1500), area: kind === 'area' }))
  /** @param {string} name @param {number} lat @param {number} lng @param {number} pull @returns {Town} */
  const foreign = (name, lat, lng, pull) => ({ name, key: placeKey(name), region: '', country: 'US', lat, lng, pull, area: false })
  const towns = [...known.filter(t => !t.area), ...abroad.map(row => foreign(...row))]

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

  /** A Canadian town as typed. Several share a name (Kingston, Richmond): the
   * province given, then Ontario, then the largest.
   * @param {{ city: string, region?: string, country?: string }} [scope] */
  function named(scope) {
    if (!scope?.city || (scope.country && scope.country !== 'CA')) return
    const found = known.filter(t => t.key === scope.city && (!scope.region || t.region === scope.region))
    return found.find(t => t.region === 'on') || found.sort((a, b) => b.pull - a.pull)[0]
  }

  /** A town that was only a guess (“robotics kingston ontario”): the longest one
   * we know at the end of the words. Undefined when there is none.
   * @param {import('./worldPlace.js').PlaceScope} scope @returns {import('./worldPlace.js').PlaceScope | undefined} */
  function settle(scope) {
    const words = scope.city.split(' ')
    for (let i = 0; i < words.length; i++) {
      const city = words.slice(i).join(' ')
      if (named({ ...scope, city })) return { ...withTown(scope, city), terms: [scope.terms, ...words.slice(0, i)].filter(Boolean).join(' ') }
    }
  }
  /** @param {import('./worldPlace.js').PlaceScope} scope @param {string} city */
  function withTown({ guess, ...scope }, city) {
    return { ...scope, city, label: placeLabel(city, scope.region, scope.country) }
  }
  /** Nothing knows that town, so it was never one: “Skate Ontario” is something to look for in Ontario, and “March of
   * Dimes Canada” is only words. @param {import('./worldPlace.js').PlaceScope} scope */
  const noTown = scope => scope.region ? { ...withTown(scope, ''), terms: [scope.terms, scope.city].filter(Boolean).join(' ') } : undefined

  /** The place somebody means by a town typed with no country or province: the
   * one they live in, one of that name in their own province, or else the famous
   * one. “Sydney” from Cape Breton is not in Australia.
   * @param {import('./worldPlace.js').PlaceScope} scope
   * @param {{ city: string, region?: string, country?: string } | null} [home] @returns {import('./worldPlace.js').PlaceScope} */
  function meant(scope, home) {
    if (!home?.country || !scope.city || scope.region || (scope.country && !scope.assumed)) return scope
    const canada = home.country === 'CA'
    const local = canada && home.region ? named({ city: scope.city, region: home.region })?.region : undefined
    if (home.city !== scope.city && !local && (canada || scope.country)) return scope
    const region = local || (canada ? home.region : undefined) || undefined
    return { terms: scope.terms, city: scope.city, country: home.country, region, label: placeLabel(scope.city, region, home.country) }
  }

  /** How a listing serves a place: in it, online, across the province or
   * country, or near it. Null when nothing says it does.
   * @param {import('./worldPlace.js').PlaceScope} scope */
  function reach(scope) {
    const home = named(scope)
    const country = scope.country || (home && 'CA')
    const region = scope.region || home?.region
    /** @param {{ location?: unknown, delivery?: string | null }} row @returns {{ how: 'in' | 'online' | 'wide' | 'near', km?: number } | null} */
    return row => {
      const place = listingPlace(row.location ?? {})
      if (!place) return null
      const has = place.lat !== undefined && place.lng !== undefined
      const town = has ? at(Number(place.lat), Number(place.lng), place.country) : undefined
      const where = { ...place, country: place.country || town?.country, region: place.region || town?.region || '' }
      const km = home && has ? apart(home.lat, home.lng, Number(place.lat), Number(place.lng)) : undefined
      const sameRegion = !region || !where.region || where.region === region
      if (home ? sameRegion && (!where.country || where.country === 'CA') && (where.city === home.key || town === home || (km !== undefined && km <= CLOSE))
        : sameArea(where, scope)) return { how: 'in', km }
      // A national organisation gives no place at all, and this directory is Canadian.
      if (country === 'CA' && !where.country && !where.region && !where.city && !has) return { how: 'wide' }
      if (!country || where.country !== country) return null
      if ((row.delivery === 'online' || row.delivery === 'both') && sameRegion) return { how: 'online', km }
      if (!where.city && !has && sameRegion) return { how: 'wide' }
      return km !== undefined && km <= 100 ? { how: 'near', km } : null
    }
  }
  /** @param {string} region */
  const largest = region => known.filter(t => t.region === region && !t.area).sort((a, b) => b.pull - a.pull)[0]
  return { at, named, meant, settle, noTown, reach, largest }
}
