import { confirmedMilestone } from './raceProgress'
import { fetchWithTimeout } from './backendTimeout'
import { occurrencesInRange, oneTimeWhen, weekdayOfISO, type CalendarTask } from './calendarModel'
import type { EditableCalendarTask } from './calendarHistory'
import { journalText, scheduleDraft } from './island/requests.js'
import type { Slot } from './crewTime'
import type { IslandStep } from './islandPlan'
import { cleanStepText, MAX_STEP_NAME, MAX_STEP_DESCRIPTION } from './stepEdits'
import { firstMove } from './stepStart'
import type { Safety } from './aiSafety'

export type CalendarDraft = ReturnType<typeof scheduleDraft> & { kind: 'schedule'; id: string; slot?: Slot }
export type StepDraft = { kind: 'change'; step: IslandStep; name: string; description: string; restore: boolean;
  suggestion?: 'ai' | 'local'; safety?: Safety | null; pathId?: string; generatedAt?: string }
export type Draft = CalendarDraft
  | { kind: 'journal'; text: string; later: boolean }
  | StepDraft
  | { kind: 'finish' | 'undo'; step: IslandStep }
  | { kind: 'task'; id: string; name: string; done: boolean; week: string }

export const noteDraft = (words: string): Draft => ({ kind: 'journal', text: journalText(words), later: false })

export function smallerStep(step: IslandStep, restore = false): StepDraft {
  const original = restore && step.original
  const { name, description } = original || firstMove(step)
  return { kind: 'change', step, restore: !!original, name: name.slice(0, MAX_STEP_NAME), description: description.slice(0, MAX_STEP_DESCRIPTION) }
}

export function calendarRow(draft: CalendarDraft) {
  const { date, time } = oneTimeWhen(draft.date, draft.time)
  const minutes = Number(draft.minutes)
  const name = draft.name.trim()
  // A null or malformed scheduled_date would create a WEEKLY task.
  if (!date || !time || !name || name.length > 200 || !draft.id || draft.id.length > 120 ||
      !/^\d+$/.test(draft.minutes) || minutes < 1 || minutes > 1440) return null
  return {
    client_id: draft.id, name, scheduled_date: date, day: weekdayOfISO(date), time,
    duration_minutes: minutes, duration: `${minutes} min`, priority: 'medium', source: 'You',
  }
}

type Receipt = { message: string; calendar?: EditableCalendarTask }
const calendar = '/api/me/calendar'
const progress = '/api/me/progress'
const notes = '/api/future-notes'

/** Only the explicit review button calls this. An HTTP 200 with an empty or
 * unrelated body is not evidence that the requested change was made. */
export async function saveDraft(draft: Exclude<Draft, { kind: 'task' }>, signal?: AbortSignal, owner?: string): Promise<Receipt> {
  const write = async (url: string, body?: object) => {
    const response = await fetchWithTimeout(url, {
      signal, credentials: 'include', method: body ? 'POST' : 'DELETE',
      headers: { ...(body && { 'Content-Type': 'application/json' }), ...(owner && { 'x-hurtle-owner': owner }) },
      ...(body && { body: JSON.stringify(body) }),
    })
    if (response.status === 409) throw new Error('conflict')
    if (!response.ok) throw new Error('unconfirmed')
    return response.json()
  }
  if (draft.kind === 'schedule') {
    const row = calendarRow(draft)
    if (!row) throw new Error('invalid')
    const receipt = await write(calendar, row)
    const saved = receipt?.task
    if ((owner && receipt?.owner !== owner) || saved?.client_id !== row.client_id || saved.scheduled_date !== row.scheduled_date || saved.name !== row.name ||
        saved.time !== row.time || saved.duration_minutes !== row.duration_minutes || saved.day !== row.day) throw new Error('unconfirmed')
    return {
      message: `Added “${row.name}” to your calendar for ${row.day}, ${row.scheduled_date} at ${row.time} (${row.duration}).`,
      calendar: { id: row.client_id, name: row.name, day: row.day, time: row.time, duration: row.duration, priority: row.priority,
        scheduledDate: row.scheduled_date, durationMinutes: row.duration_minutes, from: row.source, completed: !!saved.completed },
    }
  }
  if (draft.kind === 'journal') {
    const text = draft.text.trim()
    if (!text || text.length > 1000) throw new Error('invalid')
    const { note } = await write(notes, { kind: 'note', body: text, later: draft.later })
    if (!note?.id || note.kind !== 'note' || note.body !== text) throw new Error('unconfirmed')
    return { message: 'Saved privately in Journal → Quick Note to Self.' }
  }
  const milestoneId = draft.step.id
  if (!milestoneId || milestoneId !== milestoneId.trim() || milestoneId.length > 120) throw new Error('invalid')
  if (draft.kind === 'change') {
    const edit = draft.restore ? draft.step.original : cleanStepText(draft.name, draft.description)
    if (!edit || 'error' in edit) throw new Error('invalid')
    const expected = owner ? { pathId: draft.pathId, generatedAt: draft.generatedAt, before: { name: draft.step.name, description: draft.step.description } } : {}
    const saved = await write('/api/me/path/step', { milestoneId, ...expected, ...(draft.restore ? { action: 'restore' } : edit) })
    if ((owner && (saved?.owner !== owner || saved.milestoneId !== milestoneId || (draft.pathId && saved.pathId !== draft.pathId))) ||
      saved?.name !== edit.name || saved.description !== edit.description || saved.edited !== !draft.restore) throw new Error('unconfirmed')
    return { message: `${draft.restore ? 'Restored' : 'Saved'} “${saved.name}”. Your progress hasn’t changed.` }
  }
  const finish = draft.kind === 'finish'
  const saved = finish ? await write(progress, { milestone_id: milestoneId, kind: 'completed' })
    : await write(`${progress}?milestone_id=${encodeURIComponent(milestoneId)}&kind=completed`)
  if (saved?.ok !== true || (owner && !confirmedMilestone(saved, owner, milestoneId))) throw new Error('unconfirmed')
  const action = saved.changed === false ? (finish ? 'Already done' : 'Already open') : (finish ? 'Marked done' : 'Reopened')
  return { message: `${action}: ${draft.step.name}.` }
}

/** A note or a task as it was written, and for a task its date and time, and whether it is done. */
export type Listed = { text: string; when?: string; done?: boolean }

/** These lists are rendered locally, never added to the conversation sent to AI. */
export async function readList(kind: 'agenda' | 'notes', signal: AbortSignal, today = new Date()): Promise<Listed[]> {
  const res = await fetchWithTimeout(kind === 'agenda' ? calendar : notes, { credentials: 'include', cache: 'no-store', signal })
  if (!res.ok) throw new Error('unavailable')
  const data = await res.json()
  if (kind === 'notes') {
    if (data?.available === false || !Array.isArray(data?.notes)) throw new Error('unavailable')
    return data.notes.filter((n: { kind: string }) => n.kind === 'note').slice(0, 10).map((n: { body: string }) => ({ text: n.body }))
  }
  if (!Array.isArray(data?.tasks)) throw new Error('unavailable')
  const tasks: CalendarTask[] = data.tasks.map((row: Record<string, unknown>) => ({
    id: row.client_id, name: row.name, day: row.day, time: row.time, scheduledDate: row.scheduled_date,
    priority: row.priority, durationMinutes: row.duration_minutes, completed: row.completed,
  }))
  const end = new Date(today)
  end.setDate(today.getDate() + 6)
  return occurrencesInRange(tasks, today, end).map(({ task, date }) => ({
    text: task.name, done: !!task.completed,
    when: `${date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} · ${task.time}`,
  }))
}