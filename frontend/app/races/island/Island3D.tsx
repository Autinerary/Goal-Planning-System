'use client'

/**
 * Races > Island > 3D: the team's Hurtle 3D prototype (public/preview/hurtle-3d.html) drawing your plan with three.js
 * (lib/island3d), loaded only when this opens. It tells this file where each step, robot and island is on screen,
 * and real buttons go there. The robots walk to where their agents worked (lib/island/crew.ts), as on the map.
 *
 * No WebGL, or the drawing fails: onUnavailable, and the card (IslandView.tsx) goes back to the map.
 */
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react'
import { Check } from 'lucide-react'
import { isleName, isleWords, type World } from '@/lib/island/world'
import { ISLAND_AGENTS, agentLabel, type AgentNote } from '@/lib/island/agents'
import type { Spot } from '@/lib/island/crew'
import type { StoneState } from '@/lib/steppingStones'
import type { Area, IslandScene, Near, Pins } from '@/lib/island3d/scene'
import type { StageHandle } from './stage'

export interface Island3DHandle extends StageHandle {
  toggleFollow(): void
}

export interface Island3DProps {
  /** Where the card gets this view's controls (a prop, not a ref: next/dynamic doesn't pass refs on). */
  handle?: Ref<Island3DHandle>
  world: World
  states: StoneState[]
  notes: AgentNote[]
  spots: Spot[]
  focus: number
  featured: number
  character?: ReactNode
  /** What the card shows (so "Enter: open…" isn't offered for it). */
  card: { open: boolean; kind: 'isle' | 'step' | 'agent'; index: number }
  reduced: boolean
  onVisitSite(site: number): void
  onMeet(agent: number): void
  onShowIsle(isle: number): void
  onFocus(isle: number): void
  onFollow(on: boolean): void
  onHint(text: string): void
  onEnter(near: Near): void
  onEscape(): boolean
  onUnavailable(): void
}

const STATE_WORDS: Record<StoneState, string> = { done: 'done', current: 'your step', open: 'open', locked: 'opens later' }
// Leave a little more than a pin's width beside a row of working robots.
const PIN_OFFSETS = [[0, 0], [0, -52], [56, 0], [-56, 0], [0, 52], [56, -52], [-56, -52], [56, 52], [-56, 52]]

export default function Island3D(props: Island3DProps) {
  const { handle, world, states, notes, spots, focus, card, onVisitSite, onMeet, onShowIsle, onEnter } = props
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const helloRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<IslandScene | null>(null)
  const siteRefs = useRef<(HTMLButtonElement | null)[]>([])
  const botRefs = useRef<(HTMLButtonElement | null)[]>([])
  const isleRefs = useRef<(HTMLButtonElement | null)[]>([])
  const playerRef = useRef<HTMLSpanElement>(null)
  const nearRef = useRef<HTMLButtonElement>(null)
  const areaRef = useRef<Area>({ x: 0, y: 0, w: 1, h: 1 })
  const sizeRef = useRef<[number, number]>([0, 0])
  const [ready, setReady] = useState(false)
  const [near, setNear] = useState<Near>(null)
  const [following, setFollowing] = useState(false)
  const statesKey = states.join(',')
  const live = useRef({ focus, following, world, states, spots, card, near })
  live.current = { focus, following, world, states, spots, card, near }
  const calls = useRef(props)
  calls.current = props

  /** Reserve the party and robot bodies first: the canvas itself is a tap target, too. */
  const placePins = useCallback((pins: Pins) => {
    const { focus: f, following: walking, world: w, states: st } = live.current
    const a = areaRef.current
    const used = [...pins.keepClear]
    const near = nearRef.current?.getBoundingClientRect()
    if (near?.width && canvasRef.current) {
      const origin = canvasRef.current.getBoundingClientRect()
      used.push({ x: near.left - origin.left, y: near.top - origin.top, w: near.width, h: near.height })
    }
    const free = (r: Area) => r.x >= a.x && r.y >= a.y && r.x + r.w <= a.x + a.w && r.y + r.h <= a.y + a.h &&
      used.every((u) => r.x + r.w + 3 <= u.x || u.x + u.w + 3 <= r.x || r.y + r.h + 3 <= u.y || u.y + u.h + 3 <= r.y)
    const inArea = (x: number, y: number) => x > a.x && x < a.x + a.w && y > a.y && y < a.y + a.h
    const show = (el: HTMLElement | null | undefined, x: number | null, y = 0) => {
      if (!el) return
      if (x === null) { el.hidden = true; return }
      el.hidden = false
      el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`
    }
    // Steps: the one you're on first, then the rest of the island in view. Not in Walk, where you go up to them.
    const order = w.sites.map((s) => s.index).sort((i, j) => Number(st[j] === 'current') - Number(st[i] === 'current'))
    for (const i of order) {
      const el = siteRefs.current[i]
      const p = pins.sites[i]
      const s = w.sites[i]
      if (walking || !p.front || (s.isle !== f && st[i] !== 'current') || !inArea(p.x, p.y)) { show(el, null); continue }
      let placed = false
      for (const [dx, dy] of PIN_OFFSETS) {
        // In landscape there may be room above the work row, but not for a whole extra row of pins.
        const r = { x: Math.round(p.x + dx) - 22, y: Math.max(a.y + 3, Math.round(p.y + dy) - 48), w: 44, h: 48 }
        if (free(r)) { used.push(r); show(el, r.x + 22, r.y + 48); placed = true; break }
      }
      if (!placed) show(el, null)
    }
    // Keep the pointer over the hood. A robot's shoulder can just clip one
    // edge of the portrait, so try a small nudge before hiding it.
    const player = pins.player
    let portrait: Area | null = null
    if (playerRef.current && player.front) {
      for (const [dx, dy] of [[0, 0], [5, 0], [-5, 0], [0, -7], [5, -7], [-5, -7]]) {
        const r = { x: Math.round(player.x) - 18 + dx, y: Math.round(player.y) - 40 + dy, w: 36, h: 40 }
        if (free(r)) { portrait = r; used.push(r); break }
      }
    }
    show(playerRef.current, portrait?.x ?? null, portrait?.y)
    // The robots' bubbles, over each robot on the island in view (wherever it's working), or beside it.
    pins.bots.forEach((p, i) => {
      const el = botRefs.current[i]
      if (!el || p.isle !== f || !p.front || !inArea(p.x, p.y)) { show(el, null); return }
      // Measure real labels at the user's text size, even on the first frame.
      el.hidden = false
      const width = el.offsetWidth
      const height = el.offsetHeight
      let placed = false
      const row = height + 6
      const tries = [[0, 0], [0, -row], [width / 2 + 8, -height / 2], [-width / 2 - 8, -height / 2],
        [width * 0.66, -row], [-width * 0.66, -row], [0, -2 * row], [width, 0], [-width, 0]]
      for (const [dx, dy] of tries) {
        const r = { x: p.x - width / 2 + dx, y: p.y - height + dy, w: width, h: height }
        if (free(r)) {
          used.push(r)
          show(el, r.x, r.y)
          el.toggleAttribute('data-moved', dx !== 0 || dy !== 0)
          placed = true
          break
        }
      }
      if (!placed) show(el, null)
    })
    // The island in view and the ones either side, named: at the edge, with an arrow, when they're off to a side.
    pins.isles.forEach((p, i) => {
      const el = isleRefs.current[i]
      if (!el || Math.abs(i - f) > 1 || !p.front) { show(el, null); return }
      el.hidden = false
      const left = a.x + 8
      const half = el.offsetWidth / 2
      const edge = p.x - half < left ? 'left' : p.x + half > a.x + a.w - 8 ? 'right' : ''
      if (edge) el.dataset.edge = edge
      else delete el.dataset.edge
      const width = el.offsetWidth
      const height = el.offsetHeight
      const right = a.x + a.w - width - 8
      const x = Math.min(Math.max(p.x - width / 2, left), right)
      const y = Math.min(Math.max(p.y, a.y + 8), a.y + a.h - height - 8)
      const r = { x, y, w: width, h: height }
      if (free(r)) { used.push(r); show(el, x, y) } else show(el, null)
    })
  }, [])
  const placeRef = useRef(placePins)
  placeRef.current = placePins

  // Build the scene for this world; take it down when the world changes or the view closes.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let gone = false
    const listeners = new AbortController()
    const fail = () => {
      if (gone) return
      gone = true
      listeners.abort()
      sceneRef.current?.dispose()
      sceneRef.current = null
      calls.current.onUnavailable()
    }
    setReady(false)
    ;(async () => {
      try {
        const [{ IslandScene }, { controls }] = await Promise.all([import('@/lib/island3d/scene'), import('@/lib/island3d/controls')])
        if (gone) return
        const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'default' })
        if (!gl) return fail()
        const scene = new IslandScene(canvas, gl, world, live.current.states, {
          hello: helloRef.current,
          reduceMotion: () => calls.current.reduced,
          onPins: (pins) => placeRef.current(pins),
          onVisitSite: (i) => calls.current.onVisitSite(i),
          onMeet: (i) => calls.current.onMeet(i),
          onNear: (n) => setNear(n),
          onFocus: (i) => calls.current.onFocus(i),
          onFollow: (on) => { setFollowing(on); calls.current.onFollow(on) },
          onHelp: (text) => calls.current.onHint(text),
          onError: () => fail(),
        })
        if (live.current.focus !== world.focus) scene.flyTo(live.current.focus)
        sceneRef.current = scene
        controls(scene, {
          onEnter: () => calls.current.onEnter(live.current.near),
          onEscape: () => calls.current.onEscape(),
          onTouch: () => calls.current.onHint(''),
        }, listeners.signal)
        canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); fail() }, { signal: listeners.signal })
        const [w, h] = sizeRef.current
        if (w && h) scene.resize(w, h, areaRef.current)
        scene.setSpots(live.current.spots)
        setReady(true)
      } catch {
        fail()
      }
    })()
    return () => {
      gone = true
      listeners.abort()
      sceneRef.current?.dispose()
      sceneRef.current = null
    }
  }, [world])

  // A step done or undone: the right building on its site.
  useEffect(() => { sceneRef.current?.setStates(states, true) }, [statesKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // A conversation can also switch to another crew member from inside the dialog.
  useEffect(() => { if (ready) sceneRef.current?.feature(props.featured) }, [ready, props.featured])

  // Somewhere new to work: the robots walk there.
  const spotsKey = spots.map((s) => `${s.x},${s.z}`).join('|')
  useEffect(() => { sceneRef.current?.setSpots(spots) }, [spotsKey]) // eslint-disable-line react-hooks/exhaustive-deps

  useImperativeHandle(handle, () => ({
    setArea(area, width, height) {
      areaRef.current = area
      sizeRef.current = [width, height]
      sceneRef.current?.resize(Math.round(width), Math.round(height), area)
    },
    flyTo(index) { sceneRef.current?.flyTo(index) },
    zoom(factor) { sceneRef.current?.zoom(factor) },
    showSite(i, walk) {
      const scene = sceneRef.current
      const s = world.sites[i]
      if (!scene || !s) return
      if (walk) scene.walkToSite(i)
      scene.flyTo(s.isle)
    },
    showAgent(i, walk) {
      const scene = sceneRef.current
      if (!scene) return
      const spot = live.current.spots[i]
      if (walk) scene.walkToBot(i)
      scene.flyTo(spot && spot.site !== null ? world.sites[spot.site].isle : 0)
    },
    backTo(index) {
      sceneRef.current?.setFollow(false)
      sceneRef.current?.flyTo(index)
    },
    focusSurface() { canvasRef.current?.focus({ preventScroll: true }) },
    toggleFollow() {
      const scene = sceneRef.current
      if (!scene) return
      scene.setFollow(!scene.following)
      canvasRef.current?.focus({ preventScroll: true })
    },
  }), [world])

  const nearWords = near
    ? near.kind === 'bot' ? `Talk to ${ISLAND_AGENTS[near.index].name}` : `Open step ${world.sites[near.index]?.n}: ${world.sites[near.index]?.name}`
    : ''
  // Only for what's next to you on the island in view, and not what the card already shows.
  const botIsle = (i: number) => {
    const spot = spots[i]
    return spot && spot.site !== null ? world.sites[spot.site].isle : 0
  }
  const nearHere = !!near && (near.kind === 'bot' ? botIsle(near.index) === focus : world.sites[near.index]?.isle === focus)
  const nearShown = props.featured < 0 && nearHere && !!near && !(card.open && ((card.kind === 'step' && near.kind === 'site' && card.index === near.index) || (card.kind === 'agent' && near.kind === 'bot' && card.index === near.index)))
  useEffect(() => { sceneRef.current?.schedule() }, [nearShown, nearWords])

  return (
    <>
      <div className="island-lens" data-speaker={ready && props.featured >= 0 || undefined}>
        <canvas ref={canvasRef} className="isl-canvas" tabIndex={0} aria-label="Lead Hare and Turtle through the clouds. W A S D to walk, arrow keys to turn, Enter to open what you're next to."
          aria-describedby="isl-keys">Your island in 3D needs WebGL. The map shows the same plan.</canvas>
        <div ref={helloRef} className="island-hello keep-colors" aria-hidden="true" hidden>Hi!</div>
      </div>
      {!ready && <div className="isl-loading" aria-hidden="true"><span>Building your island…</span></div>}
      <div className="isl-pins" hidden={props.featured >= 0}>
        {props.character && <span className="isl-player keep-colors" ref={playerRef} aria-hidden="true" hidden>{props.character}</span>}
        {world.sites.map((s, i) => (
          <button key={s.id} type="button" hidden ref={(el) => { siteRefs.current[i] = el }} className="isl-pin keep-colors"
            data-site-pin={s.id} data-state={states[i]} aria-current={states[i] === 'current' ? 'step' : undefined}
            aria-label={`Step ${s.n}, ${STATE_WORDS[states[i]]}: ${s.name}`} data-label={s.name} onClick={() => onVisitSite(i)}>
            <span style={{ ['--digits' as string]: String(s.n).length }}>{states[i] === 'done' ? <Check size={19} aria-hidden="true" /> : s.n}</span>
          </button>
        ))}
        {ISLAND_AGENTS.map((a, i) => (
          <button key={a.key} type="button" hidden ref={(el) => { botRefs.current[i] = el }} className="isl-bubble keep-colors"
            data-agent={a.key} data-status={notes[i]?.status} aria-label={agentLabel(i, notes[i])} onClick={() => onMeet(i)} style={{ ['--paint' as string]: a.paint }}>
            <b>{a.name}</b><span>{notes[i]?.bubble}</span>
          </button>
        ))}
        {world.isles.map((other, i) => (
          <button key={i} type="button" hidden ref={(el) => { isleRefs.current[i] = el }} className="isl-name keep-colors"
            data-isle={other.kind} aria-current={i === focus ? 'location' : undefined} aria-label={`Go to ${isleName(other)}: ${isleWords(other)}`} onClick={() => onShowIsle(i)}>
            <strong>{isleName(other)}</strong><small>{other.kind === 'steps'
              ? `${other.sites.filter((s) => states[s] === 'done').length} of ${other.sites.length} done`
              : isleWords(other)}</small>
          </button>
        ))}
      </div>
      {nearShown && (
        <button type="button" ref={nearRef} className="isl-near" data-near={near?.kind} onClick={() => onEnter(near)}>
          <kbd aria-hidden="true">Enter</kbd>{nearWords}
        </button>
      )}
      {following && <span className="sr-only">Walking. Escape to see the whole island.</span>}
    </>
  )
}
