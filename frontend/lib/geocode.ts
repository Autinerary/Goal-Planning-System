/**
 * Server-side geocoding via OpenStreetMap Nominatim (free, no API key).
 *
 * Same lookup as servicehub-mvp/lib/geocode.ts. The two apps are separate
 * Next.js projects with no shared package, so it is repeated here rather than
 * imported; keep them in step.
 *
 * Nominatim usage policy: max 1 req/sec, a descriptive User-Agent is required.
 * This runs once per onboarding, well within limits.
 *
 * The province and country come back too. A plan can't tell whose services
 * serve "Toronto" without them, and most people type only a city.
 */

export interface GeocodeInput {
  city?: string
  province?: string
  country?: string
}

export interface FoundPlace {
  lat: number
  lng: number
  city: string
  province: string
  country: string
}

const key = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** The town as its map names it when that is what was typed (“toronto on”, “London, Ontario”); otherwise as typed. */
function townName(typed: string, address: Record<string, string | undefined>): string {
  const names = [address.city, address.town, address.village, address.municipality, address.borough, address.suburb, address.hamlet]
  const known = names.find((name): name is string => !!name && (key(typed) === key(name) || key(typed).startsWith(`${key(name)} `)))
  return known ?? typed.split(',')[0].trim()
}

export async function geocodeLocation(loc: GeocodeInput): Promise<FoundPlace | null> {
  const parts = [loc.city, loc.province, loc.country].map((p) => (p || '').trim()).filter(Boolean)
  if (parts.length === 0) return null
  const q = parts.join(', ')

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&addressdetails=1&q=${encodeURIComponent(q)}`
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Autinerary-GoalPlanning/1.0 (onboarding geocoder)',
        'Accept-Language': 'en',
      },
      signal: AbortSignal.timeout(5000),
    })
    if (!res.ok) return null
    const data = await res.json()
    const first = Array.isArray(data) ? data[0] : null
    if (!first?.lat || !first?.lon) return null
    const lat = Number(first.lat)
    const lng = Number(first.lon)
    if (Number.isNaN(lat) || Number.isNaN(lng)) return null
    const address: Record<string, string | undefined> = first.address || {}
    return {
      lat, lng,
      city: townName((loc.city || '').trim(), address),
      // “Lagos State” is Lagos in every listing. South Africa's Free State keeps its name.
      province: (address.state || (loc.province || '').trim()).replace(/(?<!^Free) (?:State|Province)$/, ''),
      country: address.country || (loc.country || '').trim(),
    }
  } catch {
    return null
  }
}
