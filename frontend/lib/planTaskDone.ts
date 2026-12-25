// Plan tasks (the ones the agents scheduled) that someone ticked off, in the
// calendar, the task list or a task's own page. They used to be kept only in
// memory, so leaving the calendar and coming back undid every tick (Riipen
// Labs, Group 34: "Calendar resets"). Saved with the person's preferences
// (profiles.preferences.planTaskDone, and this browser), as the Monday of the
// week each was ticked: plan tasks repeat every week, so a tick counts for the
// week it was made in. Tasks people add themselves keep their own completed
// flag in calendar_tasks.

import { validTaskId } from './taskIdentity.js'

export type PlanTaskDone = Record<string, string>

const KEEP_WEEKS = 8

/** The Monday of `date`'s week, in local time, as YYYY-MM-DD. */
export function weekKey(date: Date = new Date()): string {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** The plan tasks done this week, as a set of ids. */
export function doneThisWeek(done: PlanTaskDone | undefined, now: Date = new Date()): Set<string> {
  const week = weekKey(now)
  return new Set(Object.entries(done || {}).filter(([, w]) => w === week).map(([id]) => id))
}

/** Tick or untick one task for this week, dropping ticks older than eight weeks. */
export function togglePlanTaskDone(done: PlanTaskDone | undefined, id: string, now: Date = new Date()): PlanTaskDone {
  const week = weekKey(now)
  const oldest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - KEEP_WEEKS * 7)
  const next: PlanTaskDone = {}
  for (const [taskId, w] of Object.entries(done || {})) {
    if (taskId !== id && w >= weekKey(oldest)) next[taskId] = w
  }
  if ((done || {})[id] !== week) next[id] = week
  return next
}

/**
 * When plan tasks were ticked, for the Calendar's Analysis (Odosa, October
 * 2026: "your daily, weekly & monthly patterns, as well as your best
 * day(s)"): the local date, then the hour, then how many. A tick above only
 * keeps its week, which can't say which day or what time. Kept from 20
 * October 2026, for half a year.
 */
export type DoneHours = Record<string, Record<string, number>>
/** Each ticked task's date and hour ('YYYY-MM-DD@H'), so unticking takes back the right one. */
export type PlanTaskAt = Record<string, string>

const KEEP_HOUR_DAYS = 183
const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/**
 * Tick or untick a plan task: its week (as togglePlanTaskDone), and when it
 * was done. Returns the preferences to save, and whether it is now done.
 */
export function tickPlanTask(
  prefs: { planTaskDone?: PlanTaskDone; doneHours?: DoneHours; planTaskAt?: PlanTaskAt },
  id: string,
  now: Date = new Date(),
): { planTaskDone: PlanTaskDone; doneHours: DoneHours; planTaskAt: PlanTaskAt; done: boolean } {
  const wasDone = doneThisWeek(prefs.planTaskDone, now).has(id)
  const planTaskDone = togglePlanTaskDone(prefs.planTaskDone, id, now)
  const oldest = dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - KEEP_HOUR_DAYS))
  const doneHours: DoneHours = {}
  for (const [day, hours] of Object.entries(prefs.doneHours || {})) {
    if (day >= oldest && hours && typeof hours === 'object') doneHours[day] = { ...hours }
  }
  const planTaskAt: PlanTaskAt = {}
  for (const [taskId, at] of Object.entries(prefs.planTaskAt || {})) {
    if (planTaskDone[taskId] && typeof at === 'string') planTaskAt[taskId] = at
  }
  if (!wasDone) {
    const day = dayOf(now)
    const hour = String(now.getHours())
    doneHours[day] = { ...(doneHours[day] || {}), [hour]: (Number(doneHours[day]?.[hour]) || 0) + 1 }
    planTaskAt[id] = `${day}@${hour}`
  } else {
    const at = (prefs.planTaskAt || {})[id]
    const [day, hour] = typeof at === 'string' ? at.split('@') : []
    const count = Number(doneHours[day]?.[hour]) || 0
    if (count > 1) doneHours[day] = { ...doneHours[day], [hour]: count - 1 }
    else if (count === 1) {
      const { [hour]: _gone, ...rest } = doneHours[day]
      if (Object.keys(rest).length) doneHours[day] = rest
      else delete doneHours[day]
    }
    delete planTaskAt[id]
  }
  return { planTaskDone, doneHours, planTaskAt, done: !wasDone }
}

export type WeeklyProgress = { planTaskDone: PlanTaskDone; planTaskAt: PlanTaskAt; doneHours: DoneHours }
export type TaskChange = { id: string; done: boolean; week: string; offset: number } | { reset: true }

export function taskChange(id: string, done: boolean, now = new Date()): TaskChange {
  return { id, done, week: weekKey(now), offset: now.getTimezoneOffset() }
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function calendarDay(day: unknown) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false
  const date = new Date(`${day}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(day)
}

const hour = /^(?:[0-9]|1[0-9]|2[0-3])$/

/** Only read these three fields from the account. Absent in an older profile
 * means no ticks; an invalid response is not an empty checklist. */
export function weeklyProgress(source: unknown): WeeklyProgress | null {
  if (!record(source)) return null
  const { planTaskDone = {}, planTaskAt = {}, doneHours = {} } = source
  if (!record(planTaskDone) || !record(planTaskAt) || !record(doneHours) ||
    !Object.values(planTaskDone).every(w => calendarDay(w) && new Date(`${w}T00:00:00Z`).getUTCDay() === 1) ||
    !Object.values(planTaskAt).every(at => typeof at === 'string' && calendarDay(at.slice(0, 10)) && at[10] === '@' && hour.test(at.slice(11))) ||
    !Object.entries(doneHours).every(([day, hours]) => calendarDay(day) && record(hours) &&
      Object.entries(hours).every(([key, count]) => hour.test(key) && typeof count === 'number' && Number.isSafeInteger(count) && count > 0))) return null
  return { planTaskDone, planTaskAt, doneHours } as WeeklyProgress
}

/** Apply the requested state, not a blind toggle, to the freshly read row.
 * The server supplies the instant; the device supplies its local UTC offset. */
export function applyTaskChange(source: unknown, change: TaskChange, now = new Date()) {
  if (!change || typeof change !== 'object' || Array.isArray(change)) return null
  if ('reset' in change) return change.reset === true && Object.keys(change).length === 1 ? { progress: weeklyProgress({})!, changed: true } : null
  const { id, done, offset, week } = change
  const current = weeklyProgress(source)
  if (!current || !validTaskId(id) ||
    typeof done !== 'boolean' || !Number.isInteger(offset) || Math.abs(offset) > 840) return null
  const local = new Date(now.getTime() - offset * 60_000)
  const at = new Date(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), local.getUTCHours())
  if (weekKey(at) !== week) return null
  if ((current.planTaskDone[id] === week) === done) return { progress: current, changed: false }
  const { planTaskDone, doneHours, planTaskAt } = tickPlanTask(current, id, at)
  return { progress: { planTaskDone, doneHours, planTaskAt }, changed: true }
}

/** A redelivered request may confirm the state but cannot earn a second celebration. */
export function taskReceipt(body: unknown, owner: string, change: TaskChange) {
  if (!owner || !record(body) || body.owner !== owner || typeof body.taskChanged !== 'boolean' ||
      !record(body.preferences) || !record(body.preferences.planTaskDone) || !record(body.preferences.planTaskAt) || !record(body.preferences.doneHours)) return null
  const progress = weeklyProgress(body.preferences)
  if (!progress) return null
  if ('reset' in change) {
    if (Object.values(progress).some(map => Object.keys(map).length)) return null
  } else if (body.taskId !== change.id || body.week !== change.week ||
      (progress.planTaskDone[change.id] === change.week) !== change.done) return null
  else if (body.taskChanged && change.done) {
    const [day, key] = (progress.planTaskAt[change.id] || '').split('@')
    if (weekKey(new Date(`${day}T12:00:00`)) !== change.week || !progress.doneHours[day]?.[key]) return null
  }
  return { progress, changed: body.taskChanged }
}
