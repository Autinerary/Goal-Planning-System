// Run from frontend/: node --experimental-strip-types lib/raceRoads.test.mjs
import assert from 'node:assert/strict'
import { raceRoads, routeSteps, separateLanes } from './raceRoads.ts'
import { layoutStones } from './steppingStones.ts'

const step = (id, goal, raceId) => ({ id, goal, raceId })

// One goal: one race, all its steps.
let all = [step('a1', 'Learn a new language', 'race_0'), step('a2', 'Learn a new language', 'race_0')]
let r = raceRoads(all, all, { goals: ['Learn a new language'], races: [{ id: 'race_0', name: 'Learn a new language' }] })
assert.deepEqual(r.map((x) => [x.name, x.steps.length, x.later]), [['Learn a new language', 2, 0]])

// The case that broke (20 October 2026): two goals, a race list with one race
// matching neither, and race ids the race list doesn't have. Still two races.
all = [
  step('a1', 'Run a 5k', 'race_0'), step('a2', 'Run a 5k', 'race_0'),
  step('b1', 'Get a part-time job', 'race_1'), step('b2', 'Get a part-time job', 'race_1'), step('b3', 'Get a part-time job', 'race_1'),
]
r = raceRoads(all, all, { goals: ['run a 5K', 'Get a part-time job'], races: [{ id: 'race_x', name: 'Main Goal' }] })
assert.deepEqual(r.map((x) => [x.name, x.steps.length]), [['run a 5K', 2], ['Get a part-time job', 3]])

// Areas not open yet: counted as to come; a race with none visible is still listed.
r = raceRoads(all, all.slice(0, 2), { goals: ['Run a 5k', 'Get a part-time job'] })
assert.deepEqual(r.map((x) => [x.name, x.steps.length, x.later]), [['Run a 5k', 2, 0], ['Get a part-time job', 0, 3]])

// Steps with no goal text: grouped by race id, named from the race list.
all = [step('a1', '', 'race_0'), step('b1', '', 'race_1')]
r = raceRoads(all, all, { races: [{ id: 'race_0', name: 'Cook dinner twice a week' }] })
assert.deepEqual(r.map((x) => x.name), ['Cook dinner twice a week', 'Race 2'])

// Nothing at all to group by: one race.
r = raceRoads([{ id: 'x' }, { id: 'y' }], [{ id: 'x' }, { id: 'y' }], { goals: ['Feel calmer'] })
assert.deepEqual(r.map((x) => [x.name, x.steps.length]), [['Feel calmer', 2]])

// No steps: no races (the page says so).
assert.deepEqual(raceRoads([], []), [])
assert.deepEqual(separateLanes([]), [])

// One goal, four areas: the same 16 stops in parallel, not 16 cards on one road.
const areas = ['education', 'workplace', 'relationships', 'health']
const plan = Array.from({ length: 16 }, (_, i) => ({
  id: `m${i}`, name: `Step ${i + 1}`, area: areas[Math.floor(i / 4)], goal: 'Graduate university',
}))
const plot = (steps, ids = []) => layoutStones(steps, new Set(ids)).stones
const single = raceRoads(plan, plot(plan, ['m0']))
const lanes = separateLanes(single)
assert.deepEqual(lanes.map(l => l.area), areas)
assert.deepEqual(lanes.map(l => l.steps.length), [4, 4, 4, 4])
assert.deepEqual(lanes.flatMap(l => l.steps), single[0].steps)
assert.equal(lanes[0].steps[1].state, 'current')
assert.equal(lanes[1].steps[0].state, 'locked')
assert.equal(lanes[3].steps[3].n, 16)
const next = separateLanes(raceRoads(plan, plot(plan, ['m0', 'm1', 'm2', 'm3'])))
assert.equal(next[1].steps[0].state, 'current')
// A hidden area has a count, never fabricated or prematurely revealed stops.
const early = separateLanes(raceRoads(plan, plot(plan.slice(0, 4))), areas.slice(1).map(area => ({ area, label: area, count: 4 })))
assert.deepEqual(early.map(l => [l.steps.length, l.later]), [[4,0], [0,4], [0,4], [0,4]])
const two = [plan[0], { ...plan[1], goal: 'Constructor' }, plan[5]]
const byGoal = separateLanes(raceRoads(two, plot(two)))
assert.deepEqual(byGoal.map(l => [l.name, l.steps.map(s => s.id)]), [['Graduate university', ['m0', 'm5']], ['Constructor', ['m1']]])
assert.equal(separateLanes(raceRoads(plan.slice(0, 1), plot(plan.slice(0, 1))))[0].name, 'Graduate university')
const nested = [
  { name: 'First', milestones: [{ id: 'one' }, { id: '' }] },
  { id: 'r1', goal: 'Second', milestones: [{ id: 'two' }, { id: 'one' }] },
]
const old = routeSteps([], nested)
assert.deepEqual(old.map(m => [m.id, m.goal, m.raceId]), [['one', 'First', undefined], ['two', 'Second', 'r1']])
assert.deepEqual(raceRoads(old, old).map(road => road.name), ['First', 'Second'])
assert.deepEqual(routeSteps(plan, nested), plan)
const complete = separateLanes(raceRoads(plan, plot(plan, plan.map(m => m.id))))
assert.ok(complete.every(lane => lane.steps.every(s => s.state === 'done')))
console.log('raceRoads: ok')
