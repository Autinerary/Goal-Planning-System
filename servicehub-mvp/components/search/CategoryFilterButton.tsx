'use client'

import { useState, useRef, useEffect } from 'react'
import Link from 'next/link'
import { SlidersHorizontal, Brain, GraduationCap, Stethoscope, Trees, ShoppingBag, Smartphone, BookOpen, ChevronDown } from 'lucide-react'
import { CONDITION_GROUPS } from '@/lib/search/conditions'
import { LIFE_AREAS } from '@/lib/search/lifeAreas'

const CATEGORIES = [
  { id: 'therapist', label: 'Therapists', icon: Brain },
  { id: 'school', label: 'Schools', icon: GraduationCap },
  { id: 'doctor', label: 'Doctors', icon: Stethoscope },
  { id: 'park', label: 'Parks', icon: Trees },
  { id: 'shop', label: 'Shop', icon: ShoppingBag, href: '/shop' },
  { id: 'apps', label: 'Apps', icon: Smartphone },
  { id: 'books', label: 'Books', icon: BookOpen },
]

const TOP_NORMS = CONDITION_GROUPS.flatMap((g: any) => [
  ...(g.conditions || []),
  ...((g.groups || []).flatMap((sg: any) => sg.conditions || [])),
]).slice(0, 10)

type Section = 'categories' | 'norms' | 'life'

const SECTION_LABELS: Record<Section, string> = {
  categories: 'Category',
  norms: 'Norms',
  life: 'Life area',
}

export default function CategoryFilterButton() {
  const [open, setOpen] = useState(false)
  const [section, setSection] = useState<Section>('categories')
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    if (open) document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [open])

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Browse by filter"
        className="flex items-center gap-1.5 px-4 py-3 rounded-lg sm:rounded-l-none border border-white/30 bg-white/10 hover:bg-white/20 text-white font-medium text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-white/50 whitespace-nowrap"
      >
        <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
        <span className="hidden sm:inline">Browse</span>
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Browse filters"
          className="absolute right-0 top-full mt-2 w-72 rounded-xl bg-white shadow-xl ring-1 ring-black/5 z-50 overflow-hidden"
        >
          {/* Tab row */}
          <div className="flex border-b border-gray-100">
            {(Object.keys(SECTION_LABELS) as Section[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSection(s)}
                className={`flex-1 py-2 text-xs font-medium transition-colors ${
                  section === s
                    ? 'text-indigo-700 border-b-2 border-indigo-600 -mb-px'
                    : 'text-gray-500 hover:text-gray-700'
                }`}
              >
                {SECTION_LABELS[s]}
              </button>
            ))}
          </div>

          {/* Items */}
          <div className="max-h-72 overflow-y-auto py-1">
            {section === 'categories' && CATEGORIES.map((cat) => {
              const Icon = cat.icon
              const href = 'href' in cat && cat.href
                ? cat.href
                : `/search?categories=${encodeURIComponent(cat.id)}`
              return (
                <Link
                  key={cat.id}
                  href={href}
                  onClick={() => setOpen(false)}
                  className="flex items-center gap-3 px-4 py-2.5 text-sm text-gray-700 hover:bg-indigo-50 hover:text-indigo-700 transition-colors"
                >
                  <Icon className="w-4 h-4 shrink-0 text-gray-400" aria-hidden="true" />
                  {cat.label}
                </Link>
              )
            })}

            {section === 'norms' && TOP_NORMS.map((c: any) => (
              <Link
                key={c.id}
                href={`/search?conditions=${encodeURIComponent(c.id)}`}
                onClick={() => setOpen(false)}
                className="block px-4 py-2.5 text-sm text-gray-700 hover:bg-indigo-50 hover:text-indigo-700 transition-colors"
              >
                {c.label}
              </Link>
            ))}

            {section === 'life' && LIFE_AREAS.map((area) => (
              <Link
                key={area.id}
                href={`/search?lifeAreas=${encodeURIComponent(area.id)}`}
                onClick={() => setOpen(false)}
                className="block px-4 py-2.5 text-sm text-gray-700 hover:bg-indigo-50 hover:text-indigo-700 transition-colors"
              >
                {area.label}
              </Link>
            ))}

          </div>
        </div>
      )}
    </div>
  )
}
