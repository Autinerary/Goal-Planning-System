// The parent view (lib/parentView.ts) and its "Safe and private" lines (lib/familyPrivacy.ts). Plain JS so the
// app's type check leaves it alone. Run from frontend/:
//   node --experimental-strip-types lib/parentView.test.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { parentViewOn, PARENT_TABS, parentTabFor, parentTabsShownOn } from './parentView.ts'
import { FAMILY_PRIVACY_SUMMARY, familyPrivacyLines } from './familyPrivacy.ts'
import { worldHelp } from './worldHelp.js'

// Who gets it: parents (setup's "My child"), unless they turn it off; anyone who turns it on.
assert.equal(parentViewOn({ audience: 'child' }), true)
assert.equal(parentViewOn({ audience: 'child', parentView: null }), true)
assert.equal(parentViewOn({ audience: 'child', parentView: false }), false)
for (const a of ['self', 'family', 'friend', 'work', 'ally', 'unsure', null, undefined]) {
  assert.equal(parentViewOn({ audience: a }), false, String(a))
  assert.equal(parentViewOn({ audience: a, parentView: true }), true, String(a))
}
assert.equal(parentViewOn(null), false)
assert.equal(parentViewOn(undefined), false)

// Four tabs, in this order; Resources is ResourceHub's search, through the hand-off.
assert.deepEqual(PARENT_TABS.map((t) => t.key), ['home', 'calendar', 'family', 'resources'])
assert.deepEqual(PARENT_TABS.map((t) => t.label), ['Home', 'Calendar', 'Family', 'Resources'])
assert.equal(PARENT_TABS.find((t) => t.key === 'resources').hub, true)
assert.ok(PARENT_TABS.filter((t) => t.key !== 'resources').every((t) => !t.hub && t.href.startsWith('/')))

// Which tab a page is, and where the tabs show.
assert.equal(parentTabFor('/path'), 'home')
assert.equal(parentTabFor('/milestones/step-1'), 'home')
assert.equal(parentTabFor('/tasks/abc'), 'home')
assert.equal(parentTabFor('/races'), 'home')
assert.equal(parentTabFor('/calendar'), 'calendar')
assert.equal(parentTabFor('/family'), 'family')
assert.equal(parentTabFor('/family/123'), 'family')
assert.equal(parentTabFor('/profile/settings'), null)
assert.equal(parentTabFor('/pathfinder'), null, 'a page whose name only starts like one is not it')
assert.ok(parentTabsShownOn('/family') && parentTabsShownOn('/family/1') && parentTabsShownOn('/path'))
assert.ok(!parentTabsShownOn('/profile') && !parentTabsShownOn('/') && !parentTabsShownOn('/familyx'))

// Safe and private: five lines, the same ones with and without sponsored listings, apart from ads.
for (const sponsored of [false, true]) {
  const lines = familyPrivacyLines({ sponsored })
  assert.deepEqual(lines.map((l) => l.key), ['accounts', 'never', 'law', 'control', 'care'])
  const all = lines.map((l) => `${l.title} ${l.text}`).join(' ')
  assert.match(all, /In Canada, protections may include PIPEDA/)
  assert.match(all, /Ohio, United States/)
  assert.match(all, /process information outside your country/)
  assert.doesNotMatch(FAMILY_PRIVACY_SUMMARY, /Canada|PIPEDA/)
  const care = lines.find(l => l.key === 'care')
  const help = worldHelp('en')
  assert.equal(care.text, `${help.note} ${help.danger}`)
  assert.equal(care.link.href, '/help#talk-now')
  assert.equal(care.link.label, help.choose)
  assert.doesNotMatch(care.text, /911|9-?8-?8/, 'region-specific contacts belong in Help, not global advice')
  assert.ok(help.lines.some(l => l.tel === '911' && l.name.includes('Canada / US')))
  assert.ok(help.lines.some(l => l.tel === '988' && l.sms === '988' && l.name.includes('Canada')))
  assert.ok(help.lines.some(l => l.tel === '988' && l.sms === '988' && l.name.includes('(US)')))
  assert.doesNotMatch(all, /HIPAA/, 'HIPAA is a US health law we do not claim')
  assert.equal(/don’t show ads/.test(all), !sponsored, 'no ads is only said while sponsored listings are off')
}

// Every link goes to a page and section that exist, so the lines stay tied to the policies they repeat.
const privacy = fs.readFileSync(new URL('../app/privacy/page.tsx', import.meta.url), 'utf8')
const terms = fs.readFileSync(new URL('../app/terms/page.tsx', import.meta.url), 'utf8')
assert.match(privacy, /id="children"/)
assert.match(terms, /id="what"/)
assert.ok(fs.existsSync(new URL('../app/delete-my-data/page.tsx', import.meta.url)))
// …and the facts are still the policies' own words.
assert.match(privacy, /stored in the United States/)
assert.match(privacy, /United States \(Ohio\)/)
assert.match(privacy, /In Canada, protections may include the Personal Information Protection and Electronic Documents Act \(PIPEDA\)/)
assert.match(privacy, /Providers can process information outside your country/)
assert.match(privacy, /Connections to Autinerary are encrypted/)
assert.match(privacy, /we don’t show ads/)
assert.match(privacy, /see, correct or delete your information at any time/)
assert.match(privacy, /add someone under 18 from their\s+own Family page/)
assert.match(terms, /contact local emergency services where you are/)
assert.match(terms, /href="\/help#talk-now"/)
for (const page of ['../app/help/page.tsx', '../../servicehub-mvp/app/help/page.tsx']) {
  assert.match(fs.readFileSync(new URL(page, import.meta.url), 'utf8'), /id="talk-now"/)
}

console.log('parentView: all checks passed')
