'use client'

import { AlertCircle } from 'lucide-react'
import CommonMistakes from '@/app/components/CommonMistakes'
import { guidanceSource, type StepGuidance } from '@/lib/guidanceData'

/**
 * The same advice as the Race view's Avoidance notes. This is not a ranking.
 * CommonMistakes below it separately shows measured reflection results when available.
 */
export default function TopMistakes({
  milestoneId,
  guidance,
  loading = false,
  failed = false,
  why = null,
  className = '',
}: {
  milestoneId: string
  guidance: StepGuidance | null
  loading?: boolean
  failed?: boolean
  /** Why it wasn't written, when it's the person's own model that wasn't ready (lib/useMilestoneGuidance.ts). */
  why?: string | null
  className?: string
}) {
  const headingId = `top-mistakes-${milestoneId}`
  return (
    <section aria-labelledby={headingId} className={`rounded-xl border border-slate-200 border-l-4 border-l-amber-600 bg-white p-4 ${className}`} data-top-mistakes>
      <h2 id={headingId} className="flex items-center gap-2 text-lg font-bold text-slate-900">
        <AlertCircle className="h-5 w-5 shrink-0 text-amber-800" aria-hidden="true" />
        What to watch for
      </h2>
      {guidance ? (
        <>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-slate-800 marker:text-amber-800">
            {guidance.avoid.map(item => <li key={item}>{item}</li>)}
          </ul>
          <p className="mt-3 text-sm text-slate-600">{guidanceSource(guidance)}</p>
        </>
      ) : loading ? (
        <p className="mt-2 text-sm text-slate-600" role="status">Loading guidance…</p>
      ) : (
        <p className="mt-2 text-sm text-slate-600">{failed ? why || 'Guidance couldn’t load. Try again later.' : 'No guidance for this step yet.'}</p>
      )}
      <CommonMistakes milestoneId={milestoneId} />
    </section>
  )
}
