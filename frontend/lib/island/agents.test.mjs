// Run from frontend/: node --experimental-strip-types lib/island/agents.test.mjs
//
// What the island's robots say (lib/island/agents.ts): only what that agent did for this plan, and what it does
// when it has nothing to say. Never a made-up number.
import assert from 'node:assert/strict'
import { register } from 'node:module'

register('data:text/javascript,' + encodeURIComponent(
  'export async function resolve(s, c, next) { try { return await next(s, c) } catch (e) { ' +
  'if (s.startsWith(".") && !/\\.[a-z]+$/.test(s)) return next(s + ".ts", c); throw e } }'))
const { agentNotes, agentLabel, ISLAND_AGENTS } = await import('./agents.ts')

const base = { slices: {}, steps: 0, done: 0, areas: 0, hubHref: 'https://hub.example/', now: new Date('2026-12-21T12:00:00Z') }

// The cast: the prototype's order and names, each with a real agent behind it.
assert.deepEqual(ISLAND_AGENTS.map((a) => a.name), ['Explorer', 'Architect', 'Scout', 'Timekeeper', 'Observer', 'Engineer'])
assert.deepEqual(ISLAND_AGENTS.map((a) => a.key), ['pattern_recognition', 'path_planning', 'tool_recommendation', 'calendar_optimization', 'reflection_analysis', 'adaptation'])
assert.equal(new Set(ISLAND_AGENTS.map((a) => a.prop)).size, 6)

// No plan yet: every robot says what it does, none claims anything.
{
  const notes = agentNotes(base)
  assert.deepEqual(notes.map((n) => n.bubble), ['Looking at paths like yours', 'Making your plan', 'Finds tools for you', 'Plans your week', 'Reads your journal', 'Watching your pace'])
  assert.ok(notes.every((n) => n.says === null), JSON.stringify(notes.map((n) => n.says)))
  assert.equal(notes[2].action.href, 'https://hub.example/')
  assert.equal(notes[2].action.external, true)
}

// A real plan: counts come from the plan, words from the agents.
{
  const notes = agentNotes({
    ...base,
    steps: 12, done: 4, areas: 3,
    current: { id: 'm5', n: 5, name: 'Write a short résumé' },
    slices: {
      pattern_recognition: { patterns: [{ insight: 'People like you started with one class.' }, {}] },
      path_planning: { tasks: [] },
      tool_recommendation: { recommendations: { m5: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], m6: [{ name: 'D' }] } },
      calendar_optimization: { schedule: [{ date: '2026-12-21', tasks: [{ id: 't1', name: 'Draft' }, { id: 't2', name: 'Edit' }] }, { date: '2026-12-22', tasks: [{ id: 't1', name: 'Draft' }] }] },
      reflection_analysis: { insight: 'Mornings go better for you.' },
    },
    payload: { lastAdaptation: { explanation: 'Made step 5 smaller after a slow week.' }, updatedAt: '2026-12-03T10:00:00Z' },
  })
  assert.equal(notes[0].bubble, '2 patterns found')
  assert.equal(notes[0].says, 'People like you started with one class.')
  assert.equal(notes[1].bubble, 'Step 5 is next')
  assert.equal(notes[1].says, '12 steps in 3 life areas, 4 done so far.')
  assert.equal(notes[2].bubble, '3 picks for step 5')
  assert.equal(notes[2].says, '3 services and tools picked for “Write a short résumé”, ranked by how well they fit you.')
  // A task on two days counts once.
  assert.equal(notes[3].bubble, '2 tasks this week')
  assert.equal(notes[4].bubble, 'Has a note for you')
  assert.equal(notes[4].says, 'Mornings go better for you.')
  assert.equal(notes[5].bubble, 'Changed your plan on 3 Dec')
  assert.equal(notes[5].says, 'Made step 5 smaller after a slow week.')
  assert.equal(agentLabel(3, notes[3]), 'Timekeeper, your Calendar Optimization agent: 2 tasks this week')
}

// Every step done; one pick; one task: words agree in number.
{
  const notes = agentNotes({
    ...base, steps: 1, done: 1, areas: 1, current: null,
    slices: { calendar_optimization: { schedule: [{ date: '2026-12-21', tasks: [{ id: 't1', name: 'Rest' }] }] } },
  })
  assert.equal(notes[1].bubble, 'Every step is done')
  assert.equal(notes[1].says, '1 step, 1 done so far.')
  assert.equal(notes[3].bubble, '1 task this week')
  // Scout has nothing for a step that isn't there.
  assert.equal(notes[2].bubble, 'Finds tools for you')
}

console.log('island agents: all checks pass')
