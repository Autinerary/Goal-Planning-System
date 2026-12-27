import type { TownOf } from './moreTools'
import { towns } from './search/townsHere'

/** A Canadian town's centre and province (server only: the list is too long to send to a browser). Most checked
 * services name a town and have no map point. A town without a country isn't guessed: there are several Londons. */
export const townOf: TownOf = place => {
  const town = place.country === 'CA' ? towns.named({ ...place, region: place.region.toLowerCase() }) : undefined
  return town && { lat: town.lat, lng: town.lng, region: town.region.toUpperCase() }
}
