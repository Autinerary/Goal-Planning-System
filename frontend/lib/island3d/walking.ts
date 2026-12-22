/**
 * Where the hare (and the agents' robots) can stand and how they get about, from the team's Hurtle 3D prototype (public/preview/hurtle-3d.html):
 * the grass of every island, the footbridges and the pier, minus trees, buildings and props. A key step slides along
 * an obstacle; a tap finds a way along a grid of points, never across water or through a building.
 */
import { GRASS_Y, bridgeY, inland, type World } from '../island/world'

const CELL = 0.25
const directlyReachable = (a: number, b: number, length: number) => Math.abs(a - b) < Math.max(0.22, 1.22 * length + 0.035)

export type Obstacle = [x: number, z: number, r: number]
export type Point = [number, number, number]

interface Bridge { ax: number; az: number; ux: number; uz: number; length: number }

export class Footpaths {
  private world: World
  private bridges: Bridge[]
  /** Obstacles by island, so a point only looks at its own island's. */
  private byIsle: Obstacle[][]
  private x0: number
  private z0: number
  private cols: number
  private rows: number
  private heights: Float32Array
  obstacles: Obstacle[]

  constructor(world: World, obstacles: Obstacle[]) {
    this.world = world
    this.obstacles = obstacles
    this.bridges = world.spans.map((s) => {
      const dx = s.b[0] - s.a[0]
      const dz = s.b[1] - s.a[1]
      const length = Math.hypot(dx, dz)
      // Each end reaches a little onto the grass, so stepping on and off is smooth.
      return { ax: s.a[0] - (dx / length) * 0.4, az: s.a[1] - (dz / length) * 0.4, ux: dx / length, uz: dz / length, length: length + 0.8 }
    })
    this.byIsle = world.isles.map((isle) => obstacles.filter(([x, z, r]) => Math.hypot(x - isle.x, z - isle.z) < Math.max(isle.rx, isle.rz) * 1.2 + r))
    const { x0, x1, z0, z1 } = world.bounds
    this.x0 = x0 - 2
    this.z0 = z0 - 2
    this.cols = Math.ceil((x1 - x0 + 4) / CELL)
    this.rows = Math.ceil((z1 - z0 + 4) / CELL)
    this.heights = new Float32Array(this.cols * this.rows)
    for (let i = 0; i < this.heights.length; i++) this.heights[i] = this.height(this.pointX(i), this.pointZ(i))
  }

  private pointX(i: number) { return this.x0 + (i % this.cols) * CELL }
  private pointZ(i: number) { return this.z0 + Math.floor(i / this.cols) * CELL }

  /** The ground's height at a point, NaN where nobody can stand. */
  height(x: number, z: number): number {
    const { pier } = this.world
    if (Math.abs(x - pier.x) < 0.78 && z >= pier.z - 0.6 && z <= pier.z + pier.length - 0.22) return GRASS_Y + 0.05
    for (const b of this.bridges) {
      const along = (x - b.ax) * b.ux + (z - b.az) * b.uz
      if (along < 0 || along > b.length) continue
      const side = (x - b.ax) * -b.uz + (z - b.az) * b.ux
      if (Math.abs(side) > 0.71) continue
      const t = (along - 0.4) / (b.length - 0.8)
      return t <= 0 || t >= 1 ? GRASS_Y + 0.06 : bridgeY(t)
    }
    const isle = this.world.isles.findIndex((i) => inland(i, x, z))
    if (isle < 0) return NaN
    for (const [cx, cz, r] of this.byIsle[isle]) if ((cx - x) ** 2 + (cz - z) ** 2 < r * r) return NaN
    const home = this.world.isles[0]
    return GRASS_Y + (isle === 0 && Math.hypot(x - home.x, z - home.z) < 1.95 ? 0.15 : 0.027)
  }

  /** A key step: straight on if it can, else sliding along whatever is in the way. */
  move(point: Point, dx: number, dz: number): Point {
    const [x, y, z] = point
    for (const [a, b] of [[dx, dz], [dx, 0], [0, dz]]) {
      if (!a && !b) continue
      const next = this.height(x + a, z + b)
      if (directlyReachable(y, next, Math.hypot(a, b))) return [x + a, next, z + b]
    }
    return point
  }

  private nearest(x: number, z: number, limit: number): number {
    let closest = -1
    let best = limit * limit
    const c0 = Math.max(0, Math.floor((x - limit - this.x0) / CELL))
    const c1 = Math.min(this.cols - 1, Math.ceil((x + limit - this.x0) / CELL))
    const r0 = Math.max(0, Math.floor((z - limit - this.z0) / CELL))
    const r1 = Math.min(this.rows - 1, Math.ceil((z + limit - this.z0) / CELL))
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const i = r * this.cols + c
        if (!Number.isFinite(this.heights[i])) continue
        const d = (x - this.pointX(i)) ** 2 + (z - this.pointZ(i)) ** 2
        if (d < best) { best = d; closest = i }
      }
    }
    return closest
  }

  /** A way from a point to near (x, z) along the ground, or null if there is none. `from` may be just off the ground
   *  (a robot standing at its prop): `startNear` is how far to look for it. */
  route(from: Point, x: number, z: number, near = 1.14, startNear = 0.6): Point[] | null {
    const cols = this.cols
    const start = this.nearest(from[0], from[2], startNear)
    const end = this.nearest(x, z, near)
    if (start < 0 || end < 0) return null
    const prev = new Int32Array(this.heights.length).fill(-1)
    const queue = new Int32Array(this.heights.length)
    let first = 0
    let last = 0
    queue[last++] = start
    prev[start] = start
    while (first < last && prev[end] === -1) {
      const i = queue[first++]
      const y = this.heights[i]
      const col = i % cols
      for (const shift of [1, -1, cols, -cols, cols + 1, cols - 1, -cols + 1, -cols - 1]) {
        const j = i + shift
        if (j < 0 || j >= this.heights.length) continue
        const dc = (j % cols) - col
        if (dc > 1 || dc < -1) continue
        if (prev[j] !== -1 || !directlyReachable(y, this.heights[j], CELL)) continue
        if (Math.abs(shift) > 1 && Math.abs(shift) !== cols) {
          const a = shift > 0 ? cols : -cols
          if (!directlyReachable(y, this.heights[i + a], CELL) || !directlyReachable(y, this.heights[j - a], CELL)) continue
        }
        prev[j] = i
        queue[last++] = j
      }
    }
    if (prev[end] < 0) return null
    const points: Point[] = []
    for (let i = end; i !== start; i = prev[i]) points.push([this.pointX(i), this.heights[i], this.pointZ(i)])
    return [from, ...points.reverse()]
  }
}
