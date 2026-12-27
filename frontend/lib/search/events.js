// Listings have no event end column. Only a dated occurrence is evidence:
// never the age of the listing, opening date of a service or a bare year.
export const eventKinds = ['conference', 'convention', 'webinar', 'workshop', 'seminar', 'symposium', 'summit', 'festival', 'meetup', 'event']
const event = new RegExp(`\\b(?:${eventKinds.join('|')})\\b`, 'i')
const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
const month = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?'
const day = '(\\d{1,2})(?:st|nd|rd|th)?'
const through = '\\s*(?:[-–—]|to|through|until)\\s*'
const date = new RegExp(`\\b(?:(20\\d\\d)-(\\d\\d)-(\\d\\d)|${month} +(?:${day}(?:${through}${day})?,? +)?(20\\d\\d)|${day} +${month},? +(20\\d\\d))\\b`, 'gi')

/** Keep the entire final day and use the last date of a range or a series.
 * @param {{name?: string, category?: string|null, description?: string|null}} row
 * @param {Date} [now] */
export function eventEnded(row, now = new Date()) {
  const title = `${row.name || ''} ${row.category || ''}`
  const text = `${title}. ${row.description || ''}`
  if (!event.test(text) || !/\b20\d\d\b/.test(text)) return false
  const named = event.test(title)
  let last = 0
  for (const m of text.matchAll(date)) {
    const before = text.slice(Math.max(0, m.index - 95), m.index)
    if (/\b(?:since|founded|established|opened|launched|updated|deadline|register by|registration closes)(?: on| in)?\s*$/i.test(before)) continue
    if (!named && !event.test(before.split(/[.!?]/).pop() || '')) continue
    const year = Number(m[1] || m[7] || m[10])
    const mo = m[2] ? Number(m[2]) - 1 : months.indexOf((m[4] || m[9]).slice(0, 3).toLowerCase())
    const d = Number(m[3] || m[6] || m[5] || m[8] || new Date(Date.UTC(year, mo + 1, 0)).getUTCDate())
    const end = new Date(Date.UTC(year, mo, d))
    if (end.getUTCMonth() === mo && end.getUTCFullYear() === year) last = Math.max(last, end.getTime())
  }
  return last > 0 && last < Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
}