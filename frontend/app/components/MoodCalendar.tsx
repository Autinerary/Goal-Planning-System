'use client'

import { useEffect, useState } from 'react'
import { CalendarHeart } from 'lucide-react'
import MoodCheckInCard from './MoodCheckInCard'

/**
 * Mood calendar: the last five weeks of "How are you today?" (Riipen Labs,
 * Group 34: "improve the Life Stats toggle and happiness calendar so they are
 * easier to understand and use"). Check-ins were saved and averaged into
 * Happiness, and never shown back. Each day shows its number as well as a
 * colour, so colour is never the only cue. Today's check-in can be made here
 * too: on the Path it only appears after "Show more".
 *
 * Days are the person's own calendar days: the browser sends its time zone
 * and /api/me/life-stats/checkin files each check-in under the local date
 * (it used to be the UTC date, so evenings in the Americas landed on the
 * next day).
 */

const WEEKS = 5
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
/** "YYYY-MM-DD" of a local calendar day. */
function localKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** This browser's time zone, sent so the server files check-ins under the same day this calendar shows. */
function browserZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || ''
  } catch {
    return ''
  }
}

function band(mood: number): { cell: string; word: string } {
  if (mood <= 3) return { cell: 'bg-rose-100 text-rose-900 border-rose-200', word: 'low' }
  if (mood <= 6) return { cell: 'bg-amber-100 text-amber-900 border-amber-200', word: 'middle' }
  return { cell: 'bg-emerald-100 text-emerald-900 border-emerald-200', word: 'good' }
}

export default function MoodCalendar({ owner, onSubmit }: { owner: string; onSubmit: (mood: number, note: string | null) => Promise<void> }) {
  const [moods, setMoods] = useState<Record<string, number> | null>(null)
  const [failed, setFailed] = useState(false)
  const [revision, setRevision] = useState(0)

  // Five whole weeks, Monday to Sunday, ending with this week.
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const todayKey = localKey(today)
  const mondayOffset = (today.getDay() + 6) % 7
  const shownDays = mondayOffset + (WEEKS - 1) * 7 + 1
  // Whole calendar days counted from today (by date, not by 24-hour steps, so a clock change can't skip a day).
  const weeks = Array.from({ length: WEEKS }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => {
      const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (shownDays - 1) + w * 7 + d)
      return { key: localKey(date), date, future: date.getTime() > today.getTime() }
    })
  )

  useEffect(() => {
    const read = new AbortController()
    setFailed(false)
    setMoods(null)
    fetch(`/api/me/life-stats/checkin?days=${shownDays}&tz=${encodeURIComponent(browserZone())}`, {
      cache: 'no-store', credentials: 'include', signal: read.signal, headers: { 'x-hurtle-owner': owner },
    })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j) => {
        if (read.signal.aborted) return
        if (!Array.isArray(j?.checkins) || j.days !== shownDays) throw Error()
        const next: Record<string, number> = {}
        for (const c of j.checkins) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(c.date) || c.date > todayKey || c.date in next
            || !Number.isInteger(c.mood) || c.mood < 1 || c.mood > 10) throw Error()
          next[c.date] = c.mood
        }
        setMoods(next)
      })
      .catch(() => { if (!read.signal.aborted) setFailed(true) })
    return () => read.abort()
  }, [owner, revision, shownDays, todayKey])

  const values = moods ? Object.values(moods) : []
  const average = values.length ? values.reduce((a, b) => a + b, 0) / values.length : null
  const checkedInToday = Boolean(moods && moods[todayKey] != null)

  const submit = async (mood: number, note: string | null) => {
    await onSubmit(mood, note)
    setRevision(value => value + 1)
  }

  return (
    <section aria-labelledby="mood-calendar-heading" className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
      <div className="flex items-center gap-2 mb-1">
        <CalendarHeart className="w-5 h-5 text-pink-600" aria-hidden="true" />
        <h2 id="mood-calendar-heading" className="font-bold text-slate-800">Mood calendar</h2>
      </div>
      <p className="text-sm text-slate-600 mb-4">
        Your answers to “How are you today?” over the last five weeks. Days without a check-in are left blank.
      </p>

      {moods && !checkedInToday && <MoodCheckInCard onSubmit={submit} />}

      {failed && <p role="alert" className="text-sm text-rose-700">Your check-ins could not be loaded just now.{' '}
        <button type="button" className="font-bold underline" onClick={() => setRevision(value => value + 1)}>Try again</button>
      </p>}
      {!moods && !failed && <p className="text-sm text-slate-600">Loading…</p>}

      {moods && (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[300px] table-fixed border-separate" style={{ borderSpacing: '4px' }}>
              <caption className="sr-only">Mood check-ins by day, last five weeks</caption>
              <thead>
                <tr>
                  {WEEKDAYS.map((d) => (
                    <th key={d} scope="col" className="text-xs font-semibold text-slate-600">{d}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {weeks.map((week) => (
                  <tr key={week[0].key}>
                    {week.map(({ key, date, future }) => {
                      const mood = moods[key]
                      const label = date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
                      const b = mood != null ? band(mood) : null
                      return (
                        <td key={key} className="p-0">
                          <div
                            className={`flex h-12 flex-col items-center justify-center rounded-lg border text-center ${
                              b ? b.cell : future ? 'border-transparent bg-transparent text-slate-500' : 'border-dashed border-slate-200 bg-slate-50 text-slate-600'
                            } ${key === todayKey ? 'ring-2 ring-indigo-600 ring-offset-1' : ''}`}
                          >
                            <span aria-hidden="true" className="text-[0.625rem] leading-none">{date.getDate()}</span>
                            <span aria-hidden="true" className="text-base font-bold leading-tight">{mood ?? ''}</span>
                            <span className="sr-only">
                              {label}{key === todayKey ? ' (today)' : ''}: {mood != null ? `mood ${mood} out of 10, ${b!.word}` : future ? 'not yet' : 'no check-in'}
                            </span>
                          </div>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-700">
            <span className="flex items-center gap-1.5"><span aria-hidden="true" className="inline-block h-3 w-3 rounded border border-rose-200 bg-rose-100" />1 to 3</span>
            <span className="flex items-center gap-1.5"><span aria-hidden="true" className="inline-block h-3 w-3 rounded border border-amber-200 bg-amber-100" />4 to 6</span>
            <span className="flex items-center gap-1.5"><span aria-hidden="true" className="inline-block h-3 w-3 rounded border border-emerald-200 bg-emerald-100" />7 to 10</span>
            <span className="flex items-center gap-1.5"><span aria-hidden="true" className="inline-block h-3 w-3 rounded border border-dashed border-slate-300 bg-slate-50" />No check-in</span>
          </div>

          <p className="mt-3 text-sm text-slate-700">
            {values.length === 0
              ? 'No check-ins in the last five weeks yet.'
              : `You checked in on ${values.length} of the last ${shownDays} days. Your average mood was ${average!.toFixed(1)} out of 10.`}
          </p>
        </>
      )}
    </section>
  )
}
