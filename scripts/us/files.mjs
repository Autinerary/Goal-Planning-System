/**
 * Small readers for the files the US import downloads (zip, xlsx) and the way names written in capitals are
 * written here. No dependencies: the two formats are used only for reading a few government files.
 */
import { inflateRawSync } from 'node:zlib'

/** The files inside a zip, by name. */
export function unzip(buffer) {
  let end = buffer.length - 22
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end--
  if (end < 0) throw new Error('Not a zip file')
  const files = new Map()
  let at = buffer.readUInt32LE(end + 16)
  for (let i = buffer.readUInt16LE(end + 10); i > 0; i--) {
    if (buffer.readUInt32LE(at) !== 0x02014b50) throw new Error('Damaged zip file')
    const method = buffer.readUInt16LE(at + 10), size = buffer.readUInt32LE(at + 20), local = buffer.readUInt32LE(at + 42)
    const nameLength = buffer.readUInt16LE(at + 28)
    const name = buffer.toString('utf8', at + 46, at + 46 + nameLength)
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28)
    const data = buffer.subarray(start, start + size)
    files.set(name, method === 0 ? data : inflateRawSync(data))
    at += 46 + nameLength + buffer.readUInt16LE(at + 30) + buffer.readUInt16LE(at + 32)
  }
  return files
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const unescape = (s) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, e) => (e[0] !== '#' ? ENTITIES[e] ?? all
  : String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))))
const texts = (xml) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unescape(m[1])).join('')

/** A spreadsheet's sheets, each a list of rows keyed by the first row's headings. */
export function readXlsx(buffer) {
  const files = unzip(buffer)
  const shared = [...String(files.get('xl/sharedStrings.xml') || '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]))
  return [...files.keys()].filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort().map((name) => {
    const rows = [...String(files.get(name)).matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map((row) => {
      const cells = {}
      for (const [, attrs, body = ''] of row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const column = attrs.match(/\br="([A-Z]+)\d+"/)?.[1]
        const type = attrs.match(/\bt="(\w+)"/)?.[1]
        const value = body.match(/<v>([\s\S]*?)<\/v>/)?.[1]
        if (!column) continue
        if (type === 's' && value !== undefined) cells[column] = shared[Number(value)]
        else if (type === 'inlineStr') cells[column] = texts(body)
        else if (value !== undefined) cells[column] = unescape(value)
      }
      return cells
    })
    const [head = {}, ...body] = rows
    return body.map((r) => Object.fromEntries(Object.entries(head).map(([col, title]) => [title.trim(), (r[col] || '').replace(/\s+/g, ' ').trim()])))
  })
}

const SMALL = new Set(['a', 'an', 'and', 'at', 'by', 'de', 'del', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'y'])
// Short words with no vowel that are words, not initials: “St.”, “Blvd”.
const SHORTENED = new Set(['st', 'rd', 'dr', 'blvd', 'ln', 'ct', 'pl', 'hwy', 'pkwy', 'ctr', 'sq', 'twp', 'jr', 'sr', 'mt', 'ft', 'bldg', 'rm', 'fl', 'cty', 'rt', 'rte', 'br', 'mr', 'mrs', 'ms', 'svcs', 'svc', 'dept', 'cnty', 'hts', 'mtn', 'spg', 'spgs', 'trl', 'byp', 'fwy', 'vlg', 'ste', 'xing'])
const CAPITALS = new Set(['ii', 'iii', 'iv', 'vi', 'vii', 'ne', 'nw', 'se', 'sw', 'po', 'us', 'usa', 'dc', 'llc', 'llp', 'ymca', 'ywca', 'hud', 'hiv', 'aids', 'mlk', 'jfk', 'lbj', 'nyc', 'lgbtq', 'va', 'isd', 'neo'])

/** A name or address written all in capitals, as it is usually written: “HEFLIN - LUCILE MORGAN PUBLIC LIBRARY”.
 * Text with any small letter in it is left as it is. */
export function readable(text) {
  if (!text || text !== text.toUpperCase()) return text
  return text.toLowerCase().replace(/[\p{L}\p{N}][\p{L}\p{N}'’]*/gu, (word, at, all) => {
    if (CAPITALS.has(word)) return word.toUpperCase()
    if (/^\d+(?:st|nd|rd|th)$/.test(word)) return word
    // Initials (“J.C.”, “N.W.”) and a letter next to a number (“4B”).
    if (word.length === 1 && all[at + 1] === '.') return word.toUpperCase()
    if (/^\d/.test(word)) return word.toUpperCase()
    if (at > 0 && SMALL.has(word) && all[at - 1] === ' ') return word
    if (word.length >= 2 && word.length <= 5 && !/[aeiouy]/.test(word) && !SHORTENED.has(word) && /^\p{L}+$/u.test(word)) return word.toUpperCase()
    return word.replace(/^(mc|[od]['’])?(\p{L})/u, (_, start = '', first) => (start ? start[0].toUpperCase() + start.slice(1) : '') + first.toUpperCase())
  })
}

/** “2565551234” and “256-555-1234” as “256-555-1234”; null for anything that isn't a North American number. */
export function usPhone(raw) {
  const said = String(raw || '').trim()
  const m = said.match(/^(?:\+?1[\s.-]*)?\(?([2-9]\d\d)\)?[\s.-]*([2-9]\d\d)[\s.-]*(\d{4})(?:\s*(?:x|ext\.?|extension)\s*(\d+))?/i)
  if (!m) return null
  return `${m[1]}-${m[2]}-${m[3]}${m[4] && Number(m[4]) ? ` x${m[4]}` : ''}`
}
