// Run from servicehub-mvp/: node --experimental-strip-types lib/onboarding/thenPlan.test.mjs
// ResourceHub's setup, then the plan (lib/onboarding/thenPlan.ts), and that both apps agree on the ids they pass.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ROLE_IDS, NEED_IDS, readThenPlan, planSetupHref } from './thenPlan.ts'

const text = (file) => readFileSync(new URL(file, import.meta.url), 'utf8')
const idsIn = (source, start, end) => {
  const from = source.indexOf(start)
  assert.ok(from >= 0, `no "${start}"`)
  const block = source.slice(from, source.indexOf(end, from))
  return [...block.matchAll(/\bid: '([a-z_]+)'/g)].map((m) => m[1])
}

// The ids here are setup's own.
const setup = text('./setup.ts')
assert.deepEqual(ROLE_IDS, idsIn(setup, 'export const SETUP_ROLES', '\n]'), 'the roles of lib/onboarding/setup.ts')
assert.deepEqual(NEED_IDS, idsIn(setup, 'export const SETUP_NEEDS', '\n]'), 'the needs of lib/onboarding/setup.ts')

// The app knows every answer this passes back: its audiences and its "Start here" needs.
const audiences = idsIn(text('../../../frontend/lib/audiences.ts'), 'export const AUDIENCES', '\n]')
const startGoals = idsIn(text('../../../frontend/lib/startHere.ts'), 'export const START_GOALS', '\n]')
for (const role of ROLE_IDS) {
  const audience = new URL(planSetupHref('https://app.example', role, [])).searchParams.get('for')
  if (audience) assert.ok(audiences.includes(audience), `the app has the audience "${audience}"`)
}
for (const need of NEED_IDS) assert.ok(startGoals.includes(need), `the app's Start here has the need "${need}"`)

// And the app's link to here uses roles this setup has (frontend/lib/hubFirst.ts).
const hubRoles = [...text('../../../frontend/lib/hubFirst.ts').match(/const HUB_ROLE[^\n]*\{([^}]*)\}/)[1].matchAll(/: '([a-z_]+)'/g)].map((m) => m[1])
assert.ok(hubRoles.length >= 4)
for (const role of hubRoles) assert.ok(ROLE_IDS.includes(role), `setup has the role "${role}"`)

// What the app's link asks for.
assert.deepEqual(readThenPlan('?then=plan'), { thenPlan: true, role: null, need: null })
assert.deepEqual(readThenPlan('?then=plan&role=parent&need=services'), { thenPlan: true, role: 'parent', need: 'services' })
assert.deepEqual(readThenPlan('?role=parent'), { thenPlan: false, role: 'parent', need: null })
assert.deepEqual(readThenPlan('?then=plan&role=admin&need=learn'), { thenPlan: true, role: null, need: null })
assert.deepEqual(readThenPlan(''), { thenPlan: false, role: null, need: null })

// The way on to the plan.
assert.equal(planSetupHref('https://app.example/', 'parent', ['services', 'community']), 'https://app.example/onboarding?from=hub&for=child&need=services')
assert.equal(planSetupHref('https://app.example', 'self_advocate', []), 'https://app.example/onboarding?from=hub&for=self')
assert.equal(planSetupHref('https://app.example', 'professional', null), 'https://app.example/onboarding?from=hub&for=work')
// A caregiver is asked in the app; nothing made up is passed on.
assert.equal(planSetupHref('https://app.example', 'caregiver', ['sensory']), 'https://app.example/onboarding?from=hub&need=sensory')
assert.equal(planSetupHref('https://app.example', '__proto__', ['x']), 'https://app.example/onboarding?from=hub')
assert.equal(planSetupHref('https://app.example', null, undefined), 'https://app.example/onboarding?from=hub')

console.log('thenPlan: all passed')
