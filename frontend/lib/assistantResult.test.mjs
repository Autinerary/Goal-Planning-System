import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { assistantResult } from './assistantResult.ts'
import * as children from './childAccount.ts'

test('a missing answer is observable, but no text, identity or upstream detail reaches alerts', async t => {
  const old = process.env.ASSISTANT_ALERT_WEBHOOK_URL
  t.after(() => { if (old === undefined) delete process.env.ASSISTANT_ALERT_WEBHOOK_URL; else process.env.ASSISTANT_ALERT_WEBHOOK_URL = old })
  process.env.ASSISTANT_ALERT_WEBHOOK_URL = 'https://example.invalid/test-hook'
  const log = t.mock.method(console, 'error', () => {})
  const send = t.mock.method(globalThis, 'fetch', async () => new Response('ok'))
  const result = (data, status = 200) => assistantResult('Hurtle', Response.json(data, { status }))
  const success = { reply: 'private', model: 'example', safety: { by: 'rules', care: true } }
  assert.deepEqual((await (await result(success)).json()).safety, success.safety)
  assert.ok((await (await result({ noAi: true, configured: false })).json()).noAi)
  // A child's account (lib/childAccount.ts) is told why, not to turn a switch off.
  const child = await (await result({ noAi: true, childAccount: true, configured: false, reply: 'from the server' })).json()
  assert.deepEqual(child, { noAi: true, childAccount: true, reply: 'AI chat isn’t available on accounts for people under 18.' })
  assert.equal((await result({}, 429)).status, 429)
  assert.equal(send.mock.callCount(), 0)
  for (const r of [await result({ reply: 'Sorry — I couldn’t respond just now. Please try again.' }),
    await result({ reply: '  ' }), await result(null), await result({ detail: 'private' }, 503),
    await result({ failed: true, reply: 'private' }), await assistantResult('Hurtle', 'connection')]) {
    assert.equal(r.status, 503)
    assert.equal((await r.json()).failed, true)
  }
  assert.equal(send.mock.callCount(), 1)
  assert.equal(log.mock.callCount(), 6)
  assert.match(send.mock.calls[0].arguments[1].body, /assistant_unavailable app=Hurtle reason=no_reply/)
  assert.doesNotMatch(JSON.stringify(log.mock.calls.map(c => c.arguments)), /private|test-hook|couldn/)
})

test('both web routes enforce No-AI, issue one bounded request and handle unusable answers', async t => {
  const sent = []
  let blocked = true
  let response = () => Response.json({ reply: 'Start here', model: 'synthetic' })
  const log = t.mock.method(console, 'error', () => {})
  const auth = {
    getUser: async () => ({ data: { user: { id: 'synthetic' } } }),
    getSession: async () => ({ data: { session: { user: { id: 'synthetic' }, access_token: 'test-only' } } }),
  }
  const client = () => ({ auth })
  const deps = {
    'next/server': { NextResponse: Response }, '@/lib/assistantResult': { assistantResult },
    '@/lib/childAccount': children,
    '@/lib/supabase/server': { createClient: client, createServerSupabase: client },
    '@/lib/noAiServer': { noAiFor: async () => blocked, childWithoutAi: () => false }, '@/lib/aboutMe': {},
  }
  const previous = process.env.ASSISTANT_ALERT_WEBHOOK_URL
  delete process.env.ASSISTANT_ALERT_WEBHOOK_URL
  t.after(() => { if (previous !== undefined) process.env.ASSISTANT_ALERT_WEBHOOK_URL = previous })
  for (const app of ['frontend', 'servicehub-mvp']) {
    const source = readFileSync(new URL(`../../${app}/app/api/assistant/chat/route.ts`, import.meta.url), 'utf8')
    const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } })
    const route = {}
    new Function('exports', 'require', 'process', 'fetch', outputText)(route, id => deps[id],
      { env: { NEXT_PUBLIC_API_URL: 'https://backend.invalid/' } }, (url, options) => {
        sent.push({ url, body: JSON.parse(options.body), signal: options.signal })
        return response()
      })
    const llm_config = { model: 'synthetic', effort: 'high' }
    const ask = () => route.POST({ json: async () => ({ messages: [{ role: 'user', content: 'private' }],
      context: 'private', agent: { name: 'Architect' }, llm_config, deadline_ms: 1 }) })
    blocked = true
    sent.length = 0
    assert.ok((await (await ask()).json()).noAi)
    assert.equal(sent.length, 0)
    blocked = false
    response = () => Response.json({ reply: 'Start here', model: 'synthetic' })
    const start = Date.now()
    assert.equal((await (await ask()).json()).reply, 'Start here')
    assert.equal(sent[0].url, 'https://backend.invalid/api/assistant/chat')
    assert.ok(sent[0].body.deadline_ms >= start + 130000 && sent[0].body.deadline_ms <= Date.now() + 130000)
    assert.ok(sent[0].signal instanceof AbortSignal)
    assert.deepEqual(sent[0].body.llm_config, app === 'frontend' ? llm_config : undefined)
    response = () => new Response('not JSON')
    assert.equal((await ask()).status, 503)
    response = () => { throw new Error('private') }
    assert.equal((await ask()).status, 503)
    assert.equal(sent.length, 3)
  }
  assert.equal(log.mock.callCount(), 4)
  assert.doesNotMatch(JSON.stringify(log.mock.calls.map(c => c.arguments)), /private|Architect|not JSON/)
})

test('ResourceHub production origin stays pinned, with no anonymous, managed or cross-account chat', async t => {
  const source = readFileSync(new URL('../../servicehub-mvp/app/api/assistant/chat/route.ts', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
  const env = { VERCEL_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: 'servicehub-six.vercel.app' }
  let user = { id: 'reader' }, session = { user, access_token: 'test-only' }
  const deps = {
    'next/server': { NextResponse: Response }, '@/lib/assistantResult': { assistantResult }, '@/lib/childAccount': children,
    '@/lib/supabase/server': { createClient: () => ({ auth: { getUser: () => ({data:{user}}), getSession: () => ({data:{session}}) } }) },
    '@/lib/noAiServer': { noAiFor: () => false, childWithoutAi: children.childsAccount },
  }
  const route = {}, sent = []
  t.mock.method(console, 'error', () => {})
  const old = process.env.ASSISTANT_ALERT_WEBHOOK_URL
  delete process.env.ASSISTANT_ALERT_WEBHOOK_URL
  t.after(() => { if (old !== undefined) process.env.ASSISTANT_ALERT_WEBHOOK_URL = old })
  new Function('exports', 'require', 'process', 'fetch', outputText)(route, id => deps[id], { env }, async (url, options) => {
    assert.equal(options.redirect, 'error')
    assert.equal(options.headers.Authorization, 'Bearer test-only')
    sent.push(url)
    return Response.json({ reply: 'Pick one step', model: 'gemini-flash-lite' })
  })
  const ask = () => route.POST({ json: async () => ({ messages: [{ role: 'user', content: 'An example' }] }) })
  assert.equal((await (await ask()).json()).model, 'gemini-flash-lite')
  env.VERCEL_ENV = 'preview'
  assert.equal((await ask()).status, 503)
  for (const bad of ['http://host.invalid', 'https://host.invalid/path', 'http://localhost:8000']) {
    env.BACKEND_URL = bad
    assert.equal((await ask()).status, 503)
  }
  env.BACKEND_URL = 'https://staging.invalid/api/'
  assert.equal((await ask()).status, 200)
  user = { id: 'reader', app_metadata: { managed_by_guardian: true } }
  assert.equal((await (await ask()).json()).childAccount, true)
  user = { id: 'another' }
  assert.equal((await ask()).status, 401)
  session = null
  assert.equal((await ask()).status, 401)
  assert.deepEqual(sent, ['https://goal-planning-app-mup2.onrender.com/api/assistant/chat', 'https://staging.invalid/api/assistant/chat'])
})