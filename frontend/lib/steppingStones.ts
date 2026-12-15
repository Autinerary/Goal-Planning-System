/**
 * Stepping stones: the first view of Races (December 2026). Every step of the plan is a cloud to step on, on one
 * path that climbs from where you started up to Cloud 9, your Dream Self. The clouds are drawn like Autinerary's
 * own logo (app/components/brand/BrandCloud.tsx); this file only says where things go.
 *
 * The rules are the Trail Map's (components/MilestoneTrail.tsx): "You are here" is the first step not done; the
 * steps of the life area you're in are open; the areas after it wait until yours is done. Areas that haven't opened
 * yet at all (one life area first, lib/lifeAreas.ts) are still under the clouds.
 *
 * Pure layout in a 400-wide space, y going down; the view scales it to its width (app/races/SteppingStones.tsx).
 * Tested by lib/steppingStones.test.mjs.
 */

export const MAP_W = 400
const MID = MAP_W / 2

/** Heights, in map units. */
export const SIZES = {
  /** Cloud 9, at the top. */
  summit: 400,
  /** Where you started, at the bottom. */
  start: 190,
  /** Between two stones. */
  gap: 132,
  /** Between two stones that carry notes (Avoidance and Suggestions). */
  gapNotes: 236,
  /** Inside an area, above its top stone and below its bottom one: room for the area's marker. */
  landPad: 96,
  /** An area still under the clouds. */
  clouded: 250,
} as const

export interface StoneStep {
  id: string
  name: string
  /** The life area key (lib/lifeAreas.ts areaOf): education, workplace, relationships, health, or anything. */
  area: string
  /** The area's name to show ("Health & Lifestyle"). */
  label?: string
  /** The goal this step is for. */
  goal?: string
}

/** An area not open yet: its name and how many steps wait in it (lib/lifeAreas.ts HiddenArea). */
export interface CloudedArea {
  area: string
  label: string
  count: number
}

export type StoneState = 'done' | 'current' | 'open' | 'locked'

export interface Stone {
  id: string
  name: string
  area: string
  label: string
  goal: string
  /** Its number on the path, from 1. */
  n: number
  x: number
  y: number
  state: StoneState
  /** Where its name goes: towards the middle, so names never run off the edge. */
  side: 'left' | 'right'
  /** Which area it's in (StonesLayout.lands). */
  land: number
}

export interface Land {
  index: number
  area: string
  label: string
  /** Its top and bottom edge. */
  y0: number
  y1: number
  /** Not opened yet at all (one life area first). */
  clouded: boolean
  /** Its steps wait until the area before it is done. */
  locked: boolean
  steps: number
  done: number
  /** The goals its steps are for, in path order. */
  goals: string[]
  /** Where the path comes in, at its bottom edge: its marker stands there. */
  markerX: number
}

export interface StonesLayout {
  width: number
  height: number
  stones: Stone[]
  lands: Land[]
  /** Every point the path passes, from the start to Cloud 9. */
  trail: [number, number][]
  /** How many of those points are behind you: the walked part ends at your stone (all of it when every step is done). */
  travelled: number
  /** The step you're on, -1 when every step is done. */
  current: number
  doneCount: number
  /** Where you started, and the foot of Cloud 9. */
  start: [number, number]
  peak: [number, number]
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const round = (v: number) => Math.round(v * 10) / 10

/** A stone's x: a serpentine with a small fixed nudge per step, so it reads as a path, never a staircase. */
export function stoneX(i: number): number {
  return round(clamp(MID + 88 * Math.sin(i * 1.25 + 0.4) + (((i * 37) % 9) - 4) * 2.2, 100, 300))
}

export function layoutStones(
  steps: StoneStep[],
  done: Set<string>,
  clouded: CloudedArea[] = [],
  opts: { gap?: number } = {},
): StonesLayout {
  const gap = opts.gap ?? SIZES.gap

  // Areas: runs of steps in one area, in plan order.
  const runs: { area: string; label: string; from: number; to: number }[] = []
  steps.forEach((s, i) => {
    const last = runs[runs.length - 1]
    if (last && last.area === s.area) last.to = i
    else runs.push({ area: s.area, label: s.label || s.area, from: i, to: i })
  })
  const runH = (r: { from: number; to: number }) => 2 * SIZES.landPad + (r.to - r.from) * gap
  const height = SIZES.summit + clouded.length * SIZES.clouded + runs.reduce((t, r) => t + runH(r), 0) + SIZES.start

  // You are here: the first step not done. Open: up to the end of its area. Past that: locked.
  const current = steps.findIndex((s) => !done.has(s.id))
  let lastOpen = steps.length - 1
  if (current >= 0) {
    lastOpen = current
    while (lastOpen + 1 < steps.length && steps[lastOpen + 1].area === steps[current].area) lastOpen++
  }
  const stateOf = (i: number): StoneState =>
    done.has(steps[i].id) ? 'done' : i === current ? 'current' : i > lastOpen ? 'locked' : 'open'

  // Bottom to top: the start, each area, the areas under the clouds, Cloud 9.
  let cursor = height - SIZES.start
  const start: [number, number] = [MID, height - SIZES.start + 74]
  const trail: [number, number][] = [start]
  const stones: Stone[] = []
  const lands: Land[] = []

  runs.forEach((r, k) => {
    const y1 = cursor
    const y0 = cursor - runH(r)
    // The path comes in halfway between where it was and this area's first stone.
    const markerX = round((trail[trail.length - 1][0] + stoneX(r.from)) / 2)
    trail.push([markerX, y1])
    let doneHere = 0
    const goals: string[] = []
    for (let i = r.from; i <= r.to; i++) {
      const s = steps[i]
      const x = stoneX(i)
      const y = y1 - SIZES.landPad - (i - r.from) * gap
      const state = stateOf(i)
      if (state === 'done') doneHere++
      const goal = (s.goal || '').trim()
      if (goal && !goals.includes(goal)) goals.push(goal)
      stones.push({ id: s.id, name: s.name, area: s.area, label: r.label, goal, n: i + 1, x, y, state, side: x > MID ? 'left' : 'right', land: k })
      trail.push([x, y])
    }
    lands.push({ index: k, area: r.area, label: r.label, y0, y1, clouded: false, locked: current >= 0 && r.from > lastOpen, steps: r.to - r.from + 1, done: doneHere, goals, markerX })
    cursor = y0
  })

  clouded.forEach((c, j) => {
    const k = runs.length + j
    const y1 = cursor
    const y0 = cursor - SIZES.clouded
    const markerX = round((trail[trail.length - 1][0] + MID) / 2)
    trail.push([markerX, y1])
    trail.push([MID + (j % 2 ? -40 : 40), round((y0 + y1) / 2)])
    lands.push({ index: k, area: c.area, label: c.label, y0, y1, clouded: true, locked: true, steps: c.count, done: 0, goals: [], markerX })
    cursor = y0
  })

  const peak: [number, number] = [MID, SIZES.summit - 30]
  trail.push(peak)

  const here = current >= 0 ? stones[current] : null
  const travelled = here ? trail.findIndex((p) => p[0] === here.x && p[1] === here.y) + 1 : trail.length

  return {
    width: MAP_W,
    height,
    stones,
    lands,
    trail,
    travelled,
    current,
    doneCount: stones.filter((s) => s.state === 'done').length,
    start,
    peak,
  }
}

/** A smooth line through the points (Catmull-Rom, as cubic Béziers), for an SVG path. `bend` above 1 rounds more. */
export function smoothPath(pts: [number, number][], bend = 1.15): string {
  if (pts.length < 2) return ''
  const k = bend / 6
  let d = `M ${round(pts[0][0])} ${round(pts[0][1])}`
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i]
    const p1 = pts[i]
    const p2 = pts[i + 1]
    const p3 = pts[i + 2] || p2
    d += ` C ${round(p1[0] + (p2[0] - p0[0]) * k)} ${round(p1[1] + (p2[1] - p0[1]) * k)},` +
      ` ${round(p2[0] - (p3[0] - p1[0]) * k)} ${round(p2[1] - (p3[1] - p1[1]) * k)},` +
      ` ${round(p2[0])} ${round(p2[1])}`
  }
  return d
}

/** How far a point is from the path (the polyline through its points), so the sky's clouds can keep off it. */
export function distanceToTrail(x: number, y: number, trail: [number, number][]): number {
  let best = Infinity
  for (let i = 0; i < trail.length - 1; i++) {
    const [ax, ay] = trail[i]
    const [bx, by] = trail[i + 1]
    const dx = bx - ax
    const dy = by - ay
    const len2 = dx * dx + dy * dy
    const t = len2 ? clamp(((x - ax) * dx + (y - ay) * dy) / len2, 0, 1) : 0
    best = Math.min(best, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)))
  }
  return best
}

/** A small seeded random number generator (mulberry32), so the sky is the same on every visit. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface SkyCloud {
  x: number
  y: number
  /** Its width; the height follows the logo's proportions. */
  w: number
  /** 0 far (small, faint) to 1 near. */
  depth: number
}

/**
 * The quiet clouds behind the path: the same on every visit, spread down the whole sky, and never where the path or
 * a step's name is (within `clear` of the path, or in the middle band the names use).
 */
export function skyClouds(layout: StonesLayout, every = 150, clear = 150): SkyCloud[] {
  const rand = seeded(layout.stones.length * 7919 + Math.round(layout.height))
  const out: SkyCloud[] = []
  for (let y = SIZES.summit + 40; y < layout.height - SIZES.start + 60; y += every) {
    for (const edge of [-1, 1] as const) {
      const depth = round(0.25 + rand() * 0.75)
      const w = Math.round(70 + depth * 80)
      // Half off the edge of the map: the sky goes on past it.
      const x = round(MID + edge * (MID - 10 + rand() * 46))
      const cy = round(y + (rand() - 0.5) * every * 0.7)
      if (distanceToTrail(x - edge * w * 0.35, cy, layout.trail) > clear) out.push({ x, y: cy, w, depth })
    }
  }
  return out
}

/** The share of the path walked, 0 to 100, for the progress ring. */
export function percentDone(layout: StonesLayout): number {
  return layout.stones.length ? Math.round((layout.doneCount / layout.stones.length) * 100) : 0
}

/** What the map says about its progress, in words (the scene's name for a screen reader, and the top bar). */
export function progressWords(layout: StonesLayout): string {
  const n = layout.stones.length
  if (!n) return 'No steps yet'
  if (layout.current < 0) return `All ${n} ${n === 1 ? 'step' : 'steps'} done`
  return `Step ${layout.current + 1} of ${n}`
}
