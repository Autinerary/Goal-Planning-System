import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'

const calls = []
let own = false, auth = { Authorization: 'Bearer x' }, answer = { written: 3 }
const modules = {
  './backendAuth': { backendAuthHeaders: async () => auth },
  './backendTimeout': { fetchWithTimeout: async (url, init) => { calls.push([url, JSON.parse(init.body)]); if (answer instanceof Error) throw answer; return new Response(JSON.stringify(answer)) } },
  './localModel': { loadOwnModel: () => ({ enabled: own }) },
  './preferences': { loadPreferences: () => ({ languageStyle: 'person' }) },
}
function load() {
  const { outputText } = ts.transpileModule(readFileSync(new URL('./stepLines.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } })
  const lib = {}
  new Function('exports', 'require', 'process', outputText)(lib, id => modules[id], { env: { NEXT_PUBLIC_API_URL: 'https://api.example' } })
  return lib
}
const plan = (tasks, extra) => ({ id: 'p1', agentResponses: [{ agentId: 'path_planning', result: { tasks } }], ...extra })
const old = { name: 'Complete and celebrate: Join a support group' }
const starter = { name: 'Pick two groups that could suit you', general: true }
const written = { name: 'Email the group about listening first' }

test('only a plan with lines nobody wrote needs them, and not again at once', () => {
  const { needsStepLines } = load()
  const now = Date.parse('2026-12-26T12:00:00Z')
  for (const [p, expected] of [
    [null, false], [{}, false], [plan([]), false], [plan([written]), false], [plan([written, old]), true], [plan([starter]), true],
    [plan([starter], { stepLines: { triedAt: '2026-12-26T11:55:00Z' } }), false], [plan([starter], { stepLines: { triedAt: '2026-12-26T11:45:00Z' } }), true],
    [plan([old], { stepLines: { triedAt: '2026-12-26T11:55:00Z' } }), true], [plan([{ name: 'Create action plan' }]), false],
  ]) assert.equal(needsStepLines(p, now), expected, JSON.stringify(p))
})

test('asked once a visit, never for someone on their own model or signed out, and a failure changes nothing', async () => {
  let { writeStepLines } = load()
  assert.equal(await writeStepLines(plan([old])), true)
  assert.equal(await writeStepLines(plan([old])), false)
  assert.deepEqual(calls, [['https://api.example/api/paths/me/step-lines', { languageStyle: 'person' }]])
  assert.equal(await writeStepLines(plan([written], { id: 'p2' })), false)
  own = true
  assert.equal(await writeStepLines(plan([old], { id: 'p3' })), false)
  own = false; auth = {}
  assert.equal(await writeStepLines(plan([old], { id: 'p4' })), false)
  assert.equal(calls.length, 1)
  auth = { Authorization: 'Bearer x' }
  for (const [id, a] of [['p5', { written: 0 }], ['p6', new Error('offline')]]) {
    answer = a
    assert.equal(await writeStepLines(plan([old], { id })), false)
  }
})
