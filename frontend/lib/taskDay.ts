/**
 * Today in a weekly plan, and tricks for its tasks (the Task tab and each
 * task's Task View).
 */

import { keptOnBreak, validTaskId } from './taskIdentity.js'
export { validTaskId }

const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/**
 * A schedule day's weekday: from its date, else its name. A date such as
 * "2026-10-06" is read as that calendar day; `new Date()` would read it as
 * midnight UTC, which is the evening before in the Americas.
 */
export function weekdayOf(day: any): string {
  const s = String(day?.date || '')
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (m) return WEEKDAY[new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getDay()]
  const d = new Date(s)
  return isNaN(d.getTime()) ? String(day?.name || day?.day || '') : WEEKDAY[d.getDay()]
}

/** Today's day in a weekly schedule (the same weekday), else its first day. */
export function todayIn<T>(schedule: T[]): T | undefined {
  const name = WEEKDAY[new Date().getDay()]
  return schedule.find((d) => weekdayOf(d) === name) || schedule[0]
}

type Task = { id?: string; name?: string; title?: string; milestoneId?: string; helperTricks?: unknown;
  estimatedDuration?: number; adjustedDuration?: number; priority?: string; time?: string; startTime?: string; start_time?: string }
type ChecklistTask = { id: string; name: string; helperTricks?: unknown }

/** The detail page and the island must recognise exactly the same saved
 * tasks, including nested legacy steps and energy-specific schedules. */
export function savedPlanTasks(schedule: { tasks?: Task[] }[] | undefined, planning: Task[] | undefined,
  scenarios: Record<string, { days?: { tasks?: Task[] }[] }> | undefined, steps: { id: string; tasks: Task[] }[]) {
  const tasks = new Map<string, Task & { id: string; name: string }>()
  function add(rows?: Task[], milestoneId?: string) {
    if (!Array.isArray(rows)) return
    for (const task of rows) {
      const id = task?.id, name = task?.name || task?.title
      if (!validTaskId(id) || typeof name !== 'string' || !name.trim()) continue
      const previous = tasks.get(id)
      tasks.set(id, { ...task, ...previous, id, name: previous?.name || name,
        milestoneId: previous?.milestoneId || task.milestoneId || milestoneId })
    }
  }
  add(planning)
  for (const step of steps) add(step.tasks, step.id)
  for (const day of Array.isArray(schedule) ? schedule : []) add(day?.tasks)
  for (const scenario of Object.values(scenarios || {})) {
    if (Array.isArray(scenario?.days)) for (const day of scenario.days) add(day?.tasks)
  }
  return tasks
}

/** Tasks and the crew share the calendar's actual plan-task IDs. An index
 * can't identify a repeating task: tomorrow it might tick a different one.
 * User-added calendar events have separate storage and never enter this list. */
export function planTaskLists(schedule: { tasks?: Task[] }[] | undefined, planning: Task[] | undefined,
                              stepTasks: Task[] = [], visible?: Set<string>, dayOff = false) {
  const days = Array.isArray(schedule) ? schedule : []
  const tasks = new Map<string, ChecklistTask>()
  const include = (rows?: Task[]) => {
    if (!Array.isArray(rows)) return
    for (const row of rows) {
      const id = row?.id, name = row?.name || row?.title
      if (!validTaskId(id) || tasks.has(id) || typeof name !== 'string' || !name.trim()) continue
      if (visible && row.milestoneId && !visible.has(row.milestoneId)) continue
      tasks.set(id, { id, name, helperTricks: row.helperTricks })
    }
  }
  const day = todayIn(days)
  if (!dayOff) include(day?.tasks)
  else if (day && weekdayOf(day) === WEEKDAY[new Date().getDay()] && Array.isArray(day.tasks)) {
    include(day.tasks.filter(keptOnBreak))
  }
  const scheduled = tasks.size > 0
  if (!scheduled && !dayOff) include(planning)
  const today = [...tasks.values()].slice(0, scheduled ? 8 : 6)
  include(stepTasks)
  for (const day of days) include(day?.tasks)
  include(planning)
  return { today, week: [...tasks.values()] }
}

/** When a task has no tricks of its own yet: general ones that help many people. */
export const GENERAL_TRICKS = [
  'Start with the smallest first step: just open what you need.',
  'Set a timer for 10 minutes. You can stop when it rings.',
  'Work alongside someone, in person or on a call (body doubling).',
  'Write down where you stopped, so starting again is easy.',
]

/**
 * Today's trick (the team's notes, October 2026: "Today's trick/hack has the
 * tasks, instead of tricks/hacks"): one written for the first task not done
 * yet, else a general one, the same all day.
 */
export function trickForToday(tasks: { name: string; helperTricks?: unknown }[], done: Set<string> | ((t: any) => boolean)): { trick: string; task: string | null } {
  const isDone = typeof done === 'function' ? done : (t: any) => done.has(t.id)
  const next = tasks.find((t) => !isDone(t) && Array.isArray(t.helperTricks) && t.helperTricks.some((x) => typeof x === 'string' && x.trim()))
  if (next) {
    const own = (next.helperTricks as unknown[]).filter((x): x is string => typeof x === 'string' && Boolean(x.trim()))
    return { trick: own[new Date().getDate() % own.length], task: next.name }
  }
  return { trick: GENERAL_TRICKS[new Date().getDate() % GENERAL_TRICKS.length], task: null }
}
