// Run from servicehub-mvp/: node --experimental-strip-types lib/noAi.test.mjs
// No-AI mode in ResourceHub (lib/noAi.ts, lib/noAiServer.ts): the switch, and that every place in this code that
// reaches a model is one of those listed here, each with its guard in front. A new one fails until it is too.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { NO_AI_KEY, NoAiError, noAiOn } from './noAi.ts'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')

// ── The switch: one name in all three code bases ──
assert.equal(noAiOn({ noAi: true }), true)
for (const prefs of [{}, { noAi: false }, { noAi: 'true' }, { noAi: 1 }, null, undefined, []]) assert.equal(noAiOn(prefs), false, JSON.stringify(prefs))
assert.equal(NO_AI_KEY, 'noAi')
assert.ok(fs.readFileSync(path.join(root, '../frontend/lib/noAi.ts'), 'utf8').includes(`export const NO_AI_KEY = '${NO_AI_KEY}'`), 'the app writes the same key')
assert.ok(fs.readFileSync(path.join(root, '../backend/core/no_ai.py'), 'utf8').includes(`PREFERENCE = "${NO_AI_KEY}"`), 'the backend reads the same key')
assert.equal(new NoAiError().noAi, true)

// ── Every way to a model ──
// lib/cloudAi.ts is the way to a cloud model; the files that ask through it count as reaching one.
const SENDS = /chat\.completions\.create|api\.openai\.com|@xenova\/transformers|new OpenAI\(|\/v1\/moderations|\/v1\/embeddings|api\.anthropic\.com|generativelanguage|aiplatform|\baskCloud(?:ForJson)?\(/
const walk = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []).flatMap((e) => {
  const full = path.join(dir, e.name)
  if (e.isDirectory()) return ['node_modules', '.next'].includes(e.name) ? [] : walk(full)
  return /\.(ts|tsx)$/.test(e.name) && !/\.test\./.test(e.name) ? [full] : []
})
const sources = ['app', 'lib', 'components', 'hooks'].flatMap((d) => walk(path.join(root, d)))
const sending = sources.filter((f) => SENDS.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(root, f).split(path.sep).join('/')).sort()
assert.deepEqual(sending, ['lib/cloudAi.ts', 'lib/community/moderation.ts', 'lib/embeddings/generator.ts', 'lib/llm.ts'],
  'a new file reaches a model: put the guard in front (lib/noAiServer.ts), then list it in lib/noAi.test.mjs')

// lib/llm.ts: both completions go through one function, which asks first about No-AI mode, and about a child's
// account (Google's model isn't for people under 18: lib/childAccount.ts).
{
  const llm = read('lib/llm.ts')
  const ask = llm.slice(llm.indexOf('async function ask'), llm.indexOf('export const completeText'))
  const send = ask.indexOf('await send(')
  for (const guard of ['if (await viewerNoAi()) return null', 'if (await viewerIsChild()) return null']) {
    assert.ok(ask.indexOf(guard) > 0 && ask.indexOf(guard) < send, `${guard}, before the request`)
  }
  assert.equal(llm.match(/\baskCloud(?:ForJson)?\(/g).length, 2)
  assert.equal(llm.match(/\(await ask\(/g).length, 2, 'both completeText and completeJSON ask')
  // The assistant isn't shown to either. (The backend refuses both, with the crisis lines when they are needed.)
  assert.ok(read('app/api/assistant/chat/route.ts').includes('noAi: childWithoutAi(user) || await noAiFor(user.id)'))
}
// The model on our own server: one function runs it, and it asks first. Everything else goes through that function.
{
  const generator = read('lib/embeddings/generator.ts')
  const fn = generator.slice(generator.indexOf('export async function generateEmbedding'))
  assert.ok(fn.indexOf('if (await viewerNoAi()) throw new NoAiError()') > 0 && fn.indexOf('if (await viewerNoAi()) throw new NoAiError()') < fn.indexOf('await initEmbeddings()'))
  assert.equal(generator.split('await initEmbeddings()').length - 1, 1, 'only generateEmbedding runs the model')
  assert.equal(generator.split('await pipe(').length - 1, 1)
}
// The outside moderation service.
{
  const moderation = read('lib/community/moderation.ts')
  const fn = moderation.slice(moderation.indexOf('export async function reviewFlag'))
  assert.ok(fn.indexOf('.viewerNoAi()') > 0 && fn.indexOf('.viewerNoAi()') < fn.indexOf("fetch('https://api.openai.com/v1/moderations'"))
}
// Text that belongs to someone other than the viewer, and jobs with nobody present: asked by account.
{
  assert.ok(read('lib/agents/validation-agent/content-validator.ts').includes('!(await noAiFor(authorId))'), 'the content check asks about the author')
  assert.ok(read('lib/agents/validation-agent/index.ts').includes('validateContent(input.item, input.itemType, input.context?.userId)'))
  const jobs = read('lib/embeddings/background-jobs.ts')
  assert.ok(jobs.includes('if (await skipVectorFor(userId, { forget: true })) return'))
  assert.ok(jobs.includes('.submitted_by)) return'))
  const auto = read('lib/embeddings/auto-generate.ts')
  assert.equal(auto.split('skipVectorFor(').length - 1, 3, 'a person’s vector, and a listing’s two')
  assert.equal(read('app/api/embeddings/generate/route.ts').split('skipVectorFor(').length - 1, 2)
  assert.ok(read('app/api/onboarding/complete/route.ts').includes('await withNoAi('), 'the app’s forwarded request can say its person is in No-AI mode')
}
// If the switch can't be read, it counts as on; and an answer is kept for at most two seconds.
{
  const server = read('lib/noAiServer.ts')
  assert.ok(server.includes('let on = true') && server.includes('if (!error) on = noAiOn(data?.preferences)'))
  assert.ok(server.includes('const KEEP_MS = 2000'))
}

console.log('noAi: all passed')
