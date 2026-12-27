'use client'

import { useEffect, useRef, useState } from 'react'
import { ChevronDown, X, ArrowUp, ArrowDown } from 'lucide-react'

// Sort keys we let the user combine. Order in the array = priority (first
// wins for ties beyond it).
export type SortKey =
  | 'relevance'
  | 'rating'
  | 'reviews'
  | 'newest'
  | 'distance'
  | 'cost'

export interface SortRule {
  key: SortKey
  // Direction is only meaningful for cost/rating/distance/reviews; relevance
  // and newest are inherently "best first" so direction is ignored there.
  direction: 'asc' | 'desc'
}

/** Cheapest and closest first; everything else highest first. */
export const startsAt = (key: string): 'asc' | 'desc' => (key === 'cost' || key === 'distance' ? 'asc' : 'desc')

const SORT_LABELS: Record<SortKey, string> = {
  relevance: 'Relevance',
  rating: 'Highest Rated',
  reviews: 'Most Reviewed',
  newest: 'Newest First',
  distance: 'Closest to Me',
  cost: 'Cost',
}

const DIRECTION_LABELS: Partial<Record<SortKey, [asc: string, desc: string]>> = {
  cost: ['Low → High', 'High → Low'],
  distance: ['Closest first', 'Farthest first'],
}
const directionLabel = ({ key, direction }: SortRule) => (DIRECTION_LABELS[key] || ['Lowest first', 'Highest first'])[direction === 'asc' ? 0 : 1]

interface SortMultiSelectProps {
  value: SortRule[]
  onChange: (next: SortRule[]) => void
  /** Cost is offered only once "Paid" is chosen (the team's planning note, October 2026). */
  allowCost?: boolean
  /** Distance is offered only when there is a place to measure from. */
  allowDistance?: boolean
}

export default function SortMultiSelect({ value, onChange, allowCost = true, allowDistance = true }: SortMultiSelectProps) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const popup = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const dismiss = (event: PointerEvent) => {
      if (!popup.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [open])

  // Adding, removing or moving a criterion unmounts the focused button.
  // Keep keyboard focus in the control so Escape and Tab still work.
  const changeRules = (next: SortRule[]) => {
    trigger.current?.focus({ preventScroll: true })
    onChange(next)
  }

  const usedKeys = new Set(value.map((r) => r.key))
  const availableKeys = (Object.keys(SORT_LABELS) as SortKey[]).filter(
    (k) => !usedKeys.has(k) && (k !== 'cost' || allowCost) && (k !== 'distance' || allowDistance)
  )

  const addRule = (key: SortKey) => {
    changeRules([...value, { key, direction: startsAt(key) }])
  }

  const removeRule = (idx: number) => {
    changeRules(value.filter((_, i) => i !== idx))
  }

  const toggleDirection = (idx: number) => {
    onChange(
      value.map((rule, i) =>
        i === idx ? { ...rule, direction: rule.direction === 'asc' ? 'desc' : 'asc' } : rule
      )
    )
  }

  const moveUp = (idx: number) => {
    if (idx === 0) return
    const next = [...value]
    ;[next[idx - 1], next[idx]] = [next[idx], next[idx - 1]]
    changeRules(next)
  }

  const summary =
    value.length === 0
      ? 'Sort by: Relevance'
      : value.length === 1
      ? `Sort by: ${SORT_LABELS[value[0].key]}`
      : `Sort by: ${value.length} criteria`

  return (
    <div ref={popup} className="relative min-w-0 max-sm:flex-1" onKeyDown={event => {
      if (open && event.key === 'Escape') {
        setOpen(false)
        trigger.current?.focus()
      }
    }} onBlur={event => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false)
    }}>
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="relative w-full rounded-lg border border-slate-300 bg-white py-2 pl-3 pr-9 text-left text-sm font-bold text-slate-700 hover:border-indigo-500 sm:min-w-[11rem]"
        aria-expanded={open}
      >
        {summary}
        <ChevronDown
          className={`absolute top-1/2 right-3 -translate-y-1/2 w-4 h-4 text-gray-400 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
          <div className="absolute left-0 z-40 mt-2 max-h-[65dvh] w-80 max-w-[calc(100vw-2*var(--hub-gutter))] overflow-y-auto rounded-xl border border-slate-300 bg-white p-3 shadow-lg sm:left-auto sm:right-0">
            <p className="mb-2 text-sm text-slate-600">
              Sort by the first choice, then use the next one to break ties.
            </p>

            {/* Active rules */}
            {value.length > 0 ? (
              <ul className="space-y-2 mb-3">
                {value.map((rule, i) => (
                  <li
                    key={`${rule.key}-${i}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-xs font-semibold text-gray-500 w-4">{i + 1}.</span>
                      <span className="text-sm text-slate-800">
                        {SORT_LABELS[rule.key]}
                      </span>
                    </div>
                    <div className="ml-auto flex shrink-0 items-center gap-1 [&>button]:grid [&>button]:place-items-center">
                      {(rule.key === 'cost' || rule.key === 'rating' || rule.key === 'distance' || rule.key === 'reviews') && (
                        <button
                          type="button"
                          onClick={() => toggleDirection(i)}
                          className="text-xs px-2 py-1 bg-white border border-gray-300 rounded hover:bg-gray-50"
                          title={directionLabel(rule)}
                          aria-label={`${SORT_LABELS[rule.key]}: ${directionLabel(rule)}`}
                        >
                          {rule.direction === 'asc' ? (
                            <ArrowUp className="w-3 h-3" aria-hidden="true" />
                          ) : (
                            <ArrowDown className="w-3 h-3" aria-hidden="true" />
                          )}
                        </button>
                      )}
                      {i > 0 && (
                        <button
                          type="button"
                          onClick={() => moveUp(i)}
                          className="text-xs px-2 py-1 bg-white border border-gray-300 rounded hover:bg-gray-50"
                          title="Increase priority"
                          aria-label={`Move ${SORT_LABELS[rule.key]} up`}
                        >
                          <ArrowUp className="w-3 h-3" aria-hidden="true" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => removeRule(i)}
                        className="text-xs px-2 py-1 bg-white border border-gray-300 rounded hover:bg-gray-50 text-red-600"
                        aria-label={`Remove ${SORT_LABELS[rule.key]}`}
                      >
                        <X className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mb-3 text-sm font-bold text-slate-700">
                Sorted by relevance.
              </p>
            )}

            {/* Add menu */}
            {availableKeys.length > 0 && (
              <div className="border-t border-gray-200 pt-3">
                <p className="text-xs font-semibold text-gray-600 mb-2">Add a sort</p>
                <div className="flex flex-wrap gap-2">
                  {availableKeys.map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => addRule(key)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm hover:border-indigo-500 hover:text-indigo-800"
                    >
                      + {SORT_LABELS[key]}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
      )}
    </div>
  )
}
