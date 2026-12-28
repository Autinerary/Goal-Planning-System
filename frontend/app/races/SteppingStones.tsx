'use client'

import { useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { ArrowRight, CalendarPlus, Check, ChevronRight, Flag, LocateFixed, Plus, Undo2, Wrench, X } from 'lucide-react'
import { percentDone, progressWords, type CloudedArea, type Stone, type StonesLayout } from '@/lib/steppingStones'
import type { RaceLane } from '@/lib/raceRoads'
import { CrewButton, useCrew } from '../crew/Crew'
import MilestoneTrail, { STOPS_PER_PAGE, stopLabels, type RouteKind } from '../components/MilestoneTrail'

interface SteppingStonesProps {
  kind: RouteKind
  layout: StonesLayout
  lanes?: RaceLane<Stone>[]
  children?: ReactNode
  clouded?: CloudedArea[]
  onReveal?: () => void
  day?: boolean
  character?: ReactNode
  dreamSelf?: ReactNode
  dreamText?: string
  notes?: Record<string, { tone: 'avoid' | 'tip'; items: string[] }>
  onOpen: (id: string) => void
  onToggle: (id: string, name: string) => Promise<boolean>
  onAddGoal?: () => void
  onCapture?: (id: string, name: string) => void
  onHelp?: (id: string, name: string) => void
  races?: { name: string; progress: number | null }[]
}

/** A contour map in the margin of the step, not a second set of controls. */
function RouteMark() {
  return (
    <svg className="pref-gamify pointer-events-none absolute right-0 top-0" width="138" height="82" viewBox="0 0 138 82" aria-hidden="true" fill="none">
      <g stroke="currentColor" strokeOpacity=".15">
        {[0, 1, 2, 3, 4, 5, 6].map(i => (
          <path key={i} transform={`translate(${i * 7} ${i * 5})`} d="M0 -14 Q45 -18 51 5 T88 28 Q111 25 111 45 T158 72" />
        ))}
      </g>
      <path d="M140 48 C96 70 125 9 88 22 C63 31 103 55 49 54" stroke="#f9d681" strokeWidth="2" strokeDasharray="3 5" strokeLinecap="round" />
      <circle cx="88" cy="22" r="4.5" fill="#f9d681" />
      <circle cx="88" cy="22" r="9" stroke="#f9d681" />
    </svg>
  )
}

export default function SteppingStones({
  kind, layout, lanes = [], children, clouded = [], onReveal, day = true, character, dreamSelf, dreamText,
  notes, onOpen, onToggle, onAddGoal, onCapture, onHelp, races = [],
}: SteppingStonesProps) {
  const { stones, lands, current, doneCount } = layout
  const crew = useCrew()
  const separate = kind === 'separate'
  const interactive = kind === 'stones'
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [browsing, setBrowsing] = useState<number | null>(null)
  const [lastDone, setLastDone] = useState<string | null>(null)
  const interaction = useRef(0)
  const cardRef = useRef<HTMLElement>(null)
  const selectedRef = useRef<HTMLButtonElement>(null)
  const here = stones[current]
  const selected = stones.find(s => s.id === selectedId && (interactive || s.state !== 'locked')) ?? here
  // A locked step can be previewed, not marked done or put on the calendar.
  const actionable = interactive && selected?.state !== 'locked'
  const note = selected && notes?.[selected.id]
  const justDone = stones.find(s => s.id === lastDone && s.state === 'done')
  const count = stones.length
  const pages = separate ? 1 : Math.ceil(count / STOPS_PER_PAGE)
  const selectedPage = Math.floor(((selected?.n ?? 1) - 1) / STOPS_PER_PAGE)
  const page = browsing !== null && browsing < pages ? browsing : selectedPage
  const start = page * STOPS_PER_PAGE
  const visible = stones.slice(start, start + STOPS_PER_PAGE)

  function choose(step: Stone) {
    interaction.current++
    setSelectedId(step.id)
    setBrowsing(null)
    setLastDone(null)
    // The detail pane comes first on phones. Move keyboard focus with the
    // selection and bring the controls into view only if they are off screen.
    requestAnimationFrame(() => {
      const card = cardRef.current
      if (!card) return
      card.focus({ preventScroll: true })
      const bounds = card.getBoundingClientRect()
      const nav = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nav-h')) || 0
      if (bounds.top < nav || bounds.bottom > window.innerHeight) card.scrollIntoView({ block: 'start' })
    })
  }

  async function toggle(step: Stone) {
    const action = ++interaction.current
    setLastDone(null)
    setSelectedId(null)
    setBrowsing(null)
    const saved = onToggle(step.id, step.name)
    requestAnimationFrame(() => cardRef.current?.focus({ preventScroll: true }))
    // A late response must not put the old step's actions on a new selection.
    if (await saved && action === interaction.current && step.state !== 'done') setLastDone(step.id)
  }

  return (
    <section aria-label="Stepping Stones" className="race-board keep-colors" data-stepping-stones={interactive || undefined} data-kind={kind} data-separate-races={separate || undefined} data-day={day ? 'day' : 'night'}>
      <section id="step-actions" ref={cardRef} tabIndex={-1} aria-labelledby="selected-step" data-step-card={selected?.id || 'none'} className="race-focus">
        {!separate && <RouteMark />}
        {selected ? (
          <div className="step-summary relative">
            <div>
              <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-sm ${separate ? '' : 'pr-16'}`}>
                <strong className="text-[#ffe1a1]">{selected.state === 'locked' ? 'Preview' : stopLabels[selected.state]}</strong>
                <span className="tabular-nums">Step {selected.n} of {count}</span>
              </div>
              <h2 data-no-i18n="true" id="selected-step" className="mt-2 text-2xl font-bold leading-tight sm:text-[1.75rem]">{selected.name}</h2>
              <p className="mt-1 leading-snug text-white/90">{selected.goal || selected.label}</p>
              {note && note.items.length > 0 && <p className="mt-3 rounded-lg bg-[var(--race-paper)] p-2 text-sm" data-step-notes={note.tone}>
                <strong>{note.tone === 'avoid' ? 'Avoid' : 'Try'}: </strong>{note.items.join(' · ')}
              </p>}
            </div>
            <div className="step-actions-row">
              {actionable && selected.state !== 'done' && (
                <button type="button" className="race-action bg-white text-indigo-950 hover:bg-indigo-50" onClick={() => toggle(selected)} data-did-this>
                  <Check size={18} aria-hidden="true" /> I did this
                </button>
              )}
              <button type="button" className={`race-action ${actionable && selected.state !== 'done' ? 'border border-white/60 hover:bg-white/10' : 'bg-white text-indigo-950 hover:bg-indigo-50'}`} onClick={() => onOpen(selected.id)}>
                Open step <ArrowRight size={17} aria-hidden="true" />
              </button>
              {actionable && (selected.state === 'done' ? (
                <button type="button" onClick={() => toggle(selected)} className="race-link"><Undo2 size={16} aria-hidden="true" /> Not done after all</button>
              ) : crew?.available ? (
                <CrewButton id="calendar_optimization" action="schedule" stepId={selected.id}>Add to my calendar</CrewButton>
              ) : (
                <Link className="race-link text-white" href={`/calendar?suggestion=${encodeURIComponent(selected.name)}&from=${encodeURIComponent('Your path')}`}>
                  <CalendarPlus size={17} aria-hidden="true" /> Add to my calendar
                </Link>
              ))}
              <button type="button" className="race-link" onClick={() => {
                setBrowsing(null)
                requestAnimationFrame(() => {
                  selectedRef.current?.focus({ preventScroll: true })
                  selectedRef.current?.scrollIntoView({ block: 'center' })
                })
              }}><LocateFixed size={16} aria-hidden="true" /> See on route</button>
            </div>
          </div>
        ) : (
          <div className="relative">
            <Flag className="mb-3" aria-hidden="true" />
            <h2 id="selected-step" className="text-2xl font-bold">{count ? 'Every step is done.' : 'No steps yet.'}</h2>
            <p className="mt-2">{count ? 'Review a finished step or choose another goal.' : 'Your steps will appear here when your plan is ready.'}</p>
            {onAddGoal && <button type="button" onClick={onAddGoal} className="race-action mt-4 bg-white text-indigo-950"><Plus size={17} aria-hidden="true" /> Add another goal</button>}
          </div>
        )}
        <p role="status" className="sr-only">{justDone && `Step ${justDone.n} done. `}{progressWords(layout)}</p>
        {justDone && (
          <div className="mt-2 border-t border-white/30 pt-2 text-sm" data-step-done={justDone.id}>
            <div className="flex items-center justify-between gap-2">
              <span>Step {justDone.n} done{lands[justDone.land].done === lands[justDone.land].steps ? ` · ${justDone.label} complete` : ''}</span>
              <button type="button" className="grid h-11 w-11 shrink-0 place-items-center" aria-label="Dismiss completion message" onClick={() => setLastDone(null)}><X size={18} aria-hidden="true" /></button>
            </div>
            <div className="flex flex-wrap gap-x-4">
              <CrewButton id="reflection_analysis" action="journal">Private note</CrewButton>
              {onCapture && <button type="button" className="race-link" onClick={() => onCapture(justDone.id, justDone.name)}>Capture this moment</button>}
              {onHelp && <button type="button" className="race-link" onClick={() => onHelp(justDone.id, justDone.name)}>Help someone at this step</button>}
            </div>
          </div>
        )}
      </section>

      <section className="race-sheet race-route" aria-labelledby="route-heading">
        <div className="race-route-head" data-part="top-bar" data-track-progress={!interactive || undefined}>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
            <h2 id="route-heading" className="text-lg font-bold" data-track-shape-caption={separate || undefined}>
              {separate && lanes.length > 1 ? (
                <>{lanes[0].area ? 'Life areas' : 'Goals'}<span className="max-sm:sr-only">, side by side</span></>
              ) : 'Your route'}
            </h2>
            {count > 0 && <span className="race-muted tabular-nums">{doneCount} of {count} {clouded.length ? 'visible ' : ''}steps done</span>}
            {pages > 1 && (
              <select className="race-select" aria-label="Steps to show" value={page} onChange={e => setBrowsing(Number(e.target.value))}>
                {Array.from({ length: pages }, (_, i) => (
                  <option key={i} value={i}>Steps {i * STOPS_PER_PAGE + 1}–{Math.min(count, (i + 1) * STOPS_PER_PAGE)}</option>
                ))}
              </select>
            )}
            {here && (here !== selected || page !== selectedPage) && <button type="button" className="race-link" onClick={() => choose(here)}><LocateFixed size={16} aria-hidden="true" /> My step</button>}
            {separate && clouded.length > 0 && <button type="button" onClick={onReveal} className="race-link">Show all areas now <ArrowRight size={16} aria-hidden="true" /></button>}
          </div>
          {count > 0 && <progress className="race-progress mt-2" value={percentDone(layout)} max={100} aria-label="Steps done on this route" />}
        </div>
        <MilestoneTrail kind={kind} stones={visible} lanes={lanes} selected={selected} selectedRef={selectedRef}
          onChoose={choose} character={character} justDone={justDone} />
        {!separate && clouded.length > 0 && (
          <div className="race-later text-sm">
            <p className="race-muted">More areas open after your first step:</p>
            <ul className="my-2 flex flex-wrap gap-x-5 gap-y-1">
              {clouded.map(area => <li key={area.area} data-land={area.area} data-clouded>{area.label} · {area.count} {area.count === 1 ? 'step' : 'steps'}</li>)}
            </ul>
            {onReveal && <button type="button" onClick={onReveal} className="race-link">Show all areas now <ArrowRight size={16} aria-hidden="true" /></button>}
          </div>
        )}
      </section>

      {interactive ? <aside className="race-sheet race-goals" data-part="races" aria-label="Your goals">
        <div className="flex flex-wrap items-center justify-between gap-x-2">
          <h2 className="text-lg font-bold">Your goals</h2>
          {onAddGoal && <button type="button" className="race-link text-sm" onClick={onAddGoal}><Plus size={16} aria-hidden="true" /> Add another goal</button>}
        </div>
        <ul className="space-y-4">
          {races.map((r, i) => (
            <li key={`${r.name}-${i}`}>
              <div className="flex items-baseline justify-between gap-3">
                <span data-no-i18n="true">{r.name}</span>
                {r.progress !== null && <span className="race-muted text-sm tabular-nums">{r.progress}%</span>}
              </div>
              {r.progress !== null && <progress className="race-progress mt-1.5" max={100} value={r.progress} data-no-i18n="true" aria-label={r.name} />}
            </li>
          ))}
        </ul>
        <Link href="/ideal-self" className="race-dream" data-part="cloud-9">
          {dreamSelf && <span className="pref-gamify shrink-0" aria-hidden="true">{dreamSelf}</span>}
          <span className="min-w-0"><strong className="block">Dream Self</strong><span className="race-muted text-sm">{dreamText || 'Design your character and future self'}</span></span>
          <ChevronRight className="ml-auto shrink-0" size={18} aria-hidden="true" />
        </Link>
        <div className="crew-choices mt-3">
          <CrewButton id="path_planning" stepId={selected?.id} />
          <Link href="/pit-stop" className="race-link text-sm"><Wrench size={16} aria-hidden="true" /> Pit Stop tools</Link>
        </div>
      </aside> : children}
    </section>
  )
}