import {
  addDays, eachDayOfInterval, endOfMonth, endOfWeek,
  format, isSameDay, parseISO, startOfMonth, startOfWeek,
} from 'date-fns'

/**
 * The calendar's data model, now that tasks can carry real dates.
 *
 * Two kinds of task coexist here, and both are legitimate:
 *
 *   recurring  scheduledDate === null, repeats every week on `day`. This is
 *              what the path-planning agents actually produce — the backend's
 *              schedule[] is a weekly template keyed by day name, with no
 *              dates anywhere in it.
 *   dated      scheduledDate set — a one-time task on an actual date.
 *
 * Everything the views render goes through occurrencesInRange(), so neither
 * kind is a special case at the UI layer.
 */

export const WEEKDAYS = [
  'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday',
] as const

export interface CalendarTask {
  id: string
  name: string
  /** Weekday name — used when scheduledDate is null. */
  day: string
  /** 'HH:MM', 24-hour. */
  time: string
  /** ISO yyyy-mm-dd, or null for a weekly recurring task. */
  scheduledDate: string | null
  durationMinutes: number | null
  priority: string
  source?: string
  completed?: boolean
  /** Unlike personal bookings, a tick on a plan task belongs to one week. */
  completedWeek?: string
  /** Only untimed plan suggestions. Never set on imports, bookings or drag overrides. */
  flexible?: { hour: number; breaks: PlanTiming['breaks'] }
}

export interface PlanTiming {
  start: 'auto' | 'morning' | 'afternoon' | 'evening'
  breaks: 'winter' | 'ontario' | 'none'
}

export function planTiming(raw?: PlanTiming): PlanTiming {
  return {
    start: raw?.start === 'morning' || raw?.start === 'afternoon' || raw?.start === 'evening' ? raw.start : 'auto',
    breaks: raw?.breaks === 'winter' || raw?.breaks === 'ontario' ? raw.breaks : 'none',
  }
}

export function startHour(start: PlanTiming['start'], automatic: number) {
  return start === 'auto' ? automatic : { morning: 10, afternoon: 14, evening: 18 }[start]
}

/** Optional plan breaks, not school closure or statutory entitlement claims. */
export function planBreak(date: Date, mode: PlanTiming['breaks']) {
  if (mode !== 'winter' && mode !== 'ontario') return false
  const month = date.getMonth() + 1
  const day = date.getDate()
  if ((month === 12 && day === 25) || (month === 1 && day === 1)) return true
  if (mode !== 'ontario') return false
  if ((month === 7 && day === 1) || (month === 12 && day === 26)) return true
  return date.getDay() === 1 && ((month === 2 && day >= 15 && day <= 21) || (month === 5 && day >= 18 && day <= 24) ||
    (month === 9 && day <= 7) || (month === 10 && day >= 8 && day <= 14))
}

/** One task on one specific day — what a grid cell actually draws. */
export interface Occurrence {
  task: CalendarTask
  date: Date
  /** Minutes from midnight, for positioning on a time grid. */
  startMinutes: number
  durationMinutes: number
  /** True when this came from a weekly template rather than a real date. */
  recurring: boolean
  needsReview?: boolean
  conflict?: boolean
}

/** Default block length when a task has no parsed duration. 30 minutes is the
 *  smallest slot the grid draws, so this is the minimum honest footprint —
 *  not a guess at how long the task really takes. */
export const DEFAULT_DURATION_MINUTES = 30

export function parseTimeToMinutes(time: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec((time || '').trim())
  if (!m) return 9 * 60
  const h = Math.min(23, Math.max(0, Number(m[1])))
  const min = Math.min(59, Math.max(0, Number(m[2])))
  return h * 60 + min
}

export function minutesToTime(mins: number): string {
  const clamped = Math.max(0, Math.min(24 * 60 - 1, Math.round(mins)))
  const h = Math.floor(clamped / 60)
  const m = clamped % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/**
 * Parse the legacy human-readable duration string ('1 hr', '30 min').
 * Returns null rather than a fallback, so callers can tell "unknown length"
 * apart from "genuinely 30 minutes".
 */
export function parseDurationString(duration?: string | null): number | null {
  if (!duration) return null
  const s = duration.trim().toLowerCase()
  const combined = /^(\d+)\s*hrs?\s+(\d+)\s*min$/.exec(s)
  if (combined) return Number(combined[1]) * 60 + Number(combined[2])
  const hoursHalf = /^(\d+)\s*\.\s*5\s*(hr|hrs|hour|hours)$/.exec(s)
  if (hoursHalf) return Number(hoursHalf[1]) * 60 + 30
  const hours = /^(\d+)\s*(hr|hrs|hour|hours)$/.exec(s)
  if (hours) return Number(hours[1]) * 60
  const mins = /^(\d+)\s*(min|mins|minute|minutes)$/.exec(s)
  if (mins) return Number(mins[1])
  return null
}

/**
 * One week's occurrence of a weekly task, moved on its own (dragged on Time
 * Blocks): a one-time copy whose id says which task and which date it stands
 * in for, "<task id>~<yyyy-mm-dd>". The weekly task stays as it is, every
 * other week; on that one date it isn't drawn, the copy is. Dragging one
 * occurrence used to turn the whole weekly task into a one-time task, so it
 * left every other week (bug audit, 17 November 2026).
 */
export const movedOccurrenceId = (taskId: string, dateISO: string) => `${taskId}~${dateISO}`

/** Every occurrence of every task that falls inside [from, to], inclusive. */
export function occurrencesInRange(
  tasks: CalendarTask[],
  from: Date,
  to: Date
): Occurrence[] {
  const days = eachDayOfInterval({ start: from, end: to })
  const out: Occurrence[] = []
  // Occurrences moved on their own: their copies' ids.
  const ids = new Set(tasks.map((task) => task.id))

  for (const task of tasks) {
    const duration = task.durationMinutes ?? DEFAULT_DURATION_MINUTES
    const startMinutes = parseTimeToMinutes(task.time)

    if (task.scheduledDate) {
      // A real date: exactly one occurrence, and only if it's in view.
      const d = parseISO(task.scheduledDate)
      if (days.some((day) => isSameDay(day, d))) {
        out.push({ task, date: d, startMinutes, durationMinutes: duration, recurring: false })
      }
      continue
    }

    // Weekly template: one occurrence per matching weekday in the range,
    // except a date whose occurrence was moved on its own (its copy is drawn).
    for (const day of days) {
      if (WEEKDAYS[day.getDay()] === task.day && !ids.has(movedOccurrenceId(task.id, toISODate(day)))) {
        if (task.flexible && task.priority !== 'essential' && planBreak(day, task.flexible.breaks)) continue
        const occurrence = task.completedWeek ? { ...task, completed: task.completedWeek === toISODate(startOfWeek(day, MONDAY)) } : task
        out.push({ task: occurrence, date: day, startMinutes, durationMinutes: duration, recurring: true })
      }
    }
  }

  // Allocate around fixed blocks on the actual date, not on the template's
  // original week. Keep the original id, so a different time isn't a new tick.
  for (const day of days) {
    const items = out.filter(o => isSameDay(o.date, day))
    const reserved = items.filter(o => !o.recurring || !o.task.flexible)
    for (const occ of items) {
      const timing = occ.task.flexible
      if (!timing || !occ.recurring) continue
      const free = (start: number) => reserved.every(block => start >= block.startMinutes + block.durationMinutes + 15 ||
        start + occ.durationMinutes + 15 <= block.startMinutes)
      let start = timing.hour * 60
      const last = 22 * 60 - occ.durationMinutes
      while (start <= last && !free(start)) start += 15
      if (start > last) {
        // A packed evening must not turn into a midnight task. Flag a fallback
        // for review instead of hiding the task or displacing an appointment.
        occ.needsReview = true
        start = Math.min(last, timing.hour * 60 - 15)
        while (start >= 8 * 60 && !free(start)) start -= 15
        if (start < 8 * 60) {
          occ.conflict = true
          start = timing.hour * 60
        }
      }
      occ.startMinutes = start
      occ.task = { ...occ.task, time: minutesToTime(start) }
      if (!occ.conflict) reserved.push(occ)
    }
  }
  return out.sort((a, b) =>
    a.date.getTime() - b.date.getTime() || a.startMinutes - b.startMinutes
  )
}

/**
 * Whether a task shows under this weekday in the weekly views (list and time
 * blocks), which have no dates: every week when it has none, otherwise only
 * in the week it falls in. A meeting booked from ResourceHub for a Tuesday
 * three weeks out is not on this Tuesday.
 */
export function showsThisWeek(task: { scheduledDate?: string | null }, dayName: string, today = new Date()): boolean {
  if (!task.scheduledDate) return true
  const index = (WEEKDAYS as readonly string[]).indexOf(dayName)
  if (index < 0) return false
  return format(addDays(startOfWeek(today), index), 'yyyy-MM-dd') === task.scheduledDate
}

/**
 * Weeks run Monday to Sunday, as everywhere else in the app (the weekday
 * lists, and plan-task ticks, which count for the week from its Monday). They
 * started on Sunday here, so a week's Sunday belonged to the week before.
 */
const MONDAY = { weekStartsOn: 1 } as const

/** The grid a month view draws, whole weeks, including leading/trailing days. */
export function monthGridDays(month: Date): Date[] {
  return eachDayOfInterval({
    start: startOfWeek(startOfMonth(month), MONDAY),
    end: endOfWeek(endOfMonth(month), MONDAY),
  })
}

export function weekDays(anyDayInWeek: Date): Date[] {
  const start = startOfWeek(anyDayInWeek, MONDAY)
  return Array.from({ length: 7 }, (_, i) => addDays(start, i))
}

export const toISODate = (d: Date) => format(d, 'yyyy-MM-dd')

/**
 * A suggestion's own day and time, from its link (?date=YYYY-MM-DD&time=HH:MM: Stream's tasks, lib/stream.ts), kept
 * only when they are a real day and a real time. With a day, "Add to Calendar" adds it once, on that day, instead of
 * every week.
 */
export function oneTimeWhen(date: string | null | undefined, time: string | null | undefined): { date: string | null; time: string | null } {
  let day: string | null = null
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || '')
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
    if (d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3])) day = date as string
  }
  return { date: day, time: /^([01]\d|2[0-3]):[0-5]\d$/.test(time || '') ? (time as string) : null }
}

/** The weekday of a YYYY-MM-DD day, read as a calendar day (not midnight UTC, the evening before in the Americas). */
export function weekdayOfISO(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return format(new Date(y, m - 1, d), 'EEEE')
}

/** Overlapping blocks share the column width, the way GCal lays out a clash. */
export function layoutDayColumn(occurrences: Occurrence[]): Array<Occurrence & { lane: number; lanes: number }> {
  const sorted = [...occurrences].sort((a, b) => a.startMinutes - b.startMinutes)
  const laid: Array<Occurrence & { lane: number; lanes: number }> = []
  // Groups of mutually-overlapping events; every member gets the same `lanes`
  // count so their widths add up to exactly one column.
  let group: Array<Occurrence & { lane: number; lanes: number }> = []
  let groupEnd = -1

  const flush = () => {
    const lanes = group.reduce((m, g) => Math.max(m, g.lane + 1), 0)
    group.forEach((g) => { g.lanes = lanes; laid.push(g) })
    group = []
    groupEnd = -1
  }

  for (const occ of sorted) {
    const end = occ.startMinutes + occ.durationMinutes
    if (group.length > 0 && occ.startMinutes >= groupEnd) flush()

    const taken = new Set(
      group.filter((g) => g.startMinutes + g.durationMinutes > occ.startMinutes).map((g) => g.lane)
    )
    let lane = 0
    while (taken.has(lane)) lane++

    group.push({ ...occ, lane, lanes: 1 })
    groupEnd = Math.max(groupEnd, end)
  }
  if (group.length > 0) flush()

  return laid
}
