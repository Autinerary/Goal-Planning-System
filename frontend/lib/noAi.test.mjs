// No-AI mode in the app (lib/noAi.ts): "a toggle that no information is going through the AI".
// The switch, the person's own model, voices on the device, and a list of every place in this app's code that sends
// words to a model, each behind the guard: a new one fails here until it is guarded and listed.
//   node --experimental-strip-types lib/noAi.test.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { NO_AI_KEY, NO_AI_CHANGES, NO_AI_REFUSED, noAiOn, localVoice } from './noAi.ts'
import { loadOwnModel, noAiInStorage, askOwnModel, NO_AI_OWN_MODEL } from './localModel.ts'

const here = (p) => new URL(p, import.meta.url)
const read = (p) => fs.readFileSync(here(p), 'utf8')

// ── The switch ──
assert.equal(noAiOn({ noAi: true }), true)
for (const prefs of [{}, { noAi: false }, { noAi: 'true' }, { noAi: 1 }, null, undefined, 'noAi', []]) assert.equal(noAiOn(prefs), false, JSON.stringify(prefs))
assert.equal(NO_AI_KEY, 'noAi')
assert.ok(NO_AI_CHANGES.length >= 6 && NO_AI_CHANGES.every((c) => c.title && c.text))
// One name for it in all three code bases, and the same refusal from the backend.
assert.ok(read('../../backend/core/no_ai.py').includes(`PREFERENCE = "${NO_AI_KEY}"`), 'the backend reads the same key')
assert.ok(read('../../servicehub-mvp/lib/noAi.ts').includes(`export const NO_AI_KEY = '${NO_AI_KEY}'`), 'ResourceHub reads the same key')
assert.ok(read('../../backend/core/no_ai.py').includes(NO_AI_REFUSED.replace('’', "'")), 'the backend refuses in the same words')
assert.ok(read('./preferences.ts').includes('noAi?: boolean'))

// ── The person's own model is a model too ──
const storage = (items) => ({ getItem: (k) => (k in items ? items[k] : null), setItem() {}, removeItem() {} })
const ownOn = JSON.stringify({ enabled: true, baseUrl: 'http://localhost:11434', model: 'llama3.2:3b' })
assert.ok(read('./localModel.ts').includes(`const PREFERENCES_KEY = '${read('./preferences.ts').match(/const LS_KEY = '([^']+)'/)[1]}'`), 'the same storage key as lib/preferences.ts')
assert.equal(loadOwnModel(storage({ 'autinerary.ownModel.v1': ownOn })).enabled, true)
assert.equal(loadOwnModel(storage({ 'autinerary.ownModel.v1': ownOn, autinerary_preferences: JSON.stringify({ noAi: true }) })).enabled, false, 'off in No-AI mode, whatever was saved')
assert.equal(loadOwnModel(storage({ 'autinerary.ownModel.v1': ownOn, autinerary_preferences: JSON.stringify({ noAi: false }) })).enabled, true)
assert.equal(loadOwnModel(storage({ 'autinerary.ownModel.v1': ownOn, autinerary_preferences: 'not json' })).enabled, true)
assert.equal(noAiInStorage(storage({ autinerary_preferences: JSON.stringify({ noAi: true }) })), true)
assert.equal(noAiInStorage(storage({ autinerary_preferences: JSON.stringify({ noAi: 'true' }) })), false)
assert.equal(noAiInStorage(null), false)
// The last step before words leave the page for a model refuses in No-AI mode, before any request is made.
{
  const model = read('./localModel.ts')
  const ask = model.slice(model.indexOf('export async function askOwnModel'))
  assert.ok(ask.indexOf('if (noAiInStorage()) throw new Error(NO_AI_OWN_MODEL)') > 0 && ask.indexOf('if (noAiInStorage()) throw new Error(NO_AI_OWN_MODEL)') < ask.indexOf('fetchFn('), 'askOwnModel checks before it sends')
  globalThis.window = { localStorage: storage({ autinerary_preferences: JSON.stringify({ noAi: true }) }) }
  let sent = 0
  await assert.rejects(() => askOwnModel({ enabled: true, baseUrl: 'http://localhost:11434', model: 'llama3.2:3b', runtime: 'ollama', browserModel: 'x', thinking: 'off', thinks: false }, { system: 's', user: 'what they typed' }, async () => { sent++; return new Response('{}') }), new RegExp(NO_AI_OWN_MODEL.slice(0, 20)))
  assert.equal(sent, 0, 'nothing was sent')
  delete globalThis.window
}

// ── Reading aloud: only a voice on this device ──
const voices = [
  { name: 'Google US English', lang: 'en-US', localService: false },
  { name: 'Samantha', lang: 'en-US', localService: true },
  { name: 'Amélie', lang: 'fr-CA', localService: true },
  { name: 'Daniel', lang: 'en-GB', localService: true },
]
assert.equal(localVoice(voices, 'en-CA').name, 'Samantha')
assert.equal(localVoice(voices, 'fr').name, 'Amélie')
assert.equal(localVoice(voices, 'en', 'Daniel').name, 'Daniel', 'the chosen voice, when it is on the device')
assert.equal(localVoice(voices, 'fr', 'Daniel').name, 'Amélie', 'but not one that can’t speak the language they read the app in now')
assert.equal(localVoice(voices, 'en', 'Google US English').name, 'Samantha', 'never the online one')
assert.equal(localVoice(voices, 'de').name, 'Samantha', 'any local voice before none')
assert.equal(localVoice([voices[0]], 'en'), null, 'no voice on this device: nothing is read aloud')
{
  const speech = read('./speech.ts')
  assert.ok(speech.includes('if (noAiOn(prefs)) {') && speech.includes('localVoice(window.speechSynthesis.getVoices()'), 'lib/speech.ts uses it in No-AI mode')
}

// ── Every way to a model from this app's servers ──
// Files under app/ and lib/ that name a model service, or ask through the one that does (lib/cloudAi.ts). Each is
// listed with the guard that stands in front of it: in the file itself, or in the only route that calls it.
const SENDS = /api\.openai\.com|\/v1\/chat\/completions|\/v1\/responses|\/v1\/images|\/v1\/moderations|\/v1\/embeddings|generativelanguage|aiplatform|api\.anthropic\.com|\baskCloud(?:ForJson)?\(/
const CLIENT = 'lib/cloudAi.ts'
const GUARDS = {
  'app/api/help/chat/route.ts': { guard: 'await noAiHere()' },
  'app/api/bulk-import/parse/route.ts': { guard: 'await noAiFor(supabase, user.id)' },
  'app/api/calendar/extract-photo/route.ts': { guard: 'await noAiFor(supabase, user.id)' },
  'app/api/me/ideal-self/route.ts': { guard: 'await noAiHere()' },
  'app/api/me/plan-words/route.ts': { guard: 'await noAiFor(supabase, user.id)' },
  'lib/contactLookup.ts': { caller: 'app/api/me/signups/lookup/route.ts', guard: 'await noAiFor(admin, user.id)', before: 'lookUpContact(' },
  'lib/formMapper.ts': { caller: 'app/api/me/signups/request/route.ts', guard: 'map: noAi ? undefined : mapFields', uses: 'mapFields' },
}
const root = fileURLToPath(here('../'))
const relative = (file) => path.relative(root, file).split(path.sep).join('/')
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const full = path.join(dir, e.name)
  if (e.isDirectory()) return ['node_modules', '.next'].includes(e.name) ? [] : walk(full)
  return /\.(ts|tsx)$/.test(e.name) && !/\.test\./.test(e.name) ? [full] : []
})
const sources = [...walk(path.join(root, 'app')), ...walk(path.join(root, 'lib'))]
const found = sources.filter((f) => SENDS.test(fs.readFileSync(f, 'utf8'))).map(relative).filter((f) => f !== CLIENT)
// Pages and notes that only name the service in words (the privacy page, a comment) don't send anything.
const TALKS_ABOUT_IT = found.filter((f) => !/fetch\(|new OpenAI|\.create\(|askCloud/.test(fs.readFileSync(path.join(root, f), 'utf8')))
const sending = found.filter((f) => !TALKS_ABOUT_IT.includes(f))
assert.deepEqual(sending.filter((f) => !(f in GUARDS)), [], 'a new file sends words to a model: guard it, then list it in lib/noAi.test.mjs')
for (const [file, g] of Object.entries(GUARDS)) {
  const guarded = fs.readFileSync(path.join(root, g.caller || file), 'utf8')
  assert.ok(guarded.includes(g.guard), `${g.caller || file} lost its No-AI guard`)
  if (!g.caller) {
    // The guard comes before the request to the model.
    const send = guarded.search(/fetch\(\s*['"`]https:\/\/api\.openai\.com|askCloud(?:ForJson)?\(/)
    assert.ok(send > 0 && guarded.indexOf(g.guard) < send, `${file}: the guard comes before the request`)
  } else {
    if (g.before) assert.ok(guarded.indexOf(g.guard) < guarded.indexOf(g.before), `${g.caller}: the guard comes before ${g.before}`)
    // And nothing else in the app calls it.
    const name = g.uses || g.before.replace('(', '')
    const users = sources.filter((f) => new RegExp(`\\b${name}\\b`).test(fs.readFileSync(f, 'utf8'))).map(relative).filter((f) => f !== file)
    assert.deepEqual(users, [g.caller], `only ${g.caller} uses ${name}`)
  }
}
// Google's model isn't for people under 18 (lib/childAccount.ts): wherever Gemini may answer, a child's account is
// refused before the request, in the same place as No-AI mode. Sign me up isn't open to them at all.
{
  const refused = {
    'app/api/help/chat/route.ts': "off === 'child'",
    'app/api/bulk-import/parse/route.ts': "if (childWithoutAi(user)) return noAiRefusal('child')",
    'app/api/calendar/extract-photo/route.ts': "if (childWithoutAi(user)) return noAiRefusal('child')",
    'app/api/me/plan-words/route.ts': "if (childWithoutAi(user)) return noAiRefusal('child')",
    'lib/formMapper.ts': null,
  }
  const asks = found.filter((f) => /\baskCloud(?:ForJson)?\(/.test(fs.readFileSync(path.join(root, f), 'utf8'))).sort()
  assert.deepEqual(asks, Object.keys(refused).sort(), 'a new file asks our cloud model: refuse a child’s account first, then list it here')
  for (const [file, words] of Object.entries(refused)) {
    if (!words) continue
    const source = fs.readFileSync(path.join(root, file), 'utf8')
    assert.ok(source.indexOf(words) > 0 && source.indexOf(words) < source.search(/\baskCloud(?:ForJson)?\(/), `${file}: a child’s account is refused first`)
  }
  assert.ok(read('./signups.ts').includes('managed'), 'Sign me up asks whether a guardian manages the account')
  assert.ok(read('./noAiServer.ts').includes("return childWithoutAi(user) ? 'child' : false"))
  assert.ok(read('../app/api/me/preferences/route.ts').includes('childWithoutAi(user) && { childAccount: true }'), 'the browser is told, so chat is off there')
  assert.ok(read('../app/context/usePreferences.ts').includes('chatAllowed = !server.noAi && !json.childAccount'))
}
// The assistant goes through the backend, which refuses too; the app's own route stops first.
{
  const chat = read('../app/api/assistant/chat/route.ts')
  assert.ok(chat.indexOf('await noAiFor(supabase, user.id)') > 0 && chat.indexOf('await noAiFor(supabase, user.id)') < chat.indexOf('fetch(`${BACKEND}/api/assistant/chat`'), 'the assistant route stops before the backend')
  assert.ok(read('../app/api/recommendations/route.ts').includes('noAi ? { ...body, noAi: true } : body'), 'ResourceHub is told when the person is in No-AI mode')
}
// Turning it on is saved as a real boolean, and takes their vectors out.
{
  const route = read('../app/api/me/preferences/route.ts')
  assert.ok(route.includes("typeof patch[NO_AI_KEY] !== 'boolean'"))
  assert.ok(route.includes("from('pattern_user_embeddings').delete()") && route.includes("from('user_embeddings').delete()"))
}
// The pages that are AI all the way through show a note in their place.
for (const page of ['assistant', 'agents', 'settings/models', 'bulk-import']) {
  assert.ok(read(`../app/${page}/layout.tsx`).includes('<NoAiGate'), `app/${page} is behind the gate`)
}

// Listening to speech (the browser's service) is off in both places that do it.
{
  const listeners = sources.filter((f) => /webkitSpeechRecognition/.test(fs.readFileSync(f, 'utf8'))).map(relative).sort()
  assert.deepEqual(listeners, ['app/components/FirstRunIntro.tsx', 'app/components/VoiceNavigation.tsx'], 'a new place listens to speech: turn it off in No-AI mode, then list it here')
  assert.ok(read('../app/components/VoiceNavigation.tsx').includes('&& !noAiOn(prefs)'))
  assert.ok(read('../app/components/FirstRunIntro.tsx').includes('!noAi &&'))
}

// The Privacy Policy describes it, in the short version, where AI is explained, and among your choices.
{
  const privacy = read('../app/privacy/page.tsx').replaceAll('\r\n', '\n')
  assert.equal(privacy.split('No-AI mode').length - 1, 3, 'three mentions in the policy')
  assert.ok(privacy.includes('If we can’t tell whether it is on, we treat\n                it as on.') || privacy.includes('we treat it as on'), 'the policy says what happens when the switch can’t be read')
}

// Setup offers it before the first plan is written.
assert.ok(read('../app/onboarding/page.tsx').includes('<NoAiChoice />'))

console.log('noAi: all checks passed')
