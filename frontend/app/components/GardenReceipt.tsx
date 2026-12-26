'use client'

import { useEffect, useRef, useState } from 'react'
import { gardenBeds } from '@/lib/island/garden.js'

export function Flower({ colour, height }: { colour: string; height: number }) {
  return <>
    <path d="M0 0V-18 M0 -4 Q-8 -3 -8 -10 Q-1 -10 0 -4" stroke="#27604c" strokeWidth="2" fill="#73c49e" />
    <g transform={`translate(0 ${-17 * height})`}>
      {[0, 60, 120, 180, 240, 300].map(a => <ellipse key={a} transform={`rotate(${a})`} cy="-5" rx="3.6" ry="4.5" fill={colour} />)}
      <circle r="3.8" fill="#ffe585" stroke="#643d54" />
    </g>
  </>
}

// Remember only the last newly confirmed tick, not a second progress ledger.
// If it disappears (including via undo elsewhere), redo must not replay it.
export function useGardenReceipt(scope: string, completed: (id: string) => boolean) {
  const [last, setLast] = useState<{ scope: string; id: string }>()
  const active = useRef<string | null>(scope)
  useEffect(() => {
    active.current = scope
    return () => { active.current = null }
  }, [scope])
  const id = last?.scope === scope && completed(last.id) ? last.id : undefined
  useEffect(() => { if (last && !id) setLast(undefined) }, [last, id])
  const show = (task?: string) => {
    if (active.current !== scope) return false
    setLast(task ? { scope, id: task } : undefined)
    return !!task
  }
  return { id, show }
}

const bloom = gardenBeds(1)[0]

export default function GardenReceipt({ plain, quiet, detail = false }: { plain: boolean; quiet: boolean; detail?: boolean }) {
  const [animate, setAnimate] = useState(!plain && !quiet)
  useEffect(() => { if (plain || quiet) setAnimate(false) }, [plain, quiet])
  return <p role="status" aria-atomic="true" data-garden-receipt className="mt-1 flex min-w-0 items-center gap-2 rounded-xl bg-emerald-50 px-2 py-1.5 text-left text-sm font-semibold text-emerald-950">
    {!plain && <svg aria-hidden="true" viewBox="-14 -32 28 36" width="36" height="46" onAnimationEnd={() => setAnimate(false)}
      className={`shrink-0 keep-colors ${animate && !quiet ? 'garden-bloom' : ''}`}>
      <ellipse rx="7" ry="2.5" fill="#43846f" />
      <Flower {...bloom} />
    </svg>}
    <span>{detail && 'You did it! '}Task saved. Your island garden grew.</span>
  </p>
}