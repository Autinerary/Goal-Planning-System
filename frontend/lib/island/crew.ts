/**
 * Where each of the island's robots works, and the way it walks there (Races > Island, on the map and in 3D).
 *
 * As in Botpelago, a robot goes to where its agent actually worked: lib/island/agents.ts says which step that is
 * (AgentNote.workAt), or home. On a step, the robots that worked on it stand side by side in front of its site,
 * facing it; at home, each stands at its own place by its prop (World.stations). The way there is along the ground
 * (lib/island3d/walking.ts, Footpaths: grass, bridges, round buildings and trees), straightened where it can be.
 *
 * Pure: no drawing, no timers. Tested by lib/island/crew.test.mjs.
 */
import type { Footpaths, Point } from '../island3d/walking'
import { GRASS_Y, inland, type World } from './world'

export interface Spot {
  x: number
  z: number
  /** Which way it faces there (radians about y, as Station.yaw: 0 faces +z). */
  face: number
  /** The site it's working at (World.sites index), or null at home. */
  site: number | null
}

/** How far in front of a site the robots stand, and how far apart along it. */
export const FRONT = 1.6
const SPREAD = 0.78
/** The most robots that ever work at one step: Architect, Scout, Timekeeper and Engineer. */
const MOST = 4

/** Side-by-side places for `n` robots at one site, centred: 0; -0.39, 0.39; ... */
export function slots(n: number): number[] {
  return Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * SPREAD)
}

/**
 * Where the row of robots at a site stands: its middle, and the way from the site to it (the row runs across that).
 * In front of the site as you look at the island (south, towards you, so no building hides them) when there's room
 * for a full row there; otherwise towards the island's middle, on the footpath.
 */
export function frontOf(world: World, site: number): { x: number; z: number; ux: number; uz: number } {
  const s = world.sites[site]
  const isle = world.isles[s.isle]
  const fits = (ux: number, uz: number, out: number) => slots(MOST).every((along) => {
    const x = s.x + ux * out - uz * along
    const z = s.z + uz * out + ux * along
    return inland(isle, x, z, 0.5) && world.sites.every((t) => t.index === site || Math.hypot(t.x - x, t.z - z) > 1.45)
  })
  for (const out of [FRONT, 1.4]) if (fits(0, 1, out)) return { x: s.x, z: s.z + out, ux: 0, uz: 1 }
  let ux = isle.x - s.x
  let uz = isle.z - s.z
  const len = Math.hypot(ux, uz)
  if (len < 0.01) { ux = 0; uz = 1 } else { ux /= len; uz /= len }
  return { x: s.x + ux * FRONT, z: s.z + uz * FRONT, ux, uz }
}

/** One spot per agent (ISLAND_AGENTS order), from where each note says it worked. */
export function workSpots(world: World, notes: { workAt: string | null }[]): Spot[] {
  const siteOf = (id: string | null) => (id ? world.sites.findIndex((s) => s.id === id) : -1)
  const crews = new Map<number, number[]>()
  notes.forEach((n, agent) => {
    const at = siteOf(n.workAt)
    if (at >= 0) crews.set(at, [...(crews.get(at) ?? []), agent])
  })
  return notes.map((n, agent) => {
    const at = siteOf(n.workAt)
    if (at < 0) {
      const st = world.stations.find((s) => s.agent === agent)
      const home = world.isles[0]
      return st ? { x: st.x, z: st.z, face: st.yaw, site: null } : { x: home.x, z: home.z + 1, face: 0, site: null }
    }
    const s = world.sites[at]
    const row = frontOf(world, at)
    const crew = crews.get(at) as number[]
    const along = slots(crew.length)[crew.indexOf(agent)]
    const x = row.x - row.uz * along
    const z = row.z + row.ux * along
    return { x: round(x), z: round(z), face: round(Math.atan2(s.x - x, s.z - z)), site: at }
  })
}

const round = (v: number) => Math.round(v * 1000) / 1000

/** Fewer points, the same way: drops points that lie within `tolerance` of a straight line (Ramer–Douglas–Peucker). */
export function straighten(points: Point[], tolerance = 0.14): Point[] {
  if (points.length <= 2) return points
  const keep = new Uint8Array(points.length)
  keep[0] = 1
  keep[points.length - 1] = 1
  const stack: [number, number][] = [[0, points.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop() as [number, number]
    const [ax, ay, az] = points[a]
    const [bx, by, bz] = points[b]
    const dx = bx - ax
    const dz = bz - az
    const length = Math.hypot(dx, dz) || 1e-9
    let worst = -1
    let far = 0
    for (let i = a + 1; i < b; i++) {
      const [x, y, z] = points[i]
      // Height counts too, so the curve of a bridge stays.
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (length * length)))
      const off = Math.hypot(x - (ax + dx * t), z - (az + dz * t), (y - (ay + (by - ay) * t)) * 2.5)
      if (off > far) { far = off; worst = i }
    }
    if (worst > 0 && far > tolerance) {
      keep[worst] = 1
      stack.push([a, worst], [worst, b])
    }
  }
  return points.filter((_, i) => keep[i])
}

/**
 * The way from where a robot stands to its spot, or null when there is none (it then stays where it is). It may
 * start just off the ground (beside its prop): Footpaths looks a little way round for the first step.
 */
export function crewRoute(paths: Footpaths, from: { x: number; z: number }, to: Spot): Point[] | null {
  if (Math.hypot(from.x - to.x, from.z - to.z) < 0.05) return null
  const start: Point = [from.x, GRASS_Y, from.z]
  const found = paths.route(start, to.x, to.z, 1.14, 1)
  if (!found) return null
  const end = found[found.length - 1]
  // It ends on the spot itself (a station stands just off the walkable ground, by its prop).
  const last: Point = [to.x, end[1], to.z]
  if (Math.hypot(end[0] - to.x, end[2] - to.z) > 0.02) found.push(last)
  else found[found.length - 1] = last
  return straighten(found)
}

/** A route's length on the ground. */
export function routeLength(route: Point[]): number {
  let total = 0
  for (let i = 1; i < route.length; i++) total += Math.hypot(route[i][0] - route[i - 1][0], route[i][2] - route[i - 1][2])
  return total
}

/** Where along a route a robot is after `distance`, and which way it's heading. */
export function along(route: Point[], distance: number): { at: Point; heading: number; done: boolean } {
  let left = Math.max(0, distance)
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1]
    const b = route[i]
    const step = Math.hypot(b[0] - a[0], b[2] - a[2])
    if (left <= step || i === route.length - 1) {
      const t = step ? Math.min(1, left / step) : 1
      return {
        at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
        heading: Math.atan2(b[0] - a[0], b[2] - a[2]),
        done: i === route.length - 1 && left >= step,
      }
    }
    left -= step
  }
  const last = route[route.length - 1]
  return { at: last, heading: 0, done: true }
}

/** How long a walk takes: unhurried, but never more than `most` seconds, however far. */
export function walkSeconds(length: number, speed = 3.1, most = 9): number {
  return Math.min(most, Math.max(0.6, length / speed))
}
