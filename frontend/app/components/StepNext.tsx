'use client'

import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import ChatNext from './ChatNext'
import SourceCards from './SourceCards'
import type { DirectoryResult, NextMove } from '@/lib/chatLookup'
import { placeText, savedLocation } from '@/lib/savedLocation'

/** No saved tools doesn't mean no matching services. Opening the step is
 * read-only; the server resolves its name and town from the signed-in plan. */
export default function StepNext({ milestoneId, step }: { milestoneId: string; step: string }) {
  const who = useAuth().supabaseUser?.id
  const [result, setResult] = useState<{ owner?: string; answer: DirectoryResult | null }>()
  const [next, setNext] = useState<NextMove>()
  useEffect(() => {
    const abort = new AbortController()
    setResult(undefined)
    setNext(undefined)
    async function check() {
      let answer: DirectoryResult | null = null
      if (who) {
        try {
          const response = await fetch('/api/me/path/tools', {
            method: 'POST', cache: 'no-store', signal: abort.signal, headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ milestoneId, owner: who, action: 'preview' }),
          })
          if (!response.ok) throw new Error()
          answer = (await response.json()).answer
        } catch {
          answer = { reply: 'Directory search is unavailable. Please try again.', sources: [] }
        }
      }
      if (abort.signal.aborted) return
      setResult({ owner: who, answer })
      if (answer) { setNext(answer.next); return }
      // Non-service steps still get the local draft and outside directories.
      const [{ nextForStep }, place] = await Promise.all([import('@/lib/search/nextSteps'), who ? savedLocation(who) : null])
      if (!abort.signal.aborted) setNext(nextForStep(step, place ? placeText(place) : ''))
    }
    check().catch(() => {})
    return () => abort.abort()
  }, [milestoneId, step, who])
  if (!result || result.owner !== who) return <p role="status" className="mt-3 text-sm">Checking ResourceHub…</p>
  const { answer } = result
  return <div className="mt-3 space-y-3 text-sm text-slate-700">
    <p role="status" data-phrases>{answer?.reply || 'No saved tools for this step. Try Recommend more, or search ResourceHub in your own words.'}</p>
    {!!answer?.sources.length && <SourceCards cards={answer.sources} />}
    {next && (next.message || next.links.length > 0) && <ChatNext next={next} t={text => text} />}
  </div>
}
