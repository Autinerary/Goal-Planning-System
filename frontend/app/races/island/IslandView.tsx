'use client'

/**
 * Races > Island (December 2026): the plan as an archipelago you walk about, after the team's Hurtle 3D prototype
 * (public/preview/hurtle-3d.html) and in the spirit of Botpelago's island of robots and Gather's walk-up-to-it rooms.
 *
 * - lib/island/world.ts lays the plan out: home (the six agents), an island per life area with a site per step, the
 *   areas not opened yet under cloud, and the Dream Self.
 * - lib/island3d draws it with three.js, loaded only when this view opens. It says where each step, agent and island
 *   is on screen; this file puts real buttons there, and the card beside it does everything the island does, so the
 *   island is never the only way to anything.
 * - A step done here is saved by the page (onToggle), as in every other view; its building goes up on the island.
 * - No WebGL, or the drawing fails: the page goes back to the stepping stones (onUnavailable).
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, Bot, CalendarPlus, Check, ChevronLeft, ChevronRight, Footprints, HelpCircle, LocateFixed, Minus, Plus, Undo2, X } from 'lucide-react'
import { isleName, isleWords, planWorld, type World } from '@/lib/island/world'
import { ISLAND_AGENTS, agentLabel, type AgentNote } from '@/lib/island/agents'
import { BUILT_IN_AGENTS } from '@/lib/builtInAgents'
import type { StonesLayout, StoneState } from '@/lib/steppingStones'
import type { Area, IslandScene, Near, Pins } from '@/lib/island3d/scene'
import RobotPortrait from './RobotPortrait'
import './island.css'

export interface IslandViewProps {
  layout: StonesLayout
  /** Varies the coasts from one person to the next (their id). */
  seed: string
  notes: AgentNote[]
  stepNotes?: Record<string, { tone: 'avoid' | 'tip'; items: string[] }>
  dreamText?: string
  onReveal?: () => void
  onOpen: (id: string) => void
  onToggle: (id: string, name: string) => Promise<boolean>
  onCapture?: (id: string, name: string) => void
  onHelp?: (id: string, name: string) => void
  /** The island can't be drawn here: show the plan another way. */
  onUnavailable: () => void
}

type Panel = { kind: 'isle' } | { kind: 'step'; site: number } | { kind: 'agent'; agent: number }

const STATE_WORDS: Record<StoneState, string> = { done: 'done', current: 'your step', open: 'open', locked: 'opens later' }

/** The plan's shape, without what's done: the 3D world is rebuilt only when this changes. */
function shapeOf(layout: StonesLayout) {
  return JSON.stringify([layout.stones.map((s) => [s.id, s.land, s.name]), layout.lands.map((l) => [l.label, l.clouded, l.steps])])
}

export default function IslandView(props: IslandViewProps) {
  const { layout, seed, notes, stepNotes, dreamText, onReveal, onOpen, onToggle, onCapture, onHelp, onUnavailable } = props
  const shape = shapeOf(layout)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const world: World = useMemo(() => planWorld(layout, seed), [shape, seed])
  const states: StoneState[] = world.sites.map((s) => layout.stones[s.stone]?.state ?? 'locked')
  const statesKey = states.join(',')

  const stageRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const topRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLElement>(null)
  const cameraRef = useRef<HTMLDivElement>(null)
  const objectiveRef = useRef<HTMLButtonElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const helpRef = useRef<HTMLDialogElement>(null)
  const sceneRef = useRef<IslandScene | null>(null)
  const siteRefs = useRef<(HTMLButtonElement | null)[]>([])
  const botRefs = useRef<(HTMLButtonElement | null)[]>([])
  const isleRefs = useRef<(HTMLButtonElement | null)[]>([])
  const areaRef = useRef<Area>({ x: 0, y: 0, w: 1, h: 1 })

  const [ready, setReady] = useState(false)
  // The card opens on the step you're on, with "I did this" on the first screen, as on the stepping stones.
  const [panel, setPanel] = useState<Panel>(() => {
    const here = layout.current >= 0 ? world.sites.findIndex((s) => s.stone === layout.current) : -1
    return here >= 0 ? { kind: 'step', site: here } : { kind: 'isle' }
  })
  const lastWorld = useRef(world)
  const [open, setOpen] = useState(true)
  const [focus, setFocus] = useState(world.focus)
  const [following, setFollowing] = useState(false)
  const [near, setNear] = useState<Near>(null)
  const [hint, setHint] = useState('')
  const [notice, setNotice] = useState('')
  const [lastDone, setLastDone] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const current = layout.current >= 0 ? world.sites.find((s) => s.stone === layout.current) ?? null : null
  const total = layout.stones.length

  // The latest of everything, for the scene's callbacks (made once per world).
  const live = useRef({ focus, following, open, panel, near, world })
  live.current = { focus, following, open, panel, near, world }

  const say = useCallback((text: string) => {
    setNotice('')
    requestAnimationFrame(() => setNotice(text))
  }, [])

  const focusTitle = () => requestAnimationFrame(() => titleRef.current?.focus({ preventScroll: true }))

  // ---- The scene ----------------------------------------------------------------------------------------------------

  const layoutStage = useCallback(() => {
    const stage = stageRef.current
    const scene = sceneRef.current
    if (!stage || !scene) return
    const rect = stage.getBoundingClientRect()
    const top = topRef.current ? Math.ceil(topRef.current.getBoundingClientRect().bottom - rect.top) + 6 : 8
    let x = 8
    let right = rect.width - 8
    let bottom = rect.height - 8
    // The card (or, folded, your step's bar) takes the left side on a wide screen and the bottom on a phone.
    const panel = live.current.open ? cardRef.current : objectiveRef.current
    if (panel) {
      const c = panel.getBoundingClientRect()
      if (c.width > rect.width * 0.56) bottom = c.top - rect.top - 8
      else if (live.current.open) x = c.right - rect.left + 10
    }
    // The camera's buttons, standing at the right edge on a wide screen.
    const camera = cameraRef.current?.getBoundingClientRect()
    if (camera && camera.height > camera.width) right = Math.min(right, camera.left - rect.left - 10)
    areaRef.current = { x, y: top, w: Math.max(1, right - x), h: Math.max(1, bottom - top) }
    scene.resize(Math.round(rect.width), Math.round(rect.height), areaRef.current)
  }, [])

  /** Put each button where its thing is on screen, never on top of another or under the card. */
  const placePins = useCallback((pins: Pins) => {
    const { focus: f, following: walking, world: w } = live.current
    const a = areaRef.current
    const used: { x: number; y: number; w: number; h: number }[] = []
    const free = (r: { x: number; y: number; w: number; h: number }) =>
      used.every((u) => r.x + r.w <= u.x || u.x + u.w <= r.x || r.y + r.h <= u.y || u.y + u.h <= r.y)
    const inArea = (x: number, y: number) => x > a.x + 16 && x < a.x + a.w - 16 && y > a.y + 30 && y < a.y + a.h - 4
    const show = (el: HTMLElement | null | undefined, x: number | null, y = 0) => {
      if (!el) return
      if (x === null) { el.hidden = true; return }
      el.hidden = false
      el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`
    }
    // Steps: the one you're on first, then the rest of the island in view. Not in Walk, where you go up to them.
    const order = w.sites.map((s) => s.index).sort((i, j) => Number(states[j] === 'current') - Number(states[i] === 'current'))
    for (const i of order) {
      const el = siteRefs.current[i]
      const p = pins.sites[i]
      const s = w.sites[i]
      if (walking || !p.front || (s.isle !== f && states[i] !== 'current') || !inArea(p.x, p.y)) { show(el, null); continue }
      let placed = false
      for (const [dx, dy] of [[0, 0], [0, -46], [46, 0], [-46, 0], [0, 46]]) {
        const r = { x: p.x + dx - 22, y: p.y + dy - 48, w: 44, h: 48 }
        if (inArea(p.x + dx, p.y + dy) && free(r)) { used.push(r); show(el, p.x + dx, p.y + dy); placed = true; break }
      }
      if (!placed) show(el, null)
    }
    // The agents' bubbles, on the home island: over each robot, or beside it when that's taken.
    pins.bots.forEach((p, i) => {
      const el = botRefs.current[i]
      if (!el || f !== 0 || !p.front || !inArea(p.x, p.y)) { show(el, null); return }
      const width = el.offsetWidth || 150
      const height = el.offsetHeight || 40
      let placed = false
      const tries = [[0, 0], [0, -height - 4], [width / 2 + 6, -height / 2], [-width / 2 - 6, -height / 2], [0, height + 4], [width * 0.6, -height - 4], [-width * 0.6, -height - 4]]
      for (const [dx, dy] of tries) {
        const r = { x: p.x - width / 2 + dx, y: p.y - height + dy, w: width, h: height }
        if (r.x > a.x && r.x + r.w < a.x + a.w && r.y > a.y && r.y + r.h < a.y + a.h && free(r)) {
          used.push(r)
          show(el, r.x, r.y)
          el.toggleAttribute('data-moved', dx !== 0 || dy !== 0)
          placed = true
          break
        }
      }
      if (!placed) show(el, null)
    })
    // The islands either side of this one, named, to go there: at the edge, with an arrow, when they're off to a side.
    pins.isles.forEach((p, i) => {
      const el = isleRefs.current[i]
      if (!el || i === f || Math.abs(i - f) > 1 || !p.front) { show(el, null); return }
      const width = el.offsetWidth || 130
      const height = el.offsetHeight || 40
      const left = a.x + 8
      const right = a.x + a.w - width - 8
      const x = Math.min(Math.max(p.x - width / 2, left), right)
      const y = Math.min(Math.max(p.y, a.y + 8), a.y + a.h - height - 8)
      const edge = p.x - width / 2 < left ? 'left' : p.x - width / 2 > right ? 'right' : ''
      if (edge) el.dataset.edge = edge
      else delete el.dataset.edge
      const r = { x, y, w: width, h: height }
      if (free(r)) { used.push(r); show(el, x, y) } else show(el, null)
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statesKey])
  const placeRef = useRef(placePins)
  placeRef.current = placePins

  const statesRef = useRef(states)
  statesRef.current = states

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
      onUnavailable()
    }
    setReady(false)
    setFocus(world.focus)
    // A new world (more areas shown, or a new plan): the card keeps its step if the step is still there.
    if (lastWorld.current !== world) {
      const before = lastWorld.current
      setPanel((p) => {
        if (p.kind !== 'step') return p
        const i = world.sites.findIndex((s) => s.id === before.sites[p.site]?.id)
        return i >= 0 ? { kind: 'step', site: i } : { kind: 'isle' }
      })
      lastWorld.current = world
    }
    ;(async () => {
      try {
        const [{ IslandScene }, { controls }] = await Promise.all([import('@/lib/island3d/scene'), import('@/lib/island3d/controls')])
        if (gone) return
        const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'default' })
        if (!gl) return fail()
        const scene = new IslandScene(canvas, gl, world, statesRef.current, {
          onPins: (pins) => placeRef.current(pins),
          onVisitSite: (i) => visitRef.current(i, false),
          onMeet: (i) => meetRef.current(i, false),
          onNear: (n) => setNear(n),
          onFocus: (i) => setFocus(i),
          onFollow: (on) => setFollowing(on),
          onHelp: (text) => flashRef.current(text),
          onError: () => fail(),
        })
        if (document.documentElement.dataset.reduceMotion === 'on') scene.reduced = { matches: true } as MediaQueryList
        sceneRef.current = scene
        controls(scene, {
          onEnter: () => enterRef.current(),
          onEscape: () => escapeRef.current(),
          onTouch: () => setHint(''),
        }, listeners.signal)
        canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); fail() }, { signal: listeners.signal })
        const observer = new ResizeObserver(() => layoutStage())
        for (const el of [stageRef.current, cardRef.current, topRef.current]) if (el) observer.observe(el)
        listeners.signal.addEventListener('abort', () => observer.disconnect())
        layoutStage()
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
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [world])

  // A step done or undone: the right building on its site.
  useEffect(() => {
    sceneRef.current?.setStates(states, true)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statesKey])

  // The card opening, closing or changing size leaves a different part of the island free.
  useLayoutEffect(() => { layoutStage() }, [open, panel, layoutStage])

  // ---- What you can do ----------------------------------------------------------------------------------------------

  const flashTimer = useRef<number>()
  const flash = (text: string) => {
    window.clearTimeout(flashTimer.current)
    setHint(text)
    if (text) flashTimer.current = window.setTimeout(() => setHint(''), 4500)
  }
  const flashRef = useRef(flash)
  flashRef.current = flash

  /** Open a step's card; `walk` sends the hare there too. */
  const visit = (i: number, walk = true) => {
    const s = world.sites[i]
    if (!s) return
    setPanel({ kind: 'step', site: i })
    setOpen(true)
    setLastDone(null)
    setFocus(s.isle)
    const scene = sceneRef.current
    if (scene) {
      if (walk) scene.walkToSite(i)
      scene.flyTo(s.isle)
    }
    focusTitle()
  }
  const visitRef = useRef(visit)
  visitRef.current = visit

  const meet = (agent: number, walk = true) => {
    setPanel({ kind: 'agent', agent })
    setOpen(true)
    setFocus(0)
    const scene = sceneRef.current
    if (scene) {
      if (walk) scene.walkToBot(agent)
      scene.flyTo(0)
    }
    focusTitle()
  }
  const meetRef = useRef(meet)
  meetRef.current = meet

  const showIsle = (index: number) => {
    sceneRef.current?.flyTo(index)
    setFocus(index)
    setPanel({ kind: 'isle' })
    setOpen(true)
    say(`${isleName(world.isles[index])}: ${isleWords(world.isles[index])}`)
  }

  const goToMyStep = () => {
    if (current) visit(current.index)
    else showIsle(world.isles.length - 1)
  }

  const enterRef = useRef(() => {})
  enterRef.current = () => {
    const { near: n, focus: f, world: w } = live.current
    const here = n && (n.kind === 'bot' ? f === 0 : w.sites[n.index]?.isle === f)
    if (here && n.kind === 'site') visit(n.index, false)
    else if (here && n.kind === 'bot') meet(n.index, false)
    else goToMyStep()
  }
  const escapeRef = useRef<() => boolean>(() => false)
  escapeRef.current = () => {
    if (!live.current.open) return false
    setOpen(false)
    canvasRef.current?.focus({ preventScroll: true })
    return true
  }

  async function toggle(i: number) {
    const s = world.sites[i]
    const stone = layout.stones[s.stone]
    if (!stone || busy) return
    const wasDone = stone.state === 'done'
    setBusy(stone.id)
    setLastDone(null)
    const saved = await onToggle(stone.id, stone.name)
    setBusy(null)
    if (!saved) return
    if (wasDone) {
      say(`Step ${stone.n} is not done. Its building is taken down.`)
    } else {
      setLastDone(stone.id)
      say(`Step ${stone.n} done. Its ${s.build === 'hall' ? 'library' : s.build} is built.`)
    }
  }

  /** The card again: your step's, or the island's when every step is done. */
  const reopen = () => {
    if (current) return visit(current.index, false)
    setPanel({ kind: 'isle' })
    setOpen(true)
    focusTitle()
  }

  const toggleFollow = () => {
    const scene = sceneRef.current
    if (!scene) return
    if (!scene.following) setOpen(false)
    scene.setFollow(!scene.following)
    canvasRef.current?.focus({ preventScroll: true })
    if (!scene.following) flash('')
  }

  // ---- The card -----------------------------------------------------------------------------------------------------

  const isle = world.isles[focus] ?? world.isles[0]
  const isleDone = isle.sites.filter((i) => states[i] === 'done').length
  const isleLocked = isle.sites.length > 0 && isle.sites.every((i) => states[i] === 'locked')
  const isleIndexWords = `Island ${focus + 1} of ${world.isles.length}`

  const stepRow = (i: number) => {
    const s = world.sites[i]
    const state = states[i]
    return (
      <li key={s.id}>
        <button type="button" className="isl-entry" data-state={state} aria-current={state === 'current' ? 'step' : undefined}
          onClick={() => visit(i)}>
          <span className="isl-stamp" aria-hidden="true">{state === 'done' ? <Check size={18} /> : s.n}</span>
          <span className="isl-copy">{s.name}<span className="isl-hint">Step {s.n} · {STATE_WORDS[state]}</span></span>
          <ArrowRight size={18} aria-hidden="true" />
        </button>
      </li>
    )
  }

  let card: JSX.Element
  if (panel.kind === 'agent') {
    const a = ISLAND_AGENTS[panel.agent]
    const note = notes[panel.agent]
    const does = BUILT_IN_AGENTS.find((b) => b.id === a.key)?.does || a.job
    card = (
      <>
        <p className="isl-eyebrow">Agent · {panel.agent + 1} of 6</p>
        <div className="isl-agent-head">
          <RobotPortrait agent={panel.agent} size={56} />
          <div>
            <h2 ref={titleRef} tabIndex={-1} id="isl-title">{a.name}</h2>
            <p className="isl-role">Your {a.plain} agent</p>
          </div>
        </div>
        <p className="isl-lead">{does}</p>
        <div className="isl-said" data-agent-says={note?.says ? 'yes' : 'no'}>
          <p className="isl-said-label">For your plan</p>
          <p>{note?.says || note?.bubble || a.job}</p>
        </div>
        {note && (note.action.external
          ? <a className="isl-cta" href={note.action.href} target="_blank" rel="noopener noreferrer">{note.action.label}<ArrowRight size={18} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></a>
          : <Link className="isl-cta" href={note.action.href}>{note.action.label}<ArrowRight size={18} aria-hidden="true" /></Link>)}
        <div className="isl-roster" role="group" aria-label="Choose an agent">
          {ISLAND_AGENTS.map((other, i) => (
            <button key={other.key} type="button" aria-pressed={panel.agent === i} onClick={() => meet(i)} title={other.name}>
              <RobotPortrait agent={i} size={34} /><span>{other.name}</span>
            </button>
          ))}
        </div>
        <div className="isl-under">
          <button type="button" onClick={() => showIsle(0)}>Home island</button>
          <Link href="/agents">About my agents</Link>
        </div>
      </>
    )
  } else if (panel.kind === 'step' && world.sites[panel.site]) {
    const s = world.sites[panel.site]
    const stone = layout.stones[s.stone]
    const state = states[panel.site]
    const note = stepNotes?.[s.id]
    const justDone = lastDone === s.id && state === 'done'
    const where = world.isles[s.isle]
    card = (
      <>
        <p className="isl-eyebrow">Step {s.n} of {total} · {isleName(where)}</p>
        <h2 ref={titleRef} tabIndex={-1} id="isl-title">{s.name}</h2>
        {stone?.goal && <p className="isl-lead">For: {stone.goal}</p>}
        {state === 'locked' && <p className="isl-callout">This step opens when you finish the island before it. You can still look at it.</p>}
        {note && note.items.length > 0 && (
          <p className="isl-callout" data-step-notes={note.tone}><strong>{note.tone === 'avoid' ? 'Avoid' : 'Try'}: </strong>{note.items.join(' · ')}</p>
        )}
        {justDone ? (
          <div className="isl-receipt" data-step-done={s.id}>
            <p><Check size={17} aria-hidden="true" /> Step {s.n} done. You built the {s.build === 'hall' ? 'library' : s.build}.</p>
            <div className="isl-under isl-under-left">
              {onCapture && <button type="button" onClick={() => onCapture(s.id, s.name)}>Capture this moment</button>}
              {onHelp && <button type="button" onClick={() => onHelp(s.id, s.name)}>Help someone at this step</button>}
            </div>
          </div>
        ) : null}
        {state !== 'done' && state !== 'locked' && (
          <button type="button" className="isl-cta" data-did-this onClick={() => toggle(panel.site)} disabled={busy === s.id}>
            <Check size={18} aria-hidden="true" />{busy === s.id ? 'Saving…' : 'I did this'}
          </button>
        )}
        {justDone && current && (
          <button type="button" className="isl-cta" onClick={() => visit(current.index)}>Next: step {current.n}<ArrowRight size={18} aria-hidden="true" /></button>
        )}
        <div className="isl-actions">
          <button type="button" className="isl-secondary" onClick={() => onOpen(s.id)}>Open step<ArrowRight size={17} aria-hidden="true" /></button>
          {state !== 'done' && (
            <Link className="isl-secondary" href={`/calendar?suggestion=${encodeURIComponent(s.name)}&from=${encodeURIComponent('Your path')}`}>
              <CalendarPlus size={17} aria-hidden="true" />Add to my calendar
            </Link>
          )}
        </div>
        <div className="isl-support">
          <button type="button" onClick={() => meet(3)}><RobotPortrait agent={3} size={30} />{notes[3]?.bubble || 'Timekeeper'}</button>
          <button type="button" onClick={() => meet(2)}><RobotPortrait agent={2} size={30} />{notes[2]?.bubble || 'Scout'}</button>
        </div>
        <div className="isl-under">
          {state === 'done' && <button type="button" onClick={() => toggle(panel.site)} disabled={busy === s.id}><Undo2 size={15} aria-hidden="true" /> Not done after all</button>}
          <button type="button" onClick={() => showIsle(s.isle)}>Back to {isleName(where)}</button>
        </div>
      </>
    )
  } else {
    const prev = focus > 0 ? world.isles[focus - 1] : null
    const next = focus < world.isles.length - 1 ? world.isles[focus + 1] : null
    card = (
      <>
        <div className="isl-isle-nav">
          <button type="button" className="isl-round" disabled={!prev} onClick={() => prev && showIsle(prev.index)} aria-label={prev ? `Previous island: ${isleName(prev)}` : 'No island before this one'}><ChevronLeft size={20} aria-hidden="true" /></button>
          <p className="isl-eyebrow">{isleIndexWords}{isle.kind === 'steps' ? ` · ${isleDone} of ${isle.sites.length} done` : ''}</p>
          <button type="button" className="isl-round" disabled={!next} onClick={() => next && showIsle(next.index)} aria-label={next ? `Next island: ${isleName(next)}` : 'No island after this one'}><ChevronRight size={20} aria-hidden="true" /></button>
        </div>
        <h2 ref={titleRef} tabIndex={-1} id="isl-title">{isleName(isle)}</h2>
        {isle.kind === 'home' && (
          <>
            <p className="isl-lead">Your six agents live here. Walk up to one, or choose one, to see what it did for your plan.</p>
            <ul className="isl-list isl-agents">
              {ISLAND_AGENTS.map((a, i) => (
                <li key={a.key}>
                  <button type="button" className="isl-entry" onClick={() => meet(i)}>
                    <RobotPortrait agent={i} size={38} />
                    <span className="isl-copy">{a.name}<span className="isl-hint">{notes[i]?.bubble}</span></span>
                    <ArrowRight size={18} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {isle.kind === 'steps' && (
          <>
            {isleLocked && <p className="isl-callout">These steps open when you finish the island before this one.</p>}
            <progress className="isl-progress" value={isleDone} max={isle.sites.length} aria-label={`${isleName(isle)}: ${isleDone} of ${isle.sites.length} steps done`} />
            <ol className="isl-list">{isle.sites.map(stepRow)}</ol>
          </>
        )}
        {isle.kind === 'clouded' && (
          <>
            <p className="isl-lead">This island is still under the clouds. It opens after your first step, so you can start with one thing.</p>
            {onReveal && <button type="button" className="isl-cta" onClick={onReveal}>Show all areas now<ArrowRight size={18} aria-hidden="true" /></button>}
          </>
        )}
        {isle.kind === 'dream' && (
          <>
            <p className="isl-lead">{dreamText ? <>Where your path leads: <strong>{dreamText}</strong></> : 'Where your path leads. Its light comes on when every step is done.'}</p>
            <p className="isl-callout">{layout.doneCount} of {total} steps done{layout.current < 0 && total ? '. The light is on.' : '.'}</p>
            <Link className="isl-secondary" href="/ideal-self">Dream Self<ArrowRight size={17} aria-hidden="true" /></Link>
          </>
        )}
        {current && (
          <button type="button" className="isl-cta" onClick={goToMyStep}>
            <LocateFixed size={18} aria-hidden="true" />{current.isle === focus ? `Open step ${current.n}` : `Go to my step (${current.n})`}
          </button>
        )}
        <div className="isl-under">
          {focus !== 0 && <button type="button" onClick={() => showIsle(0)}>Meet my agents</button>}
          <button type="button" onClick={() => { setOpen(false); canvasRef.current?.focus({ preventScroll: true }) }}>Explore the island</button>
        </div>
      </>
    )
  }

  const nearWords = near
    ? near.kind === 'bot' ? `Talk to ${ISLAND_AGENTS[near.index].name}` : `Open step ${world.sites[near.index]?.n}: ${world.sites[near.index]?.name}`
    : ''
  // Only for what's next to the hare on the island in view, and not what the card already shows.
  const nearHere = !!near && (near.kind === 'bot' ? focus === 0 : world.sites[near.index]?.isle === focus)
  const nearShown = nearHere && !!near && !(open && ((panel.kind === 'step' && near.kind === 'site' && panel.site === near.index) || (panel.kind === 'agent' && near.kind === 'bot' && panel.agent === near.index)))

  return (
    <section className="isl" data-island data-open={open || undefined} data-following={following || undefined} aria-label="Your island">
      <div className="isl-stage" ref={stageRef}>
        <canvas ref={canvasRef} className="isl-canvas" tabIndex={0} aria-label="Your island in 3D. W A S D to walk, arrow keys to turn, Enter to open what you're next to."
          aria-describedby="isl-keys">Your island needs WebGL. Stepping Stones show the same plan.</canvas>
        <p id="isl-keys" className="sr-only">Every step and agent on the island is also in the card, and in List View.</p>

        {!ready && <div className="isl-loading" aria-hidden="true"><span>Building your island…</span></div>}

        <div className="isl-top" ref={topRef}>
          <div className="isl-chip">
            <strong>{isleName(isle)}</strong>
            <small>{isle.kind === 'steps' ? `${isleDone} of ${isle.sites.length} done` : isleWords(isle)}{total ? ` · ${layout.doneCount}/${total} in all` : ''}</small>
          </div>
          <div className="isl-tools">
            <button type="button" aria-pressed={following} onClick={toggleFollow} title={following ? 'Show the whole island' : 'Follow the hare up close'}>
              <Footprints size={19} aria-hidden="true" /><span>{following ? 'Overview' : 'Walk'}</span>
            </button>
            <button type="button" aria-pressed={panel.kind === 'agent' && open} onClick={() => (panel.kind === 'agent' && open ? showIsle(focus) : meet(1, false))}>
              <Bot size={19} aria-hidden="true" /><span>Agents</span>
            </button>
          </div>
        </div>

        <div className="isl-pins">
          {world.sites.map((s, i) => (
            <button key={s.id} type="button" hidden ref={(el) => { siteRefs.current[i] = el }} className="isl-pin keep-colors"
              data-site-pin={s.id} data-state={states[i]} aria-current={states[i] === 'current' ? 'step' : undefined}
              aria-label={`Step ${s.n}, ${STATE_WORDS[states[i]]}: ${s.name}`} data-label={s.name} onClick={() => visit(i)}>
              <span>{states[i] === 'done' ? <Check size={19} aria-hidden="true" /> : s.n}</span>
            </button>
          ))}
          {ISLAND_AGENTS.map((a, i) => (
            <button key={a.key} type="button" hidden ref={(el) => { botRefs.current[i] = el }} className="isl-bubble keep-colors"
              data-agent={a.key} aria-label={agentLabel(i, notes[i])} onClick={() => meet(i)} style={{ ['--paint' as string]: a.paint }}>
              <b>{a.name}</b><span>{notes[i]?.bubble}</span>
            </button>
          ))}
          {world.isles.map((other, i) => (
            <button key={i} type="button" hidden ref={(el) => { isleRefs.current[i] = el }} className="isl-name keep-colors"
              data-isle={other.kind} aria-label={`Go to ${isleName(other)}: ${isleWords(other)}`} onClick={() => showIsle(i)}>
              <strong>{isleName(other)}</strong><small>{other.kind === 'steps'
                ? `${other.sites.filter((s) => states[s] === 'done').length} of ${other.sites.length} done`
                : isleWords(other)}</small>
            </button>
          ))}
        </div>

        {open ? (
          <section className="isl-card" ref={cardRef} aria-labelledby="isl-title" data-panel={panel.kind}
            onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); escapeRef.current() } }}>
            <button type="button" className="isl-fold" onClick={() => { setOpen(false); canvasRef.current?.focus({ preventScroll: true }) }} aria-label="Close the card and explore" title="Close (Esc)">
              <X size={18} aria-hidden="true" />
            </button>
            {card}
          </section>
        ) : (
          <button type="button" className="isl-objective" ref={objectiveRef} onClick={reopen}>
            <span className="isl-task">
              <span className="isl-kicker">{current ? `Step ${current.n} of ${total}` : total ? 'Every step is done' : 'Your plan'}</span>
              <span className="isl-next">{current ? current.name : isleName(world.isles[world.isles.length - 1])}</span>
            </span>
            <span className="isl-go" aria-hidden="true"><ArrowRight size={22} /></span>
          </button>
        )}

        {nearShown && (
          <button type="button" className="isl-near" data-near={near?.kind} onClick={() => enterRef.current()}>
            <kbd aria-hidden="true">Enter</kbd>{nearWords}
          </button>
        )}
        {hint && <p className="isl-hint-chip" role="status">{hint}</p>}

        <div className="isl-camera" ref={cameraRef} role="group" aria-label="Camera">
          <button type="button" onClick={() => sceneRef.current?.zoom(1 / 1.21)} aria-label="Zoom out" title="Zoom out (−)"><Minus size={19} aria-hidden="true" /></button>
          <button type="button" onClick={() => sceneRef.current?.zoom(1.21)} aria-label="Zoom in" title="Zoom in (+)"><Plus size={19} aria-hidden="true" /></button>
          <button type="button" onClick={() => { sceneRef.current?.setFollow(false); if (current) sceneRef.current?.flyTo(current.isle) }} aria-label="Back to my step" title="Back to my step (Home)"><LocateFixed size={19} aria-hidden="true" /></button>
          <span className="isl-rule" aria-hidden="true" />
          <button type="button" onClick={() => helpRef.current?.showModal()} aria-label="How to explore" title="How to explore" aria-haspopup="dialog"><HelpCircle size={19} aria-hidden="true" /></button>
        </div>
      </div>

      <p role="status" className="sr-only">{notice}</p>

      <dialog ref={helpRef} className="isl-dialog" aria-labelledby="isl-help-title">
        <h3 id="isl-help-title">Explore your island</h3>
        <ul>
          <li>Each life area in your plan is an island. Each step is a building site; finishing the step builds it.</li>
          <li>Your agents live on the home island. Walk up to one, or tap it, to see what it did for your plan.</li>
          <li><strong>Walk:</strong> W A S D, or tap the ground. <strong>Look around:</strong> drag, or the arrow keys. <strong>Zoom:</strong> pinch, scroll, or + and −.</li>
          <li><strong>Enter</strong> opens whatever you're standing next to.</li>
          <li>Everything on the island is also in the card, and in List View.</li>
        </ul>
        <form method="dialog"><button className="isl-cta" autoFocus>Back to my island</button></form>
      </dialog>
    </section>
  )
}
