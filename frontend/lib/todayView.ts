/**
 * The Today view: one thing at a time, made with ADHD in mind.
 *
 * The team's design draft, December 2026 ("MEETING DRAFT — Hurtle ADHD
 * Simplified View" in the main design file; the UX/UI plan's "Autism &
 * ADHD-specific views"). The Path becomes "Today":
 *
 *   - "Small steps count, too. Choose one thing to do today. The rest can wait."
 *   - "How much energy do you have?" Low, Balanced or High: the Calendar's own
 *     three versions of the day, so the two always agree;
 *   - one next step: a task from today's plan, with Start task, Make this
 *     easier, and Not today (it comes back later in the week; nothing is lost);
 *   - "This week: 3 of 5 steps. Returning counts. No streak penalty.";
 *   - one thing from ResourceHub that might help;
 *   - four tabs: Today, My Path, Calendar and Resources (components/ViewTabs).
 *
 * Nothing here asks an AI model for anything: the tasks, their order, the
 * tricks and the resources are what the plan already holds.
 *
 * Who gets it: anyone who turns it on in Settings (`todayView` in
 * preferences); and, until they choose, a person planning for themselves
 * whose norms include ADHD. Only in Simplified View, as the parent view
 * (lib/parentView.ts), which comes first for a parent. "Full view" opens the
 * whole app, and nothing is taken away.
 *
 * Plain data and functions, no imports. Run the test from frontend/:
 *   node --experimental-strip-types lib/todayView.test.mjs
 */

import { keptOnBreak, validTaskId } from './taskIdentity.js'

export interface TodayPrefs {
  todayView?: boolean | null
  audience?: string | null
}

/** Norms that name ADHD, as setup and ResourceHub store them ("adhd", "ADHD", "ADHD (inattentive)"). */
export const hasAdhd = (norms: unknown): boolean =>
  Array.isArray(norms) && norms.some((n) => typeof n === 'string' && /\badhd\b|attention[- ]deficit/i.test(n))

/** Here for someone else: the norms are that person's, so they don't choose this account's view. */
const SUPPORTING = ['child', 'family', 'friend', 'work']

/** Whether this person's Simplified View is the Today view (the parent view is decided first, elsewhere). */
export function todayViewOn(prefs: TodayPrefs | null | undefined, norms: unknown): boolean {
  if (prefs?.todayView === true) return true
  if (prefs?.todayView === false) return false
  if (prefs?.audience && SUPPORTING.includes(prefs.audience)) return false
  return hasAdhd(norms)
}

export type TodayTabKey = 'today' | 'path' | 'calendar' | 'resources'

export interface TodayTab {
  key: TodayTabKey
  label: string
  href: string
  /** A ResourceHub path: opened signed in, in a new tab, as the Quick Links do. */
  hub?: boolean
  info: string
}

export const TODAY_TABS: TodayTab[] = [
  { key: 'today', label: 'Today', href: '/path', info: 'one thing to do today' },
  { key: 'path', label: 'My Path', href: '/milestones', info: 'every step of your plan' },
  { key: 'calendar', label: 'Calendar', href: '/calendar', info: 'your week, lighter or fuller by energy' },
  { key: 'resources', label: 'Resources', href: '/search', hub: true, info: 'services and tools in ResourceHub' },
]

const TODAY_TAB_PAGES = ['/path', '/tasks', '/milestones', '/races', '/paths', '/calendar']
const under = (pathname: string, page: string) => pathname === page || pathname.startsWith(`${page}/`)

export const todayTabsShownOn = (pathname: string): boolean => TODAY_TAB_PAGES.some((p) => under(pathname, p))

export function todayTabFor(pathname: string): TodayTabKey | null {
  if (under(pathname, '/calendar')) return 'calendar'
  if (under(pathname, '/path') || under(pathname, '/tasks')) return 'today'
  return todayTabsShownOn(pathname) ? 'path' : null
}

// ── Energy: the Calendar's three versions of the day ────────────────────────

/** The Calendar's own ids (app/calendar/page.tsx), so one choice serves both. */
export type Energy = 'worst' | 'average' | 'best'

export const ENERGY_CHOICES: { id: Energy; label: string; said: string; hint: string }[] = [
  { id: 'worst', label: 'Low', said: 'Low energy', hint: 'The smallest thing' },
  { id: 'average', label: 'Balanced', said: 'Balanced energy', hint: 'The next thing' },
  { id: 'best', label: 'High', said: 'High energy', hint: 'The next thing, then more if you like' },
]

export const isEnergy = (v: unknown): v is Energy => v === 'worst' || v === 'average' || v === 'best'

/** Where the Calendar keeps today's choice in this browser. The same key, checked by the test. */
export const ENERGY_KEY = 'autinerary_calendar_energy'

/** Today's energy from what the Calendar saved, or null when none was chosen today. */
export function energyToday(raw: string | null | undefined, now: Date = new Date()): Energy | null {
  try {
    const saved = JSON.parse(raw || 'null')
    return saved?.day === now.toDateString() && isEnergy(saved.scenario) ? saved.scenario : null
  } catch {
    return null
  }
}

/** What to save when it is chosen here: the Calendar's own shape. */
export const energyRecord = (energy: Energy, now: Date = new Date()): string => JSON.stringify({ scenario: energy, day: now.toDateString() })

// ── Today's tasks ───────────────────────────────────────────────────────────

export interface TodayTask {
  id: string
  name: string
  /** How long it takes, in minutes, when the plan says. */
  minutes: number | null
  milestoneId: string | null
}

export interface PlanSource {
  /** calendar_optimization's scenarios: best_case, average_case, worst_case, each with days. */
  scenarios?: Record<string, { days?: unknown[] } | undefined> | null
  /** The plan's week, when there are no scenarios. */
  schedule?: unknown[] | null
  /** path_planning's tasks, which say which step each belongs to. */
  planTasks?: unknown[] | null
}

const SCENARIO = { worst: 'worst_case', average: 'average_case', best: 'best_case' } as const
const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** A plan day's weekday, read as that calendar day wherever you are (as lib/taskDay.ts does). */
function weekdayOf(day: any): string {
  const s = String(day?.date || '')
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (m) return WEEKDAY[new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getDay()]
  const d = new Date(s)
  return isNaN(d.getTime()) ? String(day?.name || day?.day || '') : WEEKDAY[d.getDay()]
}

function daysFor(src: PlanSource, energy: Energy): any[] {
  const scenario = src.scenarios?.[SCENARIO[energy]]?.days
  if (Array.isArray(scenario) && scenario.length) return scenario
  return Array.isArray(src.schedule) ? src.schedule : []
}

function toTask(raw: any, planTasks: any[]): TodayTask | null {
  const name = typeof raw?.name === 'string' && raw.name.trim() ? raw.name.trim() : typeof raw?.title === 'string' ? raw.title.trim() : ''
  if (!name) return null
  // A title-only legacy suggestion can be read, but has no actionable identity.
  const id = validTaskId(raw?.id) ? raw.id : ''
  const minutes = Number(raw?.adjustedDuration || raw?.estimatedDuration)
  const own = typeof raw?.milestoneId === 'string' && raw.milestoneId ? raw.milestoneId : null
  const fromPlan = planTasks.find((t) => t?.id === id)?.milestoneId
  return { id, name, minutes: Number.isFinite(minutes) && minutes > 0 ? minutes : null, milestoneId: own || (typeof fromPlan === 'string' ? fromPlan : null) }
}

const tasksOf = (day: any, planTasks: any[]): TodayTask[] =>
  (Array.isArray(day?.tasks) ? day.tasks : []).map((t: any) => toTask(t, planTasks)).filter((t: TodayTask | null): t is TodayTask => t !== null)

/**
 * Today's tasks at this energy: the Calendar's version of today (the same
 * weekday in its week, else its first day), else the plan's first few tasks.
 */
export function tasksForToday(src: PlanSource, energy: Energy, now: Date = new Date(), dayOff = false): TodayTask[] {
  const planTasks = Array.isArray(src.planTasks) ? (src.planTasks as any[]) : []
  const days = daysFor(src, energy)
  if (days.length) {
    const today = days.find((d) => weekdayOf(d) === WEEKDAY[now.getDay()])
    if (!dayOff) return tasksOf(today || days[0], planTasks)
    return tasksOf({ tasks: Array.isArray(today?.tasks) ? today.tasks.filter(keptOnBreak) : [] }, planTasks)
  }
  if (dayOff) return []
  return planTasks.slice(0, 6).map(t => toTask(t, planTasks)).filter((t): t is TodayTask => t !== null)
}

/** Every task in this energy's week, once each. */
export function tasksThisWeek(src: PlanSource, energy: Energy): TodayTask[] {
  const planTasks = Array.isArray(src.planTasks) ? (src.planTasks as any[]) : []
  const seen = new Set<string>()
  const all: TodayTask[] = []
  for (const day of daysFor(src, energy)) {
    for (const task of tasksOf(day, planTasks)) {
      if (!task.id || seen.has(task.id)) continue
      seen.add(task.id)
      all.push(task)
    }
  }
  return all
}

// ── "Not today": it comes back later in the week ────────────────────────────

/** Tasks set aside with "Not today", kept in this browser for the week they belong to. */
export const SET_ASIDE_KEY = 'autinerary_today_set_aside'

export interface SetAside {
  /** The Monday of the week these belong to (YYYY-MM-DD). */
  week: string
  /** Task id → the task, and the day it was set aside. */
  items: Record<string, TodayTask & { day: string }>
}

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
/** The Monday of `date`'s week, as lib/planTaskDone.ts counts weeks. */
export function weekOf(date: Date = new Date()): string {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return dayKey(d)
}

/** This week's set-aside tasks; another week's are dropped. */
export function readSetAside(raw: string | null | undefined, now: Date = new Date()): SetAside {
  const empty: SetAside = { week: weekOf(now), items: {} }
  try {
    const saved = JSON.parse(raw || 'null')
    if (!saved || saved.week !== empty.week || typeof saved.items !== 'object' || !saved.items) return empty
    const items: SetAside['items'] = {}
    for (const [id, t] of Object.entries(saved.items as Record<string, any>)) {
      if (validTaskId(id) && typeof t?.name === 'string' && typeof t?.day === 'string') {
        items[id] = { id, name: t.name, minutes: Number.isFinite(t.minutes) ? t.minutes : null, milestoneId: typeof t.milestoneId === 'string' ? t.milestoneId : null, day: t.day }
      }
    }
    return { week: empty.week, items }
  } catch {
    return empty
  }
}

/** Sets a task aside for today. */
export function setAside(current: SetAside, task: TodayTask, now: Date = new Date()): SetAside {
  return { week: weekOf(now), items: { ...current.items, [task.id]: { ...task, day: dayKey(now) } } }
}

/**
 * What can be offered today: today's own tasks that weren't set aside today,
 * then tasks set aside on an earlier day this week (they come back), without
 * anything already done.
 */
export function offeredToday(today: TodayTask[], aside: SetAside, done: ReadonlySet<string>, now: Date = new Date()): TodayTask[] {
  const todayKey = dayKey(now)
  const hiddenToday = new Set(Object.values(aside.items).filter((t) => t.day === todayKey).map((t) => t.id))
  const own = today.filter((t) => validTaskId(t.id) && !done.has(t.id) && !hiddenToday.has(t.id))
  const ownIds = new Set(today.map((t) => t.id))
  const back = Object.values(aside.items)
    .filter((t) => t.day < todayKey && !done.has(t.id) && !ownIds.has(t.id))
    .map(({ day: _day, ...task }) => task)
  return [...own, ...back]
}

/** The one to show: with low energy, the shortest; otherwise the next in the plan's order. */
export function pickTask(offered: TodayTask[], energy: Energy): TodayTask | null {
  if (!offered.length) return null
  if (energy !== 'worst') return offered[0]
  // Shortest first; a task with no length counts as long. Ties keep the plan's order.
  return offered.reduce((best, t) => ((t.minutes ?? Infinity) < (best.minutes ?? Infinity) ? t : best), offered[0])
}

/** A shorter one than this, when there is one: what "Make this easier" can swap to. */
export function shorterThan(offered: TodayTask[], task: TodayTask): TodayTask | null {
  const shorter = offered.filter((t) => t.id !== task.id && t.minutes !== null && (task.minutes === null || t.minutes < task.minutes))
  return shorter.length ? shorter.reduce((best, t) => ((t.minutes as number) < (best.minutes as number) ? t : best), shorter[0]) : null
}

/** "5 minutes", "1 hour", "1 hour 30 minutes". */
export function minutesSaid(minutes: number | null): string | null {
  if (!minutes || minutes <= 0) return null
  const m = Math.round(minutes)
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'}`
  const h = Math.floor(m / 60)
  const rest = m % 60
  return `${h} hour${h === 1 ? '' : 's'}${rest ? ` ${rest} minute${rest === 1 ? '' : 's'}` : ''}`
}

/** "This week: 3 of 5 steps", from the week's tasks and the ticks saved with the account. */
export function weekProgress(week: TodayTask[], done: ReadonlySet<string>): { done: number; total: number; percent: number } {
  const total = week.length
  const finished = week.filter((t) => done.has(t.id)).length
  return { done: finished, total, percent: total ? Math.round((finished / total) * 100) : 0 }
}

/** A step's life area, said in a word ("education" → "Education"); '' when the plan doesn't say. */
export function areaSaid(milestone: { dimension?: unknown; category?: unknown } | null | undefined): string {
  const raw = typeof milestone?.dimension === 'string' && milestone.dimension ? milestone.dimension : typeof milestone?.category === 'string' ? milestone.category : ''
  const words = raw.replace(/[_-]+/g, ' ').trim()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : ''
}
