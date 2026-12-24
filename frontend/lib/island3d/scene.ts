/**
 * Your island in 3D (Races > Island; app/races/IslandView.tsx): the team's Hurtle 3D prototype
 * (public/preview/hurtle-3d.html) drawing a real plan. lib/island/world.ts says where everything goes; this draws it,
 * walks you, Hare and Turtle about and tells the page where on screen each step, agent and island is, so the page can put real
 * buttons there.
 *
 * As in the prototype: frames are drawn only when something moves (no render loop), nothing is fetched, and people
 * who prefer reduced motion get no walking, flying or building animations.
 */
import * as THREE from 'three'
import { Kit, clamp, dice, vec, type P3 } from './kit'
import { cloudBank, cloudNine, court, footbridge, gem, pier } from './scenery'
import { BUILT_HEIGHT, built, currentSite, foundation, prop, site } from './buildings'
import { robot } from '../island/robot.js'
import { projectedBounds, turnToward } from '../island/motion.js'
import { BotVisit } from '../island/visit.js'
import { cloudSky } from '../island/sky.js'
import { hare } from '../island/landmarks.js'
import { beside, TrailParty } from '../island/party.js'
import { bush, cloudIsland, cloudTree, flowers, sunPath } from '../island/clouds.js'
import { Footpaths, type Obstacle, type Point } from './walking'
import { GRASS_Y, cloudNineLit, coastShape, inland, isleAt, type World } from '../island/world'
import { decor, obstacles as mapObstacles } from '../island/flat'
import { along, crewRoute, frontOf, routeLength, walkSeconds, type Spot } from '../island/crew'
import type { StoneState } from '../steppingStones'

/** Buildings, people and robots are drawn smaller than the prototype's, so six steps fit round an island. */
export const SITE_SCALE = 0.68
const PARTY_SCALE = 0.75
const ROBOT_SCALE = 0.8
const ORBIT = 26

export interface Area { x: number; y: number; w: number; h: number }
export interface ScreenPoint { x: number; y: number; front: boolean; isle?: number }
export interface Pins { sites: ScreenPoint[]; bots: ScreenPoint[]; isles: ScreenPoint[]; player: ScreenPoint; keepClear: Area[] }
export type Near = { kind: 'site' | 'bot'; index: number } | null

export interface SceneUI {
  hello?: HTMLElement | null
  /** The current browser and app preferences, including changes during travel. */
  reduceMotion(): boolean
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
  // Room round the island for the sky and the next islands.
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
  private get reduced() { return this.ui.reduceMotion() }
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
  private bots: ReturnType<typeof robot>[] = []
  private visit: BotVisit
  /** Where each robot is going and how far it has got (lib/island/crew.ts); null route when it's there. */
  private crew: { x: number; z: number; route: Point[] | null; length: number; start: number; duration: number; spot: Spot }[] = []
  private party: TrailParty
  private sun: THREE.DirectionalLight
  private readonly destination = cloudNine()
  private readonly mist = new Map<number, ReturnType<typeof cloudBank>>()
  private fits = new Map<number, Fit>()
  private targets = new Map<number, THREE.Vector3>()
  private flight: { from: { target: THREE.Vector3; fit: Fit }; start: number } | null = null
  /** A walk under way; `isle` is where the page sent the party (the camera is already there). */
  private journey: { path: Point[]; index: number; start: number; duration: number; then?: () => void; isle?: number } | null = null
  private reveals: { mesh: THREE.Mesh; start: number }[] = []
  private near: Near = null

  constructor(canvas: HTMLCanvasElement, context: WebGL2RenderingContext, world: World, states: StoneState[], ui: SceneUI) {
    this.canvas = canvas
    this.world = world
    this.ui = ui
    this.visit = new BotVisit(ui.hello)
    this.states = [...states]
    this.focus = world.focus
    this.renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true })
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.debug.onShaderError = () => { throw new Error('Could not draw the island on this device') }
    this.sun = this.setSun()
    cloudSky(this.scene, world.bounds, world.isles)
    const obstacles = this.build()
    this.paths = new Footpaths(world, obstacles)
    const guide = hare(this.scene)
    guide.folded.visible = world.sites.length > 0
    this.party = new TrailParty(this.scene, guide.body, PARTY_SCALE)
    const { spawn } = world
    this.foot = [spawn.x, this.ground(spawn.x, spawn.z), spawn.z]
    this.heading = spawn.heading
    this.aimSun()
  }

  // ---- Building the world -----------------------------------------------------------------------------------------

  private setSun() {
    this.scene.add(new THREE.HemisphereLight(0xeff7ff, 0xc0b5fe, 1.5))
    const sun = new THREE.DirectionalLight(0xfff2e7, 1.82)
    sun.castShadow = true
    const shadow = sun.shadow
    shadow.mapSize.set(2048, 2048)
    Object.assign(shadow.camera, { left: -17, right: 17, bottom: -15, top: 15, near: 0.35, far: 70 })
    shadow.camera.updateProjectionMatrix()
    shadow.bias = -0.00023
    shadow.normalBias = 0.026
    shadow.radius = 2.6
    const rim = new THREE.DirectionalLight(0xcadfff, 0.86)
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

  private ground(x: number, z: number) {
    const y = this.paths.height(x, z)
    return Number.isFinite(y) ? y : GRASS_Y + 0.027
  }

  private build(): Obstacle[] {
    const { world } = this
    // The same planted positions and collision radii in Map and 3D. The map's
    // placement rules already reserve the space in front of working robots.
    const things = decor(world).filter((d) => world.isles[d.isle].kind !== 'clouded')
    const obstacles = mapObstacles(world, things)

    const bridges = new Kit()
    world.spans.forEach((span, i) => footbridge(bridges, span, i % 2 === 1))
    this.addLand(bridges.bake('Footbridges'))

    world.isles.forEach((isle) => {
      const k = new Kit()
      cloudIsland(k, isle, GRASS_Y, coastShape)
      for (const line of world.paths) {
        if (line.length > 1 && inland(isle, line[0][0], line[0][1], -0.5)) sunPath(k, line, 1.3, GRASS_Y + 0.018)
      }
      if (isle.kind === 'home') {
        court(k, isle.x, isle.z)
        pier(k, world.pier.x, world.pier.z, world.pier.length)
        for (const p of world.props) k.at(p.x, GRASS_Y, p.z, p.yaw, 1, (b) => prop(b, p.kind))
      }
      if (isle.kind === 'dream') {
        const { marker, beacon } = this.destination
        marker.position.set(isle.x, GRASS_Y, isle.z - 0.4)
        beacon.visible = cloudNineLit(world, this.states)
        this.addLand(marker)
        flowers(k, isle.x - 1.5, GRASS_Y, isle.z + 0.9, 1.2, '#ff9666')
        flowers(k, isle.x + 1.5, GRASS_Y, isle.z + 1.1, 1.2, '#ffd467')
      }
      for (const d of things) {
        if (d.isle !== isle.index) continue
        const { x, z, s, look } = d
        if (d.kind === 'pine') {
          const blossom = look === 1 && s > 0.86
          cloudTree(k, x, GRASS_Y, z, s, blossom ? 3 : look, blossom)
          bush(k, x + s * 0.42, GRASS_Y, z + 0.19, s * 0.4)
        } else if (d.kind === 'gem') gem(k, x, GRASS_Y, z, s)
        else {
          bush(k, x, GRASS_Y, z, s * 0.24)
          flowers(k, x, GRASS_Y, z, s, ['#ffbd55', '#ff826d', '#ac7cde'][look])
        }
      }
      if (isle.kind === 'clouded') {
        const mist = cloudBank(k, isle, dice(Math.round(isle.seed * 1000)))
        this.scene.add(mist) // Scenery, never a hit target or a walking surface.
        this.mist.set(isle.index, mist)
      }
      this.addLand(k.bake(`${isle.label} island`))
    })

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

    return obstacles
  }

  private addLand(mesh: THREE.Mesh) {
    this.land.push(mesh)
    this.scene.add(mesh)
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
      const t = this.reduced ? 1 : ease(clamp((performance.now() - this.flight.start) / 700, 0, 1))
      view = mixFit(this.flight.from.fit, fit, t)
      target = this.flight.from.target.clone().lerp(target, t)
      if (t >= 1) this.flight = null
    }
    const yaw = view.yaw + this.yaw
    this.bearing = yaw
    let pitch = clamp((orbit ? view.pitch : 0.342) + this.pitch, 0.14, 1.29)
    // Walk zooms in with the lens so the camera never cuts through a trailing companion.
    const distance = orbit ? ORBIT / Math.sqrt(this.scale) : 6.2 / Math.min(1, this.scale)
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
    const { marker } = this.destination
    marker.rotation.y = Math.atan2(camera.position.x - marker.position.x, camera.position.z - marker.position.z)
    camera.updateMatrixWorld()
    const { focal, cx, cy } = orbit ? view : this.party.walkView(camera, area, this.scale)
    const zoom = orbit ? Math.sqrt(this.scale) : 1
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(this.h / (2 * focal * zoom)))
    camera.setViewOffset(this.w, this.h, this.w / 2 - cx, this.h / 2 - cy, this.w, this.h)
  }

  private project(x: number, y: number, z: number): ScreenPoint {
    const p = vec(x, y, z).project(this.camera)
    const far = this.camera.position.distanceTo(vec(x, y, z)) > 75
    return { x: ((p.x + 1) * this.w) / 2, y: ((1 - p.y) * this.h) / 2, front: p.z > -1 && p.z < 1 && !far }
  }

  /** Project the actual silhouettes' bounds, including turns, hops and zoom. No pixel-sized guesses for Walk. */
  private keepClear(): Area[] {
    const clip = new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse)
    const box = new THREE.Box3()
    const areas: Area[] = []
    if (this.visit.bubble) areas.push(this.visit.bubble)
    for (const mesh of [...this.party.members, ...this.bots, this.destination.digit]) {
      if (!mesh.visible) continue
      projectedBounds(mesh, clip, box)
      const { min, max } = box
      if (min.z > 1 || max.z < -1 || min.x > 1 || max.x < -1 || min.y > 1 || max.y < -1) continue
      areas.push({ x: (1 + min.x) * this.w / 2 - 2, y: (1 - max.y) * this.h / 2 - 2,
        w: (max.x - min.x) * this.w / 2 + 4, h: (max.y - min.y) * this.h / 2 + 4 })
    }
    return areas
  }

  private pins(): Pins {
    const { world } = this
    return {
      keepClear: this.keepClear(),
      player: this.project(this.foot[0], this.foot[1] + 2.65 * PARTY_SCALE, this.foot[2]),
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
      if (animate && state === 'done' && !this.reduced) this.reveals.push({ mesh: meshes.done, start: performance.now() })
    })
    this.states = [...states]
    this.destination.beacon.visible = cloudNineLit(this.world, states)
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
    if (!this.following && !this.visit.focused && !this.reduced && this.w) {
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
    // Leave the work row visible when the first step and the crew share a path.
    const { spawn } = this.world
    if (this.party.fresh && this.foot[0] === spawn.x && this.foot[2] === spawn.z && !this.journey) {
      const clear = (x: number, z: number) => spots.every((s) => Math.hypot(x - s.x, z - s.z) > 1.4)
      if (!clear(spawn.x, spawn.z)) {
        // Prefer the open shoulder of the work row, leaving room for all three travellers.
        const start = beside(this.paths, this.foot, 3 * Math.PI / 8, 1.9, clear)
        if (start) this.foot = [start[0], start[1], start[2]]
      }
    }
    spots.forEach((spot, i) => {
      const c = this.crew[i]
      const bot = this.bots[i]
      if (!c || !bot) return
      if (Math.hypot(c.spot.x - spot.x, c.spot.z - spot.z) < 0.01 && !c.route) { c.spot = spot; return }
      c.spot = spot
      const route = this.reduced ? null : crewRoute(this.paths, { x: c.x, z: c.z }, spot)
      if (!route) {
        this.settleBot(i)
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

  private settleBot(i: number) {
    const c = this.crew[i]
    const { x, z, face } = c.spot
    c.route = null
    c.x = x
    c.z = z
    const bot = this.bots[i]
    bot.position.set(x, this.ground(x, z) + 0.143, z)
    bot.rotation.y = face
    bot.gait.advance(0, 0)
    bot.pose()
    this.renderer.shadowMap.needsUpdate = true
  }

  private moveCrew(now: number, delta: number): boolean {
    let walking = false
    this.crew.forEach((c, i) => {
      if (!c.route) return
      // Calm also applies to robots waiting for their staggered departure.
      if (this.reduced || now >= c.start + c.duration) { this.settleBot(i); return }
      walking = true
      if (now < c.start) return
      const bot = this.bots[i]
      const t = clamp((now - c.start) / c.duration, 0, 1)
      const { at, heading } = along(c.route, t * c.length)
      const distance = Math.hypot(at[0] - c.x, at[2] - c.z) / ROBOT_SCALE
      const arriving = c.start + c.duration - now < 125
      bot.gait.advance(arriving ? 0 : distance, delta)
      c.x = at[0]
      c.z = at[2]
      // Step off the station instead of sliding along on top of it.
      bot.position.set(at[0], at[1] + 0.143 * (1 - bot.gait.weight), at[2])
      bot.rotation.y = turnToward(bot.rotation.y, arriving ? c.spot.face : heading, delta)
      bot.pose()
    })
    return walking
  }

  /** Put the party somewhere at once (Home, or the step you're on). */
  placeAt(x: number, z: number, heading: number) {
    this.stop()
    this.party.reset()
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
    if (this.reduced) {
      this.foot = end
      this.party.reset()
      this.journey = null
      this.trackFocus()
      then?.()
    } else {
      this.journey = { path: route, index: 0, start: performance.now(), duration: clamp(route.length * 65, 220, 4600), then, isle }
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

  /** Look squarely at the work row, even when four agents share a step. */
  feature(index: number) {
    const bot = this.bots[index]
    if (!bot && !this.visit.focused) return
    const spot = this.crew[index]?.spot
    const row = spot && spot.site !== null ? frontOf(this.world, spot.site) : null
    const angle = row ? Math.atan2(row.ux, row.uz) : (spot?.face ?? 0) + 0.38
    // A neighbouring roof can extend through the work row. Keep the island
    // itself, but move foreground plots and branches out of the portrait lens.
    const plots = row ? this.siteMeshes.flatMap((group, i) => {
      const site = this.world.sites[i]
      const depth = (site.x - spot.x) * row.ux + (site.z - spot.z) * row.uz
      return depth > -0.5 ? Object.values(group) : []
    }) : []
    this.visit.focus(bot, this, angle, 0.25, plots)
    // Clip nearby foliage, leaving enough ground under the robot's feet.
    if (bot) this.visit.near = 4 * ROBOT_SCALE
    this.flight = null
    this.schedule()
  }

  zoom(factor: number, x?: number, y?: number) {
    if (factor > 1 && !this.paused && !this.visit.playing && x !== undefined && y !== undefined) {
      const index = this.pick(x, y)?.object.userData.bot
      if (index !== undefined) this.visit.wave(this.bots[index])
    }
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

  private pick(x: number, y: number) {
    const ray = new THREE.Raycaster()
    ray.setFromCamera(new THREE.Vector2((x * 2) / this.w - 1, 1 - (y * 2) / this.h), this.camera)
    const shown = this.siteMeshes.flatMap((m) => STATES.map((s) => m[s]).filter((mesh) => mesh.visible))
    return ray.intersectObjects([...this.bots, ...shown, ...this.land], true).find((h) => h.object.visible)
  }

  /** A tap: an agent, a step or somewhere to walk to. */
  tap(x: number, y: number) {
    if (this.paused) return
    const hit = this.pick(x, y)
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

  private tick(now: number, delta: number) {
    const free = (x: number, z: number) => this.crew.every((bot) => Math.hypot(bot.x - x, bot.z - z) > 0.8)
    if (this.journey) {
      const { then, isle } = this.journey
      const step = this.party.walk(this.paths, this.journey, now, this.reduced, free)
      this.foot = step.foot as Point
      this.heading = step.heading
      // When sent to a site, the overview has already gone ahead and waits for us.
      if (this.following || isle === undefined) this.trackFocus()
      if (step.done) {
        this.journey = null
        then?.()
      }
    } else if (this.keys.size) {
      this.advance(delta)
      this.trackFocus()
    }
    this.party.place(this.paths, this.foot, this.heading, this.paused || this.reduced ? 0 : delta, free)
    for (const [index, bank] of this.mist) {
      const isle = this.world.isles[index]
      const distance = Math.hypot((this.foot[0] - isle.x) / isle.rx, (this.foot[2] - isle.z) / isle.rz)
      bank.material.opacity = 0.055 + 0.945 * THREE.MathUtils.smoothstep(distance, 1.24, 1.78)
      bank.material.depthWrite = distance >= 1.78
    }
    this.reachNow()
    this.reveals = this.reveals.filter((r) => {
      const t = this.reduced ? 1 : clamp((now - r.start) / 520, 0, 1)
      const grow = 1 - 0.46 * (1 - t) ** 3
      r.mesh.scale.set(SITE_SCALE, SITE_SCALE * grow, SITE_SCALE)
      if (t === 1) this.renderer.shadowMap.needsUpdate = true
      return t < 1
    })
  }

  private draw(now: number) {
    if (!this.visible || !this.w) return
    const delta = this.lastTime ? clamp((now - this.lastTime) * 0.001, 0, 0.046) : 0
    this.lastTime = now
    const walking = this.moveCrew(now, delta)
    this.tick(now, delta)
    if (!this.visit.focused) this.aim()
    const greeting = this.visit.draw(this, now)
    this.renderer.render(this.scene, this.camera)
    this.ui.onPins(this.pins())
    if (this.keys.size || this.journey || this.party.moving || this.reveals.length || this.flight || walking || greeting) this.schedule()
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
    this.visit.clear()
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
