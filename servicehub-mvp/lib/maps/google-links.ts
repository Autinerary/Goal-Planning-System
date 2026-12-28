/**
 * Links that open a listing's place on Google Maps. They are Maps URLs: no key, no charge
 * (https://developers.google.com/maps/documentation/urls/get-started). Google's pictures stay on
 * Google, because its terms forbid copying them into our listings (Google Maps Platform Terms,
 * 3.2.3). A listing's own picture comes from open sources, and these links show the rest.
 *
 * Also the address of a place's Street View picture (streetViewImageSrc), which the browser loads
 * from Google each time it is shown: never downloaded or stored by us.
 */

/** Shelters, supported housing, child care and places people stay for treatment (tag 'residential_care'). Their
 * pictures stay drawings, and their pages don't point a camera at the front door. */
const PRIVATE_PLACES = new Set(['shelter', 'supported housing', 'child care'])
export const isPrivatePlace = (category?: string | null, tags?: string[] | null) =>
  PRIVATE_PLACES.has((category || '').trim().toLowerCase()) || Boolean(tags?.includes('residential_care'))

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

export interface PlaceLocation extends PlaceAddress {
  lat?: number | string | null
  lng?: number | string | null
}

/** The address, then the city, province and postal code it doesn't already name (many addresses end with them). */
function addressParts(place?: PlaceAddress | null): string[] {
  const address = (place?.address || '').trim()
  const plain = (text: string) => text.toLowerCase().replace(/\s+/g, ' ')
  const said = (part: string) =>
    new RegExp(`(^|[^\\p{L}\\p{N}])${plain(part).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'u').test(plain(address))
  const rest = [(place?.city || '').trim(), (place?.province || '').trim(), (place?.postal_code || '').trim()].filter((part) => part && !said(part))
  return [address, ...rest].filter(Boolean)
}

/**
 * The place's own page on Google Maps (its photos, hours and reviews), found by name and address.
 * With neither a street address nor a city, a name alone could find a namesake somewhere else, so there is no link.
 */
export function googleMapsHref(name?: string | null, place?: PlaceAddress | null): string | null {
  const title = (name || '').trim()
  if (!title || !((place?.address || '').trim() || (place?.city || '').trim())) return null
  // Google shows the query in its search box, so each part is said once.
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([title, ...addressParts(place)].join(', '))}`
}

/**
 * Where a Street View picture looks: the place's point, or else a street address with a number in it. A city
 * alone would show some street in the middle of town, so it gets no picture.
 */
export function streetViewLocation(place?: PlaceLocation | null): string | null {
  const at = point(place?.lat, place?.lng)
  if (at) return `${at[0]},${at[1]}`
  return /\d/.test(place?.address || '') ? addressParts(place).join(', ') : null
}

/**
 * The size to ask Google for: the box's own shape, at most 640 px a side (the API's limit). The picture then
 * fills its box without being cropped, so Google's logo and copyright, in its bottom corners, stay whole
 * (Google Maps Platform Terms, 3.2.2(b): attribution is never cut off or covered).
 */
export function streetViewSize(box: { width: number; height: number }): string | null {
  if (!(box.width > 0 && box.height > 0)) return null
  const ratio = box.width / box.height
  const side = (n: number) => Math.min(640, Math.max(64, Math.round(n)))
  return ratio >= 1 ? `640x${side(640 / ratio)}` : `${side(640 * ratio)}x640`
}

/**
 * A place's Street View picture, straight from Google (Street View Static API). Google turns the camera toward
 * the place from its nearest outdoor photo; with none near, it answers 404 (return_error_code) and the listing
 * keeps its drawing, as it does once the day's allowance (a daily cap on the autinerary-maps project) is used up.
 * Null with no key or nowhere to look.
 */
export function streetViewImageSrc(apiKey: string | null | undefined, place: PlaceLocation | null | undefined, box: { width: number; height: number }): string | null {
  const key = (apiKey || '').trim()
  const location = streetViewLocation(place)
  const size = streetViewSize(box)
  if (!key || !location || !size) return null
  // Within 200 m: Google still takes its nearest photo and turns it toward the place, and parks, schools and campuses set
  // back from the road get one (99% of a sample of picture-less places, against 94% at the default 50 m; 17 Dec 2026).
  const query = new URLSearchParams({ size, location, radius: '200', fov: '80', pitch: '5', source: 'outdoor', return_error_code: 'true', key })
  return `https://maps.googleapis.com/maps/api/streetview?${query}`
}

/** True when the 3D view is Google's own (otherwise it is a non-Google map, and Street View pictures leave the screen while it shows). */
export const googleThreeD = () => Boolean(process.env.NEXT_PUBLIC_GOOGLE_MAPS_JS_API_KEY) && process.env.NEXT_PUBLIC_MAP_3D === 'google'
