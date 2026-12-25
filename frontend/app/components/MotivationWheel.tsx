'use client'

import { useEffect, useRef, useState } from 'react'
import { lineFor, wheelSlices } from '@/lib/motivationQuotes'
import { firstMove } from '@/lib/stepStart'

const TWO_MINUTES = 120_000

/**
 * The Motivation Wheel, at the start of a task (the team's notes, October
 * 2026: Odosa, "Motivation Wheel generating quotes"; Eliyana, "this could get
 * repetitive; maybe just need Motivation Wheel at start"). One spin, landing
 * on one of your motivation styles (or all six, when you haven't chosen),
 * with a line for it. The result stays for this task today, so it doesn't
 * keep spinning; it's kept on this device only.
 */
export default function MotivationWheel({ taskId, taskName, types, quiet, plain }: {
  taskId: string; taskName: string; types?: string[]; quiet: boolean; plain: boolean
}) {
  const slices = wheelSlices(types)
  const move = firstMove({ name: taskName, tasks: [] })
  const key = `autinerary:wheel:${taskId}:${new Date().toISOString().slice(0, 10)}`
  const [result, setResult] = useState<{ style: string; line: string } | null>(null)
  const [angle, setAngle] = useState(0)
  const [spinning, setSpinning] = useState(false)
  const spinTimer = useRef<number>()
  const [deadline, setDeadline] = useState<number | null>(null)
  const [remaining, setRemaining] = useState(TWO_MINUTES)
  const seconds = Math.ceil(remaining / 1000)

  useEffect(() => {
    setResult(null)
    setSpinning(false)
    try {
      const saved = JSON.parse(localStorage.getItem(key) || 'null')
      if (typeof saved?.style === 'string' && typeof saved?.line === 'string') setResult(saved)
    } catch {
      /* nothing saved */
    }
    return () => window.clearTimeout(spinTimer.current)
  }, [key])

  // A hidden tab can throttle timers. Recompute from a deadline, never by
  // counting interval callbacks. Neither a spin nor elapsed time is a tick.
  useEffect(() => {
    if (deadline === null) return
    const tick = () => {
      const left = Math.max(0, deadline - Date.now())
      setRemaining(left)
      if (!left) setDeadline(null)
    }
    const timer = window.setInterval(tick, 250)
    document.addEventListener('visibilitychange', tick)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', tick) }
  }, [deadline])

  const start = () => {
    const duration = remaining || TWO_MINUTES
    setRemaining(duration)
    setDeadline(Date.now() + duration)
  }

  const spin = () => {
    if (spinning) return
    if (plain || result || !slices.length || remaining !== TWO_MINUTES) { start(); return }
    const index = Math.floor(Math.random() * slices.length)
    const each = 360 / slices.length
    // Land with the chosen slice under the pointer at the top.
    const target = 360 * 5 + (360 - (index * each + each / 2))
    const chosen = { style: slices[index].id, line: lineFor(slices[index].id, Math.random()) }
    const done = () => {
      setSpinning(false)
      setResult(chosen)
      start()
      try {
        localStorage.setItem(key, JSON.stringify(chosen))
      } catch {
        /* still shown, just not kept */
      }
    }
    if (quiet) {
      setAngle(target % 360)
      done()
      return
    }
    setSpinning(true)
    setAngle(target)
    spinTimer.current = window.setTimeout(done, 2200)
  }

  const label = (id: string) => slices.find((s) => s.id === id)?.label || id
  const each = 360 / slices.length
  const r = 70
  const point = (deg: number) => [80 + r * Math.sin((deg * Math.PI) / 180), 80 - r * Math.cos((deg * Math.PI) / 180)]

  return (
    <section aria-labelledby="wheel-heading" className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-center">
      <h2 id="wheel-heading" className="text-sm font-bold uppercase tracking-wide text-amber-900">
        {move.name}
      </h2>
      <p className="my-2 text-sm text-slate-800">{move.description}</p>
      {!plain && (result ? (
        <div className="mt-2" aria-live="polite">
          <p className="text-xs font-semibold text-amber-900">Your spin: {label(result.style)}</p>
          <p className="mt-1 text-base italic text-slate-900">“{result.line}”</p>
        </div>
      ) : (
        <>
          <div className="relative mx-auto mt-2 w-40 max-w-full">
            {/* the pointer */}
            <div aria-hidden="true" className="absolute left-1/2 top-0 z-10 -translate-x-1/2 text-xl leading-none text-slate-900">▼</div>
            <svg viewBox="0 0 160 160" className="w-full" aria-hidden="true" style={{ transform: `rotate(${angle}deg)`, transition: spinning && !quiet ? 'transform 2.2s cubic-bezier(0.2, 0.8, 0.2, 1)' : 'none' }}>
              {slices.map((s, i) => {
                const [x1, y1] = point(i * each)
                const [x2, y2] = point((i + 1) * each)
                const [tx, ty] = [80 + 46 * Math.sin(((i + 0.5) * each * Math.PI) / 180), 80 - 46 * Math.cos(((i + 0.5) * each * Math.PI) / 180)]
                return (
                  <g key={s.id}>
                    {slices.length === 1 ? <circle cx="80" cy="80" r={r} fill={s.color} /> :
                      <path d={`M80,80 L${x1},${y1} A${r},${r} 0 ${each > 180 ? 1 : 0} 1 ${x2},${y2} Z`} fill={s.color} stroke="#fff" strokeWidth="2" />}
                    <text x={tx} y={ty} fill="#fff" fontSize="10" fontWeight="700" textAnchor="middle" dominantBaseline="middle" transform={`rotate(${(i + 0.5) * each} ${tx} ${ty})`}>
                      {s.label}
                    </text>
                  </g>
                )
              })}
              <circle cx="80" cy="80" r="10" fill="#fff" stroke="#0f172a" strokeWidth="2" />
            </svg>
          </div>
        </>
      ))}
      <p role="timer" aria-live="off" className="my-2 text-3xl font-bold tabular-nums text-slate-900">
        {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
      </p>
      <p role="status" className="text-sm text-slate-800">
        {!remaining ? 'Two minutes are up. You can stop here. Only mark the task done if you finished it.'
          : deadline !== null ? 'Timer running. Stop whenever you like.' : remaining < TWO_MINUTES ? 'Timer paused.' : 'Two minutes to start. This doesn’t mark the task done.'}
      </p>
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        <button type="button" disabled={spinning} onClick={() => {
          if (deadline === null) spin()
          else { setRemaining(Math.max(0, deadline - Date.now())); setDeadline(null) }
        }} className="min-h-[44px] rounded-xl bg-amber-800 px-4 py-2 font-semibold text-white hover:bg-amber-900 disabled:opacity-70">
          {spinning ? 'Spinning…' : deadline !== null ? 'Pause timer' : !remaining ? 'Start again' : remaining < TWO_MINUTES ? 'Resume timer'
            : plain || result ? 'Start 2 minutes' : 'Spin to start 2 minutes'}
        </button>
        {(deadline !== null || remaining < TWO_MINUTES) && <button type="button" className="min-h-[44px] px-3 font-semibold underline"
          onClick={() => { setDeadline(null); setRemaining(TWO_MINUTES) }}>Reset timer</button>}
      </div>
    </section>
  )
}
