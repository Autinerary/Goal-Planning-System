'use client'

import { Grid3x3, List } from 'lucide-react'

interface ViewToggleProps {
  value: 'grid' | 'list'
  onChange: (value: 'grid' | 'list') => void
}

export default function ViewToggle({ value, onChange }: ViewToggleProps) {
  return (
    <div role="group" aria-label="Result layout" className="flex items-center rounded-lg border border-slate-300 bg-white">
      <button
        type="button"
        onClick={() => onChange('grid')}
        className={`grid place-items-center rounded-lg ${
          value === 'grid'
            ? 'bg-indigo-100 text-indigo-900 ring-1 ring-inset ring-indigo-600'
            : 'text-gray-600 hover:text-gray-900'
        }`}
        aria-label="Grid view"
        aria-pressed={value === 'grid'}
      >
        <Grid3x3 className="w-5 h-5" />
      </button>
      <button
        type="button"
        onClick={() => onChange('list')}
        className={`grid place-items-center rounded-lg ${
          value === 'list'
            ? 'bg-indigo-100 text-indigo-900 ring-1 ring-inset ring-indigo-600'
            : 'text-gray-600 hover:text-gray-900'
        }`}
        aria-label="List view"
        aria-pressed={value === 'list'}
      >
        <List className="w-5 h-5" />
      </button>
    </div>
  )
}