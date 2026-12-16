'use client'

import type { ReactNode } from 'react'

/** Controls shared by all three Races views. Let the labels wrap at large type sizes. */
export function GameTabs<T extends string>({ value, options, onChange, label }: {
  value: T
  options: { id: T; label: string; icon?: ReactNode }[]
  onChange: (v: T) => void
  label: string
}) {
  return (
    <div role="group" aria-label={label} className="race-tabs" data-count={options.length}>
      {options.map(o => (
        <button type="button" key={o.id} onClick={() => onChange(o.id)} aria-pressed={o.id === value}>
          {o.icon && <span className="hidden shrink-0 sm:block" aria-hidden="true">{o.icon}</span>}
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function GameMeter({ label, value, max }: { label: string; value: number; max: number }) {
  return (
    <div>
      <div className="mb-1 flex flex-wrap justify-between gap-x-2 text-sm">
        <span>{label}</span><strong className="tabular-nums">{value}</strong>
      </div>
      <progress className="race-progress" aria-label={label} value={value} max={max} />
    </div>
  )
}