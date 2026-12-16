'use client'

import { Children, useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'

/** Keep one section at a time, but make each section discoverable by name.
 * The hero and external links can jump to a section even if it isn't mounted. */
export default function SectionCarousel({ titles, anchors, children }: {
  titles: string[]
  anchors: string[]
  children: ReactNode
}) {
  const [index, setIndex] = useState(0)
  const slides = Children.toArray(children)
  const section = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const followLink = () => {
      const next = anchors.indexOf(window.location.hash.slice(1))
      if (next === -1) return
      setIndex(next)
      requestAnimationFrame(() => {
        section.current?.focus({ preventScroll: true })
        section.current?.scrollIntoView({ block: 'start' })
      })
    }
    followLink()
    window.addEventListener('hashchange', followLink)
    return () => window.removeEventListener('hashchange', followLink)
  }, [anchors])

  return (
    <div className="border-t border-slate-200 bg-white" ref={section} tabIndex={-1}>
      <nav className="border-b border-slate-200" aria-label="Explore sections">
        <div className="plan-tabs mx-auto hidden max-w-7xl flex-wrap justify-between px-8 lg:flex">
          {titles.map((title, i) => (
            <a key={title} href={`#${anchors[i]}`} aria-current={index === i ? 'location' : undefined}>{title}</a>
          ))}
        </div>
        <div className="mx-auto flex max-w-2xl items-center gap-3 px-4 py-3 lg:hidden">
          <label htmlFor="home-section" className="text-sm font-bold text-slate-700">Explore</label>
          <select id="home-section" className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 font-bold text-indigo-900"
            value={anchors[index]} onChange={e => { window.location.hash = e.target.value }}>
            {titles.map((title, i) => <option key={title} value={anchors[i]}>{title}</option>)}
          </select>
        </div>
      </nav>
      <div key={index} id={index === 0 ? undefined : anchors[index]}>{slides[index]}</div>
      <nav aria-label="More sections" className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-4 px-4 py-3 font-bold text-indigo-800">
        {index > 0 && <a href={`#${anchors[index - 1]}`} className="inline-flex min-h-[44px] items-center gap-2 hover:underline"><ChevronLeft size={17} aria-hidden="true" />{titles[index - 1]}</a>}
        {index < slides.length - 1 && <a href={`#${anchors[index + 1]}`} className="ml-auto inline-flex min-h-[44px] items-center gap-2 hover:underline">{titles[index + 1]}<ChevronRight size={17} aria-hidden="true" /></a>}
      </nav>
    </div>
  )
}