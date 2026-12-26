import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import * as age from './age.ts'
import { dateKey } from './dayTheme.ts'

test('the access failure is distinct from goal validation and guardian approval', () => {
  const detail = 'A valid date of birth is required.'
  assert.equal(age.goalAccessError(403, detail), 'birth-date')
  assert.equal(age.goalAccessError(422, detail), null)
  assert.match(age.goalAccessError(403, 'Legal guardian approval is required.'), /guardian/)
  for (const d of ['0000-01-10', '2001-02-29', '3000-01-01', ['2000-01-01']]) assert.equal(age.computeAge(d), null)
  assert.equal(age.computeAge('2008-12-25', new Date(2026, 11, 24)), 17)
  assert.equal(age.computeAge('2008-12-25', new Date(2026, 11, 25)), 18)
  const late = new Date(2026, 11, 25, 23, 59, 59)
  assert.equal(age.computeAge('2026-12-25', late), 0)
  assert.equal(age.computeAge('2026-12-26', late), null)
})

test('an earlier setup answer does not replace the date check for another plan', () => {
  const legacy = { has_completed_onboarding: true, ageConfirmation: 'adult' }
  assert.equal(age.birthDateState({ user_metadata: legacy }), 'missing')
  for (const source of ['app_metadata', 'user_metadata']) {
    const state = fields => age.birthDateState({ user_metadata: legacy, [source]: fields })
    assert.equal(state({ managed_by_guardian: true }), 'managed')
    assert.equal(state({ date_of_birth: '2001-02-29' }), 'review')
    assert.equal(state({ date_of_birth: dateKey() }), 'review')
    assert.equal(state({ date_of_birth: '2000-02-29' }), 'adult')
  }
  assert.equal(age.birthDateState({ app_metadata: { date_of_birth: dateKey() },
    user_metadata: { date_of_birth: '1995-01-01' } }), 'review')
})

test('an older account can add an adult birth date once; no account switching or managed changes', async () => {
  const owner = 'legacy'
  let user = null
  const writes = []
  const deps = {
    'next/server': { NextResponse: Response }, '@/lib/age': age, '@/lib/legal': { TERMS_VERSION: 'test' },
    '@/lib/supabase/server': { createServerSupabase: () => ({ auth: { getUser: () => ({ data: { user } }) } }) },
    '@/lib/supabase/admin': { createAdminClient: () => ({
      auth: { admin: { updateUserById(id, attrs) { writes.push(id); Object.assign(user, attrs); return { data: { user } } } } },
      from: () => ({ upsert: async () => ({}) }),
    }) },
  }
  const route = {}
  const src = readFileSync(new URL('../app/api/auth/complete-profile/route.ts', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
  new Function('require', 'exports', outputText)(id => deps[id], route)
  const submit = (dateOfBirth = '2000-01-01') => route.POST({ json: async () => ({ owner, dateOfBirth }) })
  assert.equal((await submit()).status, 401)
  user = { id: 'other' }
  const mismatch = await submit()
  assert.equal(mismatch.status, 409)
  assert.equal((await mismatch.json()).code, undefined)
  for (const key of ['app_metadata', 'user_metadata']) {
    user = { id: owner, [key]: { managed_by_guardian: true } }; assert.equal((await submit()).status, 403)
    user = { id: owner, [key]: { date_of_birth: '2019-07-01' } }
    const existingChild = await submit()
    assert.equal(existingChild.status, 409)
    assert.equal((await existingChild.json()).code, undefined)
  }
  user = { id: owner, app_metadata: { provider: 'anonymous' } }; assert.equal((await submit()).status, 403)
  user = { id: owner, user_metadata: { has_completed_onboarding: true } }
  assert.equal((await route.POST({ json: async () => ({ dateOfBirth:'2000-01-01' }) })).status, 409)
  assert.deepEqual(writes, [])
  assert.equal((await submit('2001-02-29')).status, 400)
  // At 23:45 in Toronto the UTC day may already be tomorrow: that is a
  // future-date error, not a valid underage date in the local calendar.
  assert.equal((await submit(dateKey())).status, 403)
  assert.deepEqual(await (await submit()).json(), { ok: true, owner })
  assert.equal(user.app_metadata.date_of_birth, '2000-01-01')
  const replay = await submit('1991-03-18')
  assert.equal(replay.status, 409)
  assert.deepEqual(await replay.json(), { owner, code: 'already_saved', error: 'Your date of birth is already saved.' })
  assert.deepEqual(writes, [owner])
})

test('goal drafts require the editor owner even during a browser account transition', async () => {
  const src = readFileSync(new URL('./backendAuth.ts', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
  const auth = {}
  let result = { data: { session: { user: { id: 'legacy' }, access_token: 'synthetic' } } }
  const client = { createClient: () => ({ auth: { getSession: async () => result } }) }
  new Function('require', 'exports', outputText)(id => { assert.equal(id, './supabase/client'); return client }, auth)
  assert.deepEqual(await auth.backendAuthHeaders('legacy'), { Authorization: 'Bearer synthetic' })
  assert.deepEqual(await auth.backendAuthHeaders(), { Authorization: 'Bearer synthetic' })
  for (const owner of ['', 'other']) {
    assert.deepEqual(await auth.backendAuthHeaders(owner), {})
    assert.equal(await auth.backendToken(owner), null)
  }
  for (const bad of [{ ...result, error: {} }, { data: { session: null } }, { data: { session: { access_token: 'synthetic' } } }]) {
    result = bad
    assert.deepEqual(await auth.backendAuthHeaders('legacy'), {})
  }
})