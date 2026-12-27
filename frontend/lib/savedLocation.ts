/** The town saved on the person's profile (app/api/me/location), which their plan's services are chosen by. */
export interface SavedPlace { city: string; province: string; country: string }

// A name shared by a city and its state or country is said once: "Lagos, Nigeria", "Singapore".
export const placeText = (p: SavedPlace) => [...new Set([p.city, p.province, p.country].filter(Boolean))].join(', ')

let read: { who: string; place: Promise<SavedPlace | null | undefined> } | null = null

/** Null when none is saved; undefined when it couldn't be read, so nobody is asked for one they gave. Read once a
 * visit, however many lists on a page ask, and again for each account (`who`): on a shared computer the next person
 * isn't given the last one's town. */
export function savedLocation(who: string): Promise<SavedPlace | null | undefined> {
  if (read && read.who === who) return read.place
  const place = fetch('/api/me/location', { credentials: 'include', cache: 'no-store' })
    .then(async res => (res.ok ? (await res.json()).location ?? null : undefined))
    .catch(() => undefined)
    .then(found => { if (found === undefined && read?.place === place) read = null; return found })
  read = { who, place }
  return place
}

/** Saves it and gives it back as the map understood it, or why it couldn't be. */
export async function saveLocation(typed: Partial<SavedPlace>, ms = 15_000): Promise<{ place: SavedPlace | null; error: string }> {
  try {
    const res = await fetch('/api/me/location', {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(typed),
      ...(typeof AbortSignal.timeout === 'function' && { signal: AbortSignal.timeout(ms) }),
    })
    const body = await res.json().catch(() => ({}))
    if (res.ok && body.location) {
      read = null
      return { place: body.location, error: '' }
    }
    return { place: null, error: res.status === 422 ? 'We couldn’t find that place. Check the spelling, or try a nearby city.' : body.error || 'Could not save. Please try again.' }
  } catch {
    return { place: null, error: 'Could not reach the server. Please try again.' }
  }
}
