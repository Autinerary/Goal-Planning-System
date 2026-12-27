// After `next build`: are the translations really in what people download? On 27 December 2026 a production build left
// every phrase out (lib/i18n.ts, loadPhrases) while the development server showed them all. Run in CI, from the app's folder:
//   node ../scripts/qa/check-built-phrases.mjs
import { readdirSync, readFileSync } from 'node:fs'

const folder = '.next/static/chunks'
// “é” is written \xe9 there.
const letters = (script) => script.replace(/\\x([\da-f]{2})|\\u([\da-f]{4})/gi, (_, two, four) => String.fromCharCode(parseInt(two || four, 16)))
const chunks = readdirSync(folder).filter((f) => f.endsWith('.js')).map((f) => readFileSync(`${folder}/${f}`, 'utf8')).filter((text) => text.includes('JSON.parse(')).map(letters)
let failed = false
for (const file of readdirSync('lib/phrases').filter((f) => f.endsWith('.json'))) {
  // Phrases with no quotation marks, which need more than that.
  const said = Object.values(JSON.parse(readFileSync(`lib/phrases/${file}`, 'utf8'))).filter((t) => t.length > 9 && !/['"`\\\n]/.test(t))
  const sample = said.filter((_, i) => i % Math.ceil(said.length / 40) === 0)
  if (sample.length > 20 && chunks.some((text) => sample.every((t) => text.includes(t)))) continue
  failed = true
  console.error(`lib/phrases/${file} isn't in the build, so people who choose that language see English.`)
}
console.log(`phrases in the build: ${failed ? 'FAILED' : 'ok'}`)
process.exit(failed ? 1 : 0)
