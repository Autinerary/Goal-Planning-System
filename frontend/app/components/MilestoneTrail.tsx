'use client'

import type { ReactNode } from 'react'
import { Check, Flag, Lock } from 'lucide-react'

export interface TrailMilestone {
  id: string
  name: string
  status: 'active' | 'upcoming' | 'far'
  dimension?: string
  dimensionLabel?: string
}

interface MilestoneTrailProps {
  milestones: TrailMilestone[]
  completedIds: Set<string>
  onSelect: (m: TrailMilestone) => void
  startIndex?: number
  previewAll?: boolean
  character?: ReactNode
  bottomUp?: boolean
  notes?: Record<string, { tone: 'avoid' | 'tip'; items: string[] }>
  ahead?: number
}

/** Each stop owns a section of the curve. Both ends meet at the centre of
 * the next row, so wrapping the name or adding guidance never moves a stop
 * away from the path. The map runs in the margin on a narrow screen. */
export default function MilestoneTrail({
  milestones, completedIds, onSelect, startIndex = 0, previewAll = false,
  character, bottomUp = false, notes, ahead = 0,
}: MilestoneTrailProps) {
  if (!milestones.length) return null
  const current = milestones.findIndex(m => !completedIds.has(m.id))
  const zone = (m: TrailMilestone) => (m.dimension || 'default').toLowerCase()
  let lastOpen = current
  if (current >= 0) {
    while (lastOpen + 1 < milestones.length && zone(milestones[lastOpen + 1]) === zone(milestones[current])) lastOpen++
  }
  const stops = milestones.map((m, index) => ({ m, index }))
  if (bottomUp) stops.reverse()
  const doneCount = milestones.filter(m => completedIds.has(m.id)).length

  return (
    <section className="race-sheet race-trail p-3 sm:p-5" aria-label="Milestone trail">
      <div className="race-muted mb-4 flex flex-wrap items-center justify-between gap-x-3 text-sm">
        <span>{doneCount} of {milestones.length} shown steps done</span>
        {ahead > 0 && <span className="inline-flex items-center gap-1"><Flag size={16} aria-hidden="true" />{ahead} more {ahead === 1 ? 'step' : 'steps'} ahead</span>}
      </div>
      <ol reversed={bottomUp}>
        {stops.map(({ m, index }, i) => {
          const done = completedIds.has(m.id)
          const locked = !previewAll && !done && index > lastOpen
          const number = startIndex + index + 1
          const note = notes?.[m.id]
          return (
            <li key={m.id}>
              <button type="button" data-step={number} className="trail-stop" aria-current={index === current ? 'step' : undefined}
                aria-disabled={locked} disabled={locked} onClick={() => onSelect(m)}>
                <span aria-hidden="true" className="trail-curve">
                  <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" fill="none">
                    <path d={`M50 0 Q${i % 2 ? 82 : 18} 50 50 100`} vectorEffect="non-scaling-stroke" stroke="currentColor" strokeWidth="3" strokeDasharray={done ? undefined : '4 6'} />
                  </svg>
                  <span className="race-marker">{done ? <Check size={18} /> : locked ? <Lock size={16} /> : number}</span>
                </span>
                <span className="trail-label">
                  {index === current && character && <span className="pref-gamify mb-2 block" aria-hidden="true">{character}</span>}
                  <span className="race-muted block text-sm">{m.dimensionLabel && `${m.dimensionLabel} · `}Step {number}</span>
                  <strong className="my-1 block leading-snug">{m.name}</strong>
                  {note && note.items.length > 0 && <span className="block text-sm" data-step-notes={note.tone}>
                    <strong>{note.tone === 'avoid' ? 'Avoid' : 'Try'}: </strong>{note.items.join(' · ')}
                  </span>}
                  <span className="text-sm font-bold">{done ? 'Done' : locked ? 'Finish your current area to unlock' : index === current ? 'You are here' : 'Open step'}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </section>
  )
}