// Code kept the same in both apps. Sponsored listings are chosen and counted the same way in both apps
// (servicehub-mvp/lib/sponsored.ts for searches and Tidbits, and its copy in
// frontend/lib/sponsored.ts for Paths). Apart from their opening comment and
// the hub-only PAYMENTS_ON line, they must be the same: run in CI.
//   node scripts/qa/check-sponsored.mjs
import { readFileSync } from 'fs'
const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
// Drop the first doc comment (each says where it lives) and the hub-only lines.
const body = (s) =>
  s
    .replace(/\/\*\*[\s\S]*?\*\/\n/, '')
    .replace(/\/\*\* Shown under a sponsored listing when paying[^\n]*\nexport const PAYMENTS_ON[^\n]*\n/, '')
    .trim()
// Info Mode (lib/infoMode.ts) is kept the same in both apps too, and so are
// ResourceHub's tags (lib/filters/tags.ts), which the app uses to label a
// milestone's tools, and its norms and filter lists (lib/norms/taxonomy.ts,
// lib/filters/taxonomy.ts), which the Path Market's filters use. "Safe and
// private" (lib/familyPrivacy.ts) says the same thing to parents in both. And
// so are the way to a cloud model and whose accounts it isn't for
// (lib/cloudAi.ts, lib/childAccount.ts), and when the company behind it changed
// (lib/aiChange.ts).
let failed = false
for (const file of ['sponsored.ts', 'infoMode.ts', 'filters/tags.ts', 'filters/taxonomy.ts', 'norms/taxonomy.ts', 'familyPrivacy.ts', 'assistantResult.ts', 'cloudAi.ts', 'childAccount.ts', 'aiChange.ts']) {
  const a = body(read(`servicehub-mvp/lib/${file}`))
  const b = body(read(`frontend/lib/${file}`))
  if (a !== b) {
    const al = a.split('\n')
    const bl = b.split('\n')
    const i = al.findIndex((line, n) => line !== bl[n])
    console.error(`The two ${file} files differ from line ${i + 1} of the code:\n  hub: ${al[i]}\n  app: ${bl[i]}`)
    failed = true
  } else console.log(`${file}: ok (the two copies match)`)
}
// Components kept the same in both apps: ResourceHub's star rating, which the app's Community models uses
// (Settings, Models). Blank lines left by the removed comment don't count.
for (const [hub, app] of [['servicehub-mvp/components/ratings/StarRating.tsx', 'frontend/app/components/StarRating.tsx']]) {
  const tidy = (s) => body(s).replace(/\n{3,}/g, '\n\n')
  const a = tidy(read(hub))
  const b = tidy(read(app))
  if (a !== b) {
    const al = a.split('\n')
    const bl = b.split('\n')
    const i = al.findIndex((line, n) => line !== bl[n])
    console.error(`${hub} and ${app} differ from line ${i + 1} of the code:\n  hub: ${al[i]}\n  app: ${bl[i]}`)
    failed = true
  } else console.log(`${app.split('/').pop()}: ok (the two copies match)`)
}
if (failed) process.exit(1)
