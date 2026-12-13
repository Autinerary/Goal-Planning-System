// Setup starts in ResourceHub, then the plan (lib/hubFirst.ts): who is sent, who stays, and what goes along.
//   node --experimental-strip-types lib/hubFirst.test.mjs
import assert from 'node:assert/strict'
import { startsInHub, hubSetupDone, hubSetupPath, answersFromHub, hasPlanIntent } from './hubFirst.ts'

const fresh = { on: true, metadata: { full_name: 'Priya' }, managed: false, fromHub: false, alreadySent: false, hasDraft: false, hasIntent: false }

// A new account starts in ResourceHub.
assert.equal(startsInHub(fresh), true)
assert.equal(startsInHub({ ...fresh, metadata: null }), true)

// Everyone else stays: switched off, back from ResourceHub, sent once already, part-way through, came to plan
// one thing, a child's account, has a plan, skipped setup, or did ResourceHub's setup before.
assert.equal(startsInHub({ ...fresh, on: false }), false)
assert.equal(startsInHub({ ...fresh, fromHub: true }), false)
assert.equal(startsInHub({ ...fresh, alreadySent: true }), false)
assert.equal(startsInHub({ ...fresh, hasDraft: true }), false)
assert.equal(startsInHub({ ...fresh, hasIntent: true }), false)
assert.equal(startsInHub({ ...fresh, managed: true }), false)
assert.equal(startsInHub({ ...fresh, metadata: { has_completed_onboarding: true } }), false)
assert.equal(startsInHub({ ...fresh, metadata: { setup_skipped: true } }), false)
assert.equal(startsInHub({ ...fresh, metadata: { resourcehub_needs: [] } }), false)
assert.equal(startsInHub({ ...fresh, metadata: { resourcehub_needs: ['services'] } }), false)
// Only the real values count: a string "true" or a non-list is not an answer.
assert.equal(startsInHub({ ...fresh, metadata: { has_completed_onboarding: 'true', resourcehub_needs: 'services' } }), true)

assert.equal(hubSetupDone({ resourcehub_needs: [] }), true)
assert.equal(hubSetupDone({}), false)
assert.equal(hubSetupDone(undefined), false)

// ResourceHub's setup, then the plan; "Start here" answers go along as ResourceHub's own ids.
assert.equal(hubSetupPath(), '/onboarding?then=plan')
assert.equal(hubSetupPath({ for: 'child', need: 'services' }), '/onboarding?then=plan&role=parent&need=services')
assert.equal(hubSetupPath({ for: 'self', need: null }), '/onboarding?then=plan&role=self_advocate')
assert.equal(hubSetupPath({ for: 'work' }), '/onboarding?then=plan&role=professional')
// Allies and "not sure yet" have no role there; a need that isn't an id is dropped.
assert.equal(hubSetupPath({ for: 'ally', need: 'school_work' }), '/onboarding?then=plan&need=school_work')
assert.equal(hubSetupPath({ for: 'unsure', need: '<script>' }), '/onboarding?then=plan')
assert.equal(hubSetupPath({ for: '__proto__', need: 'a&then=x' }), '/onboarding?then=plan')

// Back from ResourceHub.
assert.deepEqual(answersFromHub('?from=hub&for=child&need=services'), { fromHub: true, for: 'child', need: 'services' })
assert.deepEqual(answersFromHub('?from=hub'), { fromHub: true, for: null, need: null })
assert.deepEqual(answersFromHub('?for=child'), { fromHub: false, for: 'child', need: null })
assert.deepEqual(answersFromHub('?from=hub&for=Child%20&need=../x'), { fromHub: true, for: null, need: null })
assert.deepEqual(answersFromHub(''), { fromHub: false, for: null, need: null })

// Links that mean "I came to plan this".
assert.equal(hasPlanIntent('?goal=Learn%20to%20swim&area=health'), true)
assert.equal(hasPlanIntent('?step=3'), true)
assert.equal(hasPlanIntent('?from=setup-reminder'), true)
assert.equal(hasPlanIntent('?from=hub&for=child'), false)
assert.equal(hasPlanIntent(''), false)
assert.equal(hasPlanIntent('?utm_source=newsletter'), false)

console.log('hubFirst: all checks passed')
