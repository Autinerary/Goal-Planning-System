// Run from frontend/: node --experimental-strip-types lib/cloudAi.test.mjs
// The way to a cloud model (lib/cloudAi.ts), with a stand-in for the network: Google when its key is set, else
// OpenAI; an answer that can't be read is asked for once more; nothing sent or received is logged.
import assert from 'node:assert/strict'
import { askCloud, askCloudForJson, cloudAiReady, plain, usesGoogle } from './cloudAi.ts'

for (const name of Object.keys(process.env)) if (/^(OPENAI|GOOGLE)_/.test(name)) delete process.env[name]
const logged = []
// Not Node's own warnings, which Node 22 prints through console.error.
for (const how of ['log', 'warn', 'error']) console[how] = (...words) => /^\(node:/.test(words[0]) || logged.push(words.join(' '))
const say = process.stdout.write.bind(process.stdout)
const allowed = []
const timeout = AbortSignal.timeout.bind(AbortSignal)
AbortSignal.timeout = (ms) => { allowed.push(ms); return timeout(ms) }
// No waiting in tests.
const wait = globalThis.setTimeout
globalThis.setTimeout = (work) => wait(work, 0)

let sent = []
/** Answer the calls in turn; the last answer is repeated. */
const answers = (...list) => {
  sent = []
  globalThis.fetch = async (url, init) => {
    sent.push({ url, headers: init.headers, body: JSON.parse(init.body), signal: init.signal })
    const next = list[Math.min(sent.length, list.length) - 1]
    if (next instanceof Error) throw next
    return next instanceof Response ? next.clone() : Response.json(next)
  }
}
const words = (content, finish_reason = 'stop') => ({ choices: [{ finish_reason, message: { role: 'assistant', content } }] })
const question = [{ role: 'user', content: 'secret words' }]

// Nobody set up.
assert.equal(cloudAiReady(), false)

// OpenAI, as before.
process.env.OPENAI_API_KEY = 'openai-key'
assert.equal(cloudAiReady(), true)
assert.equal(usesGoogle(), false)
answers(words(' Hello '))
assert.equal(await askCloud(question, { maxTokens: 50, temperature: 0.2 }), 'Hello')
assert.equal(sent[0].url, 'https://api.openai.com/v1/chat/completions')
assert.deepEqual(sent[0].headers, { 'Content-Type': 'application/json', Authorization: 'Bearer openai-key' })
assert.deepEqual(sent[0].body, { model: 'gpt-4o-mini', messages: question, max_tokens: 50, temperature: 0.2 })
assert.ok(sent[0].signal instanceof AbortSignal, 'it can’t hang')
// A model chosen by name, and the next one when it has been retired.
answers(new Response('The model `old` does not exist', { status: 404 }), words('ok'))
assert.equal(await askCloud(question, { maxTokens: 50, openaiModel: 'old' }), 'ok')
assert.deepEqual(sent.map((s) => s.body.model), ['old', 'gpt-4o-mini'])
// Its JSON mode writes objects only, so a list is asked for in words.
answers(words('{"a":1}'))
await askCloudForJson(question, 'object', { maxTokens: 50 })
assert.deepEqual(sent[0].body.response_format, { type: 'json_object' })
answers(words('```json\n[1, 2]\n```'))
assert.deepEqual(await askCloudForJson(question, 'list', { maxTokens: 50 }), [1, 2])
assert.equal(sent[0].body.response_format, undefined)

// Markdown's marks are taken out of words people read (the same cases as the backend's tests/test_gemini.py), not data.
const written = '### First steps\n*   **Write it down:** two *or* three words.\n* Call [the line](https://a.ca/b).\n**One *small* thing** first.\n1.  **9-8-8**, any time'
answers(words(written))
assert.equal(await askCloud(question, { maxTokens: 50 }), 'First steps\n- Write it down: two or three words.\n- Call the line (https://a.ca/b).\nOne small thing first.\n1.  9-8-8, any time')
for (const kept of ['What a sh**ty day, f**k it', '2 * 3 * 4 and 5*6*7', '- a list\n- already plain', 'a * b', '#1 on the list']) assert.equal(plain(kept), kept)
answers(words('{"phrase": "**now**"}'))
assert.deepEqual(await askCloudForJson(question, 'object', { maxTokens: 50 }), { phrase: '**now**' })

// It writes more slowly, so it gets longer.
allowed.length = 0
answers(words('ok'))
await askCloud(question, { maxTokens: 50, timeoutMs: 10_000 })
assert.deepEqual(allowed, [20_000])

// Google, once its key is there, whether or not OpenAI's still is.
process.env.GOOGLE_VERTEX_API_KEY = 'google-key'
assert.equal(usesGoogle(), true)
answers(words('Hi'))
assert.equal(await askCloud(question, { maxTokens: 50, openaiModel: 'gpt-4o' }), 'Hi')
assert.equal(sent[0].url, 'https://aiplatform.us.rep.googleapis.com/v1/projects/autinerary-ai/locations/us/endpoints/openapi/chat/completions')
assert.deepEqual(sent[0].headers, { 'Content-Type': 'application/json', 'x-goog-api-key': 'google-key' }, 'and no Authorization header')
assert.equal(sent[0].body.model, 'google/gemini-3.5-flash-lite')
answers(words('[{"name":"Dentist"}]'))
assert.deepEqual(await askCloudForJson(question, 'list', { maxTokens: 50 }), [{ name: 'Dentist' }])
assert.deepEqual(sent[0].body.response_format, { type: 'json_object' }, 'its JSON mode can write a list')
allowed.length = 0
await askCloud(question, { maxTokens: 50, timeoutMs: 10_000 })
await askCloud(question, { maxTokens: 50 })
assert.deepEqual(allowed, [10_000, 15_000])
delete process.env.OPENAI_API_KEY
assert.equal(cloudAiReady(), true)

// An answer with no words in it isn't an error.
for (const empty of [{ choices: [] }, {}, { choices: [{ finish_reason: 'length' }] }, words(null)]) {
  answers(empty)
  assert.equal(await askCloud(question, { maxTokens: 50 }), '')
}
// JSON that can't be read, or isn't the shape asked for: once more, then null.
answers(words('{"a": "she said "hi""}'), words('{"a": "ok"}'))
assert.deepEqual(await askCloudForJson(question, 'object', { maxTokens: 50 }), { a: 'ok' })
assert.deepEqual(sent.map((s) => s.body.max_tokens), [50, 50])
answers(words('[{"name": "Den', 'length'), words('[]'))
assert.deepEqual(await askCloudForJson(question, 'list', { maxTokens: 50 }), [])
assert.deepEqual(sent.map((s) => s.body.max_tokens), [50, 100], 'cut off: twice the room')
for (const wrong of ['nonsense', '[1]', 'null', '7', '']) {
  answers(words(wrong))
  assert.equal(await askCloudForJson(question, 'object', { maxTokens: 50 }), null, wrong)
  assert.equal(sent.length, 2)
}
answers(words('{"items": []}'))
assert.equal(await askCloudForJson(question, 'list', { maxTokens: 50 }), null)

// Busy or down for a moment: once more. Refused: not again. What failed is said without anyone's words.
answers(new Response('busy', { status: 429 }), words('ok'))
assert.equal(await askCloud(question, { maxTokens: 50 }), 'ok')
const stalled = new DOMException('The operation was aborted due to timeout', 'TimeoutError')
answers(stalled, words('ok'))
assert.equal(await askCloud(question, { maxTokens: 50 }), 'ok')
answers(stalled)
await assert.rejects(askCloud(question, { maxTokens: 50 }), { name: 'TimeoutError' })
assert.equal(sent.length, 2)
answers(new Response('down', { status: 503 }))
await assert.rejects(askCloud(question, { maxTokens: 50 }), /^Error: the model answered 503$/)
assert.equal(sent.length, 2)
answers(new Response('bad key google-key secret words', { status: 401 }))
await assert.rejects(askCloudForJson(question, 'object', { maxTokens: 50 }), /^Error: the model answered 401$/)
assert.equal(sent.length, 1)

assert.deepEqual(logged, [], 'nothing is logged here')
say('cloudAi: ok\n')
