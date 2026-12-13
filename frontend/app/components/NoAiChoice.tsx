'use client'

import { useState } from 'react'
import { usePreferences } from '../context/usePreferences'
import { noAiOn } from '@/lib/noAi'

/**
 * No-AI mode (lib/noAi.ts), offered in setup where the first AI work would
 * happen: the plan is written from the goal. Settings alone would be too late
 * for someone who never wants their words sent to a model. The same switch as
 * Settings', kept with the account; if it doesn't save, it says so and stays off.
 */
export default function NoAiChoice() {
  const { prefs, update } = usePreferences()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const on = noAiOn(prefs)

  async function choose(next: boolean) {
    setBusy(true)
    setFailed(false)
    const saved = await update({ noAi: next })
    if (!saved) {
      await update({ noAi: !next })
      setFailed(true)
    }
    setBusy(false)
  }

  const link = 'font-medium text-indigo-800 underline underline-offset-2 hover:text-indigo-950 disabled:opacity-60'
  return (
    <p className="mt-4 text-sm text-slate-800" data-no-ai-choice role="status">
      {on ? (
        <>
          No-AI mode is on: your plan will come from our templates, and nothing you type is sent to an AI model.{' '}
          <button type="button" onClick={() => choose(false)} disabled={busy} className={link}>Use AI after all</button>
        </>
      ) : (
        <>
          Your plan is written with AI from your goal.{' '}
          <button type="button" onClick={() => choose(true)} disabled={busy} className={link}>Make my plan without AI</button>
        </>
      )}
      {failed && <span className="mt-1 block text-red-800">That didn’t save, so nothing changed. Check your connection and try again.</span>}
    </p>
  )
}
