// Run from frontend/: node --experimental-strip-types lib/linkSecret.test.mjs
//
// Retiring the secret the email links are signed with (lib/linkSecret.ts) without breaking links already sent: every
// kind of link signed with the old secret keeps working until LINK_SECRET_PREVIOUS_UNTIL, new links are signed with
// the new one, and after that day the old ones stop. Needed to retire the service-role key, which signed them all.
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { pathToFileURL } from 'node:url'

// '@/lib/x' as in the app (tsconfig paths), and files without their extension.
const root = pathToFileURL(new URL('..', import.meta.url).pathname).href
register('data:text/javascript,' + encodeURIComponent(
  `const root = ${JSON.stringify(root)};` +
  'export async function resolve(s, c, next) { if (s.startsWith("@/")) s = root + s.slice(2); ' +
  'try { return await next(s, c) } catch (e) { if (!/\\.[a-z]+$/.test(s)) return next(s + ".ts", c); throw e } }'))

const { signingSecret, previousUntil, verifyingSecrets } = await import('./linkSecret.ts')

// ── The rule ──
assert.equal(signingSecret({ CHECKIN_SECRET: 'new', SUPABASE_SERVICE_ROLE_KEY: 'old' }), 'new')
assert.equal(signingSecret({ SUPABASE_SERVICE_ROLE_KEY: 'old' }), 'old')
assert.throws(() => signingSecret({}), /No signing secret/)

const now = new Date('2027-02-01T12:00:00Z')
const rotated = { CHECKIN_SECRET: 'new', LINK_SECRET_PREVIOUS: 'old', LINK_SECRET_PREVIOUS_UNTIL: '2027-03-15' }
assert.deepEqual(verifyingSecrets(now, rotated), ['new', 'old'])
assert.deepEqual(verifyingSecrets(new Date('2027-03-15T23:00:00Z'), rotated), ['new', 'old'], 'through the last day')
assert.deepEqual(verifyingSecrets(new Date('2027-03-17T00:00:00Z'), rotated), ['new'], 'not after it')
assert.deepEqual(verifyingSecrets(now, { ...rotated, LINK_SECRET_PREVIOUS_UNTIL: '' }), ['new'], 'no date: not accepted')
assert.deepEqual(verifyingSecrets(now, { ...rotated, LINK_SECRET_PREVIOUS_UNTIL: 'March 15' }), ['new'], 'a date it can’t read: not accepted')
assert.deepEqual(verifyingSecrets(now, { ...rotated, LINK_SECRET_PREVIOUS: '' }), ['new'])
assert.deepEqual(verifyingSecrets(now, { ...rotated, LINK_SECRET_PREVIOUS: 'new' }), ['new'], 'the same secret once')
assert.deepEqual(verifyingSecrets(now, { SUPABASE_SERVICE_ROLE_KEY: 'k' }), ['k'], 'as before December 2026')
assert.equal(previousUntil({ LINK_SECRET_PREVIOUS: 'old' }), null)
assert.ok(previousUntil(rotated) instanceof Date)

// ── Every kind of link, through a retirement ──
const ME = '11111111-2222-3333-4444-555555555555'
const RESOURCE = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const setEnv = (vars) => {
  for (const k of ['CHECKIN_SECRET', 'SUPABASE_SERVICE_ROLE_KEY', 'LINK_SECRET_PREVIOUS', 'LINK_SECRET_PREVIOUS_UNTIL']) delete process.env[k]
  Object.assign(process.env, vars)
}
const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)

const choice = await import('./choiceLinks.ts')
const request = await import('./requestLinks.ts')
const firstWeeks = await import('./firstWeeksLinks.ts')
const setup = await import('./setupReminders.ts')
const stop = await import('./emailStopLinks.ts')
const checkin = await import('./checkinToken.ts')
const listings = await import('./listings.ts')

// Each kind: how to sign one now, and whether a signed one is accepted now.
const KINDS = {
  'Community’s Choice vote': [() => choice.voteSignature(`u:${ME}`, '2026-12'), (s) => choice.voteSignatureMatches(`u:${ME}`, '2026-12', s)],
  'Sign me up stop link': [() => request.requestStopSignature('desk@clinic.example'), (s) => request.requestStopMatches('desk@clinic.example', s)],
  'first weeks link': [() => firstWeeks.firstWeeksSignature(ME), (s) => firstWeeks.firstWeeksSignatureMatches(ME, s)],
  'setup reminder link': [() => setup.setupReminderSignature(ME), (s) => setup.setupReminderSignatureMatches(ME, s)],
  '"Stop these emails"': [() => stop.stopSignature('reminders', ME), (s) => stop.stopSignatureMatches('reminders', ME, s)],
  'check-in link': [() => checkin.createCheckinToken(ME), (t) => checkin.verifyCheckinToken(t, new Date(), checkin.STOP_MAX_AGE_DAYS) === ME],
  'listing claim code': [() => listings.claimCodeHash('claim-1', '123456'), (h) => listings.claimCodeMatches('claim-1', '123456', h)],
  'provider survey link': [() => listings.surveySignature(RESOURCE), (s) => listings.surveySignatureMatches(RESOURCE, s)],
}

// Before: everything signed with the service-role key, as until now.
setEnv({ SUPABASE_SERVICE_ROLE_KEY: 'the-old-service-key' })
const old = Object.fromEntries(Object.entries(KINDS).map(([name, [sign, ok]]) => {
  const signed = sign()
  assert.ok(ok(signed), `${name}: works before the change`)
  return [name, signed]
}))

// The switch: a new link secret, a new service key, and the old one accepted for links until a day in the future.
setEnv({ CHECKIN_SECRET: 'a-new-link-secret', SUPABASE_SERVICE_ROLE_KEY: 'the-new-service-key', LINK_SECRET_PREVIOUS: 'the-old-service-key', LINK_SECRET_PREVIOUS_UNTIL: day(90) })
for (const [name, [sign, ok]] of Object.entries(KINDS)) {
  assert.ok(ok(old[name]), `${name}: one already sent still works`)
  const fresh = sign()
  assert.notEqual(fresh, old[name], `${name}: a new one is signed with the new secret`)
  assert.ok(ok(fresh), `${name}: and works`)
}

// Forgetting the date: the old secret isn't accepted.
setEnv({ CHECKIN_SECRET: 'a-new-link-secret', LINK_SECRET_PREVIOUS: 'the-old-service-key' })
for (const [name, [, ok]] of Object.entries(KINDS)) assert.equal(ok(old[name]), false, `${name}: no date, no old links`)

// After the day: old links stop, new ones go on.
setEnv({ CHECKIN_SECRET: 'a-new-link-secret', LINK_SECRET_PREVIOUS: 'the-old-service-key', LINK_SECRET_PREVIOUS_UNTIL: day(-2) })
for (const [name, [sign, ok]] of Object.entries(KINDS)) {
  assert.equal(ok(old[name]), false, `${name}: after the day, the old one stops`)
  assert.ok(ok(sign()), `${name}: new ones still work`)
}

// A link made with some other secret never works.
setEnv({ CHECKIN_SECRET: 'something-else-entirely' })
for (const [name, [, ok]] of Object.entries(KINDS)) assert.equal(ok(old[name]), false, `${name}: forged`)

console.log('linkSecret: all passed')
