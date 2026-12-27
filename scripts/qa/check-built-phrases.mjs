// After `next build`: are the translations really in what people download? On 27 December 2026 a production build left
// every phrase out (lib/i18n.ts, loadPhrases) while the development server showed them all. Run in CI, from the app's folder:
//   node ../scripts/qa/check-built-phrases.mjs
import { readdirSync, readFileSync } from 'node:fs'

const folder = '.next/static/chunks'
const chunks = readdirSync(folder, { recursive: true }).filter((f) => String(f).endsWith('.js')).map((f) => readFileSync(`${folder}/${f}`, 'utf8'))
let failed = false
for (const file of readdirSync('lib/phrases').filter((f) => f.endsWith('.json'))) {
  // Long phrases that need no escaping in a script.
  const said = Object.values(JSON.parse(readFileSync(`lib/phrases/${file}`, 'utf8'))).filter((t) => t.length > 14 && !/['"`\\\n]/.test(t))
  const sample = said.filter((_, i) => i % Math.ceil(said.length / 40) === 0)
  if (sample.length > 20 && chunks.some((text) => sample.every((t) => text.includes(t)))) continue
  failed = true
  console.error(`lib/phrases/${file} isn't in the build, so people who choose that language see English.`)
}
console.log(failed ? 'phrases in the build: FAILED' : 'phrases in the build: ok')
process.exit(failed ? 1 : 0)
