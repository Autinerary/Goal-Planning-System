'use client'

/**
 * Google Maps Embed (legal, no billing).
 *
 * Uses the Maps Embed API (https://developers.google.com/maps/documentation/embed/get-started)
 * which is FREE with no usage limits, and ToS-compliant for public iframe
 * embeds. All it requires is an API key with "Maps Embed API" enabled.
 *
 * Set NEXT_PUBLIC_GOOGLE_MAPS_EMBED_API_KEY in `.env.local` to turn this on.
 * When the key is absent we render nothing — callers should fall back to the
 * existing OpenStreetMap (Leaflet) `LocationMap`.
 *
 * The iframe gives users an in-page Google Map plus the same "View larger
 * map" / "Directions" hooks the live maps.google.com site provides, so users
 * stay in Google's stack without us needing to write any JS Maps integration.
 *
 * `mode="streetview"` shows Google's Street View of the point instead, in the same free embed
 * (December 2026). Dark mode already shows every iframe in its true colours (globals.css), so no
 * .keep-colors here: it would turn the photograph back into a negative. Google's
 * pictures are only ever shown from Google, never copied (Google Maps Platform Terms, 3.2.3).
 * The key lives in the "Autinerary Maps" Google Cloud project (autinerary-maps), limited to
 * the Maps Embed API and the Street View Static API (a listing's Street View picture, see
 * ListingImage; capped at 320 pictures a day to stay inside Google's free allowance) and to the
 * hub's own addresses.
 */

interface GoogleMapsEmbedProps {
  lat: number
  lng: number
  name: string
  zoom?: number
  mode?: 'place' | 'streetview'
}

export function googleEmbedSrc(apiKey: string, { lat, lng, name, zoom = 15, mode = 'place' }: GoogleMapsEmbedProps): string {
  const key = encodeURIComponent(apiKey)
  // Street View shows the photograph taken closest to the point; Google picks where it looks.
  if (mode === 'streetview') return `https://www.google.com/maps/embed/v1/streetview?key=${key}&location=${lat},${lng}`
  // The `place` mode shows a pin with the place name in the iframe's info
  // window. `q` accepts "lat,lng" or "Place Name, City"; "Name@lat,lng" is
  // the Google-recommended shape for an arbitrary point with a label.
  const q = `${encodeURIComponent(name)}@${lat},${lng}`
  return `https://www.google.com/maps/embed/v1/place?key=${key}&q=${q}&zoom=${zoom}`
}

export default function GoogleMapsEmbed({ lat, lng, name, zoom = 15, mode = 'place' }: GoogleMapsEmbedProps) {
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_API_KEY

  if (!apiKey) return null

  const street = mode === 'streetview'
  return (
    <div className={`w-full overflow-hidden rounded-lg border border-gray-200 ${street ? 'h-72 sm:h-96' : 'h-64'}`}>
      <iframe
        title={street ? `Google Street View near ${name}` : `Map showing ${name}`}
        src={googleEmbedSrc(apiKey, { lat, lng, name, zoom, mode })}
        width="100%"
        height="100%"
        style={{ border: 0 }}
        loading="lazy"
        referrerPolicy="no-referrer-when-downgrade"
        allowFullScreen
      />
    </div>
  )
}

/**
 * Returns true if a Maps Embed API key is configured.
 * Components can use this to decide whether to render the Google embed or
 * the OSM fallback.
 */
export function hasGoogleMapsEmbedKey(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_API_KEY)
}
