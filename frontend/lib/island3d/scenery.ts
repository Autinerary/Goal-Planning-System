/**
 * The islands' scenery, from the team's Hurtle 3D prototype (public/preview/hurtle-3d.html): cliffs and beaches,
 * sandy paths, trees, flowers, footbridges, the pier and the boats. The prototype placed each by hand on one island;
 * here they take an island or a bridge from lib/island/world.ts.
 */
import * as THREE from 'three'
import { Kit, TAU, vec, type P3 } from './kit'
import { GRASS_Y, coastShape, type Isle, type Span } from '../island/world'

export const BRIDGE_RISE = 0.56
/** A bridge's deck height, a fraction t of the way across. */
export const bridgeY = (t: number) => GRASS_Y + 0.075 + 4 * BRIDGE_RISE * t * (1 - t)

/** An island's cliffs, beach and grass top (the prototype's bluff). */
export function bluff(k: Kit, isle: Pick<Isle, 'x' | 'z' | 'rx' | 'rz' | 'seed'>, rng: () => number, y = GRASS_Y) {
  const { x, z, rx, rz, seed } = isle
  const count = 48
  const contour: P3[][] = []
  for (let i = 0; i < count; i++) {
    const angle = (TAU * i) / count
    const c = Math.cos(angle)
    const s = Math.sin(angle)
    const shape = coastShape(angle, seed)
    const r = (plus: number, height: number): P3 => [x + c * (shape * rx + plus), height, z + s * (shape * rz + plus)]
    const beach = 0.52 + 0.93 * Math.pow(0.5 + 0.5 * Math.sin(3 * angle + seed), 2) + rng() * 0.12
    const slope = 0.46 + 0.17 * Math.sin(angle * 5 + seed)
    const shin = 0.12 + 0.18 * rng()
    const soil = 0.61 + 0.16 * rng()
    contour.push([
      r(beach + 1.05, 0.011), r(beach + 0.31, 0.018), r(beach + 0.23, 0.028), r(beach, 0.058),
      r(beach * 0.78, 0.21 + rng() * 0.07), r(0.35, 0.32), r(0.2, y * slope), r(0.04, y * soil),
      r(0.13, y - 0.32), r(0.09, y - 0.13), r(0, y), r(-0.28, y), r(-0.72, y),
    ])
    if (i % 3 === 0) {
      const at = r(beach * 0.62, 0.26)
      k.rock(at[0], at[1], at[2], shin + 0.1, shin, shin * 1.23, i % 6 ? '#dcac77' : '#d79665', angle)
      k.rock(at[0] + 0.24, 0.27, at[2] + 0.27, 0.11, 0.07, 0.1, '#ffedaf')
    }
    if (i % 5 === 1) {
      const a = r(0.17, 0.52)
      k.rock(a[0], a[1], a[2], 0.27 + rng() * 0.19, 0.66 + rng() * 0.44, 0.42 + rng() * 0.35, i % 2 ? '#a16e60' : '#a48171', -angle, 0.19)
    }
  }
  const colours = [
    ['#41d2c7', '#54d9ca', '#4dd0c8'], ['#cdfff1', '#7ceadd', '#f8fff5', '#fcfff3'], ['#a2edcf', '#97efd3'],
    ['#ffc87b', '#ffd58e', '#ffe2a3'], ['#f6b96c', '#ffce7f', '#ffd687'],
    ['#ba795d', '#bb8269', '#a47260', '#cd8761'], ['#99635c', '#b37c67', '#ca8464', '#996351'],
    ['#996450', '#a76751', '#8e604e'], ['#598d50', '#608c42', '#599450'],
    ['#a4d858', '#acdf63', '#bee35e'], ['#acd758', '#a5d457', '#add961'], ['#9fd457', '#9cce53', '#9acf54'],
  ]
  for (let i = 0; i < count; i++) {
    const a = contour[i]
    const b = contour[(i + 1) % count]
    for (let j = 0; j < colours.length; j++) {
      const palette = colours[j]
      k.quad(a[j], a[j + 1], b[j + 1], b[j], palette[Math.floor(palette.length * rng())])
    }
    k.tri([x, y, z], b[12], a[12], '#9cd155')
  }
}

/** A sandy footpath along a smooth line. */
export function path(k: Kit, coords: [number, number][], width: number, y = GRASS_Y + 0.018) {
  if (coords.length < 2) return
  const spline = new THREE.CatmullRomCurve3(coords.map(([x, z]) => vec(x, y, z)))
  const count = Math.max(2, Math.ceil(spline.getLength() * 3.3))
  let last: P3[] | undefined
  for (let i = 0; i <= count; i++) {
    const centre = spline.getPointAt(i / count)
    const tangent = spline.getTangentAt(i / count)
    const across = vec(-tangent.z, 0, tangent.x).multiplyScalar(width / 2)
    const points = [-1.12, -1, 1, 1.12].map((s) => centre.clone().addScaledVector(across, s).toArray() as P3)
    if (last) for (let j = 0; j < 3; j++) k.quad(last[j], last[j + 1], points[j + 1], points[j], j === 1 ? '#f9d481' : '#dfb768')
    if (i % 2 === 0) {
      const p = centre.clone().addScaledVector(across, 0.56 * Math.sin(i * 12.9))
      k.rock(p.x, y + 0.016, p.z, 0.14, 0.025, 0.095, '#ffeca1', i)
    }
    last = points
  }
}

export function pine(k: Kit, x: number, y: number, z: number, s: number, shade = 0) {
  k.at(x, y, z, shade * 0.5, s, (b) => {
    b.rock(0, 0.015, 0, 0.59, 0.047, 0.48, '#6bab49')
    b.drum(0, 0.62, 0, 0.113, 0.18, 1.32, '#815036', 7)
    const sets = [['#23694f', '#27835a', '#44a664'], ['#147568', '#209571', '#6cc863'], ['#18635c', '#27876e', '#399d79']]
    const coats = sets[shade % sets.length]
    for (let j = 0; j < 3; j++) b.drum(0, 1.26 + j * 0.57, 0, 0.045, 0.92 - j * 0.166, 1.42, coats[j], 8, j * 0.6)
  })
}

export function tree(k: Kit, x: number, y: number, z: number, size: number, blossom = false) {
  const tones = blossom ? ['#e86d73', '#f4818b', '#ffaca3', '#ffbdad'] : ['#418f45', '#5db241', '#7bc637', '#9bd53a']
  k.at(x, y, z, 0.6, size, (b) => {
    b.drum(0, 0.73, 0, 0.11, 0.18, 1.58, '#824c37', 7)
    for (const dir of [-1, 1]) b.beam([0, 0.72, 0], [dir * 0.56, 1.43, 0.05], 0.1, '#794d37', 0.06)
    b.rock(0.05, 1.53, -0.29, 1.08, 0.91, 0.92, tones[0])
    b.rock(0.53, 1.81, 0.15, 0.75, 0.86, 0.76, tones[1], 0.43)
    b.rock(-0.58, 1.72, 0.25, 0.78, 0.68, 0.79, tones[2], 1.84)
    b.rock(-0.13, 2.25, -0.14, 0.9, 0.78, 0.84, tones[3], 2.11)
    if (blossom) for (let i = 0; i < 7; i++) b.rock(0.74 * Math.cos(i * 4), 1.86 + 0.38 * Math.sin(i * 7), 0.8 * Math.sin(i * 4), 0.14, 0.13, 0.12, '#ffe2ba', i)
  })
}

export function bush(k: Kit, x: number, y: number, z: number, r: number, col = '#66b636') {
  k.rock(x, y + r * 0.29, z, r, r * 0.68, r * 0.82, '#368a4d', x)
  k.rock(x + r * 0.45, y + r * 0.35, z + r * 0.1, r * 0.64, r * 0.72, r * 0.71, col, z)
  k.rock(x - r * 0.3, y + r * 0.66, z - 0.07, r * 0.73, r * 0.66, r * 0.77, col, x + 2)
}

export function flowers(k: Kit, x: number, y: number, z: number, s = 1, colour = '#ff835a') {
  for (let i = 0; i < 3; i++) {
    const a = x + 0.17 * (i - 1) * s
    const b = z + 0.11 * (i % 2) * s
    const height = (i === 1 ? 0.36 : 0.21) * s
    k.beam([a, y, b], [a, y + height, b], 0.023 * s, '#328357')
    k.rock(a, y + height, b, 0.114 * s, 0.105 * s, 0.11 * s, i === 2 ? '#fff5d1' : colour, i)
    k.rock(a, y + height + 0.072 * s, b, 0.052 * s, 0.05 * s, 0.06 * s, '#ffcf45')
  }
}

export function flag(k: Kit, x: number, y: number, z: number, height: number, paint: string, dir = 1) {
  k.beam([x, y, z], [x, y + height, z], 0.041, '#7b4838')
  k.rock(x, y + height, z, 0.09, 0.09, 0.09, '#ffbf52')
  const a = y + height - 0.08
  k.quad([x, a, z], [x + 0.58 * dir, a - 0.07, z + 0.14], [x + 0.58 * dir, a - 0.57, z + 0.14], [x, a - 0.5, z], paint)
  k.tri([x + 0.58 * dir, a - 0.07, z + 0.14], [x + 1.16 * dir, a - 0.21, z], [x + 0.58 * dir, a - 0.57, z + 0.14], paint)
}

export function gem(k: Kit, x: number, y: number, z: number, scale: number) {
  k.at(x, y, z, 0.15, scale, (b) => {
    for (const [xx, zz, size, c] of [[0.18, -0.17, 1.14, '#728eee'], [-0.24, 0.08, 0.77, '#55d3d7'], [0.35, 0.22, 0.48, '#a291f6']] as const) {
      b.drum(xx, size * 0.43, zz, 0.24 * size, 0.16 * size, size * 0.89, c, 5)
      b.drum(xx, size * 1.06, zz, 0.01, 0.24 * size, size * 0.4, '#b2fff3', 5)
    }
  })
}

export function post(k: Kit, x: number, y: number, z: number, lamp = false) {
  k.drum(x, y + 0.41, z, 0.088, 0.117, 0.94, '#88492c', 9)
  k.drum(x, y + 0.89, z, 0.107, 0.112, 0.09, '#fac47e', 9)
  k.drum(x, y + 0.7, z, 0.12, 0.12, 0.12, '#e8b454', 9)
  if (lamp) {
    k.drum(x, y + 0.97, z, 0.157, 0.12, 0.13, '#26455a', 6)
    k.drum(x, y + 1.18, z, 0.137, 0.11, 0.33, '#ffe08a', 6)
    k.drum(x, y + 1.42, z, 0.035, 0.21, 0.2, '#205066', 6)
    k.rock(x, y + 1.54, z, 0.057, 0.06, 0.057, '#fdbd45')
  }
}

export function rope(k: Kit, a: P3, b: P3) {
  const mid: P3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 0.12, (a[2] + b[2]) / 2]
  k.beam(a, mid, 0.035, '#bd7541')
  k.beam(mid, b, 0.035, '#c58d56')
}

/**
 * A footbridge from grass to grass (the prototype's, which ran along x): built along local x, then turned to the span.
 * `lanterns` puts lamps on every other post, as the prototype's "lantern bridge" did.
 */
export function footbridge(k: Kit, span: Span, lanterns = false) {
  const [ax, az] = span.a
  const [bx, bz] = span.b
  const length = Math.hypot(bx - ax, bz - az)
  const yaw = -Math.atan2(bz - az, bx - ax)
  const breadth = 0.95
  const n = 18
  const dx = length / n
  const deck = lanterns ? ['#ffcf83', '#e8b575'] : ['#de9654', '#e7aa68']
  k.at(ax, 0, az, yaw, 1, (b) => {
    const point = (i: number, side: number, off = 0): P3 => [i * dx, bridgeY(i / n) + off, side * breadth]
    for (let i = 0; i < n; i++) {
      const y = bridgeY((i + 0.5) / n)
      const p = point(i, 0)
      const q = point(i + 1, 0)
      b.box((p[0] + q[0]) / 2, y - 0.077, 0, dx * 0.98, 0.15, 2.18, deck[i % 2], 0, Math.atan2(q[1] - p[1], dx))
      for (const side of [-1, 1]) b.beam(point(i, side, -0.23), point(i + 1, side, -0.23), 0.125, '#8e5338')
    }
    for (const side of [-1, 1]) {
      for (let i = 0; i <= n; i += 3) {
        const [x, y, zz] = point(i, side)
        post(b, x, y, zz, lanterns && i % 6 === 0)
        if (i < n) {
          rope(b, point(i, side, 0.71), point(i + 3, side, 0.71))
          b.beam(point(i, side, 0.37), point(i + 3, side, 0.37), 0.05, '#a76339')
        }
        if (i === 3 || i === n - 3) {
          b.drum(x, (y - 0.22) * 0.5, zz, 0.154, 0.19, y, '#693a32', 8)
          b.beam([x, 0.77, zz], point(i === 3 ? 8 : 10, side, -0.19), 0.095, '#80452b')
        }
      }
    }
  })
}

/** The pier, out to sea in +z from (x, z). */
export function pier(k: Kit, x: number, z: number, length: number) {
  const end = z + length
  const step = length / 14
  for (let n = 0; n < 14; n++) k.box(x, GRASS_Y - 0.045, z + (n + 0.5) * step, 2.45, 0.18, step * 0.953, n % 3 ? '#d69553' : '#f1aa5d')
  k.box(x, GRASS_Y - 0.18, end - 0.06, 2.5, 0.23, 0.21, '#8c4b31')
  for (const side of [-1, 1]) {
    const xx = x + 1.08 * side
    k.box(xx, GRASS_Y - 0.19, (z + end) / 2, 0.21, 0.21, length, '#834d35')
    for (let j = 0; j < 4; j++) {
      const zz = z + 0.12 + (j * (length - 0.3)) / 3
      k.drum(xx, GRASS_Y * 0.5, zz, 0.15, 0.18, GRASS_Y + 0.1, '#773c29', 8)
      post(k, xx, GRASS_Y, zz, j === 3)
      if (j < 3) rope(k, [xx, GRASS_Y + 0.71, zz], [xx, GRASS_Y + 0.71, zz + (length - 0.3) / 3])
    }
  }
  k.ring(x - 0.79, GRASS_Y - 0.28, end + 0.08, 0.3, 0.078, '#ea572a', true)
  for (const dx of [-0.79, 0.79]) k.rock(x + dx, 0, end, 0.57, 0.09, 0.34, '#ccfff9')
}

/** The paved court at the middle of the home island, where you start. */
export function court(k: Kit, x: number, z: number) {
  k.drum(x, GRASS_Y + 0.035, z, 1.95, 2.04, 0.12, '#ba8d5c', 32)
  for (let i = 0; i < 28; i++) {
    const a = (i * TAU) / 28
    k.box(x + Math.sin(a) * 1.72, GRASS_Y + 0.104, z + Math.cos(a) * 1.72, 0.371, 0.081, 0.41, ['#fee7b4', '#fbdfa4', '#fff2cc'][i % 3], a)
  }
  k.drum(x, GRASS_Y + 0.088, z, 1.52, 1.52, 0.109, '#ffe7b4', 32)
  k.ring(x, GRASS_Y + 0.142, z, 1.41, 0.03, '#c89358')
  k.ring(x, GRASS_Y + 0.143, z, 1.24, 0.019, '#cd9454')
}

export function sailboat(k: Kit, x: number, z: number, yaw: number, scale: number, accent: string) {
  k.at(x, 0, z, yaw, scale, (b) => {
    b.rock(0, 0.025, 0, 2.1, 0.055, 0.96, '#65ded5')
    b.rock(0, 0.11, 0, 1.62, 0.48, 0.68, '#24527a')
    b.rock(0, 0.32, 0, 1.67, 0.33, 0.72, '#fff6d9')
    b.rock(0, 0.46, 0, 1.42, 0.18, 0.57, '#bc7146')
    b.beam([-0.28, 0.4, 0], [-0.28, 3.66, 0], 0.051, '#84533a')
    b.tri([-0.3, 3.64, 0], [-0.3, 3.31, 0], [-0.95, 3.49, 0], accent)
    b.tri([-0.36, 3.19, 0], [-1.37, 0.96, 0.05], [-0.36, 0.91, 0], accent)
    b.tri([-0.2, 3.32, 0], [1.41, 0.82, 0], [0.46, 1.49, 0.35], '#fffbd8')
    b.tri([-0.2, 3.32, 0], [0.46, 1.49, 0.35], [-0.2, 0.75, 0], '#ffffed')
    b.tri([-0.2, 0.75, 0], [0.46, 1.49, 0.35], [1.41, 0.82, 0], '#ffe1a0')
    b.beam([-1.65, 0.05, 0.58], [-3.4, 0.05, 0.94], 0.035, '#f0ffea', 0.015)
    b.beam([-0.94, 0.05, -0.66], [-2.7, 0.05, -0.86], 0.05, '#e5ffff', 0.01)
  })
}

/** Rocks standing in the shallows. */
export function skerry(k: Kit, x: number, z: number, r: number) {
  k.rock(x, 0.04, z, r * 1.45, 0.082, r * 1.3, '#bbfae7')
  k.rock(x, 0.11, z, r * 1.21, r * 0.77, r, '#697786', x, 0.16)
  k.rock(x - 0.15 * r, 0.3 * r, z - 0.08, r * 0.92, r * 0.7, r * 0.86, '#929089', z, -0.1)
}

/** A bank of cloud resting on an island that hasn't opened yet (Autinerary's clouds: soft, white, a little violet). */
export function cloudBank(k: Kit, isle: Pick<Isle, 'x' | 'z' | 'rx' | 'rz'>, rng: () => number) {
  const puffs = 9
  for (let i = 0; i < puffs; i++) {
    const a = (i / puffs) * TAU + rng() * 0.4
    const d = 0.2 + rng() * 0.55
    const x = isle.x + Math.cos(a) * isle.rx * d
    const z = isle.z + Math.sin(a) * isle.rz * d
    const s = 1.6 + rng() * 1.5
    k.ball(x, GRASS_Y + 1.1 + rng() * 1.4, z, s * 1.35, s * 0.72, s, i % 3 ? '#fbfaff' : '#eee9ff')
  }
  k.ball(isle.x, GRASS_Y + 2.3, isle.z, isle.rx * 0.55, 1.5, isle.rz * 0.5, '#ffffff')
}
