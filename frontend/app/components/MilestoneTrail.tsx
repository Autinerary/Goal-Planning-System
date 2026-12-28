'use client'

import { useState, type ReactNode, type Ref } from 'react'
import { Briefcase, Check, Eye, Flag, GraduationCap, HeartPulse, Lock, Users } from 'lucide-react'
import { MAP_W, smoothPath, type Stone } from '@/lib/steppingStones'
import type { RaceLane } from '@/lib/raceRoads'
import { CloudMark } from './brand/BrandCloud'

export const STOPS_PER_PAGE = 6
export const stopLabels = { current: 'Next step', done: 'Done', open: 'Available', locked: 'Locked' }
export type RouteKind = 'stones' | 'one' | 'separate'

interface MarkerProps {
  selected?: Stone
  selectedRef: Ref<HTMLButtonElement>
  onChoose: (step: Stone) => void
  character?: ReactNode
  justDone?: Stone
}

function AreaIcon({ area }: { area?: string }) {
  const Icon = area === 'education' ? GraduationCap : area === 'workplace' ? Briefcase
    : area === 'relationships' ? Users : area === 'health' ? HeartPulse : Flag
  return <Icon size={18} aria-hidden="true" />
}

/** The curve and buttons share the same coordinates. Only the curve scales:
 * targets, icons, focus rings and numbers stay legible even in phone lanes. */
function StoneLine({ stones, preview, selected, selectedRef, onChoose, character, justDone }: MarkerProps & {
  stones: Stone[]; preview?: boolean
}) {
  if (!stones.length) return null
  const points: [number, number][] = stones.map((s, i) => [s.x, 100 * i + 50])
  const path = smoothPath(points, 1.45)
  return (
    <div className="stone-line">
      {path && (
        <svg className="stone-road" aria-hidden="true" viewBox={`0 0 ${MAP_W} ${stones.length * 100}`} preserveAspectRatio="none" fill="none">
          <path d={path} stroke="var(--road-edge)" strokeWidth="12" vectorEffect="non-scaling-stroke" />
          <path d={path} stroke="var(--road-ink)" strokeWidth="4" strokeLinecap="round" strokeDasharray="1 10" vectorEffect="non-scaling-stroke" />
        </svg>
      )}
      <ol start={stones[0].n}>
        {stones.map(s => {
          const current = s.state === 'current'
          const active = s.id === selected?.id
          const locked = s.state === 'locked' && !preview
          const Badge = s.state === 'done' ? Check : locked ? Lock : s.state === 'locked' ? Eye : null
          const status = preview && s.state === 'locked' ? 'Preview' : stopLabels[s.state]
          return (
            <li key={s.id} value={s.n}>
              <button
                type="button" ref={active ? selectedRef : undefined} className="race-stop"
                style={{ left: `${100 * s.x / MAP_W}%` }}
                data-state={s.state} data-area={s.area} data-step={s.n} data-stone-id={s.id}
                aria-current={current ? 'step' : undefined} aria-pressed={active} aria-controls="step-actions"
                aria-label={`Step ${s.n}: ${s.name}. ${s.label}. ${status}`} title={s.name}
                aria-disabled={locked} disabled={locked} onClick={() => onChoose(s)}
              >
                <span className="race-marker" aria-hidden="true">{s.n}</span>
                {Badge && <span className="stone-badge" aria-hidden="true"><Badge size={14} strokeWidth={3} /></span>}
                {current && (
                  <span className="stone-here" data-side={s.side} aria-hidden="true">
                    {character && <span className="pref-gamify" data-you>{character}</span>}
                    <span>Next</span>
                  </span>
                )}
                {justDone?.id === s.id && <span aria-hidden="true" className="stone-burst pref-gamify pref-gamify-motion" />}
              </button>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

function ParallelRoads({ lanes, ...markers }: MarkerProps & { lanes: RaceLane<Stone>[] }) {
  const [expanded, setExpanded] = useState(false)
  const long = lanes.some(lane => lane.steps.length > STOPS_PER_PAGE)
  return (
    <>
      <div className="route-lanes" aria-label="Parallel tracks" role="group">
        {lanes.map(({ id, area, name, steps, later }) => {
          const done = steps.filter(step => step.state === 'done').length
          // Do not recompute locks or numbering within the lane. Keep the
          // chosen (or current) step in view when collapsing a long route.
          const here = steps.findIndex(s => s.id === markers.selected?.id)
          const focus = here !== -1 ? here : steps.findIndex(s => s.state !== 'done')
          const start = Math.max(0, Math.min((focus < 0 ? steps.length : focus) - 2, steps.length - STOPS_PER_PAGE))
          const part = expanded ? steps : steps.slice(start, start + STOPS_PER_PAGE)
          return (
            <section key={id} className="route-lane" aria-label={name} data-race-lane={id} data-area={area || steps[0]?.area}>
              <header>
                <h3 data-no-i18n="true" className="race-area" data-land={area}><AreaIcon area={area} />{name}</h3>
                <span className="lane-score">{done}/{steps.length + later} <span className="sr-only">steps done</span></span>
              </header>
              <div>
                <StoneLine {...markers} stones={part} />
                {later > 0 && (
                  <div className="lane-later" data-race-later data-clouded>
                    <CloudMark width={78} look="pale" />
                    <span>{later} {later === 1 ? 'step' : 'steps'} later</span>
                  </div>
                )}
              </div>
            </section>
          )
        })}
      </div>
      {long && <button className="race-link lane-expand" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? 'Show fewer steps' : 'Show full roads'}
      </button>}
    </>
  )
}

/** One shared landscape, with chapter breaks, a continuous road or parallel
 * lanes. The selected step's name, guidance and actions live in one pane. */
export default function MilestoneTrail({ kind, stones, lanes, ...markers }: MarkerProps & {
  kind: RouteKind; stones: Stone[]; lanes: RaceLane<Stone>[]
}) {
  if (!stones.length && !lanes.length) return null
  const zones = new Map<number, Stone[]>()
  if (kind === 'stones') {
    for (const step of stones) {
      if (!zones.has(step.land)) zones.set(step.land, [])
      zones.get(step.land)!.push(step)
    }
  }
  const locked = kind === 'separate' ? lanes.some(l => l.steps.some(s => s.state === 'locked')) : stones.some(s => s.state === 'locked')
  return (
    <div className="race-trail" data-part="path" aria-label="Milestone trail" role="group">
      <div className="route-scenery pref-gamify" aria-hidden="true" />
      {kind === 'separate' ? <ParallelRoads lanes={lanes} {...markers} /> : kind === 'one' ? (
        <StoneLine stones={stones} {...markers} />
      ) : Array.from(zones, ([land, steps]) => (
        <section key={land} className="route-zone" data-area={steps[0].area}>
          <h3 className="race-area" data-land={steps[0].area}><AreaIcon area={steps[0].area} />{steps[0].label}</h3>
          {/* A step that's still locked can be chosen to read about it; it can't be marked done yet. */}
          <StoneLine stones={steps} preview {...markers} />
        </section>
      ))}
      {locked && <p className="route-key"><Lock size={15} aria-hidden="true" />Finish your current area to unlock the next one.</p>}
    </div>
  )
}