'use client'

import { useState } from 'react'
import React from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'

export default function SectionCarousel({
  titles,
  children,
}: {
  titles: string[]
  children: React.ReactNode
}) {
  const [index, setIndex] = useState(0)
  const slides = React.Children.toArray(children)
  const total = slides.length

  return (
    <div className="border-t border-slate-200">
      {/* Navigation bar */}
      <div className="sticky top-0 z-10 bg-white border-b border-slate-200 px-4 py-3 shadow-sm">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4">
          <button
            onClick={() => setIndex((i) => Math.max(0, i - 1))}
            disabled={index === 0}
            aria-label="Previous section"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-30"
          >
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </button>

          <div className="flex min-w-0 flex-1 flex-col items-center gap-1">
            <p className="truncate text-center text-base font-semibold text-slate-900">
              {titles[index]}
            </p>
            {/* Dot indicators */}
            <div className="flex items-center gap-1.5" role="tablist" aria-label="Sections">
              {titles.map((t, i) => (
                <button
                  key={t}
                  role="tab"
                  aria-selected={i === index}
                  onClick={() => setIndex(i)}
                  aria-label={t}
                  className={`h-1.5 rounded-full transition-all ${
                    i === index
                      ? 'w-4 bg-indigo-600'
                      : 'w-1.5 bg-slate-300 hover:bg-slate-400'
                  }`}
                />
              ))}
            </div>
            <p className="text-xs text-slate-500">
              {index + 1} of {total}
            </p>
          </div>

          <button
            onClick={() => setIndex((i) => Math.min(total - 1, i + 1))}
            disabled={index === total - 1}
            aria-label="Next section"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-30"
          >
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Slide content */}
      <div key={index}>
        {slides[index]}
      </div>

      {/* Bottom prev / next */}
      <div className="border-t border-slate-200 bg-white px-4 py-4">
        <div className="mx-auto flex max-w-5xl items-center justify-between">
          <button
            onClick={() => setIndex((i) => Math.max(0, i - 1))}
            disabled={index === 0}
            className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:invisible"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            {index > 0 ? titles[index - 1] : ''}
          </button>
          <button
            onClick={() => setIndex((i) => Math.min(total - 1, i + 1))}
            disabled={index === total - 1}
            className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:invisible"
          >
            {index < total - 1 ? titles[index + 1] : ''}
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  )
}
