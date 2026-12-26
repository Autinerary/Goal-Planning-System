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
    const end = target.search(/(?:[!?;。！？]|(?<!\bSt)(?<!\bMt)(?<!\b\p{L})\.(?=\s|$)|\s+(?:for|with|that|who|which|open|offering|available|please|on weekends|accepting|under|online|para|pour|i|we|from my|and (?:i|we|need|want|have|can))\b)/iu)
    const place = end < 0 ? target : target.slice(0, end)
    if (!placeKey(place)) continue
    const terms = placeKey(`${query.slice(0, cue.index)} ${target.slice(place.length)}`)
    return { place, terms }
  }
}

/** @typedef {{ city: string, country?: string, region?: string, terms: string, label: string }} PlaceScope */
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
    if (!country && !regionCode && city !== 'new york' && city !== 'new york city' && !/^(?:lagos|mumbai|sao paulo|london|sydney|tokyo|nairobi|berlin|paris)$/.test(city)) return
    if (!tail && !regionCode && country && city) {
      if ((!query.includes(',') && !/\p{Lu}/u.test(query)) || /\b(?:autism|adhd|support|help|services?|therapy|groups?|autismo|resources?)$/.test(city)) {
        if (country.code === 'CA' && !query.includes(',')) return
        terms = city
        city = ''
      } else if (city.split(' ').length > 4) return
    }
  }
  if (!city && !country && !regionCode) return
  const nation = country?.code || (regionCode ? 'CA' : undefined)
  return { terms, city, country: nation, region: regionCode,
    label: [city, regionCode?.toUpperCase(), nation].filter(Boolean).join(', ') }
}

/** @param {unknown} location @param {PlaceScope} [scope] */
export function coversPlace(location, scope) {
  if (!scope) return true
  if (!location || typeof location !== 'object' || Array.isArray(location)) return false
  const loc = /** @type {Record<string,unknown>} */ (location)
  const region = placeKey(loc.province || loc.state || loc.region)
  const province = provinces.get(region) || region
  const city = placeKey(loc.city || loc.town || loc.municipality)
  const countries = [loc.country, loc.country_code, loc.countryCode].filter(v => placeKey(v)).map(countryCode)
  const nation = countries[0]
  if (countries.some(code => code !== nation)) return false
  if (scope.country && scope.country !== nation) return false
  if (scope.region && scope.region !== province) return false
  if (scope.country && scope.country !== 'CA' && provinces.has(region)) return false
  if (!scope.city) return Boolean(scope.country || scope.region)
  // Accept an explicitly typed subdivision only when the listing supplies
  // that same evidence. Never discard an unknown trailing word as a state.
  if (scope.country && city && region && scope.city === `${city} ${region}`) return true
  if (scope.city === 'new york' || scope.city === 'new york city') {
    return ['new york', 'new york city', 'nyc'].includes(city) && (nation === 'US' || (!nation && ['new york', 'ny'].includes(region)))
  }
  return city === scope.city
}