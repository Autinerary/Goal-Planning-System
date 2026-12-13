'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { ShieldOff } from 'lucide-react'
import { useNoAi } from '@/lib/useNoAi'
import { NO_AI_NOTE } from '@/lib/noAi'

/**
 * A page that is all AI (the assistant, My agents, the model tools, reading a
 * pasted list), in No-AI mode (lib/noAi.ts): says why it is off and where to
 * turn it back on, in place of the page. Everyone else sees the page.
 */
export default function NoAiGate({ title, needs, children }: { title: string; needs: string; children: ReactNode }) {
  const noAi = useNoAi()
  if (!noAi) return <>{children}</>
  return (
    <div className="mx-auto max-w-2xl px-4 py-12" data-no-ai-gate>
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
          <ShieldOff className="h-5 w-5 text-slate-700" aria-hidden="true" />
          {title}
        </h1>
        <p className="mt-3 text-slate-800">{NO_AI_NOTE} {needs}</p>
        <p className="mt-3 text-slate-800">
          Your plan, calendar, journal and ResourceHub all work without it.
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          <Link href="/profile/settings#no-ai" className="inline-flex min-h-[2.75rem] items-center rounded-lg bg-indigo-700 px-4 font-semibold text-white hover:bg-indigo-800">
            Open Settings
          </Link>
          <Link href="/path" className="inline-flex min-h-[2.75rem] items-center rounded-lg border border-slate-400 bg-white px-4 font-semibold text-slate-900 hover:bg-slate-50">
            Back to my plan
          </Link>
        </div>
      </div>
    </div>
  )
}

/** One line where a small AI feature would be (goal ideas, photo import). */
export function NoAiLine({ what }: { what: string }) {
  return (
    <p className="text-sm text-slate-700" data-no-ai-line>
      {what} is off in No-AI mode.{' '}
      <Link href="/profile/settings#no-ai" className="font-medium text-indigo-800 underline underline-offset-2">Settings</Link>
    </p>
  )
}
