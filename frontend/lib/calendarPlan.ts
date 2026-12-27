import { minutesToTime, parseDurationString, type CalendarTask, type PlanTiming } from './calendarModel'
import { validTaskId, weekdayOf } from './taskDay'

type PlanTask = {
  id?: string; name?: string; title?: string; priority?: string; time?: string; startTime?: string; start_time?: string
  adjustedDuration?: number; estimatedDuration?: number
}
export type PlanDay = { date?: string; day?: string; name?: string; tasks?: PlanTask[] }

/** Calendar and chat must put untimed suggestions, dated overrides and weekly appointments in the same places. */
export function planDay(day: PlanDay, hour: number, breaks: PlanTiming['breaks']) {
  const tasks = (day.tasks || []).map(t => {
    const explicit = String(t.time || t.startTime || t.start_time || '').trim().match(/^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/)
    const minutes = Number(t.adjustedDuration || t.estimatedDuration) || 30
    const hours = Math.floor(minutes / 60), rest = minutes % 60
    return {
      id: t.id, name: t.name || t.title, priority: t.priority || 'medium',
      time: explicit ? `${explicit[1].padStart(2, '0')}:${explicit[2]}` : minutesToTime(hour * 60),
      flexible: explicit ? undefined : { hour, breaks },
      duration: !hours ? `${minutes} min` : rest ? `${hours} hr ${rest} min` : `${hours} hr`,
    }
  })
  return { name: weekdayOf(day) || 'Day', tasks }
}

export function withPlanTasks(personal: CalendarTask[], days: ReturnType<typeof planDay>[], done?: Set<string>, weeks?: Record<string, string>) {
  const all = [...personal]
  const personalIds = new Set(personal.map(t => t.id))
  for (const day of days) {
    for (const task of day.tasks || []) {
      if (!validTaskId(task?.id) || typeof task.name !== 'string' || !task.name.trim() || personalIds.has(task.id)) continue
      all.push({
        id: task.id, name: task.name, day: day.name, time: task.time, flexible: task.flexible,
        scheduledDate: null, durationMinutes: parseDurationString(task.duration), priority: task.priority,
        completed: done?.has(task.id), completedWeek: weeks?.[task.id],
      })
    }
  }
  return all
}