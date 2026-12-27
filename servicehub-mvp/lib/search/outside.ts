import { countryCodes, placeKey } from './worldPlace.js'

// The search topic is a fresh opt-in, not inferred from a directory search.
export const TOPICS = {
  'ADHD support': ['ADHD support group', 'ADHD community services'],
  'Autism support': ['autism support group', 'autism community services'],
  'Academic support': ['university disability support office', 'student accessibility services'],
  'Low-cost counselling': ['low cost counselling', 'sliding scale therapy'],
  library: ['public library', 'community library'],
  museum: ['local museum', 'public museum'],
  park: ['public park', 'city park'],
} as const

export type Topic = keyof typeof TOPICS
export type OutsideRequest = { topic: Topic; city: string; country: string; consent: true }
export type OutsideHit = { name: string; where: string; mapsUrl: string }
export const MAX_HITS = 5

// Countries Google Maps' own terms leave out (cloud.google.com/maps-platform/terms/maps-prohibited-territories, read 27 December 2026).
export const NOT_OFFERED: readonly string[] = ['CN', 'CU', 'IR', 'KP', 'SY', 'VN']
export const offeredCountries: string[] = countryCodes.filter((code: string) => !NOT_OFFERED.includes(code))
const countries = new Set(offeredCountries)
export const placeType = (topic: Topic) => ['library', 'museum', 'park'].includes(topic) ? topic : undefined

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function isCountry(value: unknown): value is string {
  return typeof value === 'string' && countries.has(value)
}

export function isCity(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 2 && value.length <= 64 &&
    /^\p{L}[\p{L}\p{M}]*\.?(?:[ '’\-]\p{L}[\p{L}\p{M}]*\.?){0,6}$/u.test(value)
}

export function isTopic(value: unknown): value is Topic {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(TOPICS, value)
}

export function isRequest(value: unknown): value is OutsideRequest {
  return record(value) && Object.keys(value).length === 4 &&
    ['consent', 'topic', 'city', 'country'].every(key => Object.prototype.hasOwnProperty.call(value, key)) &&
    value.consent === true &&
    isTopic(value.topic) && isCity(value.city) && isCountry(value.country)
}

// Not even a substring of model-generated text can reach Places or the UI.
export function chooseWording(topic: Topic, answer: unknown): string | null {
  if (!record(answer) || Object.keys(answer).length !== 1) return null
  if (answer.choice === 1) return TOPICS[topic][0]
  if (answer.choice === 2) return TOPICS[topic][1]
  return null
}

export function searchText(wording: string, city: string, country: string) {
  return `${wording} in ${city}, ${country}`
}

function mapsLink(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2048 || /[\p{Cc}\p{Cf}\s\\#]/u.test(value) ||
      !/^https:\/\/(?:maps\.google\.com|(?:www\.)?google\.com)\//.test(value)) return false
  const url = new URL(value)
  const path = url.pathname
  const place = /^\/maps\/place\/[^/]/.test(path)
  const root = (url.hostname === 'maps.google.com' && path === '/') || /^\/maps(?:\/(?:place|search))?\/?$/.test(path)
  // Only direct Maps place links, never /url links, shorteners, redirects or generated URLs.
  for (const [key, param] of url.searchParams) {
    if (!['cid', 'g_mp', 'hl', 'data', 'ftid', 'q', 'api', 'query', 'query_place_id'].includes(key) ||
        /:\/\/|^\/\/|javascript:/i.test(param)) return false
  }
  return place || (root && (
    /^\d{1,20}$/.test(url.searchParams.get('cid') ?? '') ||
    /^place_id:[\w-]+$/.test(url.searchParams.get('q') ?? '') ||
    /^[\w-]+$/.test(url.searchParams.get('query_place_id') ?? '')
  ))
}

const plain = (value: unknown, most: number): value is string =>
  typeof value === 'string' && value.length <= most && !/[\p{Cc}\p{Cf}<>]/u.test(value)

export function isHit(value: unknown): value is OutsideHit {
  return record(value) && Object.keys(value).length === 3 && plain(value.name, 160) && value.name.trim().length > 0 &&
    plain(value.where, 160) && mapsLink(value.mapsUrl)
}

// The town and region of an address in this country, as Google writes them, or null when it is in another country.
// The town isn't compared with the one asked for, because each country writes addresses its own way: Tokyo's libraries are
// in "Chiyoda City", most of Sydney's places in a suburb, and São Paulo's have no town part. People see it beside the name.
const TOWNS = ['locality', 'postal_town', 'sublocality_level_1', 'administrative_area_level_3', 'administrative_area_level_2']
function whereIn(components: unknown, country: string): string | null {
  if (!Array.isArray(components)) return null
  // Some parts come without a type.
  const parts = (type: string) => components.filter(part => record(part) && Array.isArray(part.types) && part.types.includes(type))
  const countries = parts('country')
  if (!countries.length || countries.some(part => part.shortText !== country)) return null
  const name = (type: string) => parts(type).map(part => part.longText).find(text => plain(text, 78) && placeKey(text)) as string | undefined
  const town = TOWNS.map(name).find(Boolean)
  const region = name('administrative_area_level_1')
  return [town, placeKey(region) === placeKey(town) ? '' : region].filter(Boolean).join(', ')
}

// A field-masked, successful Places response with no matches can be {}.
export function hitsIn(body: unknown, request: OutsideRequest): OutsideHit[] | null {
  if (!record(body) || 'error' in body) return null
  if (Object.keys(body).length === 0) return []
  if (!Array.isArray(body.places)) return null
  const hits: OutsideHit[] = []
  for (const place of body.places) {
    if (!record(place) || !record(place.displayName)) continue
    const where = whereIn(place.addressComponents, request.country)
    // Closed, for good or for now, or not open yet.
    if (where === null || (place.businessStatus !== undefined && place.businessStatus !== 'OPERATIONAL')) continue
    const type = placeType(request.topic)
    if (!Array.isArray(place.types) || (type ? !place.types.includes(type) :
      place.types.some(t => ['restaurant', 'bar', 'cafe', 'lodging', 'hotel', 'zoo'].includes(t)))) continue
    // Do not strip required third-party credit or expose additional provider URLs.
    if ('attributions' in place && (!Array.isArray(place.attributions) || place.attributions.length)) continue
    const hit = { name: place.displayName.text, where, mapsUrl: place.googleMapsUri }
    if (!isHit(hit) || hits.some(other => other.mapsUrl === hit.mapsUrl)) continue
    hits.push(hit)
    if (hits.length === MAX_HITS) break
  }
  return hits
}