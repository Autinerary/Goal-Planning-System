import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { conversationRequest, conversationResult } from './assistantConversation.ts'

test('a failed attempt is not a pair, and a retry submits the question exactly once', () => {
  for (const [status, data, note] of [
    [503, { reply: 'offline' }, /unavailable/], [200, { failed: true, reply: 'not sent' }, /unavailable/],
    [200, { reply: '  ' }, /unavailable/], [200, null, /unavailable/], [401, {}, /sign in/], [429, {}, /limit/],
    [200, { noAi: true }, /No-AI/],
  ]) {
    const result = conversationResult(status, data, 'retry')
    assert.equal(result.exchange, undefined)
    assert.match(result.notice, note)
    assert.equal(result.off, !!data?.noAi)
  }
  assert.deepEqual(conversationRequest([], 'retry'), [{ role: 'user', content: 'retry' }])
})

test('only complete genuine pairs are sent; safety-only displays and labels stay local', () => {
  const history = []
  const care = conversationResult(200, { model: 'test', reply: 'Support', safety: { care: true } }, 'private')
  assert.equal(care.exchange[1].ai.model, 'test')
  assert.deepEqual(conversationRequest(care.exchange, 'next'), [{ role: 'user', content: 'next' }])
  for (let i = 0; i < 7; i++) {
    const { exchange } = conversationResult(200, { model: 'test', reply: `A${i}` }, `Q${i}`)
    assert.equal(exchange[1].ai.model, 'test')
    history.push(...exchange)
  }
  for (const safety of [{ care: true }, { dropped: true }]) {
    const { exchange } = conversationResult(200, { safety, reply: 'local' }, 'not history')
    assert.ok(exchange.every(m => m.local && !m.ai))
    assert.equal(exchange[1].care, !!safety.care)
    history.push(...exchange)
  }
  assert.deepEqual(conversationRequest(history, 'next'), [
    ...[2, 3, 4, 5, 6].flatMap(n => [{ role: 'user', content: `Q${n}` }, { role: 'assistant', content: `A${n}` }]),
    { role: 'user', content: 'next' },
  ])
})

test('locally recognized care is shown once and not replayed even without the server flag', () => {
  const phrases = JSON.parse(readFileSync(new URL('../../backend/tests/crisis_phrases.json', import.meta.url), 'utf8'))
  const model = { model: 'fixture', reply: 'A reply' }
  const next = { role: 'user', content: 'New question' }
  for (const text of phrases.care) {
    for (const safety of [undefined, { by: 'google', care: false }, { by: 'google', care: true }]) {
      const { exchange } = conversationResult(200, { ...model, safety }, text)
      assert.equal(exchange[0].care, true)
      assert.equal(exchange.filter(turn => turn.care).length, 1)
      assert.equal(exchange[1].ai.model, model.model)
      assert.deepEqual(conversationRequest(exchange, next.content), [next])
    }
  }
  for (const text of phrases.not_care) {
    const { exchange } = conversationResult(200, model, text)
    assert.ok(!exchange.some(turn => turn.care))
    assert.deepEqual(conversationRequest(exchange, next.content), [
      { role: 'user', content: text }, { role: 'assistant', content: model.reply }, next,
    ])
  }
})