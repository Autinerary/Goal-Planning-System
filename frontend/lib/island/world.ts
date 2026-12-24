/**
 * Your island (December 2026): the plan as an archipelago, after the team's Hurtle 3D prototype
 * (public/preview/hurtle-3d.html). That prototype played two made-up goals of three steps on one hand-built island;
 * this file lays out a real plan of any length.
 *
 * - The home island comes first: the six agents stand there, each by the thing it works with.
 * - Then one island per life area, in plan order, with a building site for each of its steps around a footpath.
 *   An area with more than SITES_PER_ISLE steps carries on to a second island.
 * - Areas not opened yet (one life area first, lib/lifeAreas.ts) are islands under the clouds, with no sites.
 * - Last, the Dream Self island with Cloud 9.
 * - A footbridge joins each island to the next.
 *
 * Pure layout from the stepping stones' layout (lib/steppingStones.ts), which already says which step is done, which
 * one you're on and which wait. World units match the prototype: y is up, x east, z south (towards the camera).
 * The 3D scene (lib/island3d) only draws what this says. Tested by lib/island/world.test.mjs.
 */
import type { StonesLayout, StoneState } from '../steppingStones'

/** The most sites around one island's footpath. */
export const SITES_PER_ISLE = 6
/** Original walking elevation, now the flat tops of the clouds. */
export const GRASS_Y = 1.78
/** Open sky between cloud islands, crossed by a footbridge. */
export const GAP = 5.2

/** How high a footbridge's deck rises in the middle, and its height a fraction t of the way across (the 3D scene and
 *  the walking grid both use it, so it lives here, away from three.js). */
export const BRIDGE_RISE = 0.56
export const bridgeY = (t: number) => GRASS_Y + 0.075 + 4 * BRIDGE_RISE * t * (1 - t)

export type IsleKind = 'home' | 'steps' | 'clouded' | 'dream'
/** What a finished step builds on its site. The first three are the prototype's own; the rest are drawn the same way. */
export type BuildKind = 'hall' | 'garden' | 'lighthouse' | 'cottage' | 'windmill' | 'gazebo'
export const BUILDS: BuildKind[] = ['hall', 'garden', 'cottage', 'lighthouse', 'gazebo', 'windmill']

/** The things the agents stand beside on the home island (lib/island/agents.ts says whose is which). */
export type PropKind = 'observatory' | 'board' | 'stall' | 'clock' | 'bench' | 'workbench'
/** How much ground each prop takes, for walking round it (the 3D scene and the flat map draw them this size). */
export const PROP_RADIUS: Record<PropKind, number> = {
  observatory: 1.45, board: 0.75, stall: 1.05, clock: 0.45, bench: 0.85, workbench: 0.95,
}

export interface Site {
  index: number
  /** The step's id and its number on the whole path, from 1. */
  id: string
  n: number
  name: string
  /** Its index in StonesLayout.stones. */
  stone: number
  isle: number
  x: number
  z: number
  /** Which way the building faces (radians about y; 0 faces the camera's side, +z). */
  yaw: number
  state: StoneState
  build: BuildKind
}

export interface Isle {
  index: number
  kind: IsleKind
  x: number
  z: number
  /** The deck's half-widths, before the coast's wobble (coastShape). */
  rx: number
  rz: number
  seed: number
  /** Its life area (StonesLayout.lands index), -1 for home and the Dream Self. */
  land: number
  label: string
  /** For an area on more than one island: which one this is, from 1, and how many. */
  part: number
  parts: number
  /** Indices into World.sites, in path order. */
  sites: number[]
  /** Radius of the ring the sites stand on. */
  ring: number
  /** Directions (radians, x = cos, z = sin) of the bridge in from the island before and out to the one after. */
  entry: number | null
  exit: number | null
  steps: number
  done: number
  /** Its steps wait until the area before is done. */
  locked: boolean
}

export interface Span {
  /** Where the bridge leaves `from` and arrives on `to`. */
  a: [number, number]
  b: [number, number]
  from: number
  to: number
}

export interface Station {
  /** Index into ISLAND_AGENTS (lib/island/agents.ts). */
  agent: number
  x: number
  z: number
  yaw: number
}

export interface Prop {
  kind: PropKind
  x: number
  z: number
  yaw: number
}

export interface World {
  isles: Isle[]
  sites: Site[]
  spans: Span[]
  stations: Station[]
  props: Prop[]
  /** The footpaths drawn on each island: lists of [x, z] for a smooth line. */
  paths: [number, number][][]
  /** The lookout on the home island. */
  pier: { x: number; z: number; length: number }
  /** Where you stand when the island opens, and which way you face. */
  spawn: { x: number; z: number; heading: number }
  /** The island the camera starts on: the one with your step on it. */
  focus: number
  bounds: { x0: number; x1: number; z0: number; z1: number }
}

/** A visit alone never lights the destination. Use current progress, not the layout's initial states. */
export function cloudNineLit(world: World, states: readonly StoneState[]): boolean {
  return world.sites.length > 0 && world.sites.every((site) => states[site.index] === 'done') &&
    !world.isles.some((isle) => isle.kind === 'clouded')
}

const TAU = Math.PI * 2
const round = (v: number) => Math.round(v * 1000) / 1000
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
/** The smallest signed difference between two angles. */
export const turn = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))

/** The coast's wobble, as in the prototype: 1 on average, a little in and out around the island. */
export const coastShape = (angle: number, seed: number) =>
  1 + 0.052 * Math.cos(3 * angle + seed) + 0.044 * Math.cos(5 * angle + seed * 3) + 0.021 * Math.sin(8 * angle + seed * 2)

/** Whether a point is on an island, at least `margin` from its edge. */
export function inland(isle: Pick<Isle, 'x' | 'z' | 'rx' | 'rz' | 'seed'>, x: number, z: number, margin = 0.38): boolean {
  const dx = (x - isle.x) / isle.rx
  const dz = (z - isle.z) / isle.rz
  return Math.hypot(dx, dz) < coastShape(Math.atan2(dz, dx), isle.seed) - margin / Math.min(isle.rx, isle.rz)
}

/** How far from an island's middle the walking surface reaches in a direction. */
export function reach(isle: Pick<Isle, 'rx' | 'rz' | 'seed'>, angle: number): number {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  const k = Math.hypot(c / isle.rx, s / isle.rz)
  return coastShape(Math.atan2(s / isle.rz, c / isle.rx), isle.seed) / k
}

/** A small seeded random number generator (the prototype's), so an island is the same on every visit. */
export function dice(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

/** A number from a string, for seeds. */
export function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

function size(kind: IsleKind, sites: number): { rx: number; rz: number } {
  if (kind === 'home') return { rx: 7.2, rz: 6.5 }
  if (kind === 'dream') return { rx: 4.3, rz: 3.9 }
  if (kind === 'clouded') return { rx: 5.4, rz: 4.8 }
  const r = sites <= 2 ? 4.8 : sites <= 4 ? 5.6 : 6.5
  return { rx: r * 1.06, rz: r * 0.94 }
}

/** Where each agent stands on the home island and what is beside it: by the angle round the court, and its prop's. */
const HOME_STATIONS: { agent: number; angle: number; prop: PropKind; propReach: number; botReach: number }[] = [
  { agent: 0, angle: -Math.PI / 2, prop: 'observatory', propReach: 4.35, botReach: 2.75 },
  { agent: 1, angle: -2.55, prop: 'board', propReach: 4.75, botReach: 3.2 },
  { agent: 2, angle: -0.62, prop: 'stall', propReach: 4.75, botReach: 3.2 },
  { agent: 3, angle: 2.9, prop: 'clock', propReach: 4.95, botReach: 3.3 },
  { agent: 4, angle: 2.15, prop: 'bench', propReach: 4.7, botReach: 3.15 },
  { agent: 5, angle: 0.95, prop: 'workbench', propReach: 4.7, botReach: 3.15 },
]

/** Facing the camera's side, turned a little towards a point. */
function faceTowards(x: number, z: number, tx: number, tz: number, amount = 0.45): number {
  return round(amount * Math.atan2(tx - x, tz - z))
}

/**
 * The archipelago for a plan. `seedText` (the person's id, say) varies the coasts between people; the same plan and
 * seed always give the same world.
 */
export function planWorld(layout: StonesLayout, seedText = ''): World {
  const baseSeed = hash(seedText || 'autinerary')
  const rng = dice(baseSeed)

  // The islands, in order: home, each area's steps (SITES_PER_ISLE at most per island), the clouded areas, the dream.
  type Draft = { kind: IsleKind; land: number; label: string; stones: number[]; part: number; parts: number }
  const drafts: Draft[] = [{ kind: 'home', land: -1, label: 'Home', stones: [], part: 1, parts: 1 }]
  for (const land of layout.lands) {
    const stones = layout.stones.map((s, i) => (s.land === land.index ? i : -1)).filter((i) => i >= 0)
    if (land.clouded || !stones.length) {
      drafts.push({ kind: 'clouded', land: land.index, label: land.label, stones: [], part: 1, parts: 1 })
      continue
    }
    const parts = Math.ceil(stones.length / SITES_PER_ISLE)
    // Split as evenly as possible: 7 steps make 4 + 3, not 6 + 1.
    const per = Math.ceil(stones.length / parts)
    for (let p = 0; p < parts; p++) {
      drafts.push({ kind: 'steps', land: land.index, label: land.label, stones: stones.slice(p * per, (p + 1) * per), part: p + 1, parts })
    }
  }
  drafts.push({ kind: 'dream', land: -1, label: 'Dream Self', stones: [], part: 1, parts: 1 })

  const isles: Isle[] = []
  const sites: Site[] = []
  const spans: Span[] = []
  const paths: [number, number][][] = []
  drafts.forEach((d, index) => {
    const { rx, rz } = size(d.kind, d.stones.length)
    const seed = round(0.5 + rng() * 5)
    const prev = isles[index - 1]
    let x = 0
    let z = 0
    let entry: number | null = null
    if (prev) {
      // Set out from the last island's exit, far enough that the coasts are GAP apart.
      const out = prev.exit as number
      const probe = { rx, rz, seed }
      const dist = reach(prev, out) + GAP + reach(probe, out + Math.PI)
      x = round(prev.x + Math.cos(out) * dist)
      z = round(prev.z + Math.sin(out) * dist)
      entry = out + Math.PI
    }
    const n = d.stones.length
    const ring = n <= 1 ? 0 : round(Math.min(rx, rz) - 2.45)
    const isle: Isle = {
      index, kind: d.kind, x, z, rx, rz, seed, land: d.land, label: d.label, part: d.part, parts: d.parts,
      sites: [], ring, entry: entry === null ? null : round(Math.atan2(Math.sin(entry), Math.cos(entry))), exit: null,
      steps: n, done: d.stones.filter((s) => layout.stones[s].state === 'done').length,
      locked: n > 0 && d.stones.every((s) => layout.stones[s].state === 'locked'),
    }

    // The sites, round the ring from the bridge in: the entry falls between the last site and the first.
    const from = entry ?? Math.PI
    // What each builds: the kinds in an order of this island's own, so no two sites on an island build the same.
    const roll = dice(hash(d.stones.map((i) => layout.stones[i].id).join('|')))
    const kinds = [...BUILDS]
    for (let i = kinds.length - 1; i > 0; i--) {
      const j = Math.floor(roll() * (i + 1))
      ;[kinds[i], kinds[j]] = [kinds[j], kinds[i]]
    }
    const angles = d.stones.map((_, k) => from + (Math.PI / Math.max(1, n)) * (2 * k + 1))
    d.stones.forEach((stoneIndex, k) => {
      const stone = layout.stones[stoneIndex]
      const a = angles[k]
      // One site alone stands a little behind the middle, so the path can pass in front of it.
      const sx = n <= 1 ? x : x + Math.cos(a) * ring
      const sz = n <= 1 ? z - 1.25 : z + Math.sin(a) * ring
      const site: Site = {
        index: sites.length, id: stone.id, n: stone.n, name: stone.name, stone: stoneIndex, isle: index,
        x: round(sx), z: round(sz), yaw: faceTowards(sx, sz, x, z, 0.35), state: stone.state,
        build: kinds[k % kinds.length],
      }
      isle.sites.push(site.index)
      sites.push(site)
    })

    // The way out: between two sites, towards open sky ahead (east), drifting back towards z = 0.
    if (index < drafts.length - 1) {
      const target = clamp(-z / 14, -0.62, 0.62) + (index % 2 ? -0.18 : 0.18)
      let gaps: number[]
      if (n >= 2) gaps = Array.from({ length: n - 1 }, (_, k) => from + (TAU / n) * (k + 1))
      else gaps = [target]
      const ahead = gaps.filter((g) => Math.cos(g) > 0.2)
      const pool = ahead.length ? ahead : gaps
      const best = pool.reduce((a, b) => (Math.abs(turn(target, a)) <= Math.abs(turn(target, b)) ? a : b))
      isle.exit = round(Math.atan2(Math.sin(best), Math.cos(best)))
    }
    isles.push(isle)
  })

  // Footbridges, from cloud to cloud.
  for (let i = 1; i < isles.length; i++) {
    const a = isles[i - 1]
    const b = isles[i]
    const out = a.exit as number
    const ra = reach(a, out) - 0.55
    const rb = reach(b, out + Math.PI) - 0.55
    spans.push({
      a: [round(a.x + Math.cos(out) * ra), round(a.z + Math.sin(out) * ra)],
      b: [round(b.x - Math.cos(out) * rb), round(b.z - Math.sin(out) * rb)],
      from: i - 1, to: i,
    })
  }

  // Footpaths: in from the bridge, round the sites, out to the next bridge.
  for (const isle of isles) {
    const inner = Math.max(0, isle.ring - 1.75)
    const edge = (angle: number) => {
      const r = reach(isle, angle) - 0.6
      return [round(isle.x + Math.cos(angle) * r), round(isle.z + Math.sin(angle) * r)] as [number, number]
    }
    const centre: [number, number] = [isle.x, isle.z]
    if (isle.kind === 'steps' && isle.sites.length >= 2) {
      const loop = isle.sites.map((s) => {
        const a = Math.atan2(sites[s].z - isle.z, sites[s].x - isle.x)
        return [round(isle.x + Math.cos(a) * inner), round(isle.z + Math.sin(a) * inner)] as [number, number]
      })
      paths.push([...loop, loop[0], loop[1]])
      if (isle.entry !== null) paths.push([edge(isle.entry), nearestOf(loop, edge(isle.entry))])
      if (isle.exit !== null) paths.push([nearestOf(loop, edge(isle.exit)), edge(isle.exit)])
    } else if (isle.kind !== 'home') {
      const through: [number, number][] = []
      if (isle.entry !== null) through.push(edge(isle.entry))
      through.push(centre)
      if (isle.exit !== null) through.push(edge(isle.exit))
      if (through.length >= 2) paths.push(through)
    }
  }

  // The home island: the agents round the court, each by its prop; the pier goes south, the bridge leaves east.
  const home = isles[0]
  const stations: Station[] = []
  const props: Prop[] = []
  for (const s of HOME_STATIONS) {
    const bx = home.x + Math.cos(s.angle) * s.botReach
    const bz = home.z + Math.sin(s.angle) * s.botReach
    const px = home.x + Math.cos(s.angle) * s.propReach
    const pz = home.z + Math.sin(s.angle) * s.propReach
    stations.push({ agent: s.agent, x: round(bx), z: round(bz), yaw: faceTowards(bx, bz, home.x, home.z + 2.5, 0.5) })
    props.push({ kind: s.prop, x: round(px), z: round(pz), yaw: faceTowards(px, pz, home.x, home.z, 0.6) })
  }
  if (home.exit !== null) paths.push([[home.x, home.z], (() => {
    const r = reach(home, home.exit as number) - 0.6
    return [round(home.x + Math.cos(home.exit as number) * r), round(home.z + Math.sin(home.exit as number) * r)] as [number, number]
  })()])
  const pierStart = reach(home, Math.PI / 2) - 1.1
  paths.push([[home.x, home.z], [home.x, round(home.z + pierStart)]])
  const pier = { x: home.x, z: round(home.z + pierStart), length: 4.3 }

  // You stand on the path in front of the step you're on; with every step done, by the Dream Self; with no steps, home.
  const current = layout.current >= 0 ? sites.find((s) => s.stone === layout.current) : undefined
  // Face the arriving player until they start walking, including at Cloud 9.
  let spawn = { x: home.x - 0.2, z: home.z + 1.1, heading: -0.28 }
  let focus = 0
  if (current) {
    const isle = isles[current.isle]
    const a = Math.atan2(current.z - isle.z, current.x - isle.x)
    const r = Math.max(0, isle.ring - 1.75)
    const sx = isle.sites.length >= 2 ? isle.x + Math.cos(a) * r : isle.x
    const sz = isle.sites.length >= 2 ? isle.z + Math.sin(a) * r : isle.z + 0.4
    spawn = { ...spawn, x: round(sx), z: round(sz) }
    focus = current.isle
  } else if (sites.length) {
    const dream = isles[isles.length - 1]
    spawn = { ...spawn, x: dream.x - 0.9, z: round(dream.z + 1.2) }
    focus = dream.index
  }

  const xs = isles.flatMap((i) => [i.x - i.rx * 1.2, i.x + i.rx * 1.2])
  const zs = isles.flatMap((i) => [i.z - i.rz * 1.2, i.z + i.rz * 1.2]).concat([pier.z + pier.length])
  return {
    isles, sites, spans, stations, props, paths, pier, spawn, focus,
    bounds: { x0: round(Math.min(...xs)), x1: round(Math.max(...xs)), z0: round(Math.min(...zs)), z1: round(Math.max(...zs)) },
  }
}

function nearestOf(points: [number, number][], to: [number, number]): [number, number] {
  return points.reduce((a, b) => (Math.hypot(a[0] - to[0], a[1] - to[1]) <= Math.hypot(b[0] - to[0], b[1] - to[1]) ? a : b))
}

/** Which island a point is on, or -1 in the gap between islands. */
export function isleAt(world: World, x: number, z: number): number {
  return world.isles.findIndex((isle) => inland(isle, x, z, 0))
}

/** An island's name to show: "Education", "Education 2 of 2", "Home", "Dream Self". */
export function isleName(isle: Isle): string {
  return isle.parts > 1 ? `${isle.label} ${isle.part} of ${isle.parts}` : isle.label
}

/** What an island says about itself in a few words, for its label and a screen reader. */
export function isleWords(isle: Isle): string {
  if (isle.kind === 'home') return 'Your agents'
  if (isle.kind === 'dream') return 'Your Dream Self'
  if (isle.kind === 'clouded') return 'Opens later'
  if (isle.locked) return `${isle.steps} ${isle.steps === 1 ? 'step' : 'steps'}, opens later`
  return `${isle.done} of ${isle.steps} done`
}
