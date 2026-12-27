// Is a translation usable? What has to be the same in both languages: values, numbers, links, names, brackets.
// Used when they are made (translate.mjs) and again by both apps' tests (lib/phrases.test.mjs).

/** Names that stay as they are. The last six, the AI helpers', are ordinary words too (“Explorer” in French). */
export const KEEP = ['Autinerary', 'Hurtle', 'ResourceHub', 'Hare World', 'Hare World Social', 'Tidbits', 'Tidbit', 'Tadbit', 'Riipen', 'CADDAC', 'Google', 'Gemini', 'Ollama', 'Stripe', 'WebGPU', 'Chrome', 'Firefox', 'Safari', 'Edge', 'GitHub', 'Explorer', 'Architect', 'Scout', 'Timekeeper', 'Observer', 'Engineer']

const values = (s) => (s.match(/\{\d+\}/g) || []).sort().join()
const numbers = (s) => (s.replace(/\{\d+\}/g, '').match(/\d+/g) || [])
/** Every number has to stay. A new one is right only where the English says it in words: a month, “one”, “around the clock”. */
const IN_WORDS = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|one|two|three|four|five|six|seven|eight|nine|ten|twice|both|half|around the clock)|[½¼¾]/i
function sameNumbers(en, said) {
  const left = numbers(said)
  for (const n of numbers(en)) { const i = left.indexOf(n); if (i < 0) return false; left.splice(i, 1) }
  return !left.length || IN_WORDS.test(en)
}
/** A piece of a sentence must not take in the words after it: no full stop where the English has none, but for “EE. UU.” and “máx.” */
const stops = (s) => /[。！？]|^\W*[.。]|\s\S*\p{L}{2,}\.$|(?<=\p{L}{2})\.\s+\p{Lu}/u.test(s.replace(/\{\d+\}/g, '').replace(/(?<!\p{L})(EE|UU|m[aá]x|mind|min|std)\./giu, '').trim())
const links = (s) => (s.match(/https?:\/\/[^\s)…，。]+|[\w.]+@[\w.]+\w|\b[\w-]+\.(?:ca|com|org)\b/g) || []).sort().join()
const names = (s) => KEEP.slice(0, -6).filter((n) => new RegExp(`(^|[^\\p{L}])${n}([^\\p{L}]|$)`, 'u').test(s) && n !== 'Edge')

/** What is wrong with `said` as the translation of `en`, or undefined. */
export function fault(lang, en, said) {
  if (typeof said !== 'string' || !said.trim()) return 'is empty'
  // “{=0}” in our files: a name or somebody's words, never looked up.
  said = said.replace(/\{=/g, '{')
  if (values(en) !== values(said)) return `must keep ${values(en) || 'no {0}'}`
  if (!sameNumbers(en, said)) return `must keep the numbers ${numbers(en).join()}`
  // Signs that only mark a value or a piece in what the translator was shown.
  for (const sign of [/\{…\}/, /…|\.\.\./, /[[\]]/]) if (sign.test(said) && !sign.test(en)) return `must not hold ${said.match(sign)[0]}`
  if (links(en) !== links(said)) return `must keep ${links(en)}`
  // In Chinese a name can stand right beside another word.
  if (names(en).some((n) => !said.includes(n))) return `must keep the names ${names(en).join()}`
  if (!/[.!?:…]/.test(en) && stops(said)) return 'must not hold more than the English does'
  const letters = said.replace(/\{\d+\}/g, '')
  // In Chinese, only a name (“Healing in Colour”, “train-my-model.sh”) may stay as it is: nothing in it is an ordinary word.
  const ordinary = (en.replace(/\{\d+\}|\S+\.[a-z]\S*/g, ' ').match(/(^|[\s(“"])[a-z]{3,}(?=[\s.,;:!?…)”"]|$)/g) || []).filter((w) => !/^\W*(and|for|the|with|des|del|les|mini)$/.test(w))
  // The last piece of a sentence (“here yet.”) can be only its full stop, when the rest was said before.
  const ending = /^\W+$/.test(said) && en.split(' ').length < 4
  if (lang === 'zh' ? !/\p{Script=Han}/u.test(letters) && ordinary.length && !ending : /\p{Script=Han}/u.test(letters) && !/\p{Script=Han}/u.test(en)) return 'is in the wrong script'
  if (said.length > en.length * (lang === 'zh' ? 1.5 : 2.4) + 30) return 'is far too long'
  const open = (s) => (s.match(/[(（]/g) || []).length - (s.match(/[)）]/g) || []).length
  if (open(en) !== open(said)) return 'must open and close brackets as the English does'
  if (/\n/.test(said) && !/\n/.test(en)) return 'must be one line'
  if (/___/.test(en) !== /___/.test(said)) return 'must keep ___'
  if (/(^|\s)(I'm sorry|As an AI|Translation:)/.test(said)) return 'must be only the translation'
}
