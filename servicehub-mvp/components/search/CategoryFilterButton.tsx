'use client'

import { useState, useRef, useEffect } from 'react'
import Link from 'next/link'
import { SlidersHorizontal, Brain, GraduationCap, Stethoscope, Trees, ShoppingBag, Smartphone, BookOpen, ChevronDown } from 'lucide-react'
import { CONDITION_GROUPS } from '@/lib/search/conditions'
import { LIFE_AREAS } from '@/lib/search/lifeAreas'
import { useLanguage } from '@/components/layout/Language'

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
  const { t } = useLanguage()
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
    <div ref={ref} className="relative" onKeyDown={e => {
      if (open && e.key === 'Escape') {
        setOpen(false)
        ref.current?.querySelector('button')?.focus()
      }
    }} onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false) }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={t('Browse by filter')}
        className="flex h-full w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-indigo-800 hover:border-indigo-500"
      >
        <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
        <span>{t('Browse')}</span>
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t('Browse filters')}
          className="absolute right-0 top-full z-40 mt-2 w-80 max-w-[calc(100vw-2*var(--hub-gutter))] overflow-hidden rounded-xl border border-slate-300 bg-white text-slate-800 shadow-xl"
        >
          {/* Tab row */}
          <div className="flex border-b border-gray-100">
            {(Object.keys(SECTION_LABELS) as Section[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSection(s)}
                aria-pressed={section === s}
                className={`min-w-0 flex-1 px-1 py-2 text-sm font-bold focus-visible:outline-offset-[-3px] ${
                  section === s
                    ? 'text-indigo-700 border-b-2 border-indigo-600 -mb-px'
                    : 'text-gray-500 hover:text-gray-700'
                }`}
              >
                {t(SECTION_LABELS[s])}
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
                  {t(cat.label)}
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
                {t(c.label)}
              </Link>
            ))}

            {section === 'life' && LIFE_AREAS.map((area) => (
              <Link
                key={area.id}
                href={`/search?lifeAreas=${encodeURIComponent(area.id)}`}
                onClick={() => setOpen(false)}
                className="block px-4 py-2.5 text-sm text-gray-700 hover:bg-indigo-50 hover:text-indigo-700 transition-colors"
              >
                {t(area.label)}
              </Link>
            ))}

          </div>
        </div>
      )}
    </div>
  )
}
