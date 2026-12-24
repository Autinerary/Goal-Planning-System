/**
 * Your island as a flat map (Races > Island > Map): the same archipelago as the 3D view (lib/island/world.ts), drawn
 * as islands floating in the sky in the brand's Cloud Valley style (public/brand/cloud-valley.svg, the stepping
 * stones' scenery): blue-white cloud tops, lavender shadows, cotton trees, crystals and flowers.
 *
 * This file says where things go on the map, so the page only draws: how world units become map pixels (seen from
 * a little above, so the ground is squashed and upright things stand up), where the trees, crystals and flowers
 * are, and what the robots walk round. Both views use the same decorations. Pure; tested by lib/island/flat.test.mjs.
 */
import type { Obstacle } from '../island3d/walking'
import { frontOf } from './crew'
import { PROP_RADIUS, coastShape, dice, hash, inland, type Isle, type World } from './world'

/** Map pixels per world unit at zoom 1. */
export const UNIT = 28
/** The ground seen from above at an angle: a unit north–south is this much of a unit across. */
export const SQUASH = 0.6
/** Room above the top island for tall things and labels, and below the bottom one for the billows. */
const TOP = 150
const BOTTOM = 230
const SIDE = 60

export interface Frame {
  /** The map's size in pixels at zoom 1. */
  width: number
  height: number
  /** World x and z to map pixels. */
  x(x: number): number
  y(z: number): number
}

export function frame(world: World): Frame {
  const { x0, x1, z0, z1 } = world.bounds
  return {
    width: Math.ceil((x1 - x0) * UNIT + SIDE * 2),
    height: Math.ceil((z1 - z0) * UNIT * SQUASH + TOP + BOTTOM),
    x: (x) => (x - x0) * UNIT + SIDE,
    y: (z) => (z - z0) * UNIT * SQUASH + TOP,
  }
}

/** An island's coast as map points, going round from the east (`n` points). */
export function coast(isle: Pick<Isle, 'x' | 'z' | 'rx' | 'rz' | 'seed'>, f: Frame, n = 48, grow = 0): [number, number][] {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2
    const r = coastShape(a, isle.seed)
    return [f.x(isle.x + Math.cos(a) * (isle.rx * r + grow)), f.y(isle.z + Math.sin(a) * (isle.rz * r + grow))] as [number, number]
  })
}

/** How deep an island's cloud base hangs below its front edge, in map pixels. */
export function rockDepth(isle: Pick<Isle, 'rx' | 'rz' | 'kind'>): number {
  const base = (isle.rx + isle.rz) * UNIT * 0.3
  return Math.round(isle.kind === 'dream' ? base * 0.7 : base)
}

export type DecorKind = 'pine' | 'gem' | 'flowers'

export interface Decor {
  kind: DecorKind
  x: number
  z: number
  /** Size, about 0.5 to 1. */
  s: number
  isle: number
  /** Which of a few looks (flower colours, a pine's shade). */
  look: number
}

/**
 * Trees, crystals and flowers for each island: round the rim, never on a path, a site, the space in front of a site
 * (where the robots stand), a bridge's end, a prop or the home court. The same world always gets the same ones.
 */
/** How far below a robot (towards you, on the map) a tree would hide it. */
const BELOW = 1.1

export function decor(world: World): Decor[] {
  const out: Decor[] = []
  const rng = dice(hash(world.isles.map((i) => `${i.kind}${i.seed}`).join('|')) ^ 0x5eed)
  const keep: Obstacle[] = []
  for (const s of world.sites) {
    keep.push([s.x, s.z, 1.75])
    // The row in front of it where its robots stand (lib/island/crew.ts), and the ground just below that row on the
    // map, where a tree would stand in front of them.
    const row = frontOf(world, s.index)
    for (const side of [-1.2, -0.4, 0.4, 1.2]) {
      const x = row.x - row.uz * side, z = row.z + row.ux * side
      keep.push([x, z, 0.85], [x, z + BELOW, 0.85])
    }
  }
  for (const span of world.spans) keep.push([span.a[0], span.a[1], 2.1], [span.b[0], span.b[1], 2.1])
  for (const line of world.paths) {
    for (let i = 0; i < line.length - 1; i++) {
      for (let t = 0; t <= 1; t += 0.2) keep.push([line[i][0] + (line[i + 1][0] - line[i][0]) * t, line[i][1] + (line[i + 1][1] - line[i][1]) * t, 0.95])
    }
  }
  const home = world.isles[0]
  keep.push([home.x, home.z, 2.7])
  for (const p of world.props) keep.push([p.x, p.z, PROP_RADIUS[p.kind] + 0.6])
  for (const st of world.stations) keep.push([st.x, st.z, 1.05], [st.x, st.z + BELOW, 0.85])
  const dream = world.isles[world.isles.length - 1]
  if (dream?.kind === 'dream') keep.push([dream.x, dream.z - 0.4, 3])
  const clear = (x: number, z: number, r: number) => keep.every(([cx, cz, cr]) => (cx - x) ** 2 + (cz - z) ** 2 > (cr + r) ** 2)

  for (const isle of world.isles) {
    const want = isle.kind === 'home' ? 8 : isle.kind === 'dream' ? 5 : isle.kind === 'clouded' ? 5 : isle.sites.length > 4 ? 10 : isle.sites.length > 2 ? 8 : 7
    let placed = 0
    for (let attempt = 0; attempt < 400 && placed < want; attempt++) {
      const a = rng() * Math.PI * 2
      const d = 0.5 + Math.sqrt(rng()) * 0.5
      const x = isle.x + Math.cos(a) * isle.rx * d
      const z = isle.z + Math.sin(a) * isle.rz * d
      const s = 0.55 + rng() * 0.45
      if (!inland(isle, x, z, 0.5 + s * 0.25) || !clear(x, z, s * 0.5)) continue
      out.push({ kind: 'pine', x: r3(x), z: r3(z), s: r3(s), isle: isle.index, look: Math.floor(rng() * 3) })
      keep.push([x, z, s * 0.65])
      placed++
    }
    // A crystal or two.
    for (let g = 0; g < 2; g++) {
      const a = rng() * Math.PI * 2
      const x = isle.x + Math.cos(a) * isle.rx * 0.72
      const z = isle.z + Math.sin(a) * isle.rz * 0.72
      const s = 0.55 + rng() * 0.35
      if (inland(isle, x, z, 0.7) && clear(x, z, 0.6)) {
        out.push({ kind: 'gem', x: r3(x), z: r3(z), s: r3(s), isle: isle.index, look: 0 })
        keep.push([x, z, 0.75])
      }
    }
    // Flowers round the rim.
    const count = Math.round(Math.max(isle.rx, isle.rz) * 1.5)
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rng() * 0.3
      const r = 0.74 + rng() * 0.14
      const x = isle.x + Math.cos(a) * isle.rx * r
      const z = isle.z + Math.sin(a) * isle.rz * r
      if (!inland(isle, x, z, 0.35) || !clear(x, z, 0.3)) continue
      out.push({ kind: 'flowers', x: r3(x), z: r3(z), s: r3(0.75 + rng() * 0.4), isle: isle.index, look: i % 3 })
      keep.push([x, z, 0.35])
    }
  }
  return out
}

const r3 = (v: number) => Math.round(v * 1000) / 1000

/** What the robots walk round on the map: the sites, the props, the Dream Self's cloud, trees and crystals. */
export function obstacles(world: World, things: Decor[]): Obstacle[] {
  const out: Obstacle[] = []
  for (const s of world.sites) out.push([s.x, s.z, 1.05])
  for (const p of world.props) out.push([p.x, p.z, PROP_RADIUS[p.kind]])
  const dream = world.isles[world.isles.length - 1]
  if (dream?.kind === 'dream') out.push([dream.x, dream.z - 0.4, 1.3])
  for (const d of things) {
    if (d.kind === 'pine') out.push([d.x, d.z, d.s * 0.4 + 0.12])
    else if (d.kind === 'gem') out.push([d.x, d.z, 0.42])
  }
  return out
}

/**
 * How far below the straight line a footbridge's rope deck sags at a point on it, in map pixels: bridges between
 * floating islands hang. 0 off the bridges.
 */
export function sag(world: World, x: number, z: number): number {
  for (const s of world.spans) {
    const dx = s.b[0] - s.a[0]
    const dz = s.b[1] - s.a[1]
    const length = Math.hypot(dx, dz)
    if (!length) continue
    const along = ((x - s.a[0]) * dx + (z - s.a[1]) * dz) / (length * length)
    if (along <= 0 || along >= 1) continue
    const side = Math.abs((x - s.a[0]) * -dz + (z - s.a[1]) * dx) / length
    if (side > 0.9) continue
    return SAG * length * 4 * along * (1 - along)
  }
  return 0
}

/** Pixels of sag per world unit of bridge, at the middle. */
export const SAG = 3.6
