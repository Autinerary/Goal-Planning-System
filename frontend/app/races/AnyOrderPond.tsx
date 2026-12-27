'use client'

import Link from 'next/link'
import { useState, type ReactNode } from 'react'
import { Check, ChevronDown } from 'lucide-react'

export interface PondMilestone {
  id: string
  name: string
  goal?: string
  dimensionLabel?: string
}

/** Independent steps grouped by goal, with actions next to the chosen step
 * rather than at the bottom of a potentially very long plan. */
export default function AnyOrderPond({ milestones, completedIds, onToggle, character }: {
  milestones: PondMilestone[]
  completedIds: Set<string>
  onToggle: (id: string) => void
  character?: ReactNode
}) {
  const [selected, setSelected] = useState<string | null>(null)
  const groups = new Map<string, PondMilestone[]>()
  for (const step of milestones) {
    const key = step.goal || ''
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(step)
  }

  return (
    <div className="w-full space-y-5 py-5">
      {Array.from(groups, ([goal, list]) => (
        <section key={goal} aria-label={goal ? `Milestones for ${goal}` : 'Milestones'}>
          {goal && <h3 data-no-i18n="true" className="mb-3 text-lg font-bold">{goal}</h3>}
          <ul className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {list.map(m => {
              const done = completedIds.has(m.id)
              const open = selected === m.id
              return (
                <li className="race-sheet p-3" key={m.id}>
                  <button type="button" aria-expanded={open} onClick={() => setSelected(open ? null : m.id)} className="flex min-h-[44px] w-full items-center gap-3 text-left">
                    {done ? <Check className="shrink-0" size={20} aria-hidden="true" /> : open && character && <span className="pref-gamify shrink-0" aria-hidden="true">{character}</span>}
                    <span className="min-w-0 flex-1">
                      <span className="race-muted block text-sm">{m.dimensionLabel || 'Milestone'}{done && ' · Done'}</span>
                      <strong data-no-i18n="true">{m.name}</strong>
                    </span>
                    <ChevronDown className={`shrink-0 ${open ? 'rotate-180' : ''}`} size={17} aria-hidden="true" />
                  </button>
                  {open && (
                    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                      <button type="button" onClick={() => onToggle(m.id)} className="race-action bg-indigo-700 text-white hover:bg-indigo-800">
                        {done ? 'Mark as not done' : 'Mark as done'}
                      </button>
                      <Link href={`/milestones/${encodeURIComponent(m.id)}`} className="race-link">Open this step</Link>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}