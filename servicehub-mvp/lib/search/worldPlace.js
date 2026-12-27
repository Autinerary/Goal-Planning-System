import { US_STATES } from '../usStates.js'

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
  US: ['u s', 'usa', 'u s a', 'united states of america', 'new england'], AE: ['uae'], BR: ['brasil'],
  TR: ['turkey'], ZA: ['rsa'], KR: ['republic of korea'], IN: ['bharat'], NG: ['nigeria'],
})) for (const term of terms) names.set(term, code)
// German for Iceland, and Spanish for Grenada: “Vancouver Island” and Granada in Spain are asked for far more often.
for (const term of ['island', 'granada']) names.delete(term)

/** @param {unknown} value */
export function countryCode(value) {
  const key = placeKey(value)
  return countryCodes.includes(key.toUpperCase()) ? key.toUpperCase() : names.get(key)
}

const provinces = new Map(Object.entries({
  ontario: 'on', quebec: 'qc', 'british columbia': 'bc', alberta: 'ab', manitoba: 'mb',
  'nova scotia': 'ns', 'new brunswick': 'nb', saskatchewan: 'sk', 'prince edward island': 'pe',
  'newfoundland and labrador': 'nl', yukon: 'yt', nunavut: 'nu', 'northwest territories': 'nt',
  // As people write them.
  'b c': 'bc', pei: 'pe', 'p e i': 'pe', newfoundland: 'nl',
}))
const provinceCodes = new Set(provinces.values())
// Only after “in” or “near”: a labrador is also a dog.
const shortProvinces = new Map(Object.entries({ ont: 'on', que: 'qc', alta: 'ab', sask: 'sk', nfld: 'nl', labrador: 'nl', nwt: 'nt', 'n w t': 'nt', 'n s': 'ns', 'n b': 'nb' }))
const states = new Map(Object.entries(US_STATES))
const stateCodes = new Set(states.values())
/** @param {string} code */
export const provinceName = code => [...provinces, ...states].find(([, value]) => value === code)?.[0]
// Known by name alone. Typed with no country, they mean this one, unless the
// person lives by another (towns.meant): Delhi, ON is a village and Liverpool,
// NS a small town. London stays open: London, ON has 420,000 people, and the
// page says which one it searched.
/** @type {Record<string, string>} */
const bigCities = Object.fromEntries((
  'US:new york|new york city|los angeles|chicago|houston|philadelphia|san francisco|san diego|san jose|san antonio|sacramento|oakland|fresno|long beach|berkeley|pasadena|seattle|boston|miami|orlando|tampa|' +
  'atlanta|dallas|austin|denver|detroit|washington|las vegas|portland|phoenix|tucson|minneapolis|st louis|milwaukee|baltimore|cleveland|cincinnati|pittsburgh|buffalo|nashville|memphis|louisville|' +
  'charlotte|raleigh|new orleans|salt lake city|kansas city|omaha|honolulu|anchorage|fairbanks|princeton|bridgeport|brooklyn|manhattan|bronx;' +
  'GB:manchester|birmingham|leeds|glasgow|edinburgh|aberdeen|dundee|inverness|liverpool|sheffield|bristol|nottingham|leicester|oxford|cardiff|swansea|belfast|devon;IE:dublin|cork|galway|limerick;' +
  'AU:sydney|melbourne|perth|brisbane|adelaide|canberra|gold coast|hobart|darwin;NZ:auckland|christchurch|dunedin;' +
  'NG:lagos|abuja|ibadan|kano|kaduna|port harcourt|benin city|abeokuta|enugu|ilorin|onitsha|owerri|calabar;GH:accra|kumasi|tema;KE:nairobi|mombasa|kisumu|nakuru|eldoret;' +
  'ZA:cape town|johannesburg|durban|pretoria|soweto|bloemfontein;UG:kampala;RW:kigali;TZ:dar es salaam;ET:addis ababa;ZW:harare;ZM:lusaka;SN:dakar;CI:abidjan;CM:douala|yaounde;AO:luanda;MZ:maputo;' +
  'EG:cairo;MA:casablanca|rabat|marrakech;DZ:algiers;TN:tunis;SD:khartoum;SO:mogadishu|hargeisa;LR:monrovia;SL:freetown;' +
  'IN:mumbai|bombay|delhi|new delhi|bangalore|bengaluru|chennai|hyderabad|kolkata|pune|ahmedabad|jaipur|lucknow|kochi|chandigarh|noida|gurgaon|gurugram|indore|nagpur|kanpur|coimbatore;' +
  'PK:karachi|lahore|islamabad|rawalpindi|faisalabad|peshawar;BD:dhaka|chittagong|sylhet;LK:colombo;NP:kathmandu;CN:beijing|shanghai|shenzhen|guangzhou|chengdu|wuhan|nanjing|tianjin|chongqing;TW:taipei|kaohsiung;' +
  'KR:seoul|busan;JP:tokyo|osaka|kyoto|yokohama|nagoya|sapporo|fukuoka|hiroshima;TH:bangkok;VN:hanoi|ho chi minh city|saigon;ID:jakarta|bandung|surabaya|bali;MY:kuala lumpur|penang;PH:manila|quezon city|cebu|davao;' +
  'AE:dubai|abu dhabi|sharjah;SA:riyadh|jeddah;QA:doha;KW:kuwait city;IL:tel aviv|haifa;LB:beirut;JO:amman;IQ:baghdad;IR:tehran;AF:kabul;TR:istanbul|ankara|izmir;' +
  'FR:paris|marseille|lyon|toulouse|bordeaux|lille|nantes|strasbourg|montpellier;DE:berlin|munich|hamburg|cologne|frankfurt|stuttgart|dusseldorf|leipzig|bremen|hannover|nuremberg|dortmund;' +
  'ES:madrid|barcelona|valencia|seville|sevilla|malaga|bilbao|granada;PT:lisbon|lisboa|porto;IT:rome|roma|milan|milano|naples|turin|florence|bologna|venice;NL:amsterdam|rotterdam|utrecht|hague;BE:brussels|antwerp|ghent;' +
  'CH:zurich|geneva|basel|lausanne;AT:vienna|graz|salzburg;SE:stockholm|gothenburg|malmo;NO:oslo|bergen;DK:copenhagen|aarhus;FI:helsinki;IS:reykjavik;PL:warsaw|krakow;CZ:prague|brno;HU:budapest;RO:bucharest;BG:sofia;' +
  'GR:athens|thessaloniki;RS:belgrade;HR:zagreb;SI:ljubljana;SK:bratislava;LT:vilnius;LV:riga;EE:tallinn;UA:kyiv|kiev|lviv|odesa;RU:moscow;BY:minsk;' +
  'MX:mexico city|guadalajara|monterrey|tijuana;CO:bogota|medellin|cali|cartagena;PE:lima;EC:quito|guayaquil;CL:santiago;AR:buenos aires|cordoba|rosario;UY:montevideo;PY:asuncion;BO:la paz;VE:caracas;CU:havana;' +
  'DO:santo domingo;PA:panama city;NI:managua;HN:tegucigalpa;SV:san salvador;GT:guatemala city;BR:sao paulo|rio de janeiro|brasilia|fortaleza|recife|belo horizonte|curitiba|porto alegre|manaus;' +
  'HT:port au prince;TT:port of spain;BB:bridgetown;BS:nassau'
).split(';').flatMap(row => row.slice(3).split('|').map(city => [city, row.slice(0, 2)])))
/** @param {string} city */
export const famous = city => Object.hasOwn(bigCities, city)
// These alone are as likely a person's or a service's name.
const alsoNames = /^(?:austin|berkeley|charlotte|florence|milan|orlando|phoenix|santiago|sofia|valencia|cali|lima|devon|darwin|princeton|buffalo|cordoba|rosario|paris|sydney)$/
// Towns of ours with a province, a state or a famous city in their name.
const canadian = /^(?:fort saskatchewan|north sydney|florenceville bristol|plympton wyoming|perth (?:east|south))$/
/** @type {Record<string, string>} */
const nicknames = { kw: 'kitchener waterloo', 'k w': 'kitchener waterloo', 'l a': 'los angeles', nyc: 'new york', dc: 'washington', 'd c': 'washington', 'washington dc': 'washington', 'washington d c': 'washington' }
// Which part of a town: “downtown Toronto”, “the west end of Ottawa”, “Chicago area”.
export const partOfTown = /^(?:the|a|of|in|near|around|and|or|downtown|uptown|midtown|central|inner|outer|greater|rural|north|south|east|west|northern|southern|eastern|western|end|side|part|cent(?:re|er)|core|city|town|area|areas|region|suburbs?|outskirts)$/
// What comes before a town's name and makes it another place's: “Queen and Dundas”, “New Hamburg”, “San Jose”.
export const anotherPlace = /^(?:and|upon|on|at|de|la|le|les|los|las|san|santa|santo|sao|el|al|new|port|fort|mount|mt|lake|saint|st|ste|sainte|little|old|upper|lower|royal|king|queen|prince|lady|street|road|avenue)$/
/** The famous city in “downtown Chicago”, “Victoria Island, Lagos” or “Manchester city centre”. @param {string} place */
function famousIn(place) {
  const words = place.split(' ')
  for (let i = 1; i < words.length; i++) {
    const end = words.slice(i).join(' '), start = words.slice(0, -i).join(' ')
    if (famous(end) && !anotherPlace.test(words[i - 1])) return end
    if (famous(start) && words.slice(-i).every(word => partOfTown.test(word))) return start
  }
}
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

// Words for what is looked for, or whom it is for. With no “in”, a town can only
// follow the last of them. None is part of a Canadian town's name.
const service = new RegExp(`^(?:${[
  'autis\\w+|adhd|audhd|tdah|aba|dyslexi\\w+|disab\\w+|neuro\\w+|deaf|blind|mental|black|indigenous|lgbt\\w*|newcomers?|immigrants?|refugees?|students?|seniors?|youth|teens?|kids|child\\w*|famil(?:y|ies)|parents?',
  'support|services?|groups?|therap(?:y|ies|ists?)|help|aide|apoyo|apoio|doctors?|dentists?|dental|nurses?|psycholog\\w+|psychiatr\\w+|pa?ediatric\\w*|counsel\\w+|coach(?:es|ing)?|tutor(?:s|ing)?|assessments?|diagnos\\w+|clinics?|hospitals?',
  'accommodations?|resources?|programs?|programmes?|class(?:es)?|lessons?|courses?|activities|daycares?|schools?|librar(?:y|ies)|food|housing|rent|apartments?|shelters?|jobs?|employment|careers?|training|internships?|volunteer\\w*|lawyers?|legal|funding|grants?|benefits?|taxes',
  'swimming|gyms?|yoga|museums?|restaurants?|caf[eé]s?|hotels?|shops?|stores?|transport\\w*|transit|repairs?|clubs?|meetups?|events?|community|living|immersion|care|respite|advoca\\w+|associations?|society|foundation|organi[sz]ations?|network|language|learning|education|sports?|recreation|social|health',
].join('|')})$`, 'u')
const joining = /^(?:of|the|de|du|des|la|le|les|sur|on|and|et|a|l|d)$/

/**
 * Where a town starts when nothing says “in”: “dentist Calgary Alberta” names
 * one, “food bank Ontario” and “Autism Nova Scotia” don't. It comes after the
 * last word for a service, after a comma, or at the first capital after small
 * letters (“robotics Kingston ON”). Whatever is left is only a guess.
 * @param {string} raw as typed @param {string} words what comes before the province and country, as placeKey gives it
 * @param {'CA' | 'abroad'} [where] neither was typed: only a word for a service counts
 * @returns {{ terms: string, city: string, guess: boolean }}
 */
function bareTown(raw, words, where) {
  const tokens = raw.trim().split(/\s+/).flatMap(typed => {
    const keys = placeKey(typed).split(' ').filter(Boolean)
    return keys.map((key, i) => ({ key, capital: /^[^\p{L}]*\p{Lu}/u.test(typed), small: /\p{Ll}/u.test(typed), comma: i === keys.length - 1 && /,$/.test(typed) }))
  })
  const n = words ? words.split(' ').length : 0
  const before = tokens.slice(0, n)
  let at = 0
  before.forEach((t, i) => {
    // Initials in front (“ABA Markham”) aren't part of the town. A bank may be (Grand Bank), a food bank isn't.
    const initials = at === i && t.capital && !t.small && t.key.length > 1 && before.slice(i + 1).some(later => later.small)
    if (service.test(t.key) || initials || (/^banks?$/.test(t.key) && before[i - 1]?.key === 'food')) at = i + 1
  })
  let sure = false
  if (at < n && where) {
    if (where === 'CA') before.forEach((t, i) => { if (t.comma && i < n - 1 && i >= at) { at = i + 1; sure = true } })
    const last = before[n - 1]
    if (last.capital) {
      let start = n - 1
      while (start > at && (before[start - 1].capital || (joining.test(before[start - 1].key) && start > at + 1 && before[start - 2].capital))) start--
      sure ||= start > 0 && !before[start - 1].capital
      at = start
    } else if (last.small && tokens.slice(n).some(t => t.capital)) at = n // “dentist Alberta”
    for (let i = at; i < n; i++) if (famous(words.split(' ').slice(i).join(' '))) { at = i; sure = true; break }
  }
  return { terms: before.slice(0, at).map(t => t.key).join(' '), city: before.slice(at).map(t => t.key).join(' '), guess: at < n && !sure }
}

// What follows “in”, “near” or “around” and is no place: “walk in clinic”, “ADHD in women”, “jobs in retail”, “near work”.
// Only the usual ones. The server looks for a place it doesn't know as words (plan.ts).
const noPlace = new RegExp(`^(?:${[
  'me|my|our|your|his|her|their|an?|this|that|these|those|any|all|some|each|every|which|what|(?:one|two|three)(?! (?:hills|arms))|several|many|between|and|or|it|about|\\d+(?! mile house)',
  'persons?|people|wom[ae]n|men|girls?|boys?|adults?|adulthood|childhood|babies|infants?|toddlers?|teenagers?|elderly|older|young (?:adults?|people|children|women|men|kids)|couples?|pairs?|teams?|others|(?:south )?asians?|muslims?|jewish|christians?|latin\\w*|bipoc|queer|trans(?:gender)?|black (?:communit|famil|wom|men|youth|people|adult|child|student|girl|boy|mother|parent)\\w*',
  'homes?|houses?|work|workplaces?|offices?|universit(?:y|ies)(?! of )|colleges?(?! (?:boreal|la cite))|campus(?:es)?|kindergarten|preschool|elementary|primary|secondary|(?:high|middle) schools?|grades?|post secondary|church(?:es)?|mosques?|temples?|prison|jail|custody|court|bed|foster|residential|assisted|independent|supportive|shared|subsidi[sz]ed|affordable',
  '(?:town|city|cities|downtown|uptown|midtown|area|areas|region|neighbou?rhood|border|lake|beach|airport|mall|station|metro|subway|bus|parks?|nature|water)$|rural (?:areas?|communit\\w+)|remote|public|private',
  'need|crisis|pain(?! court)|distress|danger|trouble|debt|poverty|grief|mourning|recovery|remission|treatment|transition|life|everyday|daily|love|relationships?|marriage|divorce|pregnancy|labou?r|touch|front|line|queue|mind|together|common|general|particular|addition|total|time|real time|advance|case|charge|order|detail|depth|print|colou?r|braille|chat|clock|(?:short|long) term|(?:real|old) (?:life|estate|age)|early (?:childhood|years|intervention|learning)|first (?:aid|nations?|year|language)|small (?:groups?|business\\w*|classes)',
  'mornings?|afternoons?|evenings?|nights?|weekdays|weekends|(?:spring|summer|winter|fall|autumn)(?: (?:semester|term|session|break|camps?|programs?|\\d+))?$|january|february|march|april|may|june|july|august|september|october|november|december',
  'hr|ai|pr|tv|tech|technology|retail|sales|marketing|finance|accounting|banking|business|management|administration|hospitality|tourism|construction|trades?|manufacturing|agriculture|farming|nursing|medicine(?! hat)|health ?care|science|engineering|math(?:s|ematics)?|physics|chemistry|biology|psychology|arts?|music|dance|drama|theat(?:re|er)|film|photography|cooking|baking|sewing|carpentry|coding|programming|design|fashion|gaming|games|politics|government|law|research|teaching|writing',
  'finding|getting|moving|starting|making|helping|dealing|coping|managing|working|studying|parenting|speaking|taking|applying|planning|understanding|becoming|being|having|paying|choosing|transitioning|navigating',
  'english|french|spanish|portuguese|hindi|arabic|chinese|mandarin|cantonese|urdu|punjabi|tamil|gujarati|pashto|turkish|kurdish|somali|amharic|tigrinya|swahili|yoruba|igbo|hausa|twi|creole|russian|ukrainian|polish|italian|german|greek|romanian|hungarian|hebrew|korean|japanese|vietnamese|thai|nepali|sinhala|malayalam|telugu|albanian|serbian|croatian|farsi|persian|dari|bengali|tagalog|filipino|dutch|cree|ojibwe|inuktitut|asl|lsq|sign language',
].join('|')})(?= |$)`)

// “Jobs in IT” aren't in Italy.
const field = /^(?:AI|ER|HR|IT|PR|PT|TV)(?![\p{L}\p{N}])/u

// Keep punctuation and the case of ISO codes until the place has been
// separated from the rest of the sentence. Skip non-place cues, not the
// whole question: “in person near me in Lagos, NG” still names a place.
/** @param {string} query */
function namedPlace(query) {
  // Not the “in” of “walk-in clinic”.
  const cues = /(?:^|[^\p{L}\p{N}\-‐‑–])(?:in|near|around|close to|em|perto de|en|cerca de|dans|pr[eè]s de)\s+/giu
  for (const cue of query.matchAll(cues)) {
    const rest = query.slice(cue.index + cue[0].length)
    const target = rest.replace(/^the\s+/i, '')
    if (/^us\b/i.test(target) && !/^US\b/.test(target) && target === rest) continue
    if (field.test(target)) continue
    // The full stop in “St. John’s” or “U.S.” isn't the end. Found this way because Safari before 16.4 can't load a file with a lookbehind.
    const sentence = target.replace(/(^|[^\p{L}\p{N}])(Ste?|Mt|Ft|No|\p{L})\.(?=\s|$)/giu, '$1$2,')
    const end = sentence.search(/(?:[!?;。！？]|\.(?=\s|$)|\s+(?:for|to|at|with|within|that|who|which|open|offering|available|please|on weekends|accepting|under|online|virtual|near me|nearby|cheap|free|affordable|sliding|today|tonight|tomorrow|now|this|next|because|but|para|pour|i|we|from my|and (?:i|we|need|want|have|can))\b)/iu)
    const place = end < 0 ? target : target.slice(0, end)
    const key = placeKey(place)
    if (!key || noPlace.test(key) || (service.test(key.split(' ')[0]) && !/^(?:black |blind river)/.test(key))) continue
    const terms = placeKey(`${query.slice(0, cue.index)} ${target.slice(place.length)}`)
    return { place, terms }
  }
}

/** “Austin, Texas”, “Austin TX” and “Boston, MA”, which isn't in Morocco. A code that is also a country's means the
 * country only after a city known to be there (“Mumbai, IN”), and CA is Canada unless the city is known to be Californian.
 * @param {string} target @param {{ code: string, rest: string } | undefined} country @param {string} [code] as typed, in capitals */
function stateIn(target, country, code) {
  const said = suffix(target, states)
  if (said && (!country || said.rest.length < country.rest.length || (country.code === 'GE' && said.rest && !/^(?:tbilisi|batumi|kutaisi|rustavi)$/.test(said.rest)))) {
    // “New York” and “Washington” alone are the cities.
    return said.rest || !famous(target) ? said : undefined
  }
  const short = target.slice(-2), rest = target.slice(0, -3)
  if (country || !rest || target.at(-3) !== ' ' || !stateCodes.has(short)) return
  const known = famous(rest) ? bigCities[rest] : undefined
  const typed = code?.toLowerCase() === short
  return known === 'US' || (typed && (!countryCodes.includes(short.toUpperCase()) || (!known && short !== 'ca'))) ? { code: short, rest } : undefined
}

/** `assumed`: no country was typed, and the famous city of that name was taken. `area`: part of a country (“Peel Region”, towns.place).
 * `beside`: words next to the place that aren't part of its name (“Union Station, Toronto”). `around`: a neighbourhood or a campus, so what is near it.
 * `bare`: nothing said “in”. `guess`: nor does anything show the city is one (“Skate Ontario”), so the server looks it up (towns.place).
 * @typedef {{ city: string, country?: string, region?: string, terms: string, label: string, area?: string, beside?: string, around?: true, assumed?: true, bare?: true, guess?: true }} PlaceScope */
/** @param {string} [query] @returns {PlaceScope | undefined} */
export function placeScope(query = '') {
  const cue = namedPlace(query)
  let terms = cue?.terms ?? ''
  const raw = cue?.place ?? query
  const nickname = cue && (/^LA\W*$/.test(raw) ? 'los angeles' : nicknames[placeKey(raw)])
  const target = nickname || placeKey(raw)
  // “Port of Spain”, “Little Italy” and “Saint-Maurice” aren't countries. “The Republic of Ireland” is.
  const whole = famous(target) || canadian.test(target)
  let country = whole ? undefined : suffix(target, names)
  if (country) country.rest = country.rest.replace(/(?:^| )(?:republic|kingdom|state|commonwealth) of$/, '')
  if (country && /(?:^| )(?:little|saint|st|de|du|of|new)$/.test(country.rest)) country = undefined
  let code = nickname ? undefined : cue && target === 'us' ? 'US' : /(?:^|,\s*|\s)([A-Z]{2})[\s,?.!]*$/.exec(raw)?.[1]
  if (!cue && code && field.test(code) && !raw.includes(',')) code = undefined
  let state = whole ? undefined : stateIn(target, country, code)
  // In “the University of Alberta” the province is part of the name.
  const university = (/** @type {{ rest: string } | undefined} */ hit) => Boolean(hit && /(?:^| )university of(?: northern)?$/.test(hit.rest))
  if (state) country = { code: 'US', rest: university(state) ? target : state.rest }
  else if (!country && code && countryCodes.includes(code) && !provinceCodes.has(code.toLowerCase()) && target.endsWith(code.toLowerCase())) {
    country = { code, rest: target.slice(0, -2).trim() }
  }
  let city = country?.rest ?? target
  if (country && cue) city = city.replace(/ in$/, '')
  // “Austin, Texas, USA”
  if (country?.code === 'US' && !state) {
    const more = suffix(city, states) ?? { code: city.slice(-2), rest: city.slice(0, -3) }
    if (more.rest && stateCodes.has(more.code) && city.endsWith(` ${city.slice(more.rest.length + 1)}`)) { state = more; city = more.rest }
  }
  const region = !whole && (!country || country.code === 'CA') ? suffix(city, provinces) ?? (cue && suffix(city, shortProvinces)) : undefined
  let regionCode = state?.code ?? region?.code
  if (region && !university(region)) city = region.rest
  else if ((!country || country.code === 'CA') && provinceCodes.has(city.split(' ').at(-1) || '') && (cue || country || code)) {
    regionCode = city.split(' ').at(-1)
    city = city.slice(0, -2).trim()
  }
  if (city === 'quebec city' || (regionCode === 'qc' && /^ville(?: de)?$/.test(city))) { city = 'quebec'; regionCode = 'qc' }
  let guess = false
  if (!cue) {
    // Also allow e.g. “autismo São Paulo Brasil”, or “New York”. Never
    // reinterpret a whole service name like “Autism Canada” as a city.
    const all = city
    const bare = bareTown(raw, city, country && country.code !== 'CA' ? 'abroad' : country || regionCode ? 'CA' : undefined)
    terms = bare.terms
    city = bare.city
    if (!country && !regionCode && city !== 'london' && !(famous(city) && (terms || !alsoNames.test(city)))) return
    // “Virginia” may be a person, and “Camp Oregon” a camp.
    if (state && !terms && !query.includes(',')) return
    guess = bare.guess && Boolean(country || regionCode)
    if (country && !regionCode && all) {
      const plainWords = !query.includes(',') && !/\p{Lu}/u.test(query)
      if (country.code === 'CA' && !query.includes(',') && (plainWords || !city)) return
      if (plainWords && !terms) { terms = all; city = ''; guess = false }
      if (city.split(' ').length > 4) return
    }
  } else if (city && !country && !regionCode && !whole) city = famousIn(city) ?? city
  if (!city && !country && !regionCode) return
  const assumed = !country && !regionCode && famous(city)
  const nation = country?.code || (regionCode ? 'CA' : assumed ? bigCities[city] : undefined)
  return { terms, city, country: nation, region: regionCode, label: placeLabel(city, regionCode, nation), ...(assumed && { assumed }), ...(!cue && { bare: true }), ...(guess && { guess }) }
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
  const province = provinces.get(region) || states.get(region) || region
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
