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
  assert.deepEqual(notes.map((n) => n.bubble), ['Try another approach', 'Waiting for a goal to plan', 'Finds tools for you', 'Plans your week', 'Waiting for your journal', 'Watching your pace'])
  assert.ok(notes.every((n) => n.says === null), JSON.stringify(notes.map((n) => n.says)))
  assert.equal(notes[2].action.href, 'https://hub.example/')
  assert.equal(notes[2].action.external, true)
  // Nobody has done anything yet, so nobody leaves home; the two that need you say so.
  assert.deepEqual(notes.map((n) => n.status), ['ready', 'waiting', 'ready', 'ready', 'waiting', 'ready'])
  assert.ok(notes.every((n) => n.workAt === null))
  assert.deepEqual(notes[1].action, { label: 'Make my plan', href: '/onboarding' })
}

// A real plan: counts come from the plan, words from the agents.
{
  const notes = agentNotes({
    ...base,
    steps: 12, done: 4, areas: 3,
    current: { id: 'm5', n: 5, name: 'Write a short résumé' },
    slices: {
      pattern_recognition: { explanation: 'Found 3 similar users with 2 success patterns', patterns: [{ insight: 'People like you started with one class.' }, {}] },
      path_planning: { tasks: [] },
      tool_recommendation: { recommendations: { m5: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], m6: [{ name: 'D' }] } },
      calendar_optimization: { schedule: [{ date: '2026-12-21', tasks: [{ id: 't1', name: 'Draft' }, { id: 't2', name: 'Edit' }] }, { date: '2026-12-22', tasks: [{ id: 't1', name: 'Draft' }] }] },
      reflection_analysis: { insight: 'Mornings go better for you.' },
    },
    payload: { lastAdaptation: { explanation: 'Made step 5 smaller after a slow week.' }, updatedAt: '2026-12-03T10:00:00Z' },
  })
  assert.equal(notes[0].bubble, 'Try another approach')
  assert.match(notes[0].says, /does not show/)
  assert.doesNotMatch(JSON.stringify(notes[0]), /similar users|patterns found|people like you|success patterns/i)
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
  // An old retrieval result is not a completed peer evidence search.
  assert.deepEqual(notes.map((n) => n.status), ['ready', 'done', 'done', 'done', 'done', 'done'])
  assert.deepEqual(notes.map((n) => n.workAt), [null, 'm5', 'm5', 'm5', null, 'm5'])
}

// Timekeeper goes to the step this week's first task is for, when that step is on the island.
{
  const cal = (milestoneId) => ({ calendar_optimization: { schedule: [{ date: '2026-12-21', tasks: [{ id: 't1', name: 'Call', milestoneId }] }] } })
  const at = (slices, stepIds) => agentNotes({ ...base, steps: 3, done: 0, areas: 1, current: { id: 'm1', n: 1, name: 'One' }, slices, stepIds })[3].workAt
  assert.equal(at(cal('m3'), ['m1', 'm2', 'm3']), 'm3')
  assert.equal(at(cal('gone'), ['m1', 'm2', 'm3']), 'm1', 'a task for a step that is not on the island: the step you are on')
  assert.equal(at(cal(null), ['m1', 'm2', 'm3']), 'm1')
  assert.equal(at({}, ['m1', 'm2', 'm3']), null, 'no week: it plans at home')
  // The step you're on, hidden under the clouds: nobody walks into the clouds.
  const notes = agentNotes({ ...base, steps: 3, done: 0, areas: 1, current: { id: 'm1', n: 1, name: 'One' }, slices: cal('m2'), stepIds: ['m2', 'm3'] })
  assert.equal(notes[1].workAt, null)
  assert.equal(notes[3].workAt, 'm2')
}

// An agent that can't work now stays home, says why, and shows as paused.
{
  const notes = agentNotes({
    ...base, steps: 2, done: 0, areas: 1, current: { id: 'm1', n: 1, name: 'One' },
    slices: { pattern_recognition: { patterns: [{}] } },
    paused: { pattern_recognition: 'Paused while your own model is on' },
  })
  assert.equal(notes[0].status, 'paused')
  assert.equal(notes[0].bubble, 'Paused while your own model is on')
  assert.equal(notes[0].workAt, null)
  assert.equal(notes[0].action.href, '/path-market')
  assert.equal(notes[1].status, 'done')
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
