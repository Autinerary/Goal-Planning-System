'use client'

/**
 * Races > Island (December 2026): the plan as an archipelago, after the team's Hurtle 3D prototype
 * (public/preview/hurtle-3d.html) and in the spirit of Botpelago's island of robots and Gather's walk-up-to-it rooms.
 *
 * - lib/island/world.ts lays the plan out: home (the six agents), an island per life area with a site per step, the
 *   areas not opened yet under cloud, and the Dream Self.
 * - Two drawings of it, one switch: the Map (IslandMap.tsx, flat, in the brand's Cloud Valley hand, first) and 3D
 *   (Island3D.tsx, three.js, loaded only when chosen). Both put real buttons on every step, island and robot.
 * - The robots go where their agents worked (lib/island/agents.ts, crew.ts). Map, Walk, and the crew bar all
 *   open the same conversation, including the plan step when one was selected.
 * - The card beside the island does everything the island does, so the island is never the only way to anything.
 * - A step done here is saved by the page (onToggle), as in every other view; its building goes up on the island.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { ArrowRight, Box, CalendarPlus, Check, ChevronLeft, ChevronRight, Footprints, HelpCircle, LocateFixed, Map as MapIcon, Minus, Plus, Undo2, X } from 'lucide-react'
import { cloudNineLit, isleName, isleWords, planWorld, type World } from '@/lib/island/world'
import { ISLAND_AGENTS, STATUS_WORDS, agentNotes, type NotesInput } from '@/lib/island/agents'
import type { AgentKey } from '@/lib/agentInsights'
import { agentPower, withEffort, KNOWN_EFFORTS, type Effort, type PowerCatalogue } from '@/lib/island/agentPower'
import { workSpots } from '@/lib/island/crew'
import { BUILT_IN_AGENTS } from '@/lib/builtInAgents'
import { DEFAULT_PREFS, fetchCatalogue, loadModelPrefs, saveModelPrefs, type ModelPrefs } from '@/lib/modelPrefs'
import { loadOwnModel } from '@/lib/localModel'
import type { StonesLayout, StoneState } from '@/lib/steppingStones'
import type { Near } from '@/lib/island3d/scene'
import { useCrew } from '../../crew/Crew'
import Garden from '../../crew/Garden'
import { islandFrame } from '../../crew/islandFrame'
import IslandMap from './IslandMap'
import CrewBar, { PowerPips, StatusBadge } from './CrewBar'
import RobotPortrait from './RobotPortrait'
import type { Island3DHandle } from './Island3D'
import type { StageHandle } from './stage'
import './island.css'

// three.js loads only when 3D is chosen.
const Island3D = dynamic(() => import('./Island3D'), { ssr: false, loading: () => <div className="isl-loading" aria-hidden="true"><span>Building your island…</span></div> })

export interface IslandViewProps {
  layout: StonesLayout
  /** Varies the coasts from one person to the next (their id). */
  seed: string
  /** What the agents did for this plan (lib/island/agents.ts); the island adds where its steps are. */
  notesInput: Omit<NotesInput, 'stepIds' | 'paused'>
  stepNotes?: Record<string, { tone: 'avoid' | 'tip'; items: string[] }>
  dreamText?: string
  /** You, by the step you're on. */
  character?: ReactNode
  /** No-AI mode (lib/noAi.ts): no model for any agent. */
  noAi: boolean
  /** Whether this browser can draw 3D (WebGL 2). */
  can3d: boolean
  onReveal?: () => void
  onOpen: (id: string) => void
  onToggle: (id: string, name: string) => Promise<boolean>
  onCapture?: (id: string, name: string) => void
  onHelp?: (id: string, name: string) => void
}

type Panel = { kind: 'isle' } | { kind: 'step'; site: number } | { kind: 'agent'; agent: number; stepId?: string }
type Mode = 'map' | '3d'

const MODE_KEY = 'autinerary_island_mode'
const CATALOGUE_KEY = 'autinerary.islandModels.v1'
const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000'
const STATE_WORDS: Record<StoneState, string> = { done: 'done', current: 'your step', open: 'open', locked: 'opens later' }
const EFFORTS: Effort[] = ['low', 'medium', 'high']

/** The plan's shape, without what's done: the world is rebuilt only when this changes. */
function shapeOf(layout: StonesLayout) {
  return JSON.stringify([layout.stones.map((s) => [s.id, s.land, s.name]), layout.lands.map((l) => [l.label, l.clouded, l.steps])])
}

const asksLessMotion = () => typeof window !== 'undefined'
  && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.reduceMotion === 'on' || document.documentElement.dataset.viewEnergy === '0')

/** Less motion, asked for in the browser or in Settings. Known from the first render (the island only draws in the browser). */
function useReducedMotion() {
  const [reduced, setReduced] = useState(asksLessMotion)
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const read = () => setReduced(asksLessMotion())
    read()
    media.addEventListener('change', read)
    const observer = new MutationObserver(read)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-reduce-motion', 'data-view-energy'] })
    return () => { media.removeEventListener('change', read); observer.disconnect() }
  }, [])
  return reduced
}

/** Only request the catalogue if someone actually opens the advanced planning controls. */
function useCatalogue(enabled: boolean) {
  const [catalogue, setCatalogue] = useState<PowerCatalogue | null>(null)
  useEffect(() => {
    if (!enabled) return
    let gone = false
    try {
      const kept = JSON.parse(sessionStorage.getItem(CATALOGUE_KEY) || 'null')
      if (kept && Date.now() - kept.at < 10 * 60 * 1000 && kept.data?.models) { setCatalogue(kept.data); return }
    } catch {}
    fetchCatalogue(API_URL).then((data) => {
      if (gone || !data) return
      setCatalogue(data)
      try { sessionStorage.setItem(CATALOGUE_KEY, JSON.stringify({ at: Date.now(), data })) } catch {}
    })
    return () => { gone = true }
  }, [enabled])
  return catalogue
}

export default function IslandView(props: IslandViewProps) {
  const { layout, seed, notesInput, stepNotes, dreamText, character, noAi, can3d, onReveal, onOpen, onToggle, onCapture, onHelp } = props
  const shape = shapeOf(layout)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const world: World = useMemo(() => planWorld(layout, seed), [shape, seed])
  const states: StoneState[] = world.sites.map((s) => layout.stones[s.stone]?.state ?? 'locked')
  const areas = world.isles.map((isle) => (isle.land >= 0 ? layout.lands[isle.land]?.area ?? null : null))
  const reduced = useReducedMotion()

  // ---- The agents: what they did, where they work -------------------------------------------------------------------

  const crew = useCrew()
  const [advanced, setAdvanced] = useState(false)
  const [modelPrefs, setModelPrefs] = useState<ModelPrefs>(DEFAULT_PREFS)
  const [own, setOwn] = useState<{ enabled: boolean; model: string } | null>(null)
  const tuning = advanced && !noAi && !crew?.manual
  const catalogue = useCatalogue(tuning)
  useEffect(() => {
    const read = () => setModelPrefs(loadModelPrefs())
    read()
    setOwn(loadOwnModel())
    window.addEventListener('autinerary:model-prefs', read)
    window.addEventListener('storage', read)
    return () => {
      window.removeEventListener('autinerary:model-prefs', read)
      window.removeEventListener('storage', read)
    }
  }, [])
  // Pattern Recognition sends nothing to a model in No-AI mode, or while your own model is on (it then finds nobody).
  const paused: Partial<Record<AgentKey, string>> = noAi
    ? { pattern_recognition: 'Off in No-AI mode' }
    : own?.enabled ? { pattern_recognition: 'Paused during on-device planning' } : {}
  const notes = agentNotes({ ...notesInput, stepIds: world.sites.map((s) => s.id), paused })
  const workKey = notes.map((n) => n.workAt ?? '').join('|')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const spots = useMemo(() => workSpots(world, notes), [world, workKey])

  // ---- Which drawing -----------------------------------------------------------------------------------------------

  const [mode, setModeState] = useState<Mode>('map')
  // 3D needs WebGL 2 (can3d, from the page), and can still fail on a device that says it has it.
  const [failed3d, setFailed3d] = useState(false)
  const no3d = !can3d || failed3d
  useEffect(() => {
    try { if (can3d && localStorage.getItem(MODE_KEY) === '3d') setModeState('3d') } catch {}
  }, [can3d])
  const stageRef = useRef<HTMLDivElement>(null)
  const setMode = (next: Mode) => {
    setModeState(next)
    setFollowing(false)
    // On a short phone only the switch may be visible. Bring the drawing into view on request, not on load.
    const el = stageRef.current
    if (el && el.getBoundingClientRect().bottom > window.innerHeight) el.scrollIntoView({ block: 'nearest' })
    try { localStorage.setItem(MODE_KEY, next) } catch {}
  }

  const topRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLElement>(null)
  const resultRef = useRef<HTMLDivElement>(null)
  const cameraRef = useRef<HTMLDivElement>(null)
  const objectiveRef = useRef<HTMLButtonElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const helpRef = useRef<HTMLDialogElement>(null)
  const stage = useRef<StageHandle | null>(null)

  // The card opens on the step you're on, with "I did this" on the first screen, as on the stepping stones.
  const [panel, setPanel] = useState<Panel>(() => {
    const here = layout.current >= 0 ? world.sites.findIndex((s) => s.stone === layout.current) : -1
    return here >= 0 ? { kind: 'step', site: here } : { kind: 'isle' }
  })
  const lastWorld = useRef(world)
  const [open, setOpen] = useState(true)
  const [focus, setFocus] = useState(world.focus)
  const [following, setFollowing] = useState(false)
  const [hint, setHint] = useState('')
  const [notice, setNotice] = useState('')
  const [lastDone, setLastDone] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const current = layout.current >= 0 ? world.sites.find((s) => s.stone === layout.current) ?? null : null
  const total = layout.stones.length

  // A new world (more areas shown, or a new plan): the card keeps its step if the step is still there.
  useEffect(() => {
    if (lastWorld.current === world) return
    const before = lastWorld.current
    setPanel((p) => {
      if (p.kind !== 'step') return p
      const i = world.sites.findIndex((s) => s.id === before.sites[p.site]?.id)
      return i >= 0 ? { kind: 'step', site: i } : { kind: 'isle' }
    })
    setFocus(world.focus)
    lastWorld.current = world
  }, [world])

  const say = useCallback((text: string) => {
    setNotice('')
    requestAnimationFrame(() => setNotice(text))
  }, [])
  const focusTitle = () => requestAnimationFrame(() => titleRef.current?.focus({ preventScroll: true }))

  const flashTimer = useRef<number>()
  const flash = useCallback((text: string) => {
    window.clearTimeout(flashTimer.current)
    setHint(text)
    if (text) flashTimer.current = window.setTimeout(() => setHint(''), 4500)
  }, [])

  // ---- The free part of the stage ----------------------------------------------------------------------------------

  // While the island is on screen its own crew bar and the Path link in navigation
  // take the place of the floating shortcuts, which would intercept taps on the map.
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const observer = new IntersectionObserver(([entry]) => el.toggleAttribute('data-in-view', entry.isIntersecting))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const layoutStage = useCallback(() => {
    const el = stageRef.current
    if (!el || !stage.current) return
    const rect = el.getBoundingClientRect()
    const top = topRef.current ? Math.ceil(topRef.current.getBoundingClientRect().bottom - rect.top) + 6 : 8
    let x = 8
    let right = rect.width - 8
    let bottom = rect.height - 8
    // The folded objective always sits at the bottom, even when it doesn't span the screen.
    const side = cardRef.current ?? objectiveRef.current
    if (side) {
      const c = side.getBoundingClientRect()
      if (objectiveRef.current || c.width > rect.width * 0.56) bottom = c.top - rect.top - 8
      else x = c.right - rect.left + 10
    }
    // The camera's buttons, standing at the right edge on a wide screen.
    const camera = cameraRef.current?.getBoundingClientRect()
    if (camera && camera.height > camera.width) right = Math.min(right, camera.left - rect.left - 10)
    const { area, width, height } = islandFrame(el, { x, y: top, w: Math.max(1, right - x), h: Math.max(1, bottom - top) })
    stage.current.setArea(area, width, height)
  }, [])

  useEffect(() => {
    const ro = new ResizeObserver(() => layoutStage())
    for (const el of [stageRef.current, topRef.current, cardRef.current, objectiveRef.current, cameraRef.current]) {
      if (el) ro.observe(el)
    }
    window.addEventListener('hurtle:crew-layout', layoutStage)
    window.addEventListener('resize', layoutStage)
    return () => {
      ro.disconnect()
      window.removeEventListener('hurtle:crew-layout', layoutStage)
      window.removeEventListener('resize', layoutStage)
    }
  }, [layoutStage, open])
  const setStage = useCallback((handle: StageHandle | null) => {
    stage.current = handle
    if (handle) requestAnimationFrame(() => layoutStage())
  }, [layoutStage])
  useLayoutEffect(() => { layoutStage() }, [open, panel, mode, layoutStage])

  // Start a new card at its title. After saving, keep the receipt and next action together even in a short sheet.
  const justDone = panel.kind === 'step' && states[panel.site] === 'done' && lastDone === world.sites[panel.site]?.id
  const shownIsle = panel.kind === 'isle' ? focus : null
  useLayoutEffect(() => {
    const el = cardRef.current
    if (!el) return
    const result = resultRef.current
    el.scrollTop = result && result.offsetTop + result.offsetHeight + 8 > el.clientHeight ? result.offsetTop - 8 : 0
  }, [open, panel, shownIsle, justDone])

  // ---- What you can do ----------------------------------------------------------------------------------------------

  /** Open a step's card; `walk` sends the party there too, in 3D. */
  const visit = (i: number, walk = true) => {
    const s = world.sites[i]
    if (!s) return
    setPanel({ kind: 'step', site: i })
    setOpen(true)
    setLastDone(null)
    setFocus(s.isle)
    stage.current?.showSite(i, walk)
    focusTitle()
  }

  const botIsle = (agent: number) => {
    const spot = spots[agent]
    return spot && spot.site !== null ? world.sites[spot.site].isle : 0
  }

  const meet = (agent: number, walk = true, stepId = notes[agent]?.workAt ?? current?.id) => {
    // The report stays on the island when chat closes. Only the semantic key and
    // saved step ID cross into chat, never private agent notes or mesh indices.
    setAdvanced(false)
    setPanel({ kind: 'agent', agent, stepId })
    setOpen(true)
    setFocus(botIsle(agent))
    stage.current?.showAgent(agent, walk)
    if (crew?.available) crew.open(ISLAND_AGENTS[agent].key, undefined, stepId)
    else focusTitle()
  }

  const showIsle = (index: number) => {
    stage.current?.flyTo(index)
    setFocus(index)
    setPanel({ kind: 'isle' })
    setOpen(true)
    say(`${isleName(world.isles[index])}: ${isleWords(world.isles[index])}`)
  }

  const goToMyStep = () => {
    if (current) visit(current.index)
    else showIsle(world.isles.length - 1)
  }

  const fold = () => {
    setOpen(false)
    stage.current?.focusSurface()
  }

  const onEnter = (near: Near) => {
    const here = near && (near.kind === 'bot' ? botIsle(near.index) === focus : world.sites[near.index]?.isle === focus)
    if (here && near.kind === 'site') visit(near.index, false)
    else if (here && near.kind === 'bot') meet(near.index, false)
    else goToMyStep()
  }
  const onEscape = () => {
    if (!open) return false
    fold()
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
    const handle = stage.current as Island3DHandle | null
    if (!handle?.toggleFollow) return
    if (!following) setOpen(false)
    else flash('')
    handle.toggleFollow()
  }

  const setPower = (agent: number, effort: Effort) => {
    const a = ISLAND_AGENTS[agent]
    saveModelPrefs(withEffort(loadModelPrefs(), a.key, effort))
    setModelPrefs(loadModelPrefs())
    say(`${a.name}’s power level is now ${(catalogue?.efforts.find((e) => e.id === effort)?.label ?? KNOWN_EFFORTS[effort].label)}. It applies the next time ${a.name} runs.`)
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
          <span className="isl-copy"><span data-no-i18n="true">{s.name}</span><span className="isl-hint">Step {s.n} · {STATE_WORDS[state]}</span></span>
          <ArrowRight size={18} aria-hidden="true" />
        </button>
      </li>
    )
  }

  let card: JSX.Element
  if (panel.kind === 'agent') {
    const a = ISLAND_AGENTS[panel.agent]
    const note = notes[panel.agent]
    const power = tuning ? agentPower(a.key, { prefs: modelPrefs, catalogue, own, noAi }) : null
    const does = BUILT_IN_AGENTS.find((b) => b.id === a.key)?.does || a.job
    const at = note?.workAt ? world.sites.find((s) => s.id === note.workAt) : null
    const where = note?.status === 'paused' ? '' : at ? ` · at step ${at.n}` : ' · at home'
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
        {note && <p className="isl-status" data-status={note.status}><StatusBadge status={note.status} />{STATUS_WORDS[note.status]}{where}</p>}
        <div className="isl-said" data-agent-says={note?.says ? 'yes' : 'no'}>
          <p className="isl-said-label">For your plan</p>
          <p>{note?.says || note?.bubble || a.job}</p>
        </div>
        {crew?.available ? (
          <button className="isl-cta" type="button" aria-haspopup="dialog" onClick={() => crew.open(a.key, undefined, panel.stepId)}>
            {crew.manual ? 'Planning actions' : `Chat with ${a.name}`}<ArrowRight size={18} aria-hidden="true" />
          </button>
        ) : note && (note.action.external
          ? <a className="isl-cta" href={note.action.href} target="_blank" rel="noopener noreferrer">{note.action.label}<ArrowRight size={18} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></a>
          : <Link className="isl-cta" href={note.action.href}>{note.action.label}<ArrowRight size={18} aria-hidden="true" /></Link>)}
        <p className="isl-model-about isl-does">{does}</p>
        <div className="isl-roster" role="group" aria-label="Choose an agent">
          {ISLAND_AGENTS.map((other, i) => (
            <button key={other.key} type="button" aria-pressed={panel.agent === i} onClick={() => meet(i)} title={other.name}>
              <RobotPortrait agent={i} size={34} /><span>{other.name}</span>
            </button>
          ))}
        </div>
        <div className="isl-under">
          {current && <button type="button" onClick={goToMyStep}>My step</button>}
          <button type="button" onClick={() => showIsle(0)}>Home island</button>
          {!noAi && !crew?.manual && <button type="button" aria-expanded={tuning} onClick={() => setAdvanced(!advanced)}>Advanced settings</button>}
        </div>
        {power && (
          <section className="isl-brain" aria-label={`${a.name} planning settings`}>
            {power.tunable && <>
              <div className="isl-power-head">
                <p className="isl-said-label">Power level</p>
                <PowerPips power={power} big />
                <strong data-agent-power>{power.powerWord}</strong>
              </div>
              <div className="isl-power-set" role="group" aria-label={`${a.name}’s power level`}>
                {EFFORTS.map((e, n) => (
                  <button key={e} type="button" aria-pressed={power.power === n + 1} onClick={() => setPower(panel.agent, e)} data-effort={e}>
                    {catalogue?.efforts.find((x) => x.id === e)?.label ?? KNOWN_EFFORTS[e].label}
                  </button>
                ))}
              </div>
              <p className="isl-model-about">{power.powerAbout} Higher power uses today’s allowance faster. A change applies the next time {a.name} runs.</p>
            </>}
            <Link className="isl-model-link" href="/settings/models">All planning settings<ArrowRight size={15} aria-hidden="true" /></Link>
          </section>
        )}
      </>
    )
  } else if (panel.kind === 'step' && world.sites[panel.site]) {
    const s = world.sites[panel.site]
    const stone = layout.stones[s.stone]
    const state = states[panel.site]
    const note = stepNotes?.[s.id]
    const where = world.isles[s.isle]
    const agentsHere = notes.map((n, i) => (n.workAt === s.id ? i : -1)).filter((i) => i >= 0)
    card = (
      <>
        <p className="isl-eyebrow">Step {s.n} of {total} <span className="isl-where">{isleName(where)}</span></p>
        <h2 data-no-i18n="true" ref={titleRef} tabIndex={-1} id="isl-title">{s.name}</h2>
        {stone?.goal && <p className="isl-lead">For: {stone.goal}</p>}
        {state === 'locked' && <p className="isl-callout">This step opens when you finish the island before it. You can still look at it.</p>}
        {note && note.items.length > 0 && (
          <p className="isl-callout" data-step-notes={note.tone}><strong>{note.tone === 'avoid' ? 'Avoid' : 'Try'}: </strong>{note.items.join(' · ')}</p>
        )}
        {justDone && (
          <div ref={resultRef}>
            <div className="isl-receipt" data-step-done={s.id}>
              <p><Check size={17} aria-hidden="true" /> Step {s.n} done. You built the {s.build === 'hall' ? 'library' : s.build}.</p>
            </div>
            {current && <button type="button" className="isl-cta" onClick={() => visit(current.index)}>Next: step {current.n}<ArrowRight size={18} aria-hidden="true" /></button>}
          </div>
        )}
        {state !== 'done' && state !== 'locked' && (
          <button type="button" className="isl-cta" data-did-this onClick={() => toggle(panel.site)} disabled={busy === s.id}>
            <Check size={18} aria-hidden="true" />{busy === s.id ? 'Saving…' : 'I did this'}
          </button>
        )}
        {justDone && (onCapture || onHelp) && (
          <div className="isl-under isl-under-left">
            {onCapture && <button type="button" onClick={() => onCapture(s.id, s.name)}>Capture this moment</button>}
            {onHelp && <button type="button" onClick={() => onHelp(s.id, s.name)}>Help someone at this step</button>}
          </div>
        )}
        <div className="isl-actions">
          <button type="button" className="isl-secondary" onClick={() => onOpen(s.id)}>Open step<ArrowRight size={17} aria-hidden="true" /></button>
          {state !== 'done' && (crew?.available ? (
            <button className="isl-secondary" type="button" aria-haspopup="dialog" data-bot="calendar_optimization"
              onClick={() => crew.open('calendar_optimization', 'schedule', s.id)}>
              <CalendarPlus size={17} aria-hidden="true" />Add to my calendar
            </button>
          ) : (
            <Link className="isl-secondary" href={`/calendar?suggestion=${encodeURIComponent(s.name)}&from=${encodeURIComponent('Your path')}`}>
              <CalendarPlus size={17} aria-hidden="true" />Add to my calendar
            </Link>
          ))}
        </div>
        {agentsHere.length > 0 ? (
          <div className="isl-support" aria-label="Agents working on this step" role="group">
            {agentsHere.map((i) => (
              <button key={i} type="button" onClick={() => meet(i, true, s.id)} data-crew-here={ISLAND_AGENTS[i].key}>
                <RobotPortrait agent={i} size={30} />{notes[i]?.bubble || ISLAND_AGENTS[i].name}
              </button>
            ))}
          </div>
        ) : (
          <div className="isl-support">
            <button type="button" onClick={() => meet(3, true, s.id)}><RobotPortrait agent={3} size={30} />{notes[3]?.bubble || 'Timekeeper'}</button>
            <button type="button" onClick={() => meet(2, true, s.id)}><RobotPortrait agent={2} size={30} />{notes[2]?.bubble || 'Scout'}</button>
          </div>
        )}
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
            <p className="isl-lead">Your crew lives here. Choose a robot to talk about your next step or make a change together.</p>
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
            <p className="isl-lead">This island is hidden in violet mist. It opens after your first step, so you can start with one thing.</p>
            {onReveal && <button type="button" className="isl-cta" onClick={onReveal}>Show all areas now<ArrowRight size={18} aria-hidden="true" /></button>}
          </>
        )}
        {isle.kind === 'dream' && (
          <>
            <p className="isl-lead">{dreamText ? <>Where your path leads: <strong>{dreamText}</strong></> : 'Where your path leads. Cloud 9 lights up when every step is done.'}</p>
            <p className="isl-callout">{layout.doneCount} of {total} steps done{cloudNineLit(world, states) ? '. Cloud 9 is lit.' : '.'}</p>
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
          <button type="button" onClick={fold}>Explore the island</button>
        </div>
      </>
    )
  }

  const selected = open && panel.kind === 'agent' ? { kind: 'agent' as const, index: panel.agent }
    : open && panel.kind === 'step' ? { kind: 'site' as const, index: panel.site } : null
  const featured = selected?.kind !== 'agent' ? -1 : crew?.available
    ? ISLAND_AGENTS.findIndex((agent) => agent.key === crew.visit?.agent) : selected.index

  return (
    <section className="isl" data-island data-mode={mode} data-open={open || undefined} data-following={following || undefined} aria-label="Your island">
      <div className="isl-stage" ref={stageRef}>
        {mode === 'map' ? (
          <IslandMap ref={setStage} world={world} states={states} areas={areas} notes={notes} spots={spots}
            focus={focus} selected={selected} featured={featured} character={character} reduced={reduced}
            onVisitSite={(i) => visit(i, false)} onMeet={(i) => meet(i, false)} onShowIsle={showIsle} onFocus={setFocus} />
        ) : (
          <Island3D handle={setStage as (h: Island3DHandle | null) => void} world={world} states={states} notes={notes} spots={spots} focus={focus} character={character}
            featured={featured}
            card={{ open, kind: panel.kind, index: panel.kind === 'step' ? panel.site : panel.kind === 'agent' ? panel.agent : focus }}
            reduced={reduced} onVisitSite={(i) => visit(i, false)} onMeet={(i) => meet(i, false)} onShowIsle={showIsle} onFocus={setFocus}
            onFollow={setFollowing} onHint={flash} onEnter={onEnter} onEscape={onEscape}
            onUnavailable={() => {
              setFailed3d(true)
              setModeState('map')
              flash('3D couldn’t be drawn on this device, so here is the map: the same island.')
            }} />
        )}
        <p id="isl-keys" className="sr-only">Every step and agent on the island is also in the card, and in List View.</p>

        <div className="isl-top" ref={topRef}>
          <CrewBar notes={notes} selected={open && panel.kind === 'agent' ? panel.agent : null}
            onMeet={(i) => meet(i, true, open && panel.kind === 'step' ? world.sites[panel.site]?.id : undefined)} />
          <div className="isl-tools">
            <div className="isl-modes" role="group" aria-label="Draw the island as">
              <button type="button" aria-pressed={mode === 'map'} onClick={() => setMode('map')} data-mode-button="map">
                <MapIcon size={18} aria-hidden="true" /><span>Map</span>
              </button>
              <button type="button" aria-pressed={mode === '3d'} onClick={() => setMode('3d')} disabled={no3d} data-mode-button="3d"
                title={no3d ? '3D can’t be drawn on this device' : 'See the island in 3D'}>
                <Box size={18} aria-hidden="true" /><span>3D</span>
              </button>
            </div>
            {mode === '3d' && (
              <button type="button" aria-pressed={following} onClick={toggleFollow} title={following ? 'Show the whole island' : 'Walk with Hare and Turtle'}>
                <Footprints size={19} aria-hidden="true" /><span>{following ? 'Overview' : 'Walk'}</span>
              </button>
            )}
          </div>
        </div>

        {open ? (
          <section className="isl-card" ref={cardRef} aria-labelledby="isl-title" data-panel={panel.kind}
            onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onEscape() } }}>
            <button type="button" className="isl-fold" onClick={fold} aria-label="Close the card and explore" title="Close (Esc)">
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

        {hint && <p className="isl-hint-chip" role="status">{hint}</p>}

        <div className="isl-camera" ref={cameraRef} role="group" aria-label="Camera">
          <button type="button" onClick={() => stage.current?.zoom(1 / 1.21)} aria-label="Zoom out" title="Zoom out (−)"><Minus size={19} aria-hidden="true" /></button>
          <button type="button" onClick={() => stage.current?.zoom(1.21)} aria-label="Zoom in" title="Zoom in (+)"><Plus size={19} aria-hidden="true" /></button>
          <button type="button" onClick={() => { const to = current ? current.isle : world.isles.length - 1; setFocus(to); stage.current?.backTo(to) }} aria-label="Back to my step" title="Back to my step"><LocateFixed size={19} aria-hidden="true" /></button>
          <span className="isl-rule" aria-hidden="true" />
          <button type="button" onClick={() => helpRef.current?.showModal()} aria-label="How to explore" title="How to explore" aria-haspopup="dialog"><HelpCircle size={19} aria-hidden="true" /></button>
        </div>
      </div>

      <p role="status" className="sr-only">{notice}</p>
      {crew?.garden && <div className="mt-3"><Garden steps={layout.doneCount} garden={crew.garden} plain={crew.plain} /></div>}

      <dialog ref={helpRef} className="isl-dialog" aria-labelledby="isl-help-title">
        <h3 id="isl-help-title">Explore Cloud Valley</h3>
        <ul>
          <li>You lead the way to Cloud 9 in the yellow hood. Hare brings your plan and Turtle brings the compass.</li>
          <li>Each life area in your plan is an island. Each step is a plot; finishing the step builds on it.</li>
          <li>Choose a robot on the island or in the crew bar to talk about your plan. You can review changes before saving, right here.</li>
          <li><strong>Map:</strong> drag or use the arrow keys to look round; scroll, pinch or + and − to zoom.</li>
          <li><strong>3D:</strong> W A S D or tap the ground to walk; drag or the arrow keys to look round; Enter opens what you’re next to.</li>
          <li>Everything on the island is also in the card, and in List View.</li>
        </ul>
        <form method="dialog"><button className="isl-cta" autoFocus>Back to my island</button></form>
      </dialog>
    </section>
  )
}
