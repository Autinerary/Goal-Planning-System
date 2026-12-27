// Scope by what was typed, not the profile, IP, domain name or the first
// geocoder hit. No search text goes to a geocoder. The municipality is free
// form: a new town does not need to be added to the Canadian gazetteer.
export const countryCodes = (
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ ' +
  'CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR ' +
  'GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP ' +
  'KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ ' +
  'NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW ' +
  'SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ ' +
  'UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'
).split(' ')

/** @param {unknown} text */
export const placeKey = text => typeof text === 'string'
  ? text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim() : ''

/** @type {Map<string, string>} */
const names = new Map()
for (const locale of ['en', 'fr', 'es', 'pt', 'de', 'ar', 'hi', 'zh', 'ja', 'ko']) {
  const labels = new Intl.DisplayNames(locale, { type: 'region', fallback: 'none' })
  for (const code of countryCodes) {
    const raw = labels.of(code)
    const label = placeKey(raw)
    if (label && !names.has(label)) names.set(label, code)
    if (locale === 'en' && raw?.includes('&')) names.set(placeKey(raw.replaceAll('&', ' and ')), code)
  }
}
for (const [code, terms] of Object.entries({
  GB: ['uk', 'u k', 'britain', 'great britain', 'england', 'scotland', 'wales', 'northern ireland'],
  US: ['u s', 'usa', 'u s a', 'united states of america'], AE: ['uae'], BR: ['brasil'],
  TR: ['turkey'], ZA: ['rsa'], KR: ['republic of korea'], IN: ['bharat'], NG: ['nigeria'],
})) for (const term of terms) names.set(term, code)

/** @param {unknown} value */
export function countryCode(value) {
  const key = placeKey(value)
  return countryCodes.includes(key.toUpperCase()) ? key.toUpperCase() : names.get(key)
}

const provinces = new Map(Object.entries({
  ontario: 'on', quebec: 'qc', 'british columbia': 'bc', alberta: 'ab', manitoba: 'mb',
  'nova scotia': 'ns', 'new brunswick': 'nb', saskatchewan: 'sk', 'prince edward island': 'pe',
  'newfoundland and labrador': 'nl', yukon: 'yt', nunavut: 'nu', 'northwest territories': 'nt',
}))
const provinceCodes = new Set(provinces.values())
/** @param {string} code */
export const provinceName = code => [...provinces].find(([, value]) => value === code)?.[0]
// Far better known than the Ontario village or Cape Breton town of that name.
// Typed with no country, they mean the big one, unless the person lives by the
// other (towns.meant). London stays open: London, ON has 420,000 people, and
// the page says which one it searched.
/** @type {Record<string, string>} */
const bigCities = { 'new york': 'US', 'new york city': 'US', lagos: 'NG', abuja: 'NG', mumbai: 'IN', delhi: 'IN', 'sao paulo': 'BR', 'rio de janeiro': 'BR',
  sydney: 'AU', melbourne: 'AU', perth: 'AU', paris: 'FR', tokyo: 'JP', nairobi: 'KE', berlin: 'DE', 'cape town': 'ZA', johannesburg: 'ZA', accra: 'GH' }
// Imports near the border name the state and no country.
export const borderStates = ['mi', 'ny', 'oh', 'pa', 'mn', 'wi', 'vt', 'nh', 'me', 'nd', 'mt', 'id']
/** @param {string} words @param {Map<string, string>} labels */
function suffix(words, labels) {
  const parts = words.split(' ')
  for (let i = Math.max(0, parts.length - 9); i < parts.length; ++i) {
    const code = labels.get(parts.slice(i).join(' '))
    if (code) return { code, rest: parts.slice(0, i).join(' ') }
  }
}

// Keep punctuation and the case of ISO codes until the place has been
// separated from the rest of the sentence. Skip non-place cues, not the
// whole question: “in person near me in Lagos, NG” still names a place.
/** @param {string} query */
function namedPlace(query) {
  const cues = /(?:^|[^\p{L}\p{N}])(?:in|near|around|close to|em|perto de|en|cerca de|dans|pr[eè]s de)\s+/giu
  for (const cue of query.matchAll(cues)) {
    const rest = query.slice(cue.index + cue[0].length)
    const target = rest.replace(/^the\s+/i, '')
    if (/^(?:me|my|our|person|school|class|college|need|crisis|english|french|spanish|portuguese|hindi|arabic|chinese|morning|afternoon|evening)\b/i.test(target)) continue
    if (/^us\b/i.test(target) && !/^US\b/.test(target) && target === rest) continue
    // The full stop in “St. John’s” or “U.S.” isn't the end. Found this way because Safari before 16.4 can't load a file with a lookbehind.
    const sentence = target.replace(/(^|[^\p{L}\p{N}])(St|Mt|\p{L})\.(?=\s|$)/giu, '$1$2,')
    const end = sentence.search(/(?:[!?;。！？]|\.(?=\s|$)|\s+(?:for|with|that|who|which|open|offering|available|please|on weekends|accepting|under|online|para|pour|i|we|from my|and (?:i|we|need|want|have|can))\b)/iu)
    const place = end < 0 ? target : target.slice(0, end)
    if (!placeKey(place)) continue
    const terms = placeKey(`${query.slice(0, cue.index)} ${target.slice(place.length)}`)
    return { place, terms }
  }
}

/** `assumed`: no country was typed, and the famous city of that name was taken.
 * @typedef {{ city: string, country?: string, region?: string, terms: string, label: string, assumed?: true }} PlaceScope */
/** @param {string} [query] @returns {PlaceScope | undefined} */
export function placeScope(query = '') {
  const cue = namedPlace(query)
  let terms = cue?.terms ?? ''
  const raw = cue?.place ?? query
  const target = placeKey(raw)
  let country = suffix(target, names)
  const code = cue && target === 'us' ? 'US' : /(?:^|,\s*|\s)([A-Z]{2})[\s,?.!]*$/.exec(raw)?.[1]
  if (!country && code && countryCodes.includes(code) && !provinceCodes.has(code.toLowerCase()) && target.endsWith(code.toLowerCase())) {
    country = { code, rest: target.slice(0, -2).trim() }
  }
  let city = country?.rest ?? target
  if (country && cue) city = city.replace(/ in$/, '')
  const region = (!country || country.code === 'CA') ? suffix(city, provinces) : undefined
  let regionCode = region?.code
  if (region) city = region.rest
  else if ((!country || country.code === 'CA') && provinceCodes.has(city.split(' ').at(-1) || '') && (cue || country || code)) {
    regionCode = city.split(' ').at(-1)
    city = city.slice(0, -2).trim()
  }
  if (!cue) {
    // Also allow e.g. “autismo São Paulo Brasil”, or “New York”. Never
    // reinterpret a whole service name like “Autism Canada” as a city.
    const tail = /^(.*\b(?:autismo|autism|adhd|support|service[s]?|group[s]?|therapy|help|doctor[s]?|counselling|accommodations?|clinics?|resources?|aide|apoyo|apoio)) (.+)$/u.exec(city)
    if (tail) { terms = tail[1]; city = tail[2] }
    if (!country && !regionCode && city !== 'london' && !Object.hasOwn(bigCities, city)) return
    if (!tail && !regionCode && country && city) {
      if ((!query.includes(',') && !/\p{Lu}/u.test(query)) || /\b(?:autism|adhd|support|help|services?|therapy|groups?|autismo|resources?)$/.test(city)) {
        if (country.code === 'CA' && !query.includes(',')) return
        terms = city
        city = ''
      } else if (city.split(' ').length > 4) return
    }
  }
  if (!city && !country && !regionCode) return
  const assumed = !country && !regionCode && Object.hasOwn(bigCities, city)
  const nation = country?.code || (regionCode ? 'CA' : assumed ? bigCities[city] : undefined)
  return { terms, city, country: nation, region: regionCode, label: placeLabel(city, regionCode, nation), ...(assumed && { assumed }) }
}
/** @param {string} city @param {string} [region] @param {string} [country] */
export const placeLabel = (city, region, country) => [city, region?.toUpperCase(), country].filter(Boolean).join(', ')

/** @typedef {{ city: string, region: string, country?: string, lat?: number, lng?: number }} ListingPlace */

/** Where a listing says it is. A Canadian province means Canada, whether or not
 * the country is written down: 35,286 of 36,238 listings have no country.
 * Null when the parts contradict each other. Never guessed from a name.
 * @param {unknown} location @returns {ListingPlace | null} */
export function listingPlace(location) {
  if (!location || typeof location !== 'object' || Array.isArray(location)) return null
  const loc = /** @type {Record<string,unknown>} */ (location)
  const region = placeKey(loc.province || loc.state || loc.region)
  const province = provinces.get(region) || region
  const countries = [loc.country, loc.country_code, loc.countryCode].filter(v => placeKey(v)).map(countryCode)
  if (countries.some(code => !code || code !== countries[0])) return null
  if (countries[0] && countries[0] !== 'CA' && provinces.has(region)) return null
  const country = countries[0] || (provinceCodes.has(province) ? 'CA' : borderStates.includes(province) ? 'US' : undefined)
  const { lat, lng } = loc
  const point = typeof lat === 'number' && Math.abs(lat) <= 90 && typeof lng === 'number' && Math.abs(lng) <= 180 && (lat || lng)
  return { city: placeKey(loc.city || loc.town || loc.municipality), region: province, country, ...(point && { lat, lng }) }
}

/** Whether a listing's own address is in the place typed.
 * @param {ListingPlace | null} at @param {PlaceScope} scope */
export function sameArea(at, scope) {
  if (!at || (scope.country && scope.country !== at.country) || (scope.region && scope.region !== at.region)) return false
  if (!scope.city) return Boolean(scope.country || scope.region)
  // Accept an explicitly typed subdivision only when the listing supplies
  // that same evidence. Never discard an unknown trailing word as a state.
  if (scope.country && at.city && at.region && scope.city === `${at.city} ${at.region}`) return true
  if (scope.city === 'new york' || scope.city === 'new york city') {
    return ['new york', 'new york city', 'nyc'].includes(at.city) && (at.country === 'US' || (!at.country && ['new york', 'ny'].includes(at.region)))
  }
  return at.city === scope.city
}

/** @param {unknown} location @param {PlaceScope} [scope] */
export const coversPlace = (location, scope) => !scope || sameArea(listingPlace(location), scope)

/** A listing whose own address names a different country or province. Most
 * listings have only a map point, so silence is not a contradiction.
 * @param {unknown} location @param {PlaceScope} [scope] */
export function elsewhere(location, scope) {
  if (!scope) return false
  const at = listingPlace(location)
  if (scope.country && scope.country !== 'CA' && at?.country !== scope.country) return true
  if (!at) return Boolean(location)
  return Boolean((scope.country && at.country && scope.country !== at.country) ||
    (scope.region && provinceCodes.has(at.region) && scope.region !== at.region))
}
