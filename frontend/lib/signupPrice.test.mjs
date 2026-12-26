import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import * as react from 'react'
import * as jsx from 'react/jsx-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import * as age from './age.ts'
import * as child from './childAccount.ts'

// Use the real signup callback, browser sender and API. No Next server, dotenv,
// provider, payment service or database connection is needed for these tests.
function load(file, deps, env = {}, fetch) {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, { fileName: file, compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } })
  const exports = {}
  new Function('exports', 'require', 'process', 'fetch', outputText)(exports, id => {
    assert.ok(Object.hasOwn(deps, id), `unexpected dependency: ${id}`)
    return deps[id]
  }, { env }, fetch)
  return exports
}

const enabled = { NEXT_PUBLIC_SIGNUP_PRICE_RESEARCH: 'on' }
const price = (env = enabled, fetch) => load('./signupPrice.ts', { './billing': load('./billing.ts', {}, env) }, env, fetch)
const answer = monthlyUsd => ({ version: 1, monthlyUsd, consent: true })
const adult = id => ({ id, created_at: new Date(Date.now() - 60_000).toISOString(), app_metadata: { date_of_birth: '1992-01-02' } })
const site = 'https://hurtle.test'

function fixture(env = enabled) {
  const rows = new Map()
  const state = { user: adult('alice'), failure: '', accessed: [] }
  const db = { from(table) {
    state.accessed.push(table)
    let id, op = 'read', data
    const execute = () => {
      if (state.failure === 'db') return { error: { message: 'sensitive database details' } }
      if (state.failure === 'throw') throw new Error('sensitive database details')
      const prior = rows.get(id)
      if (op === 'insert') {
        if (prior) return { error: { code: '23505' } }
        rows.set(id, data)
      }
      if (op === 'delete') rows.delete(id)
      let row = op === 'insert' ? data : prior
      if (state.failure === 'owner') row = { ...row, user_id: 'other' }
      if (state.failure === 'value') row = { ...row, monthly_usd: 100 }
      if (state.failure === 'version') row = { ...row, consent_version: 3 }
      return { data: op === 'delete' ? (row ? [row] : []) : row ?? null }
    }
    return {
      select() { return this }, eq(key, val) { if (key === 'user_id') id = val; return this },
      insert(value) { op = 'insert'; data = value; id = value.user_id; return this },
      delete() { op = 'delete'; return this }, single: execute, maybeSingle: execute,
      then(resolve) { resolve(execute()) },
    }
  } }
  const api = load('../app/api/me/signup-price/route.ts', {
    '@/lib/supabase/server': { createServerSupabase: () => ({ auth: { getUser: () => ({ data: { user: state.user }, error: state.authError }) } }) },
    '@/lib/supabase/admin': { createAdminClient: () => db },
    '@/lib/age': age, '@/lib/childAccount': child, '@/lib/signupPrice': price(env),
  })
  async function call(method, input, extraHeaders = {}) {
    const headers = { 'x-hurtle-owner': state.user?.id ?? '', 'x-withdraw': 'signup-price', origin: site, 'content-type': 'application/json', ...extraHeaders }
    const body = typeof input === 'string' || input instanceof Uint8Array ? input : JSON.stringify(input)
    const response = await api[method](new Request(`${site}/api/me/signup-price`, { method, headers, body }))
    assert.match(response.headers.get('cache-control'), /private, no-store/)
    const result = await response.json()
    assert.doesNotMatch(JSON.stringify(result), /sensitive database details/)
    return { status: response.status, ...result }
  }
  return { call, state, rows }
}

test('no implied price or consent; fixed USD/month version and first 24 hours only', () => {
  const { validPrice, signupWindow, consentedPrice, SIGNUP_PRICES } = price()
  assert.deepEqual(SIGNUP_PRICES, [5, 10, 20])
  for (const amount of [0, 5, 10, 20]) assert.equal(consentedPrice(answer(amount)), amount)
  for (const amount of [null, undefined, '', '0', '5', false, true, NaN, Infinity, [], [10], {}, 5.1, -5, 1, 15, 30]) {
    assert.equal(validPrice(amount), false)
    assert.equal(consentedPrice(answer(amount)), null)
  }
  const now = Date.parse('2026-12-25T10:31:00Z')
  for (const [delta, allowed] of [[1, false], [0, true], [-86_399_999, true], [-86_400_000, false]]) {
    assert.equal(signupWindow(new Date(now + delta).toISOString(), now), allowed)
  }
  for (const bad of [null, now, 'not a date', []]) assert.equal(signupWindow(bad, now), false)
})

test('the registration callback confirms the created, signed-in and session user without adding survey fields to auth', async () => {
  const claims = [], requests = [], signIns = []
  let signInId = 'new', sessionId = 'new'
  const signInWithPassword = async input => {
    signIns.push(Object.keys(input).sort())
    return { data: { user: { id: signInId }, session: { user: { id: sessionId } } } }
  }
  const auth = load('../app/context/AuthContext.tsx', {
    react, 'react/jsx-runtime': jsx, 'next/navigation': { useRouter: () => ({}), usePathname: () => '/signup' },
    '@/lib/supabase/client': { createClient: () => ({ auth: { signInWithPassword } }) },
    '@/lib/age': age,
    '@/lib/personalData': { claimBrowserFor: owner => claims.push(owner) },
    '@/lib/achievements': {}, '@/lib/checkin': {}, '@/lib/serviceHub': {}, '@/lib/wakeBackend': {}, '@/lib/afterSignIn': {}, '@/lib/funnel': {},
  }, {}, async (url, options) => {
    requests.push([url, Object.keys(JSON.parse(options.body)).sort()])
    return Response.json({ user: { id: 'new' } })
  })
  let signup
  function Consumer() { signup = auth.useAuth().signup; return null }
  renderToStaticMarkup(createElement(auth.AuthProvider, null, createElement(Consumer)))
  const submit = () => signup('tester@example.invalid', 'synthetic', 'Test', '1992-01-02')
  assert.deepEqual(await submit(), { success: true, owner: 'new' })
  signInId = sessionId = 'other'
  assert.equal((await submit()).success, false)
  signInId = 'new'
  assert.equal((await submit()).success, false)
  assert.deepEqual(claims, ['new'])
  assert.deepEqual(requests, Array(3).fill(['/api/auth/signup', ['dateOfBirth', 'email', 'name', 'password']]))
  assert.deepEqual(signIns, Array(3).fill(['email', 'password']))
})

test('the browser sends only an agreed answer to its own endpoint; failures are not retried', async () => {
  const sent = []
  const send = async (url, options) => {
    sent.push([url, options]); if (sent.length === 1) throw new Error('offline')
    return Response.json({}, { status: 503 })
  }
  const api = price(enabled, send)
  for (const draft of [null, { monthlyUsd: 20, consent: false }, { monthlyUsd: 10 }, answer(''), answer(null)]) await api.sendSignupPrice('alice', draft)
  await api.sendSignupPrice(undefined, answer(10))
  for (const env of [{}, { ...enabled, NEXT_PUBLIC_PAYMENTS: 'on' }, { ...enabled, NEXT_PUBLIC_PAYWALL: 'on' }]) {
    await price(env, send).sendSignupPrice('alice', answer(5))
    assert.equal((await fixture(env).call('POST', answer(5))).status, 403)
  }
  assert.equal(sent.length, 0)
  for (const amount of [10, 0]) await api.sendSignupPrice('alice', { ...answer(amount), extra: 'not sent' })
  assert.equal(sent.length, 2)
  for (const [i, [url, options]] of sent.entries()) {
    assert.equal(url, '/api/me/signup-price')
    assert.deepEqual(JSON.parse(options.body), answer([10, 0][i]))
    assert.deepEqual(options.headers, { 'Content-Type': 'application/json', 'x-hurtle-owner': 'alice' })
    assert.equal(options.credentials, 'same-origin'); assert.equal(options.redirect, 'error')
    assert.equal(options.keepalive, true); assert.equal(options.cache, 'no-store')
  }
})

test('no access on a mismatched session; only a newly registered independent adult can submit', async () => {
  const { state, call } = fixture()
  const user = adult('alice')
  for (const method of ['GET', 'POST', 'DELETE']) {
    for (const bad of [null, { ...user, is_anonymous: true }, { ...user, app_metadata: { ...user.app_metadata, provider: 'anonymous' } }]) {
      state.user = bad; assert.equal((await call(method)).status, 401)
    }
    state.user = user; state.authError = { code: 'expired' }
    assert.equal((await call(method)).status, 401); state.authError = null
    assert.equal((await call(method, undefined, { 'x-hurtle-owner': 'bob' })).status, 409)
    if (method !== 'GET') assert.equal((await call(method, undefined, { origin: 'https://other.test' })).status, 403)
  }
  assert.equal((await call('DELETE', undefined, { 'x-withdraw': '' })).status, 403)
  for (const changes of [
    { app_metadata: {}, user_metadata: user.app_metadata }, { app_metadata: { date_of_birth: '2000-02-30' } },
    { app_metadata: { ...user.app_metadata, managed_by_guardian: true } }, { user_metadata: { managed_by_guardian: true } },
    { app_metadata: { date_of_birth: '2021-09-01' } }, { created_at: '2001-01-02' }, { created_at: null },
  ]) {
    state.user = { ...user, ...changes }; assert.equal((await call('POST', answer(10))).status, 403)
  }
  assert.deepEqual(state.accessed, [])
})

test('exact schema, origin, encoding and byte limit; never accept a client currency, owner or timestamp', async () => {
  const { state, call } = fixture(), valid = answer(5)
  assert.equal((await call('POST', valid, { 'content-type': 'text/plain' })).status, 400)
  for (const bad of [undefined, null, {}, [valid], '{', new Uint8Array([0xff]), { consent: true, monthlyUsd: 5 },
    { ...valid, version: 2 }, { ...valid, consent: 'true' }, { ...valid, consent: false }, { ...valid, monthlyUsd: 25 },
    { ...valid, currency: 'CAD' }, { ...valid, interval: 'year' }, { ...valid, user_id: 'bob' }, { ...valid, consented_at: '2026-01-01' },
    JSON.stringify(valid).padEnd(257)]) assert.equal((await call('POST', bad)).status, 400)
  assert.deepEqual(state.accessed, [])
  assert.equal((await call('POST', JSON.stringify(valid).padEnd(256), { 'content-type': 'application/json; charset=UTF-8' })).status, 201)
})

test('one answer per owner, including zero; no replacement on retry; withdrawal survives flag and eligibility changes', async () => {
  const { state, call, rows } = fixture()
  for (const [owner, amount] of [['a', 5], ['b', 10], ['c', 20], ['d', 0]]) {
    state.user = adult(owner)
    assert.deepEqual(await call('GET'), { status: 200, owner, monthlyUsd: null })
    assert.deepEqual(await call('POST', answer(amount)), { status: 201, owner, monthlyUsd: amount })
    assert.equal((await call('POST', answer(20))).status, 409)
    assert.deepEqual(await call('GET'), { status: 200, owner, monthlyUsd: amount })
    assert.deepEqual(rows.get(owner), { user_id: owner, monthly_usd: amount, consent_version: 1 })
  }
  assert.deepEqual([...new Set(state.accessed)], ['signup_price_interest'])
  state.user = { id: 'd', app_metadata: { managed_by_guardian: true } }
  assert.deepEqual(await call('DELETE'), { status: 200, owner: 'd', monthlyUsd: null })
  assert.deepEqual([...rows.keys()], ['a', 'b', 'c'])
  const off = fixture({})
  off.rows.set('alice', { ...rows.get('a'), user_id: 'alice' })
  assert.equal((await off.call('GET')).monthlyUsd, 5)
  assert.equal((await off.call('DELETE')).status, 200)
  assert.equal(off.rows.size, 0)
})

test('unavailable reads, failed writes and bad receipts never claim a save or a missing answer', async () => {
  for (const failure of ['throw', 'db', 'owner', 'value', 'version']) {
    const { state, call } = fixture()
    state.failure = failure
    for (const method of ['POST', 'GET', ...(['owner', 'throw', 'db'].includes(failure) ? ['DELETE'] : [])]) {
      assert.deepEqual(await call(method, method === 'POST' ? answer(10) : undefined),
        { status: 503, error: 'Could not confirm your pricing answer.' })
    }
  }
})