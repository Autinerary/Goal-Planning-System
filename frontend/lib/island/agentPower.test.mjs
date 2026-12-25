// Run from frontend/: node --experimental-strip-types lib/island/agentPower.test.mjs
//
// The model and power level each robot shows (lib/island/agentPower.ts): the person's choice, what the server can
// serve, their own model, No-AI mode; and no power level where there is no writing model.
import assert from 'node:assert/strict'
import { register } from 'node:module'

register('data:text/javascript,' + encodeURIComponent(
  'export async function resolve(s, c, next) { try { return await next(s, c) } catch (e) { ' +
  'if (s.startsWith(".") && !/\\.[a-z]+$/.test(s)) return next(s + ".ts", c); throw e } }'))
const { agentPower, agentPowers, withEffort, WRITES } = await import('./agentPower.ts')

const KEYS = ['pattern_recognition', 'path_planning', 'tool_recommendation', 'calendar_optimization', 'reflection_analysis', 'adaptation']
const catalogue = {
  models: [
    { id: 'gpt-4o-mini', label: 'GPT-4o mini', provider_label: 'OpenAI', description: 'Fast and inexpensive.', available: true },
    { id: 'gpt-4o', label: 'GPT-4o', provider_label: 'OpenAI', description: 'Stronger.', available: true },
    { id: 'claude-opus', label: 'Claude Opus', provider_label: 'Anthropic', description: 'Highest-capability.', available: false },
  ],
  efforts: [
    { id: 'low', label: 'Low', description: 'Short.' },
    { id: 'medium', label: 'Medium', description: 'Balanced.' },
    { id: 'high', label: 'High', description: 'Thorough.' },
  ],
  default_model: 'gpt-4o-mini',
  default_effort: 'medium',
}
const base = { prefs: { effort: 'medium', agents: {} }, catalogue, own: { enabled: false, model: 'llama3.2:3b' }, noAi: false }

// Nothing chosen: the server's default, at Medium, for the four that write.
for (const key of KEYS.filter((k) => WRITES[k])) {
  const p = agentPower(key, base)
  assert.equal(p.model, 'GPT-4o mini', key)
  assert.equal(p.maker, 'OpenAI')
  assert.equal(p.power, 2)
  assert.equal(p.powerWord, 'Medium')
  assert.equal(p.tunable, true)
}
// The two that don't write have no power level, and say why.
const explorer = agentPower('pattern_recognition', base)
assert.equal(explorer.kind, 'embedding')
assert.equal(explorer.model, 'text-embedding-ada-002')
assert.equal(explorer.power, 0)
assert.equal(explorer.tunable, false)
assert.match(explorer.about, /writes nothing/)
// With Google's models on, its embedding model is Google's; without the server's list, that is what we say too.
const google = { ...base, catalogue: { ...catalogue, default_model: 'gemini-flash-lite', models: [
  { id: 'gemini-flash-lite', label: 'Gemini 3.5 Flash-Lite', provider_label: 'Google', description: 'Fast.', available: true },
  ...catalogue.models.map((m) => ({ ...m, available: false }))] } }
for (const ctx of [google, { ...base, catalogue: null }]) {
  assert.equal(agentPower('pattern_recognition', ctx).model, 'gemini-embedding-001')
  assert.equal(agentPower('pattern_recognition', ctx).maker, 'Google')
}
assert.equal(agentPower('path_planning', google).model, 'Gemini 3.5 Flash-Lite')
// Someone who had chosen a model that is gone now gets the default, by name.
assert.equal(agentPower('path_planning', { ...google, prefs: { model: 'gpt-4o', effort: 'medium', agents: {} } }).model, 'Gemini 3.5 Flash-Lite')
// The Observer writes with a model (it reads journal entries), with its own power level like the other four.
const observer = agentPower('reflection_analysis', { ...base, prefs: { effort: 'medium', agents: { reflection_analysis: { effort: 'low' } } } })
assert.equal(observer.kind, 'cloud')
assert.equal(observer.model, 'GPT-4o mini')
assert.equal(observer.power, 1)
assert.equal(observer.tunable, true)

// One for everything, and one agent of its own at High.
const chosen = { ...base, prefs: { model: 'gpt-4o', effort: 'low', agents: { path_planning: { model: 'gpt-4o-mini', effort: 'high' } } } }
assert.equal(agentPower('tool_recommendation', chosen).model, 'GPT-4o')
assert.equal(agentPower('tool_recommendation', chosen).power, 1)
assert.equal(agentPower('path_planning', chosen).model, 'GPT-4o mini')
assert.equal(agentPower('path_planning', chosen).power, 3)
assert.equal(agentPower('path_planning', chosen).powerWord, 'High')

// A choice the server can't serve: it uses its default, so that's what is shown.
const stale = { ...base, prefs: { effort: 'medium', agents: { adaptation: { model: 'claude-opus' } } } }
assert.equal(agentPower('adaptation', stale).model, 'GPT-4o mini')
const gone = { ...base, prefs: { model: 'no-such-model', effort: 'medium', agents: {} } }
assert.equal(agentPower('adaptation', gone).model, 'GPT-4o mini')

// The server keeps every prompt on our own model (PRIVATE_MODE), whatever was chosen.
const ours = { ...base, catalogue: { ...catalogue, private_mode: 'prefer', models: [...catalogue.models, { id: 'private', label: 'Autinerary’s own model', provider_label: 'Autinerary’s own model', description: 'On a server we run.', available: true }] }, prefs: chosen.prefs }
assert.equal(agentPower('path_planning', ours).model, 'Autinerary’s own model')
assert.equal(agentPower('path_planning', ours).kind, 'ours')
assert.equal(agentPower('path_planning', ours).short, 'Our own model')
assert.equal(agentPower('path_planning', ours).power, 3, 'the effort still applies')
const required = { ...base, catalogue: { ...catalogue, private_mode: 'require' } }
assert.equal(agentPower('path_planning', required).kind, 'off')
assert.equal(agentPower('path_planning', required).power, 0)
// An older server that doesn't say: the choice as before.
assert.equal(agentPower('path_planning', { ...base, catalogue: { ...catalogue } }).model, 'GPT-4o mini')

// Their own model on: the four that write run on it; Pattern Recognition sends nothing, so it pauses.
const own = { ...base, own: { enabled: true, model: 'llama3.2:3b' } }
for (const key of KEYS.filter((k) => WRITES[k])) {
  const p = agentPower(key, own)
  assert.equal(p.model, 'llama3.2:3b')
  assert.equal(p.kind, 'device')
  assert.equal(p.power, 0)
  assert.equal(p.powerWord, 'Set on your device')
}
assert.equal(agentPower('pattern_recognition', own).kind, 'off')
assert.equal(agentPower('pattern_recognition', own).short, 'Paused')

// No-AI mode: no model for anyone.
for (const p of agentPowers(KEYS, { ...base, noAi: true })) {
  assert.equal(p.kind, 'off')
  assert.equal(p.power, 0)
  assert.equal(p.model, 'No AI')
}

// The server's list couldn't be fetched: the choice by name, or "our default model", never a guess.
assert.equal(agentPower('path_planning', { ...base, catalogue: null }).model, 'Our default model')
assert.equal(agentPower('path_planning', { ...base, catalogue: null, prefs: { model: 'claude-sonnet', effort: 'high', agents: {} } }).model, 'Claude Sonnet')
assert.equal(agentPower('path_planning', { ...base, catalogue: null, prefs: { model: 'claude-sonnet', effort: 'high', agents: {} } }).powerWord, 'High')

// Changing one agent's power keeps everything else.
const next = withEffort(chosen.prefs, 'calendar_optimization', 'high')
assert.deepEqual(next.agents.calendar_optimization, { effort: 'high' })
assert.deepEqual(next.agents.path_planning, { model: 'gpt-4o-mini', effort: 'high' })
assert.equal(next.model, 'gpt-4o')
assert.equal(withEffort(next, 'path_planning', 'low').agents.path_planning.model, 'gpt-4o-mini')

console.log('island agent power: all checks pass')
