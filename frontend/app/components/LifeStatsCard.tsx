'use client'

import { useCallback, useEffect, useState } from 'react'
import { Activity } from 'lucide-react'
import { activityFacts } from '@/lib/life-stats/compute'
import type { LifeStatsPayload } from '@/lib/life-stats/loader'
import MoodCheckInCard from './MoodCheckInCard'
import MoodCalendar from './MoodCalendar'

function browserZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || ''
}

/** Path and the full page describe the same evidence. No grade for rest. */
export default function LifeStatsCard({ owner, calendar = false }: { owner: string; calendar?: boolean }) {
  const [payload, setPayload] = useState<LifeStatsPayload | null>(null)
  const [failed, setFailed] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const refresh = useCallback(async (signal?: AbortSignal) => {
    setFailed(false)
    try {
      const response = await fetch(`/api/me/life-stats?tz=${encodeURIComponent(browserZone())}`, {
        cache: 'no-store', signal, headers: { 'x-hurtle-owner': owner },
      })
      if (!response.ok) throw Error()
      const result = await response.json()
      if (!result?.stats || typeof result.checkinPromptedToday !== 'boolean' || !result.asOf) throw Error()
      if (!signal?.aborted) setPayload(result)
    } catch {
      if (!signal?.aborted) {
        setPayload(null)
        setFailed(true)
      }
    }
  }, [owner])
  useEffect(() => {
    const read = new AbortController()
    void refresh(read.signal)
    return () => read.abort()
  }, [refresh])

  async function checkIn(mood: number, note: string | null) {
    const res = await fetch('/api/me/life-stats/checkin', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-hurtle-owner': owner },
      body: JSON.stringify({ mood, note, timeZone: browserZone() }),
    })
    const data = await res.json().catch(() => null)
    if (!res.ok || (!data?.stats && data?.ok !== true)) throw new Error('Could not confirm your check-in. Please try again.')
    setDismissed(true)
    if (data?.stats && data.checkinPromptedToday === true) setPayload(data)
    else await refresh()
  }

  const facts = payload ? activityFacts(payload.stats) : []
  const mood = payload?.stats.happiness
  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900"><Activity aria-hidden="true" className="h-5 w-5 text-emerald-700" />{calendar ? 'Recent activity' : 'Life Stats'}</h2>
        <p className="mt-1 text-sm text-slate-600">This counts what you recorded here, not how you feel. Taking a break carries no penalty.</p>
        {failed ? (
          <p role="alert" className="mt-4 text-sm">Couldn’t load activity. <button className="font-bold underline" onClick={() => refresh()}>Try again</button></p>
        ) : !payload ? <p role="status" className="mt-4 text-sm">Loading activity…</p> : (
          <>
            {facts.length ? (
              <ul className="my-4 grid gap-2 text-sm font-semibold text-slate-800 sm:grid-cols-2">
                {facts.map(fact => <li key={fact} className="rounded-xl bg-slate-50 p-3">{fact}</li>)}
              </ul>
            ) : <p className="my-4 text-sm text-slate-700">No recent activity recorded.</p>}
            {mood?.source === 'checkin' && <p className="mb-2 text-sm text-slate-800">Your average mood check-in over the last 7 days: <strong>{mood.value.toFixed(1)}/10</strong></p>}
            {!calendar && !payload.checkinPromptedToday && !dismissed && <MoodCheckInCard onSubmit={checkIn} onDismiss={() => setDismissed(true)} />}
            <p className="mt-2 text-xs text-slate-600">As of {payload.asOf}</p>
          </>
        )}
      </section>
      {calendar && payload && <MoodCalendar owner={owner} onSubmit={checkIn} />}
    </div>
  )
}