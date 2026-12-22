/**
 * Your island in 3D (Races > Island; app/races/IslandView.tsx): the team's Hurtle 3D prototype
 * (public/preview/hurtle-3d.html) drawing a real plan. lib/island/world.ts says where everything goes; this draws it,
 * walks the hare about and tells the page where on screen each step, agent and island is, so the page can put real
 * buttons there.
 *
 * As in the prototype: frames are drawn only when something moves (no render loop), nothing is fetched, and people
 * who prefer reduced motion get no walking, flying or building animations.
 */
import * as THREE from 'three'
import { Kit, clamp, dice, vec, type P3 } from './kit'
import { bluff, bush, cloudBank, court, flowers, footbridge, gem, path, pier, pine, sailboat, skerry, tree } from './scenery'
import { BUILT_HEIGHT, PROP_RADIUS, built, currentSite, foundation, hare, lighthouse, prop, site } from './buildings'
import { robot } from './robots'
import { ocean } from './sea'
import { Footpaths, type Obstacle, type Point } from './walking'
import { GRASS_Y, inland, isleAt, type Isle, type World } from '../island/world'
import { along, crewRoute, routeLength, walkSeconds, type Spot } from '../island/crew'
import type { StoneState } from '../steppingStones'

/** Buildings, people and robots are drawn smaller than the prototype's, so six steps fit round an island. */
export const SITE_SCALE = 0.68
const HARE_SCALE = 0.66
const ROBOT_SCALE = 0.8
const ORBIT = 26

export interface Area { x: number; y: number; w: number; h: number }
export interface ScreenPoint { x: number; y: number; front: boolean; isle?: number }
export interface Pins { sites: ScreenPoint[]; bots: ScreenPoint[]; isles: ScreenPoint[] }
export type Near = { kind: 'site' | 'bot'; index: number } | null

export interface SceneUI {
  onPins(pins: Pins): void
  onVisitSite(site: number): void
  onMeet(agent: number): void
  onNear(near: Near): void
  onFocus(isle: number): void
  onFollow(on: boolean): void
  onHelp(text: string): void
  onError(error: unknown): void
}

interface Fit { yaw: number; pitch: number; focal: number; cx: number; cy: number }

/** Fit an island's real 3D outline into the part of the screen the cards leave free (the prototype's frameView). */
function frameView(r: Area, envelope: P3[], target: THREE.Vector3): Fit {
  const aspect = r.w / r.h
  const yaw = -clamp(0.21 + (1.48 - aspect) * 0.42, 0.21, 0.72)
  const pitch = clamp(0.384 + (1.92 - aspect) * 0.169, 0.295, 0.7)
  const sy = Math.sin(yaw)
  const cy = Math.cos(yaw)
  const sp = Math.sin(pitch)
  const cp = Math.cos(pitch)
  const box = new THREE.Box2()
  for (const [x, y, z] of envelope) {
    const dx = x - target.x
    const dz = z - target.z
    const forward = dx * sy + dz * cy
    const depth = ORBIT - forward * cp - (y - target.y) * sp
    box.expandByPoint(new THREE.Vector2((dx * cy - dz * sy) / depth, (forward * sp - (y - target.y) * cp) / depth))
  }
  const size = box.getSize(new THREE.Vector2())
  const mid = box.getCenter(new THREE.Vector2())
  // Room round the island for the sea, the sky and the next islands, as in the team's prototype.
  const focal = Math.min((0.82 * r.w) / size.x, (0.8 * r.h) / size.y)
  return { yaw, pitch, focal, cx: r.x + r.w / 2 - mid.x * focal, cy: r.y + r.h * 0.55 - mid.y * focal }
}

const ease = (t: number) => 1 - (1 - t) ** 3
const mixFit = (a: Fit, b: Fit, t: number): Fit => ({
  yaw: a.yaw + (b.yaw - a.yaw) * t, pitch: a.pitch + (b.pitch - a.pitch) * t, focal: a.focal + (b.focal - a.focal) * t,
  cx: a.cx + (b.cx - a.cx) * t, cy: a.cy + (b.cy - a.cy) * t,
})

const STATES: StoneState[] = ['current', 'open', 'locked', 'done']

export class IslandScene {
  scene = new THREE.Scene()
  camera = new THREE.PerspectiveCamera(48, 1, 0.085, 900)
  renderer: THREE.WebGLRenderer
  canvas: HTMLCanvasElement
  world: World
  ui: SceneUI
  paths: Footpaths
  reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  visible = true
  paused = false
  w = 0
  h = 0
  area: Area = { x: 0, y: 0, w: 1, h: 1 }
  yaw = 0
  pitch = 0
  scale = 1
  following = false
  bearing = 0
  focus: number
  foot: Point
  heading: number
  keys = new Set<string>()
  private frameId = 0
  private lastTime = 0
  private land: THREE.Mesh[] = []
  private siteMeshes: Record<StoneState, THREE.Mesh>[] = []
  private states: StoneState[]
  private bots: THREE.Mesh[] = []
  /** Where each robot is going and how far it has got (lib/island/crew.ts); null route when it's there. */
  private crew: { x: number; z: number; route: Point[] | null; length: number; start: number; duration: number; spot: Spot }[] = []
  private hero: THREE.Mesh
  private shadow: THREE.Mesh
  private sun: THREE.DirectionalLight
  private beacon: THREE.Mesh | null = null
  private fits = new Map<number, Fit>()
  private targets = new Map<number, THREE.Vector3>()
  private flight: { from: { target: THREE.Vector3; fit: Fit }; start: number } | null = null
  /** A walk under way; `isle` is where it's going when the page sent the hare there (the camera is already there). */
  private journey: { path: Point[]; start: number; duration: number; then?: () => void; isle?: number } | null = null
  private reveals: { mesh: THREE.Mesh; start: number }[] = []
  private near: Near = null

  constructor(canvas: HTMLCanvasElement, context: WebGL2RenderingContext, world: World, states: StoneState[], ui: SceneUI) {
    this.canvas = canvas
    this.world = world
    this.ui = ui
    this.states = [...states]
    this.focus = world.focus
    this.renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true })
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.debug.onShaderError = () => { throw new Error('Could not draw the island on this device') }
    this.sun = this.setSun()
    ocean(this.scene, world)
    const obstacles = this.build()
    this.paths = new Footpaths(world, obstacles)
    this.hero = hare()
    this.hero.scale.setScalar(HARE_SCALE)
    this.scene.add(this.hero)
    this.shadow = this.footprint()
    const { spawn } = world
    this.foot = [spawn.x, this.ground(spawn.x, spawn.z), spawn.z]
    this.heading = spawn.heading
    this.aimSun()
  }

  // ---- Building the world -----------------------------------------------------------------------------------------

  private setSun() {
    this.scene.add(new THREE.HemisphereLight(0xdaf4ff, 0xffd8be, 1.68))
    const sun = new THREE.DirectionalLight(0xfff0d2, 2.37)
    sun.castShadow = true
    const shadow = sun.shadow
    shadow.mapSize.set(2048, 2048)
    Object.assign(shadow.camera, { left: -17, right: 17, bottom: -15, top: 15, near: 0.35, far: 70 })
    shadow.camera.updateProjectionMatrix()
    shadow.bias = -0.00023
    shadow.normalBias = 0.026
    shadow.radius = 2.6
    const rim = new THREE.DirectionalLight(0xc5eeff, 1.05)
    rim.position.set(7, 6, -14)
    this.scene.add(sun, sun.target, rim)
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.autoUpdate = false
    this.renderer.shadowMap.needsUpdate = true
    return sun
  }

  /** The sun follows the island in view, so its shadows stay sharp wherever you are. */
  private aimSun() {
    const isle = this.world.isles[this.focus]
    this.sun.position.set(isle.x - 14, 23, isle.z + 13)
    this.sun.target.position.set(isle.x, 0, isle.z)
    this.sun.target.updateMatrixWorld()
    this.renderer.shadowMap.needsUpdate = true
  }

  private footprint() {
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(0.557 * HARE_SCALE / 0.87, 24), new THREE.MeshBasicMaterial({
      color: 0x392341, transparent: true, opacity: 0.28, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    }))
    mesh.rotation.x = -Math.PI / 2
    mesh.scale.y = 0.71
    this.scene.add(mesh)
    return mesh
  }

  private ground(x: number, z: number) {
    const y = this.paths.height(x, z)
    return Number.isFinite(y) ? y : GRASS_Y + 0.027
  }

  private build(): Obstacle[] {
    const { world } = this
    const obstacles: Obstacle[] = []
    const rng = dice(175647 + Math.round(world.isles.reduce((t, i) => t + i.seed * 1000, 0)))

    // Bridges first: their ends keep trees away.
    const bridges = new Kit()
    world.spans.forEach((span, i) => footbridge(bridges, span, i % 2 === 1))
    this.addLand(bridges.bake('Footbridges'))

    world.isles.forEach((isle) => {
      const k = new Kit()
      bluff(k, isle, rng)
      for (const line of world.paths) if (line.length > 1 && inland(isle, line[0][0], line[0][1], -0.5)) path(k, line, 1.3)
      const keep: Obstacle[] = []
      if (isle.kind === 'home') this.home(k, isle, keep, obstacles)
      if (isle.kind === 'dream') {
        k.at(isle.x, GRASS_Y, isle.z - 0.4, -0.26, 0.82, (b) => lighthouse(b, '#8b5cf6'))
        obstacles.push([isle.x, isle.z - 0.4, 1.3])
        keep.push([isle.x, isle.z - 0.4, 2.6])
        for (const [dx, dz, c] of [[-1.6, 0.9, '#ff7866'], [1.5, 1.1, '#fff287'], [0.9, -1.9, '#ffc1e0']] as const) flowers(k, isle.x + dx, GRASS_Y, isle.z + dz, 1.2, c)
      }
      for (const s of isle.sites) {
        const st = world.sites[s]
        keep.push([st.x, st.z, 2.35])
        obstacles.push([st.x, st.z, 1.05])
      }
      for (const span of world.spans) {
        if (span.from === isle.index) keep.push([span.a[0], span.a[1], 2.2])
        if (span.to === isle.index) keep.push([span.b[0], span.b[1], 2.2])
      }
      for (const line of world.paths) {
        if (!line.length || !inland(isle, line[0][0], line[0][1], -0.5)) continue
        for (let i = 0; i < line.length - 1; i++) {
          for (let t = 0; t <= 1; t += 0.2) keep.push([line[i][0] + (line[i + 1][0] - line[i][0]) * t, line[i][1] + (line[i + 1][1] - line[i][1]) * t, 1.25])
        }
      }
      this.grove(k, isle, keep, obstacles, rng)
      if (isle.kind === 'clouded') cloudBank(k, isle, rng)
      this.addLand(k.bake(`${isle.label} island`))
    })

    // Rocks in the shallows and a few boats.
    const sea = new Kit()
    world.isles.forEach((isle, n) => {
      const a = rng() * Math.PI * 2
      const d = Math.max(isle.rx, isle.rz) + 2.6 + rng() * 1.5
      const x = isle.x + Math.cos(a) * d
      const z = isle.z + Math.sin(a) * d
      if (!world.isles.some((o) => Math.hypot(o.x - x, o.z - z) < Math.max(o.rx, o.rz) + 1.6)) skerry(sea, x, z, 0.5 + rng() * 0.5)
      if (n % 2 === 0) {
        const bx = isle.x + (rng() - 0.5) * isle.rx * 2
        const bz = isle.z + (n % 4 === 0 ? 1 : -1) * (isle.rz + 4.2 + rng() * 2)
        sailboat(sea, bx, bz, rng() * 2.6, 0.6 + rng() * 0.3, ['#f05a3c', '#ff714c', '#efb544', '#ff9d44'][n % 4])
      }
    })
    const water = sea.bake('Rocks and boats')
    this.scene.add(water)

    // The sites: a mesh for each state, one shown at a time; geometry is never made on a tick or an undo.
    world.sites.forEach((s) => {
      const meshes = {} as Record<StoneState, THREE.Mesh>
      for (const state of STATES) {
        const k = new Kit()
        if (state === 'done') built(k, s.build, s.n)
        else if (state === 'current') currentSite(k)
        else if (state === 'open') site(k)
        else foundation(k)
        const mesh = k.bake(`Step ${s.n} · ${state}`)
        mesh.position.set(s.x, GRASS_Y, s.z)
        mesh.rotation.y = s.yaw
        mesh.scale.setScalar(SITE_SCALE)
        mesh.visible = state === this.states[s.index]
        mesh.userData.site = s.index
        this.scene.add(mesh)
        meshes[state] = mesh
      }
      this.siteMeshes.push(meshes)
    })

    // The agents.
    for (const st of world.stations) {
      const bot = robot(st.agent)
      bot.position.set(st.x, GRASS_Y + 0.17, st.z)
      bot.rotation.y = st.yaw
      bot.scale.setScalar(ROBOT_SCALE)
      this.bots[st.agent] = bot
      this.crew[st.agent] = { x: st.x, z: st.z, route: null, length: 0, start: 0, duration: 1, spot: { x: st.x, z: st.z, face: st.yaw, site: null } }
      this.scene.add(bot)
      obstacles.push([st.x, st.z, 0.55])
    }

    // The Dream Self's light, lit when every step is done.
    const dream = world.isles[world.isles.length - 1]
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.55, 16, 12), new THREE.MeshBasicMaterial({ color: 0xfff3ad }))
    beacon.position.set(dream.x, GRASS_Y + 5.05 * 0.82, dream.z - 0.4)
    beacon.scale.set(1, 1.05, 1)
    beacon.visible = world.sites.length > 0 && this.states.every((s) => s === 'done')
    this.beacon = beacon
    this.scene.add(beacon)
    return obstacles
  }

  private addLand(mesh: THREE.Mesh) {
    this.land.push(mesh)
    this.scene.add(mesh)
  }

  /** The home island: the court, the pier, and each agent's prop. */
  private home(k: Kit, isle: Isle, keep: Obstacle[], obstacles: Obstacle[]) {
    court(k, isle.x, isle.z)
    keep.push([isle.x, isle.z, 2.7])
    pier(k, this.world.pier.x, this.world.pier.z, this.world.pier.length)
    keep.push([this.world.pier.x, this.world.pier.z - 0.6, 1.8])
    for (const p of this.world.props) {
      k.at(p.x, GRASS_Y, p.z, p.yaw, 1, (b) => prop(b, p.kind))
      obstacles.push([p.x, p.z, PROP_RADIUS[p.kind]])
      keep.push([p.x, p.z, PROP_RADIUS[p.kind] + 1.2])
    }
    for (const st of this.world.stations) keep.push([st.x, st.z, 1.3])
  }

  /** Trees round the rim, flowers and grass between, gems now and then; never on a path, a site or a bridge's end. */
  private grove(k: Kit, isle: Isle, keep: Obstacle[], obstacles: Obstacle[], rng: () => number) {
    const clear = (x: number, z: number, r: number) => keep.every(([cx, cz, cr]) => (cx - x) ** 2 + (cz - z) ** 2 > (cr + r) ** 2)
    const want = isle.kind === 'home' ? 9 : isle.kind === 'dream' ? 7 : isle.kind === 'clouded' ? 6 : isle.sites.length > 4 ? 11 : isle.sites.length > 2 ? 9 : 8
    let placed = 0
    for (let attempt = 0; attempt < 500 && placed < want; attempt++) {
      const a = rng() * Math.PI * 2
      const d = 0.45 + Math.sqrt(rng()) * 0.5
      const x = isle.x + Math.cos(a) * isle.rx * d
      const z = isle.z + Math.sin(a) * isle.rz * d
      const s = 0.5 + rng() * 0.55
      if (!inland(isle, x, z, 0.85 + s * 0.4) || !clear(x, z, s * 0.6)) continue
      const kind = Math.floor(rng() * 5)
      if (kind < 3) pine(k, x, GRASS_Y, z, s, kind)
      else tree(k, x, GRASS_Y, z, s * 0.9, kind === 4)
      bush(k, x + s * 0.42, GRASS_Y, z + 0.19, s * 0.4)
      obstacles.push([x, z, s * 0.46 + 0.16])
      keep.push([x, z, s * 0.7])
      placed++
    }
    const count = Math.round(Math.max(isle.rx, isle.rz) * 4.2)
    for (let i = 0; i < count; i++) {
      const a = (i * Math.PI * 2) / count
      const r = 0.7 + rng() * 0.18
      const x = isle.x + Math.cos(a) * isle.rx * r
      const z = isle.z + Math.sin(a) * isle.rz * r
      if (!inland(isle, x, z, 0.28) || !clear(x, z, 0.25)) continue
      const y = GRASS_Y + 0.02
      if (i % 5 === 0) bush(k, x, y, z, 0.31 + 0.28 * rng(), i % 3 ? '#66b432' : '#7cba39')
      else if (i % 3 === 1) flowers(k, x, y, z, 0.7 + 0.55 * rng(), ['#ffe058', '#fe8466', '#fffde6', '#f96986'][i % 4])
      else for (let j = 0; j < 4; j++) k.rock(x + 0.09 * j, y + 0.09, z, 0.041, 0.09 + rng() * 0.12, 0.041, j % 2 ? '#60a642' : '#7eb731', j, 0.4 * (j - 2))
    }
    for (let g = 0; g < 2; g++) {
      const a = rng() * Math.PI * 2
      const x = isle.x + Math.cos(a) * isle.rx * 0.74
      const z = isle.z + Math.sin(a) * isle.rz * 0.74
      if (inland(isle, x, z, 0.6) && clear(x, z, 0.6)) {
        gem(k, x, GRASS_Y, z, 0.5 + rng() * 0.3)
        keep.push([x, z, 0.7])
      }
    }
  }

  // ---- What's on screen -------------------------------------------------------------------------------------------

  /** The part of the island that should be in the picture: its outline, its tallest things, its bridges. */
  private fitFor(index: number): Fit {
    if (!this.fits.has(index)) {
      const isle = this.world.isles[index]
      const envelope: P3[] = []
      for (let i = 0; i < 20; i++) {
        const a = (i * Math.PI) / 10
        envelope.push([isle.x + (isle.rx + 1.34) * Math.cos(a), 0, isle.z + (isle.rz + 1.32) * Math.sin(a)])
      }
      for (const s of isle.sites) {
        const st = this.world.sites[s]
        envelope.push([st.x, GRASS_Y + BUILT_HEIGHT[st.build] * SITE_SCALE + 0.6, st.z])
      }
      if (isle.kind === 'home') for (const p of this.world.props) envelope.push([p.x, GRASS_Y + (p.kind === 'observatory' ? 3.6 : 2.4), p.z])
      if (isle.kind === 'dream') envelope.push([isle.x, GRASS_Y + 6, isle.z])
      for (const span of this.world.spans) {
        if (span.from === index) envelope.push([(span.a[0] * 2 + span.b[0]) / 3, 1, (span.a[1] * 2 + span.b[1]) / 3])
        if (span.to === index) envelope.push([(span.b[0] * 2 + span.a[0]) / 3, 1, (span.b[1] * 2 + span.a[1]) / 3])
      }
      this.targets.set(index, vec(isle.x, 2.18, isle.z + 0.38))
      this.fits.set(index, frameView(this.area, envelope, this.targets.get(index) as THREE.Vector3))
    }
    return this.fits.get(index) as Fit
  }

  resize(w: number, h: number, area: Area) {
    if (w <= 0 || h <= 0 || area.w <= 0 || area.h <= 0) return
    if (w !== this.w || h !== this.h) {
      this.w = w
      this.h = h
      this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1, Math.sqrt(3100000 / (w * h))))
      this.renderer.setSize(w, h, false)
    }
    this.area = area
    this.fits.clear()
    this.flight = null
    this.schedule()
  }

  private aim() {
    const { camera, area } = this
    const orbit = !this.following
    const fit = this.fitFor(this.focus)
    let target = this.targets.get(this.focus) as THREE.Vector3
    let view = fit
    if (this.flight && orbit) {
      const t = ease(clamp((performance.now() - this.flight.start) / 700, 0, 1))
      view = mixFit(this.flight.from.fit, fit, t)
      target = this.flight.from.target.clone().lerp(target, t)
      if (t >= 1) this.flight = null
    }
    const yaw = view.yaw + this.yaw
    this.bearing = yaw
    let pitch = clamp((orbit ? view.pitch : 0.342) + this.pitch, 0.14, 1.29)
    const distance = orbit ? ORBIT / Math.sqrt(this.scale) : 6.2 / this.scale
    const focal = orbit ? view.focal * Math.sqrt(this.scale) : Math.min(area.h * 1.226, area.w * 1.46)
    const cx = orbit ? view.cx : area.x + area.w * 0.5
    const cy = orbit ? view.cy : area.y + area.h * 0.54
    const centre = orbit ? target : vec(this.foot[0], this.foot[1] + 0.85, this.foot[2])
    // In Walk, lift the camera over a roof rather than inside it.
    if (!orbit) {
      for (const [x, z, r] of this.paths.obstacles) {
        const dx = x - centre.x
        const dz = z - centre.z
        const along = dx * Math.sin(yaw) + dz * Math.cos(yaw)
        if (along < 0.55 || along > distance || Math.abs(dx * Math.cos(yaw) - dz * Math.sin(yaw)) > r + 0.45) continue
        const top = r > 1 ? 4.2 : 3
        pitch = Math.max(pitch, Math.min(1.22, Math.atan2(top, along)))
      }
    }
    const side = distance * Math.cos(pitch)
    camera.position.set(centre.x + Math.sin(yaw) * side, centre.y + Math.sin(pitch) * distance, centre.z + Math.cos(yaw) * side)
    camera.lookAt(centre)
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(this.h / (2 * focal)))
    camera.setViewOffset(this.w, this.h, this.w / 2 - cx, this.h / 2 - cy, this.w, this.h)
    camera.updateMatrixWorld()
  }

  private project(x: number, y: number, z: number): ScreenPoint {
    const p = vec(x, y, z).project(this.camera)
    const far = this.camera.position.distanceTo(vec(x, y, z)) > 75
    return { x: ((p.x + 1) * this.w) / 2, y: ((1 - p.y) * this.h) / 2, front: p.z > -1 && p.z < 1 && !far }
  }

  private pins(): Pins {
    const { world } = this
    return {
      sites: world.sites.map((s) => {
        // Over the building when it's built, otherwise just over the site's sign.
        const height = this.states[s.index] === 'done' ? BUILT_HEIGHT[s.build] * SITE_SCALE + 0.55 : 1.35
        return this.project(s.x, GRASS_Y + height, s.z)
      }),
      bots: this.crew.map((c, i) => {
        const y = this.bots[i]?.position.y ?? GRASS_Y + 0.17
        return { ...this.project(c.x, y + 1.88, c.z), isle: isleAt(world, c.x, c.z) }
      }),
      isles: world.isles.map((isle) => this.project(isle.x, GRASS_Y + 0.4, isle.z + isle.rz * 0.98)),
    }
  }

  // ---- Changes from the page --------------------------------------------------------------------------------------

  /** Steps done or undone since: the right building on each site, and a little growth where one was just built. */
  setStates(states: StoneState[], animate: boolean) {
    states.forEach((state, i) => {
      const meshes = this.siteMeshes[i]
      if (!meshes || this.states[i] === state) return
      for (const s of STATES) meshes[s].visible = s === state
      if (animate && state === 'done' && !this.reduced.matches) this.reveals.push({ mesh: meshes.done, start: performance.now() })
    })
    this.states = [...states]
    if (this.beacon) this.beacon.visible = this.world.sites.length > 0 && states.every((s) => s === 'done')
    this.renderer.shadowMap.needsUpdate = true
    this.schedule()
  }

  setPaused(paused: boolean) {
    this.paused = paused
    if (paused) this.stop()
  }

  /** Show an island: the camera flies there in the overview (or jumps, for reduced motion). */
  flyTo(index: number) {
    if (index === this.focus || !this.world.isles[index]) return
    if (!this.following && !this.reduced.matches && this.w) {
      const fit = this.fitFor(this.focus)
      this.flight = { from: { target: (this.targets.get(this.focus) as THREE.Vector3).clone(), fit }, start: performance.now() }
    }
    this.focus = index
    this.aimSun()
    this.ui.onFocus(index)
    this.schedule()
  }

  /** Walk over to a step's site (to stand on the path in front of it), then do `then`. */
  walkToSite(index: number, then?: () => void) {
    const s = this.world.sites[index]
    const isle = this.world.isles[s.isle]
    const a = Math.atan2(isle.z - s.z, isle.x - s.x)
    this.walkTo(s.x + Math.cos(a) * 1.85, s.z + Math.sin(a) * 1.85, then, s.isle)
  }

  walkToBot(agent: number, then?: () => void) {
    const c = this.crew[agent]
    if (!c) return
    const { spot } = c
    if (spot.site === null) {
      const home = this.world.isles[0]
      const a = Math.atan2(home.z - spot.z, home.x - spot.x)
      this.walkTo(spot.x + Math.cos(a) * 1.25, spot.z + Math.sin(a) * 1.25, then, 0)
      return
    }
    // At work in front of a step: stand behind it, on the path.
    const s = this.world.sites[spot.site]
    const len = Math.hypot(spot.x - s.x, spot.z - s.z) || 1
    this.walkTo(spot.x + ((spot.x - s.x) / len) * 1.2, spot.z + ((spot.z - s.z) / len) * 1.2, then, s.isle)
  }

  /** Where the robots go to work (lib/island/crew.ts, workSpots): each walks there, a little after the one before. */
  setSpots(spots: Spot[]) {
    const now = performance.now()
    let order = 0
    spots.forEach((spot, i) => {
      const c = this.crew[i]
      const bot = this.bots[i]
      if (!c || !bot) return
      if (Math.hypot(c.spot.x - spot.x, c.spot.z - spot.z) < 0.01 && !c.route) { c.spot = spot; return }
      c.spot = spot
      const route = this.reduced.matches ? null : crewRoute(this.paths, { x: c.x, z: c.z }, spot)
      if (!route) {
        c.route = null
        c.x = spot.x
        c.z = spot.z
        bot.position.set(spot.x, this.ground(spot.x, spot.z) + 0.143, spot.z)
        bot.rotation.y = spot.face
        return
      }
      c.route = route
      c.length = routeLength(route)
      c.duration = walkSeconds(c.length, 3.4, 6.5) * 1000
      c.start = now + 650 + order++ * 450
    })
    this.renderer.shadowMap.needsUpdate = true
    this.schedule()
  }

  private moveCrew(now: number): boolean {
    let walking = false
    this.crew.forEach((c, i) => {
      if (!c.route) return
      walking = true
      if (now < c.start) return
      const bot = this.bots[i]
      const t = clamp((now - c.start) / c.duration, 0, 1)
      const { at, heading } = along(c.route, t * c.length)
      c.x = at[0]
      c.z = at[2]
      bot.position.set(at[0], at[1] + 0.143 + (t < 1 ? 0.06 * Math.abs(Math.sin(now * 0.018 + i)) : 0), at[2])
      bot.rotation.y = heading
      if (t >= 1) {
        c.route = null
        c.x = c.spot.x
        c.z = c.spot.z
        bot.position.set(c.spot.x, this.ground(c.spot.x, c.spot.z) + 0.143, c.spot.z)
        bot.rotation.y = c.spot.face
        this.renderer.shadowMap.needsUpdate = true
      }
    })
    return walking
  }

  /** Put the hare somewhere at once (Home, or the step you're on). */
  placeAt(x: number, z: number, heading: number) {
    this.stop()
    this.foot = [x, this.ground(x, z), z]
    this.heading = heading
    this.schedule()
  }

  walkTo(x: number, z: number, then?: () => void, isle?: number) {
    if (this.paused) return
    this.keys.clear()
    const route = this.paths.route(this.foot, x, z)
    if (!route || route.length < 2) {
      if (route && then) then()
      else if (!route) this.ui.onHelp('No way across from here. Try the bridges.')
      return
    }
    if (isle !== undefined && isle !== this.focus) this.flyTo(isle)
    const end = route[route.length - 1]
    this.ui.onHelp('')
    if (this.reduced.matches) {
      this.foot = end
      this.journey = null
      this.trackFocus()
      then?.()
    } else {
      this.journey = { path: route, start: performance.now(), duration: clamp(route.length * 36, 135, 3200), then, isle }
    }
    this.schedule()
  }

  setFollow(on: boolean) {
    this.following = on
    this.scale = 1
    this.yaw = 0
    this.pitch = 0
    this.flight = null
    this.ui.onFollow(on)
    this.schedule()
  }

  turn(dx: number, dy: number) {
    this.yaw -= dx
    this.pitch = clamp(this.pitch + dy, -0.53, 0.93)
    this.schedule()
  }

  zoom(factor: number) {
    this.scale = clamp(this.scale * factor, 0.45, this.following ? 1.74 : 2.65)
    this.schedule()
  }

  stop() {
    this.keys.clear()
    this.journey = null
    this.finishReveals()
    this.lastTime = 0
    this.schedule()
  }

  /** A tap: an agent, a step or somewhere to walk to. */
  tap(x: number, y: number) {
    if (this.paused) return
    const ray = new THREE.Raycaster()
    ray.setFromCamera(new THREE.Vector2((x * 2) / this.w - 1, 1 - (y * 2) / this.h), this.camera)
    const shown = this.siteMeshes.flatMap((m) => STATES.map((s) => m[s]).filter((mesh) => mesh.visible))
    const [hit] = ray.intersectObjects([...this.bots, ...shown, ...this.land], false)
    if (!hit) return
    const { bot, site } = hit.object.userData as { bot?: number; site?: number }
    if (bot !== undefined) {
      this.ui.onMeet(bot)
      this.walkToBot(bot)
      return
    }
    if (site !== undefined) {
      this.ui.onVisitSite(site)
      this.walkToSite(site)
      return
    }
    this.walkTo(hit.point.x, hit.point.z)
  }

  private step(side: number, forward: number, distance: number) {
    const yaw = this.bearing
    const amount = distance / Math.max(1, Math.hypot(side, forward))
    const dx = (Math.cos(yaw) * side - Math.sin(yaw) * forward) * amount
    const dz = (-Math.sin(yaw) * side - Math.cos(yaw) * forward) * amount
    this.foot = this.paths.move(this.foot, dx, dz)
    this.heading = Math.atan2(dx, dz)
  }

  moveKey(key: string, down: boolean) {
    if (!down) { this.keys.delete(key); return }
    if (this.paused || this.keys.has(key)) return
    this.journey = null
    this.keys.add(key)
    this.advance(0.058)
    this.lastTime = performance.now()
    this.schedule()
  }

  private advance(seconds: number) {
    const side = Number(this.keys.has('d')) - Number(this.keys.has('a'))
    const forward = Number(this.keys.has('w')) - Number(this.keys.has('s'))
    if (side || forward) this.step(side, forward, seconds * 3.4)
  }

  /** Walking onto another island makes it the one in view. */
  private trackFocus() {
    const at = this.world.isles.findIndex((isle) => inland(isle, this.foot[0], this.foot[2], 0.6))
    if (at >= 0 && at !== this.focus) this.flyTo(at)
  }

  /** What's within reach: the nearest agent or step, for "Enter to open". */
  private reachNow() {
    let best: Near = null
    let bestD = Infinity
    const [x, , z] = this.foot
    this.crew.forEach((c, agent) => {
      const d = Math.hypot(c.x - x, c.z - z)
      if (d < 1.75 && d < bestD) { best = { kind: 'bot', index: agent }; bestD = d }
    })
    for (const s of this.world.sites) {
      const d = Math.hypot(s.x - x, s.z - z) - 0.6
      if (d < 1.75 && d < bestD) { best = { kind: 'site', index: s.index }; bestD = d }
    }
    if (best?.kind !== this.near?.kind || best?.index !== this.near?.index) {
      this.near = best
      this.ui.onNear(best)
    }
  }

  private finishReveals() {
    for (const r of this.reveals) r.mesh.scale.set(SITE_SCALE, SITE_SCALE, SITE_SCALE)
    if (this.reveals.length) this.renderer.shadowMap.needsUpdate = true
    this.reveals = []
  }

  private tick(now: number) {
    const delta = this.lastTime ? clamp((now - this.lastTime) * 0.001, 0, 0.046) : 0
    this.lastTime = now
    if (this.journey) {
      const { start, duration, path: route, then } = this.journey
      const t = this.reduced.matches ? 1 : clamp((now - start) / duration, 0, 1)
      const index = t * (route.length - 1)
      const n = Math.min(Math.floor(index), route.length - 2)
      const a = route[n]
      const b = route[n + 1]
      this.foot = a.map((u, i) => u + (b[i] - u) * (index - n)) as Point
      const ahead = route[Math.min(n + 3, route.length - 1)]
      if (ahead[0] !== a[0] || ahead[2] !== a[2]) this.heading = Math.atan2(ahead[0] - a[0], ahead[2] - a[2])
      if (t === 1) {
        this.journey = null
        then?.()
      }
    } else if (this.keys.size) this.advance(delta)
    // On your own feet (keys, Walk, a tap on the ground) the island in view is the one you're on. Sent to a step or an
    // agent from the card, the camera has gone ahead and waits there for the hare.
    if (this.keys.size || (this.journey && (this.following || this.journey.isle === undefined))) this.trackFocus()
    const hopping = (this.journey || this.keys.size) && !this.reduced.matches
    const [x, y, z] = this.foot
    this.shadow.position.set(x, y + 0.027, z)
    this.hero.position.set(x, y + (hopping ? 0.075 * Math.abs(Math.sin(now * 0.016)) : 0), z)
    this.hero.rotation.y = this.heading
    this.reachNow()
    this.reveals = this.reveals.filter((r) => {
      const t = clamp((now - r.start) / 520, 0, 1)
      const grow = 1 - 0.46 * (1 - t) ** 3
      r.mesh.scale.set(SITE_SCALE, SITE_SCALE * grow, SITE_SCALE)
      if (t === 1) this.renderer.shadowMap.needsUpdate = true
      return t < 1
    })
  }

  private draw(now: number) {
    if (!this.visible || !this.w) return
    this.tick(now)
    const walking = this.moveCrew(now)
    this.aim()
    this.renderer.render(this.scene, this.camera)
    this.ui.onPins(this.pins())
    if (this.keys.size || this.journey || this.reveals.length || this.flight || walking) this.schedule()
  }

  schedule() {
    if (this.frameId || !this.visible) return
    this.frameId = requestAnimationFrame((now) => {
      this.frameId = 0
      try { this.draw(now) } catch (error) { this.ui.onError(error) }
    })
  }

  setVisible(visible: boolean) {
    this.visible = visible
    if (!visible) this.stop()
    else this.schedule()
  }

  dispose() {
    this.visible = false
    cancelAnimationFrame(this.frameId)
    this.scene.traverse((piece) => {
      const mesh = piece as THREE.Mesh
      mesh.geometry?.dispose()
      const material = mesh.material as THREE.Material | THREE.Material[] | undefined
      if (Array.isArray(material)) material.forEach((m) => m.dispose())
      else material?.dispose()
    })
    this.renderer.dispose()
  }
}
