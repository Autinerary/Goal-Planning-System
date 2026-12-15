// Run from frontend/: node --experimental-strip-types lib/steppingStones.test.mjs
//
// Stepping stones' layout (lib/steppingStones.ts): the path runs from the start up to Cloud 9, an area per run of
// steps in one life area, the step you're on is the first not done, steps past your area are locked until it is done,
// and areas not opened yet are under the clouds. Positions are worked by hand from SIZES.
import assert from 'node:assert/strict'
import { layoutStones, smoothPath, distanceToTrail, stoneX, seeded, skyClouds, percentDone, progressWords, SIZES, MAP_W } from './steppingStones.ts'

const steps = [
  { id: 'e1', name: 'Choose a course', area: 'education', label: 'Education', goal: 'Finish my diploma' },
  { id: 'e2', name: 'Enrol', area: 'education', label: 'Education', goal: 'Finish my diploma' },
  { id: 'e3', name: 'Study plan', area: 'education', label: 'Education', goal: 'Learn to drive' },
  { id: 'w1', name: 'Write a CV', area: 'workplace', label: 'Workplace', goal: 'Find a job' },
  { id: 'w2', name: 'Apply', area: 'workplace', label: 'Workplace', goal: 'Find a job' },
  { id: 'w3', name: 'Interview', area: 'workplace', label: 'Workplace', goal: 'Find a job' },
]
const states = (l) => l.stones.map((s) => s.state).join(',')

// Nothing done: you are at step 1; your area is open, the next is locked.
let l = layoutStones(steps, new Set())
const landH = 2 * SIZES.landPad + 2 * SIZES.gap // three stones
assert.equal(l.width, MAP_W)
assert.equal(l.height, SIZES.summit + 2 * landH + SIZES.start)
assert.equal(l.lands.length, 2)
assert.equal(states(l), 'current,open,open,locked,locked,locked')
assert.equal(l.current, 0)
assert.deepEqual(l.lands.map((b) => b.locked), [false, true])
// Step 1 sits an area's padding above the start; each next one a gap higher; the next area starts above the first.
const bottomOfFirst = l.height - SIZES.start
assert.equal(l.stones[0].y, bottomOfFirst - SIZES.landPad)
assert.equal(l.stones[1].y, bottomOfFirst - SIZES.landPad - SIZES.gap)
assert.equal(l.lands[0].y1, bottomOfFirst)
assert.equal(l.lands[0].y0, bottomOfFirst - landH)
assert.equal(l.lands[1].y1, l.lands[0].y0)
assert.equal(l.stones[3].y, l.lands[1].y1 - SIZES.landPad)
// Numbers run on across areas, and each stone knows its area and its goal.
assert.deepEqual(l.stones.map((s) => s.n), [1, 2, 3, 4, 5, 6])
assert.deepEqual(l.stones.map((s) => s.land), [0, 0, 0, 1, 1, 1])
assert.deepEqual(l.lands.map((b) => [b.steps, b.done]), [[3, 0], [3, 0]])
assert.deepEqual(l.lands[0].goals, ['Finish my diploma', 'Learn to drive'])
assert.deepEqual(l.lands[1].goals, ['Find a job'])
assert.equal(l.stones[2].goal, 'Learn to drive')
// The path: the start, the first area's marker, its three stones, the second marker, three stones, Cloud 9.
assert.equal(l.trail.length, 1 + 1 + 3 + 1 + 3 + 1)
assert.deepEqual(l.trail[0], l.start)
assert.deepEqual(l.trail[1], [l.lands[0].markerX, l.lands[0].y1])
assert.deepEqual(l.trail[5], [l.lands[1].markerX, l.lands[1].y1])
assert.deepEqual(l.trail[l.trail.length - 1], l.peak)
// A marker stands halfway between where the path was and the area's first stone.
assert.equal(l.lands[0].markerX, Math.round(((l.start[0] + l.stones[0].x) / 2) * 10) / 10)
assert.equal(l.lands[1].markerX, Math.round(((l.stones[2].x + l.stones[3].x) / 2) * 10) / 10)
// The walked part ends at your stone: the start, the marker, then step 1.
assert.equal(l.travelled, 3)
assert.equal(percentDone(l), 0)
assert.equal(progressWords(l), 'Step 1 of 6')

// Two done: you're on step 3, the rest of your area is open.
l = layoutStones(steps, new Set(['e1', 'e2']))
assert.equal(states(l), 'done,done,current,locked,locked,locked')
assert.equal(l.doneCount, 2)
assert.equal(l.travelled, 5)
assert.equal(percentDone(l), 33)
assert.equal(progressWords(l), 'Step 3 of 6')

// A whole area done: the next one opens and you're at its first step.
l = layoutStones(steps, new Set(['e1', 'e2', 'e3']))
assert.equal(states(l), 'done,done,done,current,open,open')
assert.deepEqual(l.lands.map((b) => b.locked), [false, false])
assert.deepEqual(l.lands.map((b) => b.done), [3, 0])
assert.equal(l.travelled, 7)

// A step done out of order counts as done; you're still on the first one not done.
l = layoutStones(steps, new Set(['e2']))
assert.equal(states(l), 'current,done,open,locked,locked,locked')
assert.equal(l.current, 0)

// Everything done: nobody is "here", the whole path is walked.
l = layoutStones(steps, new Set(steps.map((s) => s.id)))
assert.equal(l.current, -1)
assert.equal(l.travelled, l.trail.length)
assert.equal(states(l), 'done,done,done,done,done,done')
assert.deepEqual(l.lands.map((b) => b.locked), [false, false])
assert.equal(percentDone(l), 100)
assert.equal(progressWords(l), 'All 6 steps done')

// Areas not opened yet are under the clouds, above the open ones: taller map, locked, no stones of their own.
l = layoutStones(steps.slice(0, 3), new Set(), [{ area: 'workplace', label: 'Workplace', count: 3 }, { area: 'health', label: 'Health & Lifestyle', count: 2 }])
assert.equal(l.height, SIZES.summit + 2 * SIZES.clouded + landH + SIZES.start)
assert.equal(l.lands.length, 3)
assert.deepEqual(l.lands.map((b) => b.clouded), [false, true, true])
assert.deepEqual(l.lands.map((b) => b.locked), [false, true, true])
assert.deepEqual(l.lands.map((b) => b.steps), [3, 3, 2])
assert.equal(l.stones.length, 3)
assert.equal(l.lands[2].y0, SIZES.summit)
assert.equal(l.lands[1].y1, l.lands[0].y0)

// Notes make the gaps wider.
l = layoutStones(steps, new Set(), [], { gap: SIZES.gapNotes })
assert.equal(l.stones[0].y - l.stones[1].y, SIZES.gapNotes)

// No steps: just the start and Cloud 9.
l = layoutStones([], new Set())
assert.equal(l.height, SIZES.summit + SIZES.start)
assert.equal(l.stones.length, 0)
assert.equal(l.current, -1)
assert.equal(progressWords(l), 'No steps yet')
assert.equal(percentDone(l), 0)
assert.equal(progressWords(layoutStones(steps.slice(0, 1), new Set(['e1']))), 'All 1 step done')

// Stones stay inside the map with room for a cloud each side, names go towards the middle, and the path wanders.
const xs = Array.from({ length: 60 }, (_, i) => stoneX(i))
assert.ok(xs.every((x) => x >= 100 && x <= 300), 'every stone leaves room for its cloud')
assert.ok(new Set(xs.map((x) => Math.round(x / 20))).size > 4, 'the path wanders')
assert.ok(xs.some((x, i) => i > 0 && Math.abs(x - xs[i - 1]) > 40), 'neighbours are not stacked')
l = layoutStones(steps, new Set())
for (const s of l.stones) assert.equal(s.side, s.x > MAP_W / 2 ? 'left' : 'right')

// The line: starts at the first point, one curve per gap; a point on the path is 0 away.
const d = smoothPath([[0, 0], [10, 10], [20, 0]])
assert.ok(d.startsWith('M 0 0'))
assert.equal((d.match(/C/g) || []).length, 2)
assert.equal(smoothPath([[1, 1]]), '')
assert.equal(distanceToTrail(5, 0, [[0, 0], [10, 0]]), 0)
assert.equal(distanceToTrail(5, 7, [[0, 0], [10, 0]]), 7)
assert.equal(distanceToTrail(-3, 4, [[0, 0], [10, 0]]), 5)

// The sky is the same on every visit, keeps clear of the path, and has something in it on a long plan.
assert.deepEqual([seeded(7)(), seeded(7)()].length, 2)
assert.equal(seeded(7)(), seeded(7)())
const long = Array.from({ length: 16 }, (_, i) => ({ id: `s${i}`, name: `Step ${i + 1}`, area: i < 8 ? 'education' : 'health' }))
l = layoutStones(long, new Set())
const sky = skyClouds(l)
assert.deepEqual(sky, skyClouds(l))
assert.ok(sky.length >= 4, `some clouds in a long sky (${sky.length})`)
for (const c of sky) {
  assert.ok(c.depth >= 0.25 && c.depth <= 1)
  assert.ok(c.y > SIZES.summit && c.y < l.height - SIZES.start + 120)
  assert.ok(Math.abs(c.x - MAP_W / 2) >= MAP_W / 2 - 10, 'at the edges, not over the names')
}

console.log('steppingStones: ok')
