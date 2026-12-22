// Run from frontend/: node --experimental-strip-types lib/island/flat.test.mjs
//
// Your island as a flat map (lib/island/flat.ts): everything fits on the map, the trees and flowers never stand on a
// path, a site, the space in front of a site or an agent's place, and the rope bridges hang between the islands.
import assert from 'node:assert/strict'
import { register } from 'node:module'

register('data:text/javascript,' + encodeURIComponent(
  'export async function resolve(s, c, next) { try { return await next(s, c) } catch (e) { ' +
  'if (s.startsWith(".") && !/\\.[a-z]+$/.test(s)) return next(s + ".ts", c); throw e } }'))
const { layoutStones } = await import('../steppingStones.ts')
const { planWorld, inland } = await import('./world.ts')
const { frame, coast, rockDepth, decor, obstacles, sag, SAG, UNIT, SQUASH } = await import('./flat.ts')
const { frontOf } = await import('./crew.ts')

const step = (id, area) => ({ id, name: `Step ${id}`, area, label: area[0].toUpperCase() + area.slice(1), goal: `Goal ${area}` })

function check(world, name) {
  const f = frame(world)
  // Every coast, with its rock underneath, is on the map.
  for (const isle of world.isles) {
    for (const [x, y] of coast(isle, f)) {
      assert.ok(x > 0 && x < f.width, `${name}: ${isle.label} runs off the map sideways`)
      assert.ok(y > 0 && y + rockDepth(isle) < f.height, `${name}: ${isle.label} runs off the map`)
    }
  }
  // North–south is squashed; east–west isn't.
  assert.equal(f.x(1) - f.x(0), UNIT)
  assert.ok(Math.abs(f.y(1) - f.y(0) - UNIT * SQUASH) < 1e-9)

  const things = decor(world)
  assert.deepEqual(decor(world), things, `${name}: the same world, other trees`)
  for (const d of things) {
    const isle = world.isles[d.isle]
    assert.ok(inland(isle, d.x, d.z, 0.2), `${name}: a ${d.kind} on ${isle.label} is off the island`)
    for (const s of world.sites) {
      assert.ok(Math.hypot(d.x - s.x, d.z - s.z) > 1.7, `${name}: a ${d.kind} stands on step ${s.n}'s site`)
      // Nor where its robots stand (four of them, the most there ever are).
      const row = frontOf(world, s.index)
      for (const along of [-1.17, -0.39, 0.39, 1.17]) {
        const rx = row.x - row.uz * along, rz = row.z + row.ux * along
        assert.ok(Math.hypot(d.x - rx, d.z - rz) > 0.75, `${name}: a ${d.kind} stands where step ${s.n}'s robots work`)
        // Nor just below them on the map, where it would be drawn over them.
        if (d.kind === 'pine') assert.ok(!(Math.abs(d.x - rx) < 0.8 && d.z > rz && d.z - rz < 1.6), `${name}: a tree stands in front of step ${s.n}'s robots`)
      }
    }
    for (const st of world.stations) {
      assert.ok(Math.hypot(d.x - st.x, d.z - st.z) > 1, `${name}: a ${d.kind} stands on agent ${st.agent}'s place`)
      if (d.kind === 'pine') assert.ok(!(Math.abs(d.x - st.x) < 0.8 && d.z > st.z && d.z - st.z < 1.6), `${name}: a tree stands in front of agent ${st.agent} at home`)
    }
    for (const line of world.paths) {
      for (let i = 0; i < line.length - 1; i++) {
        for (let t = 0; t <= 1; t += 0.1) {
          const x = line[i][0] + (line[i + 1][0] - line[i][0]) * t
          const z = line[i][1] + (line[i + 1][1] - line[i][1]) * t
          assert.ok(Math.hypot(d.x - x, d.z - z) > 0.8, `${name}: a ${d.kind} stands on a path`)
        }
      }
    }
  }
  // Islands with room have trees.
  for (const isle of world.isles) if (isle.kind !== 'dream') assert.ok(things.filter((d) => d.isle === isle.index && d.kind === 'pine').length >= 3, `${name}: ${isle.label} has hardly a tree`)
  // The robots walk round sites, props and trees.
  const obs = obstacles(world, things)
  assert.ok(obs.length >= world.sites.length + world.props.length)
  // Bridges sag in the middle, not at the ends, and not on land.
  for (const s of world.spans) {
    const length = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1])
    const mid = sag(world, (s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2)
    assert.ok(Math.abs(mid - SAG * length) < 1e-9, `${name}: a bridge sags ${mid}`)
    assert.ok(sag(world, s.a[0] + (s.b[0] - s.a[0]) * 0.01, s.a[1] + (s.b[1] - s.a[1]) * 0.01) < mid * 0.1)
  }
  for (const isle of world.isles) assert.equal(sag(world, isle.x, isle.z), 0)
}

{
  const plan = [...['e1', 'e2', 'e3'].map((id) => step(id, 'education')), ...['w1', 'w2'].map((id) => step(id, 'workplace'))]
  check(planWorld(layoutStones(plan, new Set(['e1'])), 'p'), 'small plan')
  check(planWorld(layoutStones([], new Set()), 'p'), 'no steps')
}
{
  const areas = ['education', 'workplace', 'relationships', 'health']
  for (let n = 1; n <= 40; n += 3) {
    const steps = Array.from({ length: n }, (_, i) => step(`s${i}`, areas[Math.floor(i / Math.ceil(n / 4)) % 4]))
    for (const seed of ['a', 'b']) check(planWorld(layoutStones(steps, new Set()), seed + n), `${n} steps, seed ${seed}`)
  }
}

console.log('island flat map: all checks pass')
