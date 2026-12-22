// Run from frontend/: node --experimental-strip-types lib/island/crew.test.mjs
//
// Where the island's robots work and how they get there (lib/island/crew.ts), on the flat map's ground
// (lib/island/flat.ts): a robot goes to the step its agent worked on, stands in front of it beside the others there,
// facing it, and always has a way there along the ground, for plans of any length.
import assert from 'node:assert/strict'
import { register } from 'node:module'

register('data:text/javascript,' + encodeURIComponent(
  'export async function resolve(s, c, next) { try { return await next(s, c) } catch (e) { ' +
  'if (s.startsWith(".") && !/\\.[a-z]+$/.test(s)) return next(s + ".ts", c); throw e } }'))
const { layoutStones } = await import('../steppingStones.ts')
const { planWorld, inland, isleAt, turn } = await import('./world.ts')
const { Footpaths } = await import('../island3d/walking.ts')
const { workSpots, slots, crewRoute, straighten, routeLength, along, walkSeconds, frontOf, FRONT } = await import('./crew.ts')
const { decor, obstacles } = await import('./flat.ts')

const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps
const step = (id, area) => ({ id, name: `Step ${id}`, area, label: area[0].toUpperCase() + area.slice(1), goal: `Goal ${area}` })
const plan = [
  ...['e1', 'e2', 'e3', 'e4', 'e5'].map((id) => step(id, 'education')),
  ...['w1', 'w2', 'w3', 'w4'].map((id) => step(id, 'workplace')),
]

// ---- Side by side ------------------------------------------------------------------------------------------------------
assert.deepEqual(slots(1), [0])
assert.ok(near(slots(2)[0], -slots(2)[1]))
assert.ok(slots(4).every((v, i, all) => i === 0 || v > all[i - 1]))

/** Whether a point is on the ground, or within a hair of it (a straightened corner). */
function onGround(paths, x, z) {
  for (const [dx, dz] of [[0, 0], [0.22, 0], [-0.22, 0], [0, 0.22], [0, -0.22]]) if (Number.isFinite(paths.height(x + dx, z + dz))) return true
  return false
}

function checkRoutes(world, notes, name) {
  const paths = new Footpaths(world, obstacles(world, decor(world)))
  const spots = workSpots(world, notes)
  assert.equal(spots.length, notes.length)
  spots.forEach((spot, agent) => {
    const st = world.stations.find((s) => s.agent === agent)
    if (spot.site === null) {
      // At home: its own place, by its prop.
      assert.deepEqual([spot.x, spot.z], [st.x, st.z], `${name}: agent ${agent} at home`)
      return
    }
    const site = world.sites[spot.site]
    assert.equal(site.id, notes[agent].workAt)
    // In front of the site (towards you, when there's room), on its island, facing it.
    const d = Math.hypot(spot.x - site.x, spot.z - site.z)
    assert.ok(d > 1.3 && d < FRONT + 0.8, `${name}: agent ${agent} stands ${d.toFixed(2)} from its site`)
    assert.ok(inland(world.isles[site.isle], spot.x, spot.z, 0.3), `${name}: agent ${agent} stands too near the coast`)
    assert.ok(Math.abs(turn(spot.face, Math.atan2(site.x - spot.x, site.z - spot.z))) < 1e-3, `${name}: agent ${agent} faces away`)
    // The way there: from its place at home, along the ground, ending on the spot.
    const route = crewRoute(paths, { x: st.x, z: st.z }, spot)
    assert.ok(route, `${name}: no way for agent ${agent} to step ${site.n}`)
    assert.deepEqual([route[0][0], route[0][2]], [st.x, st.z])
    assert.deepEqual([route.at(-1)[0], route.at(-1)[2]], [spot.x, spot.z])
    for (let i = 1; i < route.length; i++) {
      const [ax, , az] = route[i - 1]
      const [bx, , bz] = route[i]
      const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.1)
      for (let k = 1; k < n; k++) {
        const x = ax + ((bx - ax) * k) / n
        const z = az + ((bz - az) * k) / n
        // Skip the first and last half-unit: a station stands just off the ground, by its prop.
        if (Math.hypot(x - st.x, z - st.z) < 1.05 || Math.hypot(x - spot.x, z - spot.z) < 0.3) continue
        assert.ok(onGround(paths, x, z), `${name}: agent ${agent} walks off the ground at ${x.toFixed(2)}, ${z.toFixed(2)}`)
      }
    }
    // Not a long way round.
    const straight = Math.hypot(spot.x - st.x, spot.z - st.z)
    assert.ok(routeLength(route) < straight * 1.9 + 6, `${name}: agent ${agent}'s way is ${routeLength(route).toFixed(1)} for ${straight.toFixed(1)}`)
  })
  // Robots at one site never stand on each other.
  for (let i = 0; i < spots.length; i++) {
    for (let j = i + 1; j < spots.length; j++) {
      if (spots[i].site === null || spots[i].site !== spots[j].site) continue
      assert.ok(Math.hypot(spots[i].x - spots[j].x, spots[i].z - spots[j].z) > 0.7, `${name}: agents ${i} and ${j} stand on each other`)
    }
  }
  return { paths, spots }
}

// ---- The robots go where their agents worked ----------------------------------------------------------------------------
{
  const world = planWorld(layoutStones(plan, new Set(['e1', 'e2'])), 'person-a')
  const notes = [null, 'e3', 'e3', 'e4', null, 'e3'].map((workAt) => ({ workAt }))
  const { paths, spots } = checkRoutes(world, notes, 'four at work')
  assert.deepEqual(spots.map((s) => s.site), [null, 2, 2, 3, null, 2])
  // Mostly in front of their step as you look at it (south, towards you), so no building hides them.
  const south = world.sites.filter((s) => frontOf(world, s.index).uz === 1).length
  assert.ok(south >= Math.ceil(world.sites.length / 2), `only ${south} of ${world.sites.length} rows face you`)
  // Already there: no walk.
  assert.equal(crewRoute(paths, spots[1], spots[1]), null)
  // From one step to the next.
  const next = workSpots(world, [null, 'e4', 'e4', 'e4', null, 'e4'].map((workAt) => ({ workAt })))
  const moved = crewRoute(paths, spots[1], next[1])
  assert.ok(moved && moved.length >= 2)
  // And back home.
  const home = workSpots(world, notes.map(() => ({ workAt: null })))
  assert.ok(crewRoute(paths, spots[2], home[2]))
  // A step that isn't on the island: home.
  assert.equal(workSpots(world, [{ workAt: 'gone' }])[0].site, null)
}

// ---- Along a route ----------------------------------------------------------------------------------------------------
{
  const route = [[0, 1, 0], [3, 1, 0], [3, 1, 4]]
  assert.equal(routeLength(route), 7)
  assert.deepEqual(along(route, 0).at, [0, 1, 0])
  assert.deepEqual(along(route, 1.5).at, [1.5, 1, 0])
  assert.ok(near(along(route, 1.5).heading, Math.PI / 2))
  assert.deepEqual(along(route, 5).at, [3, 1, 2])
  assert.ok(near(along(route, 5).heading, 0))
  assert.equal(along(route, 6.9).done, false)
  assert.equal(along(route, 7).done, true)
  assert.deepEqual(along(route, 99).at, [3, 1, 4])
  assert.equal(walkSeconds(3.1), 1)
  assert.equal(walkSeconds(300), 9)
  assert.equal(walkSeconds(0.1), 0.6)
}

// ---- Straightening keeps corners and a bridge's curve ----------------------------------------------------------------
{
  const line = Array.from({ length: 11 }, (_, i) => [i * 0.25, 1, 0])
  assert.equal(straighten(line).length, 2)
  const corner = [...Array.from({ length: 5 }, (_, i) => [i, 1, 0]), ...Array.from({ length: 4 }, (_, i) => [4, 1, i + 1])]
  assert.deepEqual(straighten(corner).map((p) => [p[0], p[2]]), [[0, 0], [4, 0], [4, 4]])
  const arch = Array.from({ length: 9 }, (_, i) => [i, 1 + 0.5 * Math.sin((i / 8) * Math.PI), 0])
  assert.ok(straighten(arch).length > 2, 'a bridge keeps its curve')
}

// ---- Plans of every length, many seeds: every robot can always get to work ------------------------------------------
{
  const areas = ['education', 'workplace', 'relationships', 'health']
  for (let n = 1; n <= 34; n += 3) {
    const steps = Array.from({ length: n }, (_, i) => step(`s${i}`, areas[Math.floor(i / Math.ceil(n / 4)) % 4]))
    for (const seed of ['a', 'b', 'c']) {
      const done = new Set(steps.slice(0, Math.floor(n / 2)).map((s) => s.id))
      const world = planWorld(layoutStones(steps, done), seed + n)
      const here = world.sites.find((s) => s.state === 'current')?.id ?? null
      const last = world.sites.at(-1)?.id ?? null
      checkRoutes(world, [null, here, here, last, null, here].map((workAt) => ({ workAt })), `${n} steps, seed ${seed}`)
      // Isles stay islands: nobody's spot is in the water.
      for (const spot of workSpots(world, [here, here, here, here].map((workAt) => ({ workAt })))) assert.ok(isleAt(world, spot.x, spot.z) >= 0)
    }
  }
}

console.log('island crew: all checks pass')
