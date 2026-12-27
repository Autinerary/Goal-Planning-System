import { addDays } from 'date-fns'
import { fetchWithTimeout } from './backendTimeout'
import { occurrencesInRange, oneTimeWhen, parseDurationString, planTiming, startHour, toISODate, WEEKDAYS, type CalendarTask, type PlanTiming } from './calendarModel'
import { planDay, withPlanTasks, type PlanDay } from './calendarPlan'
import { openSlot, type scheduleDraft } from './island/requests.js'
import { bucketsFrom, suggestedStartHour } from './patterns'
import { readCompletedProgress } from './raceProgress'
import { validTaskId } from './taskDay'
import { energyToday, ENERGY_KEY } from './todayView'

type Options = {
  owner: string; signal: AbortSignal; timing?: PlanTiming; schedule?: PlanDay[]
  scenarios?: Record<string, { days?: PlanDay[] }>; doneHours?: Record<string, Record<string, number>>
}
type Values = ReturnType<typeof scheduleDraft>
export type Slot = ReturnType<typeof openSlot>['slot'] | 'unavailable'

function personal(row: Record<string, unknown>): CalendarTask {
  const { client_id: id, day, scheduled_date: date } = row
  const time = typeof row.time === 'string' && /^((?:[01]?\d|2[0-3]):[0-5]\d)(?::[0-5]\d)?$/.exec(row.time)?.[1]
  const duration = row.duration_minutes ?? parseDurationString(typeof row.duration === 'string' ? row.duration : null)
  if (!validTaskId(id) || !time || (date == null ? !WEEKDAYS.some(d => d === day) : typeof date !== 'string' || !oneTimeWhen(date, null).date) ||
      (duration != null && (typeof duration !== 'number' || !Number.isInteger(duration) || duration < 1 || duration > 1440))) {
    throw new Error('Incomplete calendar')
  }
  return { id, name: '', day: String(day || ''), time, priority: 'medium', scheduledDate: typeof date === 'string' ? date : null, durationMinutes: duration ?? null }
}

/** Read only the current account's calendar. No task text, user prompt or schedule goes to the model or directory. */
export async function proposeTime(draft: Values, options: Options, at?: Date): Promise<Values & { slot: Slot }> {
  const { owner, signal, scenarios, schedule, doneHours } = options
  const unavailable = { ...draft, time: '', slot: 'unavailable' as const }
  const minutes = Number(draft.minutes)
  if (!owner || !draft.freeTime || !oneTimeWhen(draft.date, null).date || !Number.isInteger(minutes) || minutes < 1 || minutes > 1440) return unavailable
  try {
    const res = await fetchWithTimeout('/api/me/calendar', { credentials: 'include', cache: 'no-store', signal }, 10000)
    if (!res.ok) return unavailable
    const data = await res.json()
    if (data?.owner !== owner || !Array.isArray(data.tasks) || signal.aborted) return unavailable
    const tasks: CalendarTask[] = data.tasks.map(personal)
    const now = at ?? new Date()
    let energy = null
    try { energy = energyToday(localStorage.getItem(ENERGY_KEY), now) } catch { /* Calendar defaults to balanced. */ }
    const days = scenarios?.[`${energy || 'average'}_case`]?.days ?? schedule ?? []
    const timing = planTiming(options.timing)
    let hour = startHour(timing.start, 9)
    if (timing.start === 'auto' && days.some(d => planDay(d, hour, timing.breaks).tasks.some(t => t.flexible))) {
      const { dates } = await readCompletedProgress(owner, signal)
      const ownDone = data.tasks.flatMap((r: { completed?: boolean; completed_at?: string }) => r.completed && r.completed_at ? [new Date(r.completed_at)] : [])
      hour = suggestedStartHour(bucketsFrom({ doneHours, ownDone, milestonesDone: dates }), energy === 'worst', now).hour
    }
    const all = withPlanTasks(tasks, days.map(d => planDay(d, hour, timing.breaks)))
    const date = new Date(`${draft.date}T12:00:00`)
    // Include the previous day's overnight bookings and tomorrow for a clearly marked alternative.
    const busy = occurrencesInRange(all, addDays(date, -1), addDays(date, 1)).map(o => ({
      date: toISODate(o.date), start: o.startMinutes, end: o.startMinutes + o.durationMinutes,
    }))
    const checked = at ?? new Date()
    if (signal.aborted || draft.date < toISODate(checked)) return unavailable
    return { ...draft, ...openSlot(draft.date, minutes, busy, checked) }
  } catch { return unavailable }
}