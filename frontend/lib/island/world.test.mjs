// Run from frontend/: node --experimental-strip-types lib/island/world.test.mjs
//
// Your island's layout (lib/island/world.ts): home first, an island per life area (six sites at most each), the
// clouded areas, then the Dream Self; every step has one site, on its island's grass and clear of the others; islands
// never overlap; a footbridge joins each to the next; you start in front of the step you're on.
import assert from 'node:assert/strict'
import { register } from 'node:module'

register('data:text/javascript,' + encodeURIComponent(
  'export async function resolve(s, c, next) { try { return await next(s, c) } catch (e) { ' +
  'if (s.startsWith(".") && !/\\.[a-z]+$/.test(s)) return next(s + ".ts", c); throw e } }'))
const { layoutStones } = await import('../steppingStones.ts')
const { planWorld, inland, reach, SITES_PER_ISLE, isleName, isleWords, isleAt, coastShape } = await import('./world.ts')

const step = (id, area, label = area[0].toUpperCase() + area.slice(1)) => ({ id, name: `Step ${id}`, area, label, goal: `Goal ${area}` })
const plan = [
  ...['e1', 'e2', 'e3', 'e4', 'e5'].map((id) => step(id, 'education')),
  ...['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7', 'w8'].map((id) => step(id, 'workplace')),
  ...['r1', 'r2'].map((id) => step(id, 'relationships')),
  step('h1', 'health', 'Health & Lifestyle'),
]

function checkWorld(world, name) {
  // Islands never overlap: their grass is at least a bridge apart.
  for (let i = 0; i < world.isles.length; i++) {
    for (let j = i + 1; j < world.isles.length; j++) {
      const a = world.isles[i]
      const b = world.isles[j]
      const d = Math.hypot(a.x - b.x, a.z - b.z)
      const ang = Math.atan2(b.z - a.z, b.x - a.x)
      assert.ok(d - reach(a, ang) - reach(b, ang + Math.PI) > 3.5, `${name}: islands ${i} and ${j} are too close (${d.toFixed(2)})`)
    }
  }
  // Every site is on its island's grass, well in from the coast, and clear of the other sites.
  for (const s of world.sites) {
    const isle = world.isles[s.isle]
    assert.ok(inland(isle, s.x, s.z, 1.5), `${name}: site ${s.id} is too near the coast`)
    for (const t of world.sites) if (t !== s) assert.ok(Math.hypot(s.x - t.x, s.z - t.z) > 3.1, `${name}: sites ${s.id} and ${t.id} overlap`)
    assert.equal(isleAt(world, s.x, s.z), s.isle)
  }
  // Each bridge leaves one island's grass and lands on the next one's, across open water.
  assert.equal(world.spans.length, world.isles.length - 1)
  for (const span of world.spans) {
    assert.ok(inland(world.isles[span.from], ...span.a, 0.05), `${name}: a bridge starts off the grass`)
    assert.ok(inland(world.isles[span.to], ...span.b, 0.05), `${name}: a bridge ends off the grass`)
    const len = Math.hypot(span.a[0] - span.b[0], span.a[1] - span.b[1])
    assert.ok(len > 5 && len < 8.5, `${name}: a bridge is ${len.toFixed(2)} long`)
    const mid = [(span.a[0] + span.b[0]) / 2, (span.a[1] + span.b[1]) / 2]
    assert.equal(isleAt(world, ...mid), -1, `${name}: a bridge's middle is over land`)
  }
  // The agents stand on the home island, by their props, apart from each other.
  assert.equal(world.stations.length, 6)
  for (const st of world.stations) assert.ok(inland(world.isles[0], st.x, st.z, 1.2), `${name}: agent ${st.agent} is off the home island`)
  for (const p of world.props) assert.ok(inland(world.isles[0], p.x, p.z, 0.9), `${name}: the ${p.kind} is off the home island`)
  for (const isle of world.isles) assert.equal(new Set(isle.sites.map((i) => world.sites[i].build)).size, isle.sites.length, `${name}: two sites on ${isle.label} build the same`)
  // You start on land.
  assert.ok(isleAt(world, world.spawn.x, world.spawn.z) >= 0, `${name}: you start in the water`)
}

// ---- A plan in four areas, one done in part ------------------------------------------------------------------------
{
  const layout = layoutStones(plan, new Set(['e1', 'e2']))
  const world = planWorld(layout, 'person-a')
  checkWorld(world, 'four areas')
  assert.deepEqual(world.isles.map((i) => i.kind), ['home', 'steps', 'steps', 'steps', 'steps', 'steps', 'dream'])
  assert.deepEqual(world.isles.map(isleName), ['Home', 'Education', 'Workplace 1 of 2', 'Workplace 2 of 2', 'Relationships', 'Health & Lifestyle', 'Dream Self'])
  // Eight steps split four and four, not six and two.
  assert.deepEqual(world.isles.map((i) => i.sites.length), [0, 5, 4, 4, 2, 1, 0])
  assert.ok(world.isles.every((i) => i.sites.length <= SITES_PER_ISLE))
  // Every step has exactly one site, in path order, with its state.
  assert.deepEqual(world.sites.map((s) => s.id), plan.map((s) => s.id))
  assert.deepEqual(world.sites.map((s) => s.n), plan.map((_, i) => i + 1))
  assert.deepEqual(world.sites.slice(0, 6).map((s) => s.state), ['done', 'done', 'current', 'open', 'open', 'locked'])
  // The camera starts on Education, where you are, and you stand on its path in front of step 3.
  assert.equal(world.focus, 1)
  const here = world.sites[2]
  assert.ok(Math.hypot(world.spawn.x - here.x, world.spawn.z - here.z) < 2.2, 'you start beside your step')
  assert.equal(isleAt(world, world.spawn.x, world.spawn.z), 1)
  // Labels.
  assert.equal(isleWords(world.isles[1]), '2 of 5 done')
  assert.equal(isleWords(world.isles[2]), '4 steps, opens later')
  assert.equal(isleWords(world.isles[0]), 'Your agents')
  assert.equal(world.isles[2].locked, true)
  assert.equal(world.isles[1].locked, false)
  // The same plan and seed: the same world. Another person: other coasts, the same plan.
  assert.deepEqual(planWorld(layout, 'person-a'), world)
  const other = planWorld(layout, 'person-b')
  assert.notDeepEqual(other.isles.map((i) => i.seed), world.isles.map((i) => i.seed))
  assert.deepEqual(other.sites.map((s) => s.id), world.sites.map((s) => s.id))
  checkWorld(other, 'another person')
  // Each finished step builds something; buildings vary along the way.
  assert.ok(new Set(world.sites.map((s) => s.build)).size >= 4)
}

// ---- Areas not opened yet are clouded islands with no sites ----------------------------------------------------------
{
  const shown = plan.filter((s) => s.area === 'education')
  const clouded = [{ area: 'workplace', label: 'Workplace', count: 8 }, { area: 'health', label: 'Health & Lifestyle', count: 1 }]
  const world = planWorld(layoutStones(shown, new Set(), clouded), 'x')
  checkWorld(world, 'clouded')
  assert.deepEqual(world.isles.map((i) => i.kind), ['home', 'steps', 'clouded', 'clouded', 'dream'])
  assert.deepEqual(world.isles.map((i) => i.sites.length), [0, 5, 0, 0, 0])
  assert.equal(isleWords(world.isles[2]), 'Opens later')
  assert.equal(world.sites[0].state, 'current')
}

// ---- Every step done: you're by the Dream Self -----------------------------------------------------------------------
{
  const world = planWorld(layoutStones(plan, new Set(plan.map((s) => s.id))), 'y')
  checkWorld(world, 'all done')
  assert.equal(world.focus, world.isles.length - 1)
  assert.equal(isleAt(world, world.spawn.x, world.spawn.z), world.isles.length - 1)
}

// ---- No steps yet: home and the Dream Self only ----------------------------------------------------------------------
{
  const world = planWorld(layoutStones([], new Set()), 'z')
  checkWorld(world, 'empty')
  assert.deepEqual(world.isles.map((i) => i.kind), ['home', 'dream'])
  assert.equal(world.focus, 0)
}

// ---- Long plans and many seeds: the rules always hold ----------------------------------------------------------------
{
  const areas = ['education', 'workplace', 'relationships', 'health', 'barrier']
  for (let n = 1; n <= 40; n += 3) {
    const steps = Array.from({ length: n }, (_, i) => step(`s${i}`, areas[Math.floor(i / Math.ceil(n / 5)) % 5]))
    for (const seed of ['a', 'b', 'c', 'd']) {
      const world = planWorld(layoutStones(steps, new Set(steps.slice(0, Math.floor(n / 2)).map((s) => s.id))), seed + n)
      checkWorld(world, `${n} steps, seed ${seed}`)
      assert.equal(world.sites.length, n)
    }
  }
}

// ---- The coast's wobble stays small ----------------------------------------------------------------------------------
for (let a = 0; a < Math.PI * 2; a += 0.1) for (const seed of [0.5, 2, 4.7]) {
  const c = coastShape(a, seed)
  assert.ok(c > 0.85 && c < 1.15)
}

console.log('island world: all checks pass')
