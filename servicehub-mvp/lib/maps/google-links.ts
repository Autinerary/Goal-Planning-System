/**
 * Links that open a listing's place on Google Maps. They are Maps URLs: no key, no charge
 * (https://developers.google.com/maps/documentation/urls/get-started). Google's pictures stay on
 * Google, because its terms forbid copying them into our listings (Google Maps Platform Terms,
 * 3.2.3). A listing's own picture comes from open sources, and these links show the rest.
 */

/** Shelters, supported housing and child care. Their pictures stay drawings, and their pages don't point a camera at the front door. */
const PRIVATE_PLACES = new Set(['shelter', 'supported housing', 'child care'])
export const isPrivatePlace = (category?: string | null) => PRIVATE_PLACES.has((category || '').trim().toLowerCase())

function point(lat: unknown, lng: unknown): [number, number] | null {
  if (lat === null || lat === undefined || lat === '' || lng === null || lng === undefined || lng === '') return null
  const a = Number(lat)
  const b = Number(lng)
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180 && (a !== 0 || b !== 0) ? [a, b] : null
}

/** Street View at the place. Given no heading, Google turns the camera toward the point from wherever its nearest photo was taken. */
export function streetViewHref(lat: unknown, lng: unknown): string | null {
  const at = point(lat, lng)
  return at ? `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${at[0]},${at[1]}` : null
}

export interface PlaceAddress {
  address?: string
  city?: string
  province?: string
  postal_code?: string
}

/**
 * The place's own page on Google Maps (its photos, hours and reviews), found by name and address.
 * With neither a street address nor a city, a name alone could find a namesake somewhere else, so there is no link.
 */
export function googleMapsHref(name?: string | null, place?: PlaceAddress | null): string | null {
  const title = (name || '').trim()
  const address = (place?.address || '').trim()
  const city = (place?.city || '').trim()
  if (!title || !(address || city)) return null
  // Many addresses already end with the city and province; say each once (Google shows the query in its search box).
  const plain = (text: string) => text.toLowerCase().replace(/\s+/g, ' ')
  const said = (part: string) =>
    new RegExp(`(^|[^\\p{L}\\p{N}])${plain(part).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'u').test(plain(address))
  const rest = [city, (place?.province || '').trim(), (place?.postal_code || '').trim()].filter((part) => part && !said(part))
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([title, address, ...rest].filter(Boolean).join(', '))}`
}
