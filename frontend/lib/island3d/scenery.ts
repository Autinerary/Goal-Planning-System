/** Races-specific sky crossings and landmarks. Terrain and crowns are shared with Path in island/clouds.js. */
import { Kit, TAU, type P3 } from './kit'
import { GRASS_Y, bridgeY, type Isle, type Span } from '../island/world'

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
 * A footbridge from cloud to cloud: built along local x, then turned to the span.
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

/** The lookout, extending into the sky in +z from (x, z). */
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
  for (const side of [-1, 1]) {
    k.puff(x + side * 0.85, 0.04, end - 0.7, 1.21, 0.76, 1.44, '#c9d9ff')
    k.puff(x + side * 1.37, 0.13, end, 0.64, 0.52, 0.69, '#f9fcff')
  }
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

/** The illustrated map's Cloud 9. The gold sunburst is an earned part, not an idle animation. */
export function cloudNine() {
  const k = new Kit()
  k.drum(0, 0.13, 0, 1.32, 1.48, 0.26, '#7052ac', 32)
  k.ring(0, 0.25, 0, 1.26, 0.075, '#ffc952')
  k.drum(0, 0.29, 0, 1.15, 1.24, 0.1, '#fff6d9', 32)
  for (let i = 0; i < 12; i++) {
    const a = i * TAU / 12
    k.puff(0.75 * Math.cos(a), 0.49 + i * 0.11, 0.64 * Math.sin(a), 0.58, 0.35, 0.52, '#ffffff')
  }
  k.puff(0, 2.07, 0, 2.1, 0.81, 0.96, '#8855d9')
  k.puff(-1.35, 2.52, 0, 1.02, 1.05, 0.87, '#5399ff')
  k.puff(1.5, 2.39, 0, 0.98, 0.91, 0.83, '#b172f3')
  k.puff(0.84, 3, -0.06, 1.08, 1.08, 1, '#936aef')
  k.puff(-0.46, 3.24, 0, 1.32, 1.35, 1.03, '#7673ee')
  const marker = k.bake('Dream Self · Cloud 9', { cast: false })
  // Keep the whole numeral above the arriving party. Its own bounds protect
  // it from the portrait and labels without reserving the entire cloud.
  const nine = new Kit()
  const white = '#fffdfa'
  nine.ring(0, 3.88, 1.07, 0.45, 0.135, white, true)
  const tail: P3[] = [[0.45, 3.88, 1.07], [0.38, 3.41, 1.07], [0.11, 3.07, 1.07], [-0.3, 2.94, 1.07]]
  for (let i = 1; i < tail.length; i++) {
    nine.beam(tail[i - 1], tail[i], 0.135, white)
    nine.ball(...tail[i], 0.135, 0.135, 0.135, white)
  }
  const digit = nine.bake('Cloud 9 · numeral', { cast: false, receive: false, unlit: true })
  const rays = new Kit()
  rays.ring(0, 2.88, -0.6, 2.25, 0.083, '#ffcf56', true)
  for (let i = 0; i < 13; i++) {
    const a = (i * Math.PI) / 12
    rays.rock(2.67 * Math.cos(a), 2.88 + 2.67 * Math.sin(a), -0.6, 0.09, i % 2 ? 0.22 : 0.35, 0.08, '#ffbd46', 0, a - Math.PI / 2)
  }
  const beacon = rays.bake('Cloud 9 · every step complete', { cast: false, receive: false, unlit: true })
  beacon.visible = false
  marker.add(digit, beacon)
  return { marker, digit, beacon }
}

/** The mist can thin around the party without removing the lock or revealing any sites. */
export function cloudBank(land: Kit, isle: Pick<Isle, 'x' | 'z' | 'rx' | 'rz'>, rng: () => number) {
  const k = new Kit()
  const puffs = 9
  for (let i = 0; i < puffs; i++) {
    const a = (i / puffs) * TAU + rng() * 0.4
    const d = 0.2 + rng() * 0.55
    const x = isle.x + Math.cos(a) * isle.rx * d
    const z = isle.z + Math.sin(a) * isle.rz * d
    const s = 1.6 + rng() * 1.5
    k.puff(x, GRASS_Y + 0.7 + rng() * 0.5, z, s * 1.18, s * 0.58, s, i % 3 ? '#ac9ddf' : '#8377ba')
  }
  k.puff(isle.x, GRASS_Y + 1.85, isle.z, isle.rx * 0.55, 1.3, isle.rz * 0.5, '#9387d2')
  land.at(isle.x, GRASS_Y + 3.65, isle.z, -0.28, 1, (b) => {
    b.ring(0, 0.44, 0, 0.44, 0.12, '#fff6d2', true)
    b.box(0, 0, 0, 1.36, 1.06, 0.43, '#ffbf63')
    b.ball(0, 0.09, 0.23, 0.145, 0.145, 0.035, '#433467')
    b.box(0, -0.13, 0.23, 0.13, 0.3, 0.05, '#433467')
  })
  const mist = k.bake('Violet mist', { cast: false, receive: false })
  mist.material.transparent = true
  mist.material.forceSinglePass = true
  return mist
}
