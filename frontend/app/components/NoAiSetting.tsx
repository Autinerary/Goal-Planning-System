'use client'

import { useState } from 'react'
import { ShieldOff } from 'lucide-react'
import { usePreferences } from '../context/usePreferences'
import { NO_AI_CHANGES, noAiOn } from '@/lib/noAi'

/**
 * Settings' No-AI mode switch (lib/noAi.ts): "a toggle that no information is
 * going through the AI" (the team, December 2026). It is kept with the
 * account, because the servers are what enforce it: if the change doesn't
 * reach the account, the switch goes back and says so, never showing "on"
 * for something that isn't.
 */
export default function NoAiSetting() {
  const { prefs, update } = usePreferences()
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const on = noAiOn(prefs)

  async function choose(next: boolean) {
    setSaving(true)
    setNote('')
    const saved = await update({ noAi: next })
    if (!saved) {
      // Back to what the account still has.
      await update({ noAi: !next })
      setNote('That didn’t reach your account, so nothing changed. Check your connection and try again.')
    } else {
      setNote(next
        ? 'No-AI mode is on. Nothing you type or have saved is sent to an AI model from now on.'
        : 'No-AI mode is off. AI is used again where the app says so.')
    }
    setSaving(false)
  }

  return (
    <section id="no-ai" aria-labelledby="no-ai-heading" className="mb-6 scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm" data-no-ai-setting>
      <h2 id="no-ai-heading" className="flex items-center gap-2 text-xl font-bold">
        <ShieldOff className="h-5 w-5 text-slate-700" aria-hidden="true" /> AI
      </h2>
      <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-4 text-sm text-slate-700">
        <input type="checkbox" className="mt-0.5 h-4 w-4" checked={on} disabled={saving} onChange={(e) => choose(e.target.checked)} />
        <span>
          <span className="block font-semibold text-slate-800">No-AI mode</span>
          <span className="mt-0.5 block text-slate-700">
            Nothing you type or have saved is sent to an AI model: ours, another company’s, or one on your own device.
            Everything still works, without AI.
          </span>
        </span>
      </label>
      <p className="mt-2 min-h-[1.25rem] text-sm text-slate-800" role="status" data-no-ai-note>{note}</p>
      <details className="mt-1">
        <summary className="cursor-pointer text-sm font-medium text-indigo-800 underline underline-offset-2">What changes in No-AI mode</summary>
        <ul className="mt-3 space-y-2 text-sm text-slate-800">
          {NO_AI_CHANGES.map((c) => (
            <li key={c.title}><span className="font-semibold text-slate-900">{c.title}.</span> {c.text}</li>
          ))}
        </ul>
        <p className="mt-3 text-sm text-slate-700">
          What an AI model already wrote, such as a plan made earlier, stays as it is. Turning this on doesn’t delete anything except your place in “people like you” matching.
        </p>
      </details>
    </section>
  )
}
