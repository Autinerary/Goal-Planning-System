'use client'

/**
 * Races > Island > Map (December 2026): your plan as islands floating in the sky, drawn flat in the brand's Cloud
 * Valley hand (mapArt.tsx), the same archipelago as the 3D view (lib/island/world.ts).
 *
 * - Each life area is an island; each step a plot that gets a building when it's done, with the stepping stones'
 *   numbered stop over it. Areas not opened yet are under the clouds; the Dream Self's island is Cloud 9.
 * - The six agents are robots. Each walks to where its agent really worked (lib/island/agents.ts, workAt;
 *   lib/island/crew.ts, the spot and the way there), works there, and says what it did in a bubble, one at a time.
 * - Drag or the arrow keys to look round, scroll or pinch or + and − to zoom. Every step, island and robot is a real
 *   button, and the card beside the map (IslandView.tsx) does everything the map does.
 * - Reduced motion: no walking, flying, bubbles taking turns or moving tools; robots are simply at work.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Bot, Briefcase, Check, Cloud, Flag, GraduationCap, HeartPulse, Lock, Pause, Sparkles, Users } from 'lucide-react'
import { ISLAND_AGENTS, agentLabel, type AgentNote } from '@/lib/island/agents'
import { along, crewRoute, routeLength, walkSeconds, type Spot } from '@/lib/island/crew'
import { decor, frame, obstacles, rockDepth, sag, SQUASH } from '@/lib/island/flat'
import { cloudNineLit, isleName, isleWords, reach, type World } from '@/lib/island/world'
import { Footpaths, type Point } from '@/lib/island3d/walking'
import type { StoneState } from '@/lib/steppingStones'
import type { Area } from '@/lib/island3d/scene'
import {
  Building, CloudCover, CloudNine, CottonTree, Court, Crystal, Flowers, Footpath, IslandGround, MapDefs, MapRobot, Plot,
  PropArt, RopeBridge, SiteMarker, TrailBadge, inkFor, type P,
} from './mapArt'
import type { StageHandle } from './stage'

export interface IslandMapProps {
  world: World
  states: StoneState[]
  /** Each island's life area (education, workplace...), null for home and the Dream Self. */
  areas: (string | null)[]
  notes: AgentNote[]
  spots: Spot[]
  focus: number
  /** What the card shows, so it's marked on the map. */
  selected: { kind: 'site' | 'agent'; index: number } | null
  /** The conversation can switch robots without replacing the underlying report. */
  featured: number
  /** You, beside the step you're on. */
  character?: ReactNode
  reduced: boolean
  onVisitSite(site: number): void
  onMeet(agent: number): void
  onShowIsle(isle: number): void
  onFocus(isle: number): void
}

const STATE_WORDS: Record<StoneState, string> = { done: 'done', current: 'your step', open: 'open', locked: 'opens later' }
const Z_MIN = 0.42
const Z_MAX = 2.6
/** Near enough for the stops to stand apart, when an island doesn't fit. */
const Z_NEAR = 0.8
const ROBOT = 0.86
/** How high a step's stop stands over it: done steps highest, so the path reads as a climb. */
const liftOf = (state: StoneState | undefined) => (state === 'done' ? 64 : state === 'current' ? 42 : 20)
/** Where a robot's bubble may go, in the order it's tried: under its feet first. */
const SIDES = ['below', 'right', 'left', 'above'] as const
type Side = (typeof SIDES)[number]
/** How much two boxes ([left, top, width, height]) overlap. */
const overlap = (a: readonly number[], b: readonly number[]) =>
  Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]))
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const ease = (t: number) => 1 - (1 - t) ** 3

interface View { tx: number; ty: number; z: number }

// Frame the real 40 × 54 SVG and its screen-sized caption together. On a
// shallow phone put the caption beside it. The full report stays in the card.
const GAP = 12
function portraitFit(a: Area, label: HTMLElement) {
  label.removeAttribute('data-brief')
  const w = a.w - 20, h = a.h - 20
  const above = w >= label.offsetWidth && h >= label.offsetHeight + GAP + 64
  const beside = w >= label.offsetWidth + GAP + 55 && h >= label.offsetHeight
  if (!above && !beside) label.setAttribute('data-brief', '')
  const row = !above || (beside && h < label.offsetHeight + GAP + 100)
  const dx = row ? label.offsetWidth + GAP : 0
  const dy = row ? 0 : label.offsetHeight + GAP
  const z = clamp(Math.min((w - dx) / (40 * ROBOT), (h - dy) / (54 * ROBOT)), Z_MIN, Z_MAX)
  // The SVG's feet are at y=50, 23 units below its centre.
  return { x: a.x + (a.w - dx) / 2, y: a.y + (a.h + dy) / 2 + 23 * ROBOT * z, z, row }
}

interface Robot {
  x: number
  z: number
  heading: number
  left: boolean
  route: Point[] | null
  length: number
  start: number
  duration: number
  spot: Spot
}

function AreaIcon({ area, kind }: { area: string | null; kind: string }) {
  const size = 15
  if (kind === 'home') return <Bot size={size} aria-hidden="true" />
  if (kind === 'dream') return <Sparkles size={size} aria-hidden="true" />
  if (kind === 'clouded') return <Cloud size={size} aria-hidden="true" />
  const Icon = area === 'education' ? GraduationCap : area === 'workplace' ? Briefcase : area === 'relationships' ? Users : area === 'health' ? HeartPulse : Flag
  return <Icon size={size} aria-hidden="true" />
}

const IslandMap = forwardRef<StageHandle, IslandMapProps>(function IslandMap(props, ref) {
  const { world, states, areas, notes, spots, focus, selected, featured, character, reduced, onVisitSite, onMeet, onShowIsle, onFocus } = props
  const id = 'islmap'
  const f = useMemo(() => frame(world), [world])
  const things = useMemo(() => decor(world), [world])
  const paths = useMemo(() => new Footpaths(world, obstacles(world, things)), [world, things])
  const allDone = cloudNineLit(world, states)

  const surfaceRef = useRef<HTMLDivElement>(null)
  const layerRef = useRef<HTMLDivElement>(null)
  const skyRef = useRef<HTMLDivElement>(null)
  const botRefs = useRef<(HTMLButtonElement | null)[]>([])
  const sayRef = useRef<HTMLDivElement>(null)
  const view = useRef<View>({ tx: 0, ty: 0, z: 1 })
  const area = useRef<Area>({ x: 0, y: 0, w: 1, h: 1 })
  // Keep a destination, not the pixels it occupied before a rotation. Null means the user is looking around.
  const framing = useRef<(() => View) | null>(null)
  const flight = useRef<{ from: View; to: View; start: number } | null>(null)
  const robots = useRef<Robot[]>([])
  const frameId = useRef(0)
  const portrait = useRef<ReturnType<typeof portraitFit> | null>(null)
  const [report, setReport] = useState<number | null>(null)
  const [zoomed, setZoomed] = useState<number | null>(null)
  const chosen = featured >= 0 ? featured : selected?.kind === 'agent' ? selected.index : -1
  const greeting = featured >= 0 ? featured : zoomed
  const speaker = greeting ?? (chosen >= 0 ? chosen : report)
  /** The step you're on, which the view comes close to when an island doesn't fit. */
  const hereSite = world.sites.find((s) => states[s.index] === 'current')?.index
  const live = useRef({ reduced, selected, featured, onFocus, focus, here: hereSite })
  live.current = { reduced, selected, featured, onFocus, focus, here: hereSite }

  // ---- The view: where the map is, and how near ---------------------------------------------------------------------

  const apply = useCallback(() => {
    const layer = layerRef.current
    if (!layer) return
    // Tab can scroll the overflow-hidden map to an outlying button. Its
    // transform alone must determine the view after choosing that island.
    const surface = surfaceRef.current
    if (surface && (surface.scrollLeft || surface.scrollTop)) surface.scrollTo(0, 0)
    const { tx, ty, z } = view.current
    layer.style.transform = `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px) scale(${z.toFixed(4)})`
    layer.style.setProperty('--inv', (1 / z).toFixed(4))
    if (skyRef.current) skyRef.current.style.transform = `translate(${(tx * 0.18) % 600}px, ${(ty * 0.1).toFixed(1)}px)`
  }, [])

  /** Keep some of the map in view, however far it's dragged. */
  const contain = (v: View): View => {
    const a = area.current
    const w = f.width * v.z
    const h = f.height * v.z
    return {
      z: v.z,
      tx: clamp(v.tx, a.x + a.w * 0.55 - w, a.x + a.w * 0.45),
      ty: clamp(v.ty, a.y + a.h * 0.55 - h, a.y + a.h * 0.45),
    }
  }

  /**
   * The view that shows an island whole in the part of the stage the card leaves free. Where that part is too small
   * for the stops to stand apart (a phone, with the card up), it comes close to `near` (a step) instead.
   */
  const viewOf = useCallback((index: number, near?: number): View => {
    const isle = world.isles[index] ?? world.isles[0]
    const a = area.current
    const x0 = f.x(isle.x - isle.rx * 1.12)
    const x1 = f.x(isle.x + isle.rx * 1.12)
    const y0 = f.y(isle.z - isle.rz * 1.05) - (isle.kind === 'home' ? 90 : 70)
    const y1 = f.y(isle.z + reach(isle, Math.PI / 2)) + rockDepth(isle) * 0.85
    const fit = Math.min((a.w * 0.9) / (x1 - x0), (a.h * 0.92) / (y1 - y0))
    if (fit < Z_NEAR) {
      const s = near === undefined ? null : world.sites[near]
      const cx = s && s.isle === index ? f.x(s.x) : (x0 + x1) / 2
      const cy = s && s.isle === index ? f.y(s.z) - 20 : f.y(isle.z)
      return { z: Z_NEAR, tx: a.x + a.w / 2 - cx * Z_NEAR, ty: a.y + a.h * 0.55 - cy * Z_NEAR }
    }
    const z = clamp(fit, Z_MIN, Z_MAX)
    return { z, tx: a.x + a.w / 2 - ((x0 + x1) / 2) * z, ty: a.y + a.h / 2 - ((y0 + y1) / 2) * z }
  }, [world, f])

  const schedule = useCallback(() => {
    if (frameId.current) return
    frameId.current = requestAnimationFrame((now) => {
      frameId.current = 0
      tickRef.current(now)
    })
  }, [])

  const glide = useCallback((to: View) => {
    if (live.current.reduced) {
      flight.current = null
      view.current = to
      apply()
      return
    }
    flight.current = { from: { ...view.current }, to, start: performance.now() }
    schedule()
  }, [apply, schedule])

  const flyTo = useCallback((target: () => View) => {
    framing.current = target
    glide(contain(target()))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [glide, f])

  const lookAround = (v: View) => {
    framing.current = null
    flight.current = null
    view.current = contain(v)
    apply()
    schedule()
  }

  const zoomAt = (factor: number, sx: number, sy: number) => {
    const v = view.current
    const z = clamp(v.z * factor, Z_MIN, Z_MAX)
    // A wheel or pinch over a robot is a hello, not a request to open chat.
    const surface = surfaceRef.current
    if (z > v.z && surface && live.current.featured < 0) {
      const rect = surface.getBoundingClientRect()
      const hit = document.elementFromPoint(rect.left + sx, rect.top + sy)?.closest('.isl-bot')
      const i = hit ? botRefs.current.findIndex((bot) => bot === hit) : -1
      if (i >= 0) setZoomed(i)
    }
    const k = z / v.z
    lookAround({ z, tx: sx - (sx - v.tx) * k, ty: sy - (sy - v.ty) * k })
  }

  useEffect(() => {
    if (zoomed === null) return
    if (featured >= 0) { setZoomed(null); return }
    const timer = window.setTimeout(() => setZoomed(null), 2450)
    return () => window.clearTimeout(timer)
  }, [zoomed, featured])

  /** Map pixels for a point on the ground, hanging lower on a rope bridge. */
  const toMap = useCallback((x: number, z: number): P => [f.x(x), f.y(z) + sag(world, x, z)], [f, world])

  // Follow the actual walker, not its destination. Leave framing.current
  // alone so closing the conversation returns to the card's original view.
  const followSpeaker = useCallback((): View | null => {
    const fit = portrait.current, r = robots.current[live.current.featured]
    if (!fit || !r) return null
    const [X, Y] = toMap(r.x, r.z)
    return { z: fit.z, tx: fit.x - X * fit.z, ty: fit.y - Y * fit.z }
  }, [toMap])

  const fitSpeaker = useCallback(() => {
    const label = sayRef.current
    portrait.current = label && live.current.featured >= 0 ? portraitFit(area.current, label) : null
    if (!portrait.current) label?.removeAttribute('data-brief')
    return followSpeaker()
  }, [followSpeaker])

  // ---- The robots -------------------------------------------------------------------------------------------------

  const placeRobot = (i: number) => {
    const el = botRefs.current[i]
    const r = robots.current[i]
    if (!el || !r) return
    const [X, Y] = toMap(r.x, r.z)
    el.style.transform = `translate(${(X - 20 * ROBOT).toFixed(1)}px, ${(Y - 50 * ROBOT).toFixed(1)}px) scale(${ROBOT})`
    el.style.setProperty('--depth', String(Math.round(Y) + 1))
    el.toggleAttribute('data-left', r.left)
  }

  /** The stops and island names, which a bubble keeps clear of. Each keeps its size on screen, so boxes take the zoom. */
  const keepClear = useMemo(() => [
    ...world.sites.map((s) => {
      const x = f.x(s.x), y = f.y(s.z) - liftOf(states[s.index]), here = states[s.index] === 'current'
      return (inv: number) => [x - (here ? 125 : 25) * inv, y - (here ? 64 : 48) * inv, (here ? 150 : 50) * inv, (here ? 77 : 56) * inv]
    }),
    ...world.isles.map((isle) => {
      const x = f.x(isle.x), y = f.y(isle.z + reach(isle, Math.PI / 2)) + 16
      return (inv: number) => [x - 75 * inv, y, 150 * inv, 50 * inv]
    }),
  ], [world, states, f])
  const side = useRef<Side>('below')
  /** A bubble goes under its robot, or beside or over it where that would cover a stop. */
  const placeSay = () => {
    const el = sayRef.current
    const r = speakerRef.current === null ? null : robots.current[speakerRef.current]
    if (!el || !r) return
    const [X, Y] = toMap(r.x, r.z)
    const inv = 1 / view.current.z
    const W = el.offsetWidth * inv, H = el.offsetHeight * inv
    const gap = GAP * inv, mid = Y - 23 * ROBOT - H / 2
    const at: Record<Side, number[]> = {
      below: [X - W / 2, Y + 4 * ROBOT + gap, W, H],
      right: [X + 20 * ROBOT + gap, mid, W, H],
      left: [X - 20 * ROBOT - gap - W, mid, W, H],
      above: [X - W / 2, Y - 50 * ROBOT - gap - H, W, H],
    }
    const a = area.current, v = view.current
    const free = [(a.x - v.tx) * inv, (a.y - v.ty) * inv, a.w * inv, a.h * inv]
    const covers = (k: Side) => {
      const clipped = Math.max(0, W * H - overlap(at[k], free))
      return clipped * 10 + keepClear.reduce((sum, box) => sum + overlap(at[k], box(inv)), 0)
    }
    // Stay put while that side is clear, so a walking robot's bubble doesn't hop about.
    if (portrait.current) side.current = portrait.current.row ? 'right' : 'above'
    else if (covers(side.current) > 0.01) {
      let best = side.current, least = covers(best)
      for (const k of SIDES) {
        const c = covers(k)
        if (c < least) { best = k; least = c }
        if (c === 0) break
      }
      side.current = best
    }
    el.dataset.side = side.current
    const [L, T] = at[side.current]
    el.style.transform = `translate(${L.toFixed(1)}px, ${T.toFixed(1)}px) scale(var(--inv))`
  }
  const speakerRef = useRef<number | null>(null)
  if (speakerRef.current !== speaker) side.current = 'below'
  speakerRef.current = speaker

  const tickRef = useRef<(now: number) => void>(() => {})
  tickRef.current = (now: number) => {
    let again = false
    robots.current.forEach((r, i) => {
      if (!r.route) return
      const el = botRefs.current[i]
      if (now < r.start) { again = true; return }
      const t = clamp((now - r.start) / r.duration, 0, 1)
      const { at, heading } = along(r.route, t * r.length)
      r.x = at[0]
      r.z = at[2]
      const side = Math.sin(heading)
      if (Math.abs(side) > 0.2) r.left = side < 0
      el?.setAttribute('data-act', 'walk')
      if (t >= 1) {
        r.route = null
        r.x = r.spot.x
        r.z = r.spot.z
        if (Math.abs(Math.sin(r.spot.face)) > 0.2) r.left = Math.sin(r.spot.face) < 0
        el?.setAttribute('data-act', 'work')
        // It reports what it did when it gets there.
        if (!live.current.reduced && !live.current.selected) setReport(i)
      } else again = true
      placeRobot(i)
    })
    const fl = flight.current, target = followSpeaker()
    if (fl) {
      const to = target ?? fl.to
      const t = live.current.reduced ? 1 : ease(clamp((now - fl.start) / 650, 0, 1))
      view.current = {
        z: fl.from.z + (to.z - fl.from.z) * t,
        tx: fl.from.tx + (to.tx - fl.from.tx) * t,
        ty: fl.from.ty + (to.ty - fl.from.ty) * t,
      }
      apply()
      if (t >= 1) flight.current = null
      else again = true
    } else if (target) {
      view.current = target
      apply()
    }
    placeSay()
    if (again) schedule()
  }

  // A new world: everyone starts at home, by their props, and sets off to work. Placed before the first paint.
  useLayoutEffect(() => {
    robots.current = ISLAND_AGENTS.map((_, i) => {
      const st = world.stations.find((s) => s.agent === i) ?? { x: world.isles[0].x, z: world.isles[0].z, yaw: 0 }
      return { x: st.x, z: st.z, heading: 0, left: Math.sin(st.yaw) < 0, route: null, length: 0, start: 0, duration: 1, spot: { x: st.x, z: st.z, face: st.yaw, site: null } }
    })
    robots.current.forEach((_, i) => placeRobot(i))
    flight.current = null
    framing.current = () => viewOf(live.current.focus, live.current.here)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [world, viewOf])

  useLayoutEffect(() => {
    const to = fitSpeaker()
    if (to) glide(to)
  }, [featured, fitSpeaker, glide])

  // Somewhere new to work: walk there (or, for reduced motion, simply be there).
  const spotsKey = spots.map((s) => `${s.x},${s.z}`).join('|')
  useEffect(() => {
    const now = performance.now()
    let order = 0
    spots.forEach((spot, i) => {
      const r = robots.current[i]
      if (!r) return
      if (Math.hypot(r.spot.x - spot.x, r.spot.z - spot.z) < 0.01 && !r.route) { r.spot = spot; return }
      r.spot = spot
      const route = live.current.reduced ? null : crewRoute(paths, { x: r.x, z: r.z }, spot)
      if (!route) {
        r.route = null
        r.x = spot.x
        r.z = spot.z
        if (Math.abs(Math.sin(spot.face)) > 0.2) r.left = Math.sin(spot.face) < 0
        botRefs.current[i]?.setAttribute('data-act', 'work')
        placeRobot(i)
        return
      }
      r.route = route
      r.length = routeLength(route)
      r.duration = walkSeconds(r.length, 3.4, 6.5) * 1000
      r.start = now + 650 + order++ * 450
    })
    placeSay()
    schedule()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spotsKey, paths])

  // Less motion asked for while someone is walking (Settings, or the browser): they are simply there.
  useEffect(() => {
    if (!reduced) return
    robots.current.forEach((r, i) => {
      if (!r.route) return
      r.route = null
      r.x = r.spot.x
      r.z = r.spot.z
      if (Math.abs(Math.sin(r.spot.face)) > 0.2) r.left = Math.sin(r.spot.face) < 0
      botRefs.current[i]?.setAttribute('data-act', 'work')
      placeRobot(i)
    })
    placeSay()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced])

  // The bubbles take turns, among the robots you can see. Reduced motion: only the one whose card is open.
  useEffect(() => {
    if (reduced || chosen >= 0) {
      setReport(null)
      return
    }
    const timer = window.setInterval(() => {
      const a = area.current
      const v = view.current
      const seen = robots.current.map((r, i) => {
        const [X, Y] = toMap(r.x, r.z)
        const sx = X * v.z + v.tx
        const sy = Y * v.z + v.ty
        return sx > a.x + 30 && sx < a.x + a.w - 30 && sy > a.y + 70 && sy < a.y + a.h ? i : -1
      }).filter((i) => i >= 0)
      setReport((now) => {
        if (!seen.length) return null
        const next = seen.find((i) => i > (now ?? -1))
        return next ?? seen[0]
      })
    }, 4200)
    return () => window.clearInterval(timer)
  }, [reduced, chosen, toMap])
  useLayoutEffect(() => { placeSay() })

  // ---- Looking round ------------------------------------------------------------------------------------------------

  useEffect(() => {
    const surface = surfaceRef.current
    if (!surface) return
    const listeners = new AbortController()
    const { signal } = listeners
    const pointers = new Map<number, { x: number; y: number }>()
    let dragged = false
    let origin = { x: 0, y: 0 }
    let pinch = 0
    const local = (e: PointerEvent | WheelEvent) => {
      const r = surface.getBoundingClientRect()
      return { x: e.clientX - r.left, y: e.clientY - r.top }
    }
    surface.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || pointers.size >= 2) return
      const p = local(e)
      if (!pointers.size) { origin = p; dragged = false }
      pointers.set(e.pointerId, p)
      if (pointers.size === 2) {
        const [a, b] = Array.from(pointers.values())
        pinch = Math.hypot(a.x - b.x, a.y - b.y)
      }
    }, { signal })
    surface.addEventListener('pointermove', (e) => {
      const old = pointers.get(e.pointerId)
      if (!old) return
      const p = local(e)
      if (!dragged && Math.hypot(p.x - origin.x, p.y - origin.y) > 6) {
        dragged = true
        surface.setPointerCapture(e.pointerId)
        surface.classList.add('dragging')
      }
      if (!dragged) return
      pointers.set(e.pointerId, p)
      if (pointers.size === 2) {
        const [a, b] = Array.from(pointers.values())
        const d = Math.hypot(a.x - b.x, a.y - b.y)
        if (pinch) zoomAt(d / pinch, (a.x + b.x) / 2, (a.y + b.y) / 2)
        pinch = d
        return
      }
      const v = view.current
      lookAround({ z: v.z, tx: v.tx + p.x - old.x, ty: v.ty + p.y - old.y })
    }, { signal })
    const release = (e: PointerEvent) => {
      if (!pointers.delete(e.pointerId)) return
      pinch = 0
      if (!pointers.size) {
        surface.classList.remove('dragging')
        if (dragged) settle()
      }
    }
    for (const type of ['pointerup', 'pointercancel'] as const) surface.addEventListener(type, release, { signal })
    // A drag isn't a click on whatever it started on.
    surface.addEventListener('click', (e) => { if (dragged) { e.stopPropagation(); e.preventDefault(); dragged = false } }, { capture: true, signal })
    surface.addEventListener('wheel', (e) => {
      if (e.ctrlKey || e.metaKey) return
      e.preventDefault()
      const amount = e.deltaY * (e.deltaMode === 1 ? 14 : 1)
      const p = local(e)
      zoomAt(Math.exp(-Math.sign(amount) * Math.min(Math.abs(amount) * 0.0015, 0.3)), p.x, p.y)
    }, { passive: false, signal })
    surface.addEventListener('keydown', (e) => {
      if (e.target !== surface || e.ctrlKey || e.metaKey || e.altKey) return
      const v = view.current
      const step = 70
      const moves: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }
      if (moves[e.key]) {
        lookAround({ z: v.z, tx: v.tx + moves[e.key][0], ty: v.ty + moves[e.key][1] })
        settle()
      } else if (e.key === '+' || e.key === '=' || e.key === '-') {
        const a = area.current
        zoomAt(e.key === '-' ? 0.85 : 1 / 0.85, a.x + a.w / 2, a.y + a.h / 2)
      } else return
      e.preventDefault()
    }, { signal })
    return () => listeners.abort()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f])

  /** After looking round: the island nearest the middle is the one the card talks about. */
  const settle = () => {
    const a = area.current
    const v = view.current
    const cx = (a.x + a.w / 2 - v.tx) / v.z
    const cy = (a.y + a.h / 2 - v.ty) / v.z
    let best = live.current.focus
    let bestD = Infinity
    world.isles.forEach((isle, i) => {
      const d = Math.hypot(f.x(isle.x) - cx, (f.y(isle.z) - cy) / SQUASH)
      if (d < bestD) { bestD = d; best = i }
    })
    if (best !== live.current.focus) live.current.onFocus(best)
  }

  useEffect(() => () => cancelAnimationFrame(frameId.current), [])

  useImperativeHandle(ref, () => ({
    setArea(a) {
      const old = area.current
      area.current = a
      // After a drag or pinch, keep the same map point under the centre of the free space at the same zoom.
      const v = view.current
      const to = fitSpeaker() ?? contain(framing.current?.() ?? {
        z: v.z, tx: v.tx + a.x - old.x + (a.w - old.w) / 2, ty: v.ty + a.y - old.y + (a.h - old.h) / 2,
      })
      if (flight.current) { flight.current.to = to; return }
      view.current = to
      apply()
      placeSay()
    },
    flyTo(index) { flyTo(() => viewOf(index, live.current.here)) },
    zoom(factor) {
      const a = area.current
      zoomAt(factor, a.x + a.w / 2, a.y + a.h / 2)
    },
    showSite(i) {
      const s = world.sites[i]
      if (s) flyTo(() => viewOf(s.isle, i))
    },
    showAgent(i) {
      const r = robots.current[i]
      if (!r) return
      const z = Math.max(view.current.z, 1)
      flyTo(() => {
        const a = area.current
        const [X, Y] = toMap(r.spot.x, r.spot.z)
        return { z, tx: a.x + a.w / 2 - X * z, ty: a.y + a.h * 0.6 - Y * z }
      })
    },
    backTo(isle) { flyTo(() => viewOf(isle, live.current.here)) },
    focusSurface() { surfaceRef.current?.focus({ preventScroll: true }) },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [world, viewOf, flyTo, toMap, apply, fitSpeaker])

  // ---- What's drawn -----------------------------------------------------------------------------------------------

  const ground = useMemo(() => {
    const pier = world.pier
    const lines = world.paths.filter((line) => {
      const end = line[line.length - 1]
      return !(Math.abs(end[0] - pier.x) < 0.01 && Math.abs(end[1] - pier.z) < 0.01)
    })
    return (
      <svg className="isl-ground" width={f.width} height={f.height} viewBox={`0 0 ${f.width} ${f.height}`} aria-hidden="true">
        <MapDefs id={id} />
        {[...world.isles].sort((a, b) => a.z - b.z).map((isle) => (
          <IslandGround key={isle.index} isle={isle} f={f} id={id}
            wash={isle.kind === 'home' ? '#fff0c4' : isle.kind === 'dream' ? '#eadcff' : inkFor(areas[isle.index]).wash}
            faded={isle.kind === 'clouded'} />
        ))}
        {lines.map((line, i) => <Footpath key={i} points={line.map(([x, z]) => [f.x(x), f.y(z)] as P)} />)}
        <Court x={f.x(world.isles[0].x)} y={f.y(world.isles[0].z)} />
        {world.sites.map((s) => <Plot key={s.id} x={f.x(s.x)} y={f.y(s.z)} state={states[s.index]} />)}
        {world.spans.map((span, i) => <RopeBridge key={i} span={span} f={f} />)}
        {world.isles.filter((i) => i.kind === 'clouded').map((isle) => <CloudCover key={isle.index} isle={isle} f={f} id={id} />)}
      </svg>
    )
  }, [world, f, areas, states])

  const thing = (key: string, x: number, z: number, box: [number, number], s: number, node: ReactNode, cls = '') => {
    const X = f.x(x)
    const Y = f.y(z)
    return (
      <div key={key} className={`isl-thing ${cls}`} style={{ transform: `translate(${(X + box[0] * s).toFixed(1)}px, ${(Y + box[1] * s).toFixed(1)}px) scale(${s})`, zIndex: Math.round(Y) }}>
        {node}
      </div>
    )
  }

  const scenery = useMemo(() => {
    const out: ReactNode[] = []
    for (const d of things) {
      // Nothing pokes out of the clouds.
      if (world.isles[d.isle]?.kind === 'clouded') continue
      if (d.kind === 'pine') out.push(thing(`d${d.x},${d.z}`, d.x, d.z, [-24, -64], d.s * 1.12, <CottonTree id={id} look={d.look} blossom={d.look === 1 && d.s > 0.86} />))
      else if (d.kind === 'gem') out.push(thing(`d${d.x},${d.z}`, d.x, d.z, [-25, -46], d.s * 0.72, <Crystal id={id} />))
      else out.push(thing(`d${d.x},${d.z}`, d.x, d.z, [-10, -19], d.s, <Flowers look={d.look} />))
    }
    for (const p of world.props) {
      const small = p.kind === 'observatory' ? 0.62 : 0.92
      const box: Record<string, [number, number]> = { observatory: [-42, -114], board: [-26, -50], stall: [-30, -50], clock: [-16, -58], bench: [-26, -30], workbench: [-28, -38] }
      out.push(thing(`p${p.kind}`, p.x, p.z, box[p.kind], small, <PropArt kind={p.kind} />))
    }
    const dream = world.isles[world.isles.length - 1]
    if (dream?.kind === 'dream') out.push(thing('cloud9', dream.x, dream.z - 0.4, [-70, -118], 0.92, <CloudNine id={id} lit={allDone} />))
    return out
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [things, world, f, allDone])

  const sites = world.sites.map((s) => {
    const state = states[s.index]
    const ink = inkFor(areas[s.isle])
    if (state === 'done') return thing(`b${s.id}`, s.x, s.z, [-32, -68], 0.92, <Building kind={s.build} roof={ink.territory} ledge={ink.ledge} />, 'isl-built')
    return thing(`b${s.id}`, s.x, s.z, state === 'current' ? [-16, -40] : [-18, -18], 1, <SiteMarker state={state} roof={ink.territory} />)
  })

  const here = world.sites.find((s) => states[s.index] === 'current')
  const resting = world.isles[allDone ? world.isles.length - 1 : 0]
  const sayNote = speaker === null ? null : notes[speaker]

  return (
    <div className="isl-map island-lens keep-colors" ref={surfaceRef} tabIndex={0} data-island-map data-speaker={featured >= 0 || undefined}
      aria-label="Your cloud map with Hare and Turtle. Drag or use the arrow keys to look round, + and − to zoom. Tab to each step, island and agent."
      aria-describedby="isl-keys">
      <div className="isl-sky" aria-hidden="true">
        <div className="isl-sky-far" ref={skyRef} />
      </div>
      <div className="isl-layer" ref={layerRef} style={{ width: f.width, height: f.height }}>
        {ground}
        <div className="isl-things">
          {scenery}
          {sites}
          {ISLAND_AGENTS.map((a, i) => {
            const note = notes[i]
            return (
              <button key={a.key} type="button" ref={(el) => { botRefs.current[i] = el }} className="isl-bot" data-agent={a.key}
                data-status={note?.status} data-act="work" aria-pressed={chosen === i} data-wave={greeting === i || undefined}
                aria-label={agentLabel(i, note)} title={`Talk to ${a.name}`} onClick={() => onMeet(i)}
                style={{ ['--paint' as string]: a.paint, zIndex: greeting === i ? Math.ceil(f.height) + 1 : 'var(--depth)' }}>
                <MapRobot agent={i} paint={a.paint} />
                {note?.status === 'done' && <span className="isl-bot-badge" data-badge="done"><Check size={11} strokeWidth={3.4} aria-hidden="true" /></span>}
                {note?.status === 'waiting' && <span className="isl-bot-badge" data-badge="waiting" aria-hidden="true">!</span>}
                {note?.status === 'paused' && <span className="isl-bot-badge" data-badge="paused"><Pause size={10} strokeWidth={3.4} aria-hidden="true" /></span>}
              </button>
            )
          })}
        </div>
        <div className="isl-marks">
          {!here && <span className="isl-at-rest" style={{ left: f.x(resting.x), top: f.y(resting.z) + (allDone ? 30 : 0) }}>
            <TrailBadge>{character}</TrailBadge>
          </span>}
          {world.isles.map((isle) => {
            const X = f.x(isle.x)
            const Y = f.y(isle.z + reach(isle, Math.PI / 2)) + 16
            const ink = inkFor(areas[isle.index])
            const done = isle.sites.filter((s) => states[s] === 'done').length
            return (
              <button key={`i${isle.index}`} type="button" className="isl-flag" data-isle={isle.kind} aria-current={isle.index === focus ? 'location' : undefined}
                style={{ left: X, top: Y, ['--territory' as string]: isle.kind === 'steps' ? ink.territory : undefined, ['--ledge' as string]: isle.kind === 'steps' ? ink.ledge : undefined }}
                aria-label={`${isleName(isle)}: ${isle.kind === 'steps' ? `${done} of ${isle.sites.length} done` : isleWords(isle)}`}
                onClick={() => onShowIsle(isle.index)}>
                <span className="isl-flag-name"><AreaIcon area={areas[isle.index]} kind={isle.kind} />{isleName(isle)}</span>
                <small>{isle.kind === 'steps' ? `${done} of ${isle.sites.length} done` : isleWords(isle)}</small>
              </button>
            )
          })}
          {world.sites.map((s) => {
            const state = states[s.index]
            const ink = inkFor(areas[s.isle])
            const lift = liftOf(state)
            return (
              <button key={`s${s.id}`} type="button" className="isl-stop" data-site-pin={s.id} data-state={state}
                aria-current={state === 'current' ? 'step' : undefined} aria-pressed={selected?.kind === 'site' && selected.index === s.index}
                aria-label={`Step ${s.n}, ${STATE_WORDS[state]}: ${s.name}`} data-label={s.name}
                style={{ left: f.x(s.x), top: f.y(s.z) - lift, ['--territory' as string]: ink.territory, ['--ledge' as string]: ink.ledge, ['--wash' as string]: ink.wash }}
                onClick={() => onVisitSite(s.index)}>
                <span className="isl-stop-mark" style={{ ['--digits' as string]: String(s.n).length }}>{s.n}</span>
                {state === 'done' && <span className="isl-stop-badge" data-done><Check size={13} strokeWidth={3.2} aria-hidden="true" /></span>}
                {state === 'locked' && <span className="isl-stop-badge"><Lock size={12} strokeWidth={2.8} aria-hidden="true" /></span>}
                {state === 'current' && (
                  <span className="isl-stop-here" aria-hidden="true"><TrailBadge>{character}</TrailBadge><span>Next</span></span>
                )}
              </button>
            )
          })}
          <div key={speaker ?? 'none'} className="isl-say" ref={sayRef} aria-hidden="true" hidden={!sayNote} data-speaker={speaker ?? undefined}
            data-zoom={zoomed !== null && featured < 0 || undefined} style={{ ['--paint' as string]: speaker === null ? undefined : ISLAND_AGENTS[speaker].paint }}
            onClick={() => speaker !== null && onMeet(speaker)}>
            {sayNote && speaker !== null && <>
              <b>{greeting === speaker ? <>Hi!<span> I’m {ISLAND_AGENTS[speaker].name}</span></> : ISLAND_AGENTS[speaker].name}</b>
              <span>{sayNote.bubble}</span>
            </>}
          </div>
        </div>
      </div>
      {allDone && <p className="sr-only">Every step is done. Cloud 9 is lit.</p>}
    </div>
  )
})

export default IslandMap
