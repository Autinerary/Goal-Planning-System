// Run from frontend/: node --experimental-strip-types lib/island/clouds.test.mjs
// Real geometry and walking surfaces, without a canvas, an account or a server.
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { PerspectiveCamera, Scene, Vector3 } from 'three'
import { cloudIsland, puffGeometry } from './clouds.js'
import { coast, eastBridge, grassY, home, inland, meadow, stairs, stairY } from './coast.js'
import { gardenBeds } from './garden.js'
import { Kit } from './kit.js'
import { hare, landmarks } from './landmarks.js'
import { beside, TrailParty, walkPoint } from './party.js'
import { Cove } from './scene.js'
import { Footpaths } from './walking.js'

register('data:text/javascript,' + encodeURIComponent(
  'export async function resolve(s, c, next) { try { return await next(s, c) } catch (e) { ' +
  'if (s.startsWith(".") && !/\\.[a-z]+$/.test(s)) return next(s + ".ts", c); throw e } }'))
const { layoutStones } = await import('../steppingStones.ts')
const { cloudNineLit, coastShape, planWorld } = await import('./world.ts')
const { workSpots } = await import('./crew.ts')
const { decor, obstacles } = await import('./flat.ts')
const { Kit: RaceKit } = await import('../island3d/kit.ts')
const { cloudNine } = await import('../island3d/scenery.ts')
const { Footpaths: RacePaths } = await import('../island3d/walking.ts')

function finite(mesh) {
  const attrs = mesh.geometry.attributes
  for (const name of ['position', 'normal', 'color']) {
    const a = attrs[name]
    assert.ok(a.count && a.count === attrs.position.count && a.array.every(Number.isFinite), `${mesh.name}: ${name}`)
  }
}

// Both batches preserve the white-to-lavender gradient and the same seeded outline.
const puff = puffGeometry()
const { color, position } = puff.attributes
assert.equal(position.getY(0), 1)
assert.equal(position.getY(position.count - 1), -1)
assert.ok(color.getX(0) > color.getX(position.count - 1) && color.getZ(position.count - 1) > color.getX(position.count - 1))
puff.dispose()
function deck(kit) {
  cloudIsland(kit, meadow, meadow.y, coastShape)
  const mesh = kit.bake('Cloud deck')
  finite(mesh)
  return mesh.geometry.attributes
}
const fixed = deck(new Kit()), generated = deck(new RaceKit())
for (const key of ['position', 'normal', 'color']) assert.deepEqual(fixed[key].array, generated[key].array)

const scene = new Scene()
const coastMesh = coast(scene)
assert.equal(coastMesh.obstacles.length, 32)
finite(coastMesh.land)
const paths = new Footpaths(coastMesh.obstacles)
const pieces = landmarks(scene), hero = hare(scene)
const party = new TrailParty(scene, hero.body)
const members = [party.traveller, party.hare, party.turtle]
assert.deepEqual(members.map((m) => m.name), ['You · trail guide', 'Hare · path companion', 'Turtle · compass keeper'])
for (const m of members) finite(m)
assert.ok(!pieces.buddy.visible && !members.includes(pieces.buddy))

// Run the real state adapter offscreen. Receiving a plan is not earning a building.
const cove = Object.assign(Object.create(Cove.prototype), {
  scene, paths, pieces, party, hero, saved: {}, keys: new Set(), renderer: { shadowMap: {} }, ui: { onFollow() {} },
})
const show = (answers, hasPlan, company = false) => cove.update({ answers, hasPlan, company, paused: false }, false)
const homeFoot = () => [home[0] - 0.56, paths.height(home[0] - 0.56, home[1]), home[1]]
const mid = (eastBridge.start + eastBridge.end) / 2
show({}, false)
cove.spawn()
assert.equal(hero.folded.visible, false)
show({}, true)
assert.equal(hero.folded.visible, true)
assert.ok(Object.values(pieces.variants).every((group) => group[''].visible))
// Use the actual baked meshes. A reward after the ninth changes one flower,
// not the number of scene objects. Reopening must restore its exact colour.
const grow = blooms => cove.update({ answers: {}, hasPlan: true, paused: false, company: false, blooms }, false)
assert.equal(cove.garden, undefined)
const nothing = gardenBeds(0)
for (const bad of [-1, NaN, Infinity, 1.5, '2', Number.MAX_SAFE_INTEGER + 1]) assert.deepEqual(gardenBeds(bad), nothing)
grow(1)
const flowers = [...cove.garden]
const geometries = flowers.map(m => m.geometry)
assert.equal(flowers.length, 9)
for (const flower of flowers) {
  finite(flower)
  assert.equal(flower.parent, scene)
  const { x, y, z } = flower.position
  assert.ok(inland(meadow, x, z) && y >= grassY && y - grassY < .05, 'flower on the meadow')
}
let previous = nothing
for (let n = 1; n <= 360; n++) {
  const beds = gardenBeds(n)
  assert.equal(beds.length, 9)
  assert.equal(beds.filter(bed => bed.visible).length, Math.min(n, 9))
  const updates = beds.filter((bed, i) => bed.visible && (!previous[i].visible || bed.colour !== previous[i].colour || bed.height !== previous[i].height))
  assert.equal(updates.length, 1)
  for (const count of [n, n - 1, n]) {
    grow(count)
    const actual = cove.garden.map((m, i) => {
      assert.equal(m, flowers[i])
      assert.equal(m.geometry, geometries[i])
      return { visible: m.visible, colour: '#' + m.material.color.getHexString(), height: m.scale.y }
    })
    assert.deepEqual(actual, count === n ? beds : previous)
  }
  previous = beds
}
grow(0)
assert.ok(flowers.every(m => !m.visible))
assert.ok(Object.values(pieces.variants).every((group) => group[''].visible), 'tasks alone never earn milestone buildings')
assert.ok(Number.isNaN(paths.height(mid, eastBridge.z)))
assert.equal(paths.route(cove.foot, 11, -3.2), null)
show({}, true, true)
assert.ok(pieces.buddy.visible)
show({}, true)
assert.deepEqual(cove.foot, homeFoot())
assert.ok(!pieces.buddy.visible)
show({ route: 'map' }, true)
assert.ok(pieces.variants.route.map.visible && Number.isFinite(paths.height(mid, eastBridge.z)))
for (const t of [0.1, 0.3, 0.5, 0.95]) {
  assert.ok(Math.abs(paths.height(stairs.x + stairs.dx * t, stairs.z + stairs.dz * t) - stairY(t)) < 1e-6)
}

// Even if both ends are legal, neither the party nor a partial walking step can stand in a gap or on a different level.
for (const forbidden of [NaN, 4]) {
  const terrain = { height: (x, z) => { const r = Math.hypot(x, z); return r > 0.2 && r < 0.7 ? forbidden : 1 } }
  const a = [0, 1, 0], b = [1, 1, 0]
  assert.deepEqual(walkPoint(terrain, a, b, 0.4), a)
  assert.deepEqual(walkPoint(terrain, a, b, 0.6), b)
  assert.equal(beside(terrain, a, 0, 1, () => true), null)
}

// A mesh marked visible can still be off screen. Use the actual Walk camera,
// including the offset for the space left by a card, without a WebGL context.
const area = { x: 140, y: 75, w: 804, h: 405 }
Object.assign(cove, { camera: new PerspectiveCamera(), w: 970, h: 520 })
cove.resize(cove.w, cove.h, area)
cove.setFollow(true)
function checkView(foot) {
  cove.foot = foot
  cove.aim()
  const p = new Vector3()
  for (const actor of members) actor.traverseVisible(mesh => {
    if (!mesh.isMesh) return
    const vertices = mesh.geometry.attributes.position
    for (let i = 0; i < vertices.count; i++) {
      p.fromBufferAttribute(vertices, i).applyMatrix4(mesh.matrixWorld).project(cove.camera)
      const x = (1 + p.x) * cove.w / 2 - area.x, y = (1 - p.y) * cove.h / 2 - area.y
      if (!(x >= 0 && x <= area.w && y >= 0 && y <= area.h && Math.abs(p.z) < 1)) {
        assert.fail(`${mesh.name} leaves Walk view at ${foot}`)
      }
    }
  })
}

function roundTrip(group, ground, start, end, clear, checkFrame) {
  const route = ground.route(start, ...end)
  assert.ok(route?.length > 1)
  const feet = [start]
  for (let i = 1; i < route.length; i++) {
    for (let j = 1; j <= 4; j++) feet.push(walkPoint(ground, route[i - 1], route[i], j / 4))
  }
  const friends = [group.hare, group.turtle]
  const members = [group.traveller, ...friends]
  const geometry = members.map((m) => m.geometry)
  for (const trip of [feet, [...feet].reverse()]) {
    group.reset()
    let before
    for (const foot of trip) {
      group.place(ground, foot, 0, 0, clear)
      for (const { visible, position: p } of members) {
        assert.ok(visible && Math.abs(p.y - ground.height(p.x, p.z)) < 1e-5, `unsupported foot at ${p.x},${p.z}`)
      }
      friends.forEach(({ position: p }, i) => {
        assert.ok(clear(p.x, p.z), 'robot space')
        const distance = Math.hypot(p.x - foot[0], p.z - foot[2]) / group.scale
        assert.ok(distance > 0.89 && distance < 4, 'stay with the traveller without overlapping')
        if (before) assert.ok(p.distanceTo(before[i]) <= 1.25 * group.scale, 'no sudden side switch at a turn')
      })
      assert.ok(group.hare.position.distanceTo(group.turtle.position) > 0.89 * group.scale)
      before = friends.map((m) => m.position.clone())
    }
    group.place(ground, trip.at(-1), Math.PI, 0, clear)
    friends.forEach((m, i) => assert.ok(m.position.equals(before[i]), 'turning in place should not move a companion'))
    members.forEach((m, i) => assert.equal(m.geometry, geometry[i]))
  }

  // Slower renderers may skip most of a second. Follow the real route through
  // those gaps, without resetting formation or cutting corners on a bridge.
  const journey = { path: route, start: 0, duration: 1500, index: 0 }
  group.reset()
  group.place(ground, start, 0, 0, clear)
  for (let frame = 1; ; frame++) {
    assert.ok(frame <= route.length * 4, 'the party must make progress')
    const before = members.map((m) => m.position.clone())
    const index = journey.index
    const step = group.walk(ground, journey, frame * 250, false, clear)
    assert.ok(journey.index > index && journey.index - index <= 2 * group.scale, 'bounded catch-up')
    group.place(ground, step.foot, step.heading, 1 / 30, clear)
    checkFrame?.(step.foot)
    members.forEach((m, i) => {
      const { x, y, z } = m.position
      const hop = m === group.hare ? .085 * group.scale * Math.abs(group.strides[i].lift) : 0
      assert.ok(m.visible && Math.abs(y - hop - ground.height(x, z)) < 1e-5 && (!i || clear(x, z)))
      assert.ok(Math.abs(group.shadows[i].position.y - ground.height(x, z) - .027) < 1e-5)
      assert.ok(m.position.distanceTo(before[i]) <= 1.25 * group.scale, `slow frame: ${m.name}`)
      assert.equal(m.geometry, geometry[i])
      for (const other of members.slice(0, i)) assert.ok(m.position.distanceTo(other.position) > 0.89 * group.scale)
    })
    if (step.done) break
  }
  assert.equal(journey.index, route.length - 1)
  const back = { ...journey, path: [...route].reverse(), index: 0 }
  const first = group.walk(ground, back, 3000, false, clear)
  assert.ok(!first.done && back.index > 0 && back.index <= 2 * group.scale)
  group.place(ground, first.foot, first.heading, 0, clear)
  const at = back.index
  assert.deepEqual(group.walk(ground, back, 0, false, clear).foot, first.foot, 'no rewinding on an early frame')
  assert.equal(back.index, at)
  const calm = group.walk(ground, back, 101, true, clear)
  assert.ok(calm.done && group.fresh && Math.hypot(calm.foot[0] - start[0], calm.foot[2] - start[2]) < 1e-5)
  group.place(ground, calm.foot, calm.heading, 0, clear)
  assert.equal(back.index, route.length - 1)
  for (const { visible, position: p } of friends) {
    assert.ok(visible && clear(p.x, p.z) && Math.abs(p.y - ground.height(p.x, p.z)) < 1e-5)
  }
}

const stations = [[-1.57, -3.75], [-10.97, 2.32], [-7.34, 0.57], [2.61, 3.57], [12.06, 1.02], [10.22, -1.48]]
const clear = (x, z) => stations.every(([u, v]) => Math.hypot(x - u, z - v) > 1.03)
const objects = scene.children.length
for (const end of [[-9.2, 2.5], [-2.2, -4.2], [11, -3.2]]) roundTrip(party, paths, homeFoot(), end, clear, checkView)
assert.equal(scene.children.length, objects)
cove.foot = [mid, paths.height(mid, eastBridge.z), eastBridge.z]
show({}, true)
assert.deepEqual(cove.foot, homeFoot(), 'removing the eastern crossing safely returns the party')
assert.ok(party.fresh && Number.isNaN(paths.height(mid, eastBridge.z)))

// A generated course crosses an active work row, bridges and more than one steps island.
const steps = Array.from({ length: 9 }, (_, i) => ({ id: `m${i + 1}`, area: 'education', name: 'A', label: 'Education', goal: 'Goal' }))
const world = planWorld(layoutStones(steps, new Set()), 'sample-1')
const obs = obstacles(world, decor(world))
for (const robot of world.stations) obs.push([robot.x, robot.z, 0.55])
const spots = workSpots(world, [null, 'm1', 'm1', 'm1', null, null].map((workAt) => ({ workAt })))
const race = new RacePaths(world, obs), dream = world.isles.at(-1)
roundTrip(new TrailParty(scene, hare(scene).body, 0.75), race, [0, race.height(0, 0), 0], [dream.x - 0.9, dream.z + 1.2],
  (x, z) => spots.every((s) => Math.hypot(x - s.x, z - s.z) > 0.8))

const { marker, digit, beacon } = cloudNine()
for (const m of [marker, digit, beacon]) finite(m)
assert.ok(!beacon.visible && digit.visible && digit.parent === marker)
assert.equal(cloudNineLit(planWorld(layoutStones([], new Set()), 'empty'), []), false)
const waiting = planWorld(layoutStones(steps, new Set(), [{ area: 'workplace', label: 'Workplace', count: 1 }]), 'waiting')
const states = world.sites.map(() => 'done')
assert.equal(cloudNineLit(waiting, states), false, 'undisclosed steps have not been completed')
assert.equal(cloudNineLit(world, states.slice(1)), false)
assert.equal(cloudNineLit(world, states), true)
states[0] = 'current'
assert.equal(cloudNineLit(world, states), false)
console.log('Cloud Valley: terrain, party, crossings, plan and Cloud 9 checks passed')