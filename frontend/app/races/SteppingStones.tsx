'use client'

import { useMemo, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { ArrowRight, CalendarPlus, Check, ChevronRight, Flag, LocateFixed, Lock, Plus, Undo2, Wrench, X } from 'lucide-react'
import { areaOf } from '@/lib/lifeAreas'
import { layoutStones, percentDone, progressWords, type CloudedArea, type Stone } from '@/lib/steppingStones'

export interface SteppingStep {
  id: string
  name: string
  dimension?: string
  category?: string
  dimensionLabel?: string
  goal?: string
}

interface SteppingStonesProps {
  steps: SteppingStep[]
  completedIds: Set<string>
  clouded?: CloudedArea[]
  onReveal?: () => void
  day?: boolean
  character?: ReactNode
  dreamSelf?: ReactNode
  dreamText?: string
  notes?: Record<string, { tone: 'avoid' | 'tip'; items: string[] }>
  onOpen: (id: string) => void
  onToggle: (id: string, name: string) => void
  onAddGoal?: () => void
  onCapture?: (id: string, name: string) => void
  onHelp?: (id: string, name: string) => void
  races?: { name: string; progress: number | null }[]
}

// Keep a long plan navigable without a second scrollbar. Step numbers, locks
// and completion are always derived from the whole plan, never from a page.
const PAGE_SIZE = 6
const labels = { current: 'Next step', done: 'Done', open: 'Available', locked: 'Locked' }
const areaLabel = (label: string) => label === 'other' ? 'Your plan' : label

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
  steps, completedIds, clouded = [], onReveal, day = true, character, dreamSelf, dreamText,
  notes, onOpen, onToggle, onAddGoal, onCapture, onHelp, races = [],
}: SteppingStonesProps) {
  const layout = useMemo(() => layoutStones(steps.map(m => ({
    id: m.id, name: m.name, area: areaOf(m) || 'other', label: m.dimensionLabel, goal: m.goal,
  })), completedIds, clouded), [steps, completedIds, clouded])
  const { stones, lands, current, doneCount } = layout
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [browsing, setBrowsing] = useState<number | null>(null)
  const [lastDone, setLastDone] = useState<string | null>(null)
  const cardRef = useRef<HTMLElement>(null)
  const selectedRef = useRef<HTMLButtonElement>(null)
  const here = stones[current]
  const selected = stones.find(s => s.id === selectedId && s.state !== 'locked') ?? here
  const justDone = stones.find(s => s.id === lastDone && s.state === 'done')
  const count = stones.length
  const pages = Math.ceil(count / PAGE_SIZE)
  const selectedPage = Math.floor(((selected?.n ?? 1) - 1) / PAGE_SIZE)
  const page = browsing !== null && browsing < pages ? browsing : selectedPage
  const start = page * PAGE_SIZE
  const visible = stones.slice(start, start + PAGE_SIZE)

  function choose(step: Stone) {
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

  function toggle(step: Stone) {
    setLastDone(step.state === 'done' ? null : step.id)
    setSelectedId(null)
    setBrowsing(null)
    onToggle(step.id, step.name)
    requestAnimationFrame(() => cardRef.current?.focus({ preventScroll: true }))
  }

  return (
    <section aria-label="Stepping Stones" className="race-board keep-colors" data-stepping-stones data-day={day ? 'day' : 'night'}>
      <section id="step-actions" ref={cardRef} tabIndex={-1} aria-labelledby="selected-step" data-step-card={selected?.id || 'none'} className="race-focus">
        <RouteMark />
        {selected ? (
          <div className="relative">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pr-16 text-sm">
              <strong className="text-[#ffe1a1]">{labels[selected.state]}</strong>
              <span className="tabular-nums">Step {selected.n} of {count}</span>
            </div>
            <h2 id="selected-step" className="mt-4 text-2xl font-bold leading-tight sm:text-[1.75rem]">{selected.name}</h2>
            <p className="mt-2 leading-snug text-white/90">{selected.goal || areaLabel(selected.label)}</p>
            <div className="mt-5 flex flex-wrap gap-2">
              {selected.state !== 'done' && (
                <button type="button" className="race-action bg-white text-indigo-950 hover:bg-indigo-50" onClick={() => toggle(selected)} data-did-this>
                  <Check size={18} aria-hidden="true" /> I did this
                </button>
              )}
              <button type="button" className="race-action border border-white/60 hover:bg-white/10" onClick={() => onOpen(selected.id)}>
                Open step <ArrowRight size={17} aria-hidden="true" />
              </button>
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 text-sm">
              {selected.state === 'done' ? (
                <button type="button" onClick={() => toggle(selected)} className="race-link"><Undo2 size={16} aria-hidden="true" /> Not done after all</button>
              ) : (
                <Link className="race-link text-white" href={`/calendar?suggestion=${encodeURIComponent(selected.name)}&from=${encodeURIComponent('Your path')}`}>
                  <CalendarPlus size={17} aria-hidden="true" /> Add to my calendar
                </Link>
              )}
              <button type="button" className="race-link" onClick={() => {
                setBrowsing(null)
                requestAnimationFrame(() => selectedRef.current?.focus())
              }}>See on route</button>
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
              <span>Step {justDone.n} done{lands[justDone.land].done === lands[justDone.land].steps ? ` · ${areaLabel(justDone.label)} complete` : ''}</span>
              <button type="button" className="grid h-11 w-11 shrink-0 place-items-center" aria-label="Dismiss completion message" onClick={() => setLastDone(null)}><X size={18} aria-hidden="true" /></button>
            </div>
            <div className="flex flex-wrap gap-x-4">
              {onCapture && <button type="button" className="race-link" onClick={() => onCapture(justDone.id, justDone.name)}>Capture this moment</button>}
              {onHelp && <button type="button" className="race-link" onClick={() => onHelp(justDone.id, justDone.name)}>Help someone at this step</button>}
            </div>
          </div>
        )}
      </section>

      <section className="race-sheet race-route" aria-labelledby="route-heading">
        <div className="race-route-head" data-part="top-bar">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <h2 id="route-heading" className="text-xl font-bold">Your route</h2>
            {count > 0 && <span className="race-muted text-sm tabular-nums">{doneCount} of {count} {clouded.length ? 'visible ' : ''}steps done</span>}
          </div>
          {count > 0 && <progress className="race-progress mt-3" value={percentDone(layout)} max={100} aria-label="Steps done on this route" />}
          {(pages > 1 || (here && here !== selected)) && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 text-sm">
              {pages > 1 && (
                <select className="race-select" aria-label="Steps to show" value={page} onChange={e => setBrowsing(Number(e.target.value))}>
                  {Array.from({ length: pages }, (_, i) => (
                    <option key={i} value={i}>Steps {i * PAGE_SIZE + 1}–{Math.min(count, (i + 1) * PAGE_SIZE)}</option>
                  ))}
                </select>
              )}
              {here && <button type="button" className="race-link" onClick={() => choose(here)}><LocateFixed size={16} aria-hidden="true" /> My step</button>}
            </div>
          )}
        </div>
        <ol className="race-stops" start={start + 1} data-part="path">
          {visible.map((s, i) => {
            const note = notes?.[s.id]
            const land = lands[s.land]
            const active = s === selected
            return (
              <li key={s.id}>
                {visible[i - 1]?.land !== s.land && (
                  <div className="race-area" data-land={s.area}>
                    <h3 className="font-bold first-letter:uppercase">{areaLabel(land.label)}</h3>
                    {land.locked && <span className="race-muted">Finish the previous area to unlock</span>}
                  </div>
                )}
                <button
                  type="button" className="race-stop" data-stone-id={s.id} data-state={s.state} data-step={s.n}
                  ref={active ? selectedRef : undefined} aria-current={s === here ? 'step' : undefined}
                  aria-pressed={active} aria-controls="step-actions" disabled={s.state === 'locked'} onClick={() => choose(s)}
                >
                  <span className="race-marker" aria-hidden="true">
                    {s.state === 'done' ? <Check size={17} strokeWidth={3} /> : s.state === 'locked' ? <Lock size={15} /> :
                      <>{s.n}{s === here && character && <span className="pref-gamify" data-you>{character}</span>}</>}
                  </span>
                  <span className="min-w-0">
                    <span className="sr-only">Step {s.n}: </span>
                    <span className="block font-bold leading-snug">{s.name}</span>
                    <span className="race-muted mt-0.5 block text-sm">{labels[s.state]}{s.goal && land.goals.length > 1 ? ` · ${s.goal}` : ''}</span>
                    {note && note.items.length > 0 && (
                      <span className="mt-1 block text-sm" data-step-notes={note.tone}>
                        <strong>{note.tone === 'avoid' ? 'Avoid' : 'Try'}: </strong>{note.items.join(' · ')}
                      </span>
                    )}
                  </span>
                  {s.state !== 'locked' && <ChevronRight className="race-muted" size={18} aria-hidden="true" />}
                </button>
              </li>
            )
          })}
        </ol>
        {clouded.length > 0 && (
          <div className="race-later text-sm">
            <p className="race-muted">More areas open after your first step:</p>
            <ul className="my-2 flex flex-wrap gap-x-5 gap-y-1">
              {clouded.map(area => <li key={area.area} data-land={area.area} data-clouded>{area.label} · {area.count} {area.count === 1 ? 'step' : 'steps'}</li>)}
            </ul>
            {onReveal && <button type="button" onClick={onReveal} className="race-link">Show all areas now <ArrowRight size={16} aria-hidden="true" /></button>}
          </div>
        )}
      </section>

      <aside className="race-sheet race-goals" data-part="races" aria-label="Your goals">
        <div className="flex flex-wrap items-center justify-between gap-x-2">
          <h2 className="text-lg font-bold">Your goals</h2>
          {onAddGoal && <button type="button" className="race-link text-sm" onClick={onAddGoal}><Plus size={16} aria-hidden="true" /> Add another goal</button>}
        </div>
        <ul className="space-y-4">
          {races.map((r, i) => (
            <li key={`${r.name}-${i}`}>
              <div className="flex items-baseline justify-between gap-3">
                <span>{r.name}</span>
                {r.progress !== null && <span className="race-muted text-sm tabular-nums">{r.progress}%</span>}
              </div>
              {r.progress !== null && <progress className="race-progress mt-1.5" max={100} value={r.progress} aria-label={r.name} />}
            </li>
          ))}
        </ul>
        <Link href="/ideal-self" className="race-dream" data-part="cloud-9">
          {dreamSelf && <span className="pref-gamify shrink-0" aria-hidden="true">{dreamSelf}</span>}
          <span className="min-w-0"><strong className="block">Dream Self</strong><span className="race-muted text-sm">{dreamText || 'Design your character and future self'}</span></span>
          <ChevronRight className="ml-auto shrink-0" size={18} aria-hidden="true" />
        </Link>
        <Link href="/pit-stop" className="race-link text-sm"><Wrench size={16} aria-hidden="true" /> Pit Stop tools</Link>
      </aside>
    </section>
  )
}