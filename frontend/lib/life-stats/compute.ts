/**
 * Pure functions that turn raw activity rows into Life Stats values.
 *
 * Keep the legacy 0..100 snapshot format. Show the recorded counts, not
 * activity grades or guesses about how someone feels.
 *
 * No DB calls in this file — the route handler fetches rows and calls
 * these. That keeps the math testable in isolation.
 */

// ---------- Types ----------

export type StatName = 'mentality' | 'happiness' | 'focus' | 'energy' | 'commitment'

export interface ActivityPing {
  // Any timestamped user-write event in the last 7 days.
  // We dedupe by date to compute "active days".
  occurredAt: Date
}

export interface CalendarRow {
  day: Date               // calendar slot date
  completed: boolean
  completedAt: Date | null
}

export interface MilestoneEvent {
  completedAt: Date       // a row from race_progress where kind='completed'
}

export interface CheckinRow {
  checkinDate: Date
  mood: number            // 1..10
}

export interface StatComponents {
  // Human-readable breakdown shown in the "why is my Focus 5?" popover.
  // Each entry is { label, value, weight }. value is whatever number is
  // meaningful for that signal (a ratio, a count, etc.) — the popover
  // formats it.
  parts: { label: string; value: number; weight: number }[]
  // 0..100 raw score.
  score: number
  /**
   * False when NO signal in this stat's window actually exists for the user.
   *
   * The score is still computed (it comes out near 0) because the snapshot
   * table needs a number, but a 0..100 computed over an empty input set is
   * not a measurement of anything. Callers must render an empty state rather
   * than the digit: a tester with no check-ins seeing "Happiness 6" reads it
   * as invented, and they are right to.
   */
  hasData: boolean
}

// ---------- Helpers ----------

const MS_PER_DAY = 86_400_000

/** Inclusive day-key (YYYY-MM-DD) in UTC so dedup is stable across TZ. */
function dayKey(d: Date): string {
  return d.toISOString().slice(0, 10)
}

/** Days between two dates, ignoring time of day. */
function daysAgo(d: Date, now: Date): number {
  return Math.floor((now.getTime() - d.getTime()) / MS_PER_DAY)
}

function clamp(n: number, lo = 0, hi = 100): number {
  if (Number.isNaN(n)) return lo
  return Math.max(lo, Math.min(hi, Math.round(n)))
}

function within7Days<T extends { occurredAt?: Date; completedAt?: Date | null; createdAt?: Date; checkinDate?: Date; day?: Date; scheduledDate?: Date }>(
  rows: T[],
  pick: (r: T) => Date | null | undefined,
  now: Date
): T[] {
  return rows.filter((r) => {
    const d = pick(r)
    if (!d) return false
    const age = daysAgo(d, now)
    return age >= 0 && age <= 6
  })
}

// ---------- FOCUS ----------
// 60% calendar items completed / scheduled (last 7d) — "did you do what you planned?"
// 40% milestones completed (last 7d, capped at 5) — "did you ALSO hit a bigger goal?"
// If a denominator is 0 we re-normalize so the other signal carries the score.

export function computeFocus(
  calendar: CalendarRow[],
  milestoneEvents: MilestoneEvent[],
  now: Date = new Date()
): StatComponents {
  const recentCal = within7Days(calendar, (c) => c.day, now)
  const calScheduled = recentCal.length
  const calDone = recentCal.filter((c) => c.completed).length
  const calRatio = calScheduled > 0 ? calDone / calScheduled : null

  const MILESTONE_CAP = 5
  const recentMilestones = within7Days(milestoneEvents, (m) => m.completedAt, now)
  const milestoneCount = Math.min(recentMilestones.length, MILESTONE_CAP)
  const milestoneRatio = milestoneCount / MILESTONE_CAP

  let score = 0
  let totalWeight = 0
  if (calRatio !== null) { score += calRatio * 0.6; totalWeight += 0.6 }
  // Milestones always contribute — 0 milestones is a valid signal (low score).
  score += milestoneRatio * 0.4
  totalWeight += 0.4

  const final = totalWeight > 0 ? (score / totalWeight) * 100 : 0

  return {
    score: clamp(final),
    // Nothing scheduled and nothing completed = nothing to score.
    hasData: calScheduled > 0 || recentMilestones.length > 0,
    parts: [
      {
        label: calScheduled > 0
          ? `${calDone} of ${calScheduled} planned items done in 7 days`
          : 'No calendar items scheduled in the last 7 days',
        value: calRatio ?? 0,
        weight: 0.6,
      },
      { label: `${recentMilestones.length} milestone${recentMilestones.length === 1 ? '' : 's'} completed in 7 days`, value: milestoneRatio, weight: 0.4 },
    ],
  }
}

// Legacy energy column: days with recorded activity. Spacing is immaterial.

export function computeEnergy(pings: ActivityPing[], now: Date = new Date()): StatComponents {
  const today = Date.parse(dayKey(now))
  const activeDays = new Set<string>()
  for (const p of pings) {
    if (!Number.isFinite(p.occurredAt.getTime()) || p.occurredAt > now) continue
    const date = dayKey(p.occurredAt)
    if (today - Date.parse(date) < 7 * MS_PER_DAY) activeDays.add(date)
  }
  const activeCount = activeDays.size
  const activeRatio = activeCount / 7

  return {
    score: clamp(activeRatio * 100),
    hasData: activeCount > 0,
    parts: [{ label: `Activity on ${activeCount} of the last 7 days`, value: activeRatio, weight: 1 }],
  }
}

// ---------- COMMITMENT ----------
// The only stat measured over 28 days rather than 7, because that is what
// separates it from the others: Focus asks "did you do this week's plan?",
// Energy asks "have you been active lately?", Commitment asks "do you keep
// coming back?".
//
// 60% weeks with at least one active day (out of 4)
// 40% milestones completed in the window (capped at 8)
//
// Returns null — not zero — until the account is old enough to judge. Someone
// who signed up yesterday has not failed to commit, and showing a new user
// "Commitment 0/10" would be both wrong and discouraging.

/** Days of history required before a commitment score means anything. */
export const COMMITMENT_MIN_HISTORY_DAYS = 14
const COMMITMENT_WINDOW_DAYS = 28

export function computeCommitment(
  pings: ActivityPing[],
  milestoneEvents: MilestoneEvent[],
  now: Date = new Date()
): StatComponents | null {
  if (pings.length === 0) return null

  // Oldest signal we hold for this user, as a proxy for how long they have
  // been here. Anything younger than the threshold is not yet a judgement we
  // are entitled to make.
  const oldest = pings.reduce(
    (min, p) => (p.occurredAt < min ? p.occurredAt : min),
    pings[0].occurredAt,
  )
  if (daysAgo(oldest, now) < COMMITMENT_MIN_HISTORY_DAYS) return null

  const inWindow = pings.filter((p) => {
    const age = daysAgo(p.occurredAt, now)
    return age >= 0 && age < COMMITMENT_WINDOW_DAYS
  })

  // Week 0 is the last 7 days, week 3 is days 21-27.
  const weeksTouched = new Set<number>()
  for (const p of inWindow) {
    weeksTouched.add(Math.floor(daysAgo(p.occurredAt, now) / 7))
  }
  const weeksActive = weeksTouched.size
  const weeksRatio = weeksActive / 4

  const MILESTONE_CAP = 8
  const recentMilestones = milestoneEvents.filter((m) => {
    const age = daysAgo(m.completedAt, now)
    return age >= 0 && age < COMMITMENT_WINDOW_DAYS
  })
  const milestoneRatio = Math.min(recentMilestones.length, MILESTONE_CAP) / MILESTONE_CAP

  const final = (weeksRatio * 0.6 + milestoneRatio * 0.4) * 100

  return {
    score: clamp(final),
    // Reached only after the empty-pings and min-history guards above.
    hasData: true,
    parts: [
      { label: `Active in ${weeksActive} of the last 4 weeks`, value: weeksRatio, weight: 0.6 },
      { label: `${recentMilestones.length} milestones completed in 28 days`, value: milestoneRatio, weight: 0.4 },
    ],
  }
}

// Only average explicit mood check-ins. Never infer from writing or connections.

export interface HappinessResult extends StatComponents {
  source: 'checkin'
}

export function computeHappiness(
  checkins: CheckinRow[],
  now: Date = new Date()
): HappinessResult | null {
  const recentCheckins = within7Days(checkins, (c) => c.checkinDate, now).filter(c => c.mood >= 1 && c.mood <= 10)
  if (recentCheckins.length > 0) {
    // Mood is already a 1..10 rating and the card displays "X/10", so the
    // average IS the score. This previously min-max normalised with
    // (avg - 1) / 9, which treats 1 as the floor of the scale: rating your
    // mood 1/10 was shown back as "0.0/10", and a 9 became 8.9. Telling
    // someone who reported their worst possible day that their happiness is
    // zero is the wrong answer from a tool meant to support them, and the
    // 8.9 read as a plain rounding bug.
    const moodAvg = recentCheckins.reduce((s, c) => s + c.mood, 0) / recentCheckins.length
    const moodRatio = moodAvg / 10
    return {
      source: 'checkin',
      score: clamp(moodRatio * 100),
      hasData: true,
      parts: [
        { label: `Avg mood over ${recentCheckins.length} check-ins`, value: moodRatio, weight: 1.0 },
      ],
    }
  }

  return null
}

/** These facts, never a composite or a comparison between unrelated signals,
 * are the shared display on Path, Life Stats, Races and Ideal Self. */
export function activityFacts(stats: { focus?: StatComponents | null; energy?: StatComponents | null; commitment?: StatComponents | null }) {
  return [stats.focus?.parts?.[0], stats.focus?.parts?.[1], stats.energy?.parts?.[0], stats.commitment?.parts?.[0]]
    .flatMap(part => part?.label ? [part.label] : [])
}
