'use client'

import { Children, useId, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'

/** Direct, labelled choices instead of tiny dots under a second sticky header. */
export default function SectionCarousel({ titles, children }: { titles: string[]; children: ReactNode }) {
  const [index, setIndex] = useState(0)
  const slides = Children.toArray(children)
  const panel = useId()
  return (
    <div className="border-y border-slate-200">
      <div className="bg-white">
        <div className="hub-shell flex items-center justify-between gap-3">
          <div className="grid flex-1 grid-cols-3 sm:flex" role="group" aria-label="Browse resource lists">
            {titles.map((title, i) => (
              <button type="button" key={title} onClick={() => setIndex(i)} aria-controls={panel} aria-pressed={i === index}
                className={`border-b-[3px] px-1 py-3 text-sm font-bold leading-tight hover:bg-indigo-50 focus-visible:outline-offset-[-3px] sm:px-5 sm:text-base ${index === i ? 'border-indigo-700 text-indigo-800' : 'border-transparent text-slate-600'}`}>
                {title}
              </button>
            ))}
          </div>
          <div className="hidden sm:flex">
            <button type="button" aria-label="Previous section" className="grid place-items-center rounded-lg hover:bg-indigo-50 disabled:opacity-40" disabled={index === 0} onClick={() => setIndex(index - 1)}><ChevronLeft size={19} aria-hidden="true" /></button>
            <button type="button" aria-label="Next section" className="grid place-items-center rounded-lg hover:bg-indigo-50 disabled:opacity-40" disabled={index === slides.length - 1} onClick={() => setIndex(index + 1)}><ChevronRight size={19} aria-hidden="true" /></button>
          </div>
        </div>
      </div>
      <div id={panel} role="region" aria-label={titles[index]}>{slides[index]}</div>
    </div>
  )
}