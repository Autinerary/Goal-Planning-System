'use client'

import { useEffect, useRef, useState } from 'react'
import { addDays } from 'date-fns'
import { minutesToTime, occurrencesInRange, startHour, toISODate, type CalendarTask, type PlanTiming } from '@/lib/calendarModel'
import type { suggestedStartHour } from '@/lib/patterns'

/** Only edits the projection rule for untimed plan tasks. No Journal data,
 * copies of tasks, or changes to appointments go to the preferences endpoint. */
export default function TimingReview({ current, suggestion, tasks, afternoon, save, close }: {
  current: PlanTiming
  suggestion: ReturnType<typeof suggestedStartHour>
  tasks: CalendarTask[]
  afternoon: boolean
  save: (timing: PlanTiming) => Promise<boolean>
  close: () => void
}) {
  const [draft, setDraft] = useState<PlanTiming | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const requested = afternoon && !draft
  const timing = draft ?? current
  const chosen = requested ? 'afternoon' : timing.start
  const editing = afternoon || !!draft
  const target = { hour: startHour(chosen, suggestion.hour), breaks: timing.breaks }
  const time = (hour: number) => minutesToTime(hour * 60)
  useEffect(() => { if (editing) heading.current?.focus() }, [editing])

  const today = new Date()
  const preview = (items: CalendarTask[]) => new Map(occurrencesInRange(items, today, addDays(today, 6))
    .filter(o => o.task.flexible && !o.task.completed)
    .map(o => [`${toISODate(o.date)}:${o.task.id}`, o]))
  const before = editing ? preview(tasks) : new Map<string, never>()
  const after = editing ? preview(tasks.map(t => t.flexible ? { ...t, flexible: target } : t)) : new Map<string, never>()
  const ids = [...new Set([...before.keys(), ...after.keys()])].sort()
  function finish() { setDraft(null); if (afternoon) close() }
  async function apply() {
    setBusy(true)
    const ok = await save({ start: chosen, breaks: timing.breaks }).catch(() => false)
    setBusy(false)
    setNote(ok ? 'Timing saved. Choose Automatic to go back to suggestions.' : 'Could not confirm this change. Check your connection and try again.')
    if (ok) finish()
  }
  return <section className="mb-5 space-y-2 rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-sm text-slate-900" aria-label="Flexible task timing">
    <h2 ref={heading} tabIndex={-1} className="font-bold">{editing ? 'Review flexible task times' : `Flexible tasks · from ${time(startHour(current.start, suggestion.hour))}`}</h2>
    {suggestion.peak && <p>{suggestion.peak} had the most completions among {suggestion.count} in the last eight weeks. Automatic suggests {time(suggestion.hour)}; it never suggests overnight work.</p>}
    {!suggestion.peak && suggestion.count > 0 && <p>No clear peak yet. Automatic suggests {time(suggestion.hour)}. Choose a different start if it suits you better.</p>}
    {!editing ? <button className="font-semibold text-indigo-900 underline" onClick={() => { setDraft(current); setNote('') }}>Review times and days off</button> : <>
      <p>Preview for the next seven days. This preference applies to untimed tasks across energy levels, every week. Appointments, imports and times you set stay put.</p>
      <div className="flex flex-wrap gap-3">
        <label className="min-w-0 max-w-full">Start around
          <select className="block max-w-full rounded-lg border border-slate-300 p-2" value={chosen} disabled={busy} onChange={e => setDraft({ ...timing, start: e.target.value as PlanTiming['start'] })}>
            <option value="auto">Automatic ({time(suggestion.hour)})</option><option value="morning">Morning (10:00)</option>
            <option value="afternoon">Afternoon (14:00)</option><option value="evening">Evening (18:00)</option>
          </select>
        </label>
        <label className="min-w-0 max-w-full">Days off for nonessential suggestions
          <select className="block w-full rounded-lg border border-slate-300 p-2" value={timing.breaks} disabled={busy} onChange={e => setDraft({ start: chosen, breaks: e.target.value as PlanTiming['breaks'] })}>
            <option value="none">No automatic days off</option><option value="winter">Dec 25 and Jan 1</option><option value="ontario">Selected Ontario holidays</option>
          </select>
        </label>
      </div>
      {timing.breaks === 'ontario' && <p>Jan 1, Family Day, Victoria Day, July 1, Labour Day, Thanksgiving and Dec 25–26. Other closures and substitute days aren’t included.</p>}
      {ids.length ? <ul className="max-h-56 overflow-y-auto rounded-lg bg-white p-3" aria-label="Timing preview">{ids.map(id => {
        const old = before.get(id), next = after.get(id)
        return <li key={id} className="break-words py-1">{id.slice(0, 10)} · <span translate="no">{(old ?? next)?.task.name}</span>: {old?.conflict ? 'no space' : old?.task.time ?? 'day off'} → {next?.conflict ? 'no space · choose a different day' : next?.task.time ?? 'day off'}{next?.needsReview && !next.conflict && ' · limited space, check this time'}</li>
      })}</ul> : <p>No open flexible tasks in the next seven days. You can still set a preference for later.</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={apply} className="rounded-lg bg-indigo-700 px-4 py-3 font-semibold text-white">{busy ? 'Saving…' : 'Apply timing'}</button>
        <button type="button" disabled={busy} onClick={() => { setNote(''); finish() }} className="px-3 py-2 underline">Cancel</button>
      </div>
    </>}
    <p role="status">{note}</p>
  </section>
}