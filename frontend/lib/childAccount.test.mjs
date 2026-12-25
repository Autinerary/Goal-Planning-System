// Run from frontend/: node --experimental-strip-types lib/childAccount.test.mjs
// Whose account is a child's (lib/childAccount.ts), as the backend decides it (backend/tests/test_gemini.py).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { CHILD_NO_AI, childsAccount } from './childAccount.ts'

const now = new Date(2026, 11, 25)   // 25 December 2026
const by = (app, user) => childsAccount({ app_metadata: app, user_metadata: user }, now)

for (const none of [null, undefined, {}, { app_metadata: null }]) assert.equal(childsAccount(none, now), false)
assert.equal(by({ managed_by_guardian: true }), true)
assert.equal(by({}, { managed_by_guardian: true }), true)
assert.equal(by({}, { date_of_birth: '2015-04-02' }), true)
assert.equal(by({}, { date_of_birth: '1990-04-02' }), false)
// The day they turn 18.
assert.equal(by({}, { date_of_birth: '2008-12-25' }), false)
assert.equal(by({}, { date_of_birth: '2008-12-26' }), true)
// What our server wrote counts before what the person can change.
assert.equal(by({ date_of_birth: '2012-01-01' }, { date_of_birth: '1990-01-01' }), true)
assert.equal(by({ date_of_birth: '1990-01-01' }, { date_of_birth: '2012-01-01' }), false)
// A date nobody can read isn't a child's.
for (const odd of ['', 'soon', '12/04/2015', 7, null]) assert.equal(by({}, { date_of_birth: odd }), false, String(odd))

// The same words as the backend's.
const server = readFileSync(new URL('../../backend/core/child_accounts.py', import.meta.url), 'utf8')
assert.ok(server.includes(`UNAVAILABLE = "${CHILD_NO_AI.replaceAll('’', "'")}"`))

console.log('childAccount: ok')
