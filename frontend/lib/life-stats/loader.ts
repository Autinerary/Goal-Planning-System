/**
 * Data loaders + assembly for Life Stats.
 *
 * - `loadAndComputeForUser` pulls every signal we need from Supabase for one
 *   user, runs the pure compute functions, upserts today's snapshot, and
 *   returns the API-shape payload (including the trend arrow).
 *
 * Both the GET endpoint (cookie auth) and the cron job (service-role) call
 * this. The caller supplies the Supabase client so RLS context is correct.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { DEFAULT_TIME_ZONE, localParts, validTimeZone } from '@/lib/reminderSchedule'
import {
  computeCommitment,
  computeEnergy,
  computeFocus,
  computeHappiness,
  type ActivityPing,
  type CalendarRow,
  type CheckinRow,
  type MilestoneEvent,
  type StatComponents,
} from './compute'

const MS_PER_DAY = 86_400_000
// Index = getUTCDay() of a date-only key in the person's time zone.
const WEEKDAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

export interface StatResponse extends StatComponents {
  /** Today's value out of 10 (rounded to 1 decimal). UI-friendly. */
  value: number
  /**
   * change = today_value - value_seven_days_ago, in the same 0..10 space.
   * null when no baseline exists (e.g. user with <7 days of snapshots).
   */
  change: number | null
}

export interface LifeStatsPayload {
  asOf: string                // ISO date YYYY-MM-DD
  /**
   * Every stat is nullable. Null means "we have no signal for this yet",
   * which is different from a low score, and the UI must render it as an
   * empty state rather than a number. A brand-new account gets null across
   * the board instead of four digits it did nothing to earn.
   */
  stats: {
    mentality: null
    happiness: (StatResponse & { source: 'checkin' }) | null
    focus: StatResponse | null
    energy: StatResponse | null
    /** Null until the account has enough history to judge — not a zero. */
    commitment: StatResponse | null
  }
  /** True if user already submitted a mood check-in for today. */
  checkinPromptedToday: boolean
}

/**
 * The calendar date at `d` where the person lives. Check-ins are kept one per local day: a UTC date put an evening
 * check-in in Toronto (after about 7 pm) on the next day, and then hid the next day's "How are you today?".
 */
function dayKey(d: Date, timeZone: string = DEFAULT_TIME_ZONE): string {
  return localParts(d, timeZone).date
}

/** A malformed check-in is not evidence that the person didn't check in. */
export function validCheckin(row: { checkin_date: string; mood: number }) {
  const day = row?.checkin_date
  return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day))
    && new Date(day).toISOString().slice(0, 10) === day && Number.isInteger(row.mood) && row.mood >= 1 && row.mood <= 10
}

/**
 * The person's time zone: the one their browser sent, else the one saved with their reminders, else Eastern time
 * (where most people using the app live).
 */
export async function personTimeZone(supabase: SupabaseClient, userId: string, sent?: unknown): Promise<string> {
  if (typeof sent === 'string' && sent) return validTimeZone(sent)
  try {
    const { data } = await supabase.from('profiles').select('preferences').eq('id', userId).maybeSingle()
    const saved = (data?.preferences as any)?.reminders?.timeZone
    if (typeof saved === 'string' && saved) return validTimeZone(saved)
  } catch {}
  return DEFAULT_TIME_ZONE
}

function sevenDaysAgo(now: Date): Date {
  return new Date(now.getTime() - 7 * MS_PER_DAY)
}

/** Commitment looks back four weeks, so it needs its own, wider fetch. */
function twentyEightDaysAgo(now: Date): Date {
  return new Date(now.getTime() - 28 * MS_PER_DAY)
}

function toResponse(s: StatComponents, baseline: number | null): StatResponse | null {
  // A score computed over an empty input set is arithmetic, not a
  // measurement. Withhold it rather than dress it up as one.
  if (!s.hasData) return null
  const value = Math.round((s.score / 10) * 10) / 10
  const change = baseline === null
    ? null
    : Math.round((s.score - baseline) / 10 * 10) / 10
  return { ...s, value, change }
}

/**
 * Run the full pipeline for one user.
 *
 * The supplied Supabase client controls RLS context:
 *  - cookie-auth client (createServerSupabase) for the user's own GET request
 *  - service-role client for the nightly cron
 */
export async function loadAndComputeForUser(
  supabase: SupabaseClient,
  userId: string,
  now: Date = new Date(),
  timeZone?: string,
  requireSnapshot = false
): Promise<LifeStatsPayload> {
  const zone = timeZone ? validTimeZone(timeZone) : await personTimeZone(supabase, userId)
  const weekAgo = sevenDaysAgo(now)
  const weekAgoIso = weekAgo.toISOString()
  const weekAgoDay = dayKey(weekAgo, zone)
  const todayDay = dayKey(now, zone)
  const monthAgo = twentyEightDaysAgo(now)
  const monthAgoIso = monthAgo.toISOString()
  const monthAgoDay = dayKey(monthAgo, zone)

  // Use the same confirmed rows for each window. An unavailable or truncated
  // activity read must not overwrite today's snapshot with an apparent zero.
  const [
    calendarRes,
    progressRes,
    reflectionsRes,
    checkinsRes,
    baselineSnapRes,
  ] = await Promise.all([
    supabase
      .from('calendar_tasks')
      .select('day, scheduled_date, completed, completed_at', { count: 'exact' })
      .eq('user_id', userId)
      .or(`scheduled_date.is.null,scheduled_date.gte.${weekAgoDay},completed_at.gte.${monthAgoIso}`),

    supabase
      .from('race_progress')
      .select('completed_at', { count: 'exact' })
      .eq('user_id', userId)
      .eq('kind', 'completed')
      .gte('completed_at', monthAgoIso),

    // Only dates count as activity; never read the text or inferred mood.
    supabase
      .from('reflections')
      .select('created_at', { count: 'exact' })
      .eq('user_id', userId)
      .gte('created_at', weekAgoIso),

    supabase
      .from('life_stats_checkins')
      .select('checkin_date, mood', { count: 'exact' })
      .eq('user_id', userId)
      .gte('checkin_date', monthAgoDay),

    // A trend baseline is optional. Its absence doesn't invalidate current facts.
    Promise.resolve(supabase
      .from('life_stats_snapshots')
      .select('focus, commitment')
      .eq('user_id', userId)
      .eq('snapshot_date', weekAgoDay)
      .maybeSingle()).catch(() => null),
  ])
  for (const read of [calendarRes, progressRes, reflectionsRes, checkinsRes]) {
    if (read.error || !Array.isArray(read.data) || read.count !== read.data.length) throw new Error('life_stats_read_unavailable')
  }

  // Compare date-only keys, not server noon against a student's local morning.
  const today = new Date(todayDay)
  const observedDay = (stamp: string | null) => {
    const at = stamp ? new Date(stamp) : null
    return at && at <= now ? new Date(dayKey(at, zone)) : null
  }
  const calendarRows: CalendarRow[] = (calendarRes.data ?? []).flatMap((r: any) => {
    const completedAt = r.completed ? observedDay(r.completed_at) : null
    if (r.scheduled_date) return [{ day: new Date(r.scheduled_date), completed: r.completed === true && (!r.completed_at || !!completedAt), completedAt }]
    const weekday = WEEKDAY_NAMES.indexOf(String(r.day || '').trim().toLowerCase())
    if (weekday < 0) return []
    const day = new Date(today)
    day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() - weekday + 7) % 7))
    const recent = completedAt !== null && today.getTime() - completedAt.getTime() < 7 * MS_PER_DAY
    return [{ day, completed: recent, completedAt }]
  })

  const milestoneEvents: MilestoneEvent[] = (progressRes.data ?? []).flatMap(r => {
    const completedAt = observedDay(r.completed_at)
    return completedAt ? [{ completedAt }] : []
  })

  if (!checkinsRes.data?.every(validCheckin)) throw new Error('life_stats_read_unavailable')
  const checkinRows: CheckinRow[] = checkinsRes.data.filter(r => r.checkin_date <= todayDay).map(r => ({
    checkinDate: new Date(r.checkin_date),
    mood: r.mood,
  }))

  const monthPings: ActivityPing[] = [
    ...calendarRows.flatMap(c => c.completedAt ? [{ occurredAt: c.completedAt }] : []),
    ...milestoneEvents.map((m) => ({ occurredAt: m.completedAt })),
    ...checkinRows.map((c) => ({ occurredAt: c.checkinDate })),
  ]
  const activityPings = monthPings.concat((reflectionsRes.data ?? []).flatMap(r => {
    const occurredAt = observedDay(r.created_at)
    return occurredAt ? [{ occurredAt }] : []
  }))

  // ---- Compute ----

  const focus     = computeFocus(calendarRows, milestoneEvents, today)
  const energy    = computeEnergy(activityPings, today)
  const happiness = computeHappiness(checkinRows, today)
  const commitment = computeCommitment(monthPings, milestoneEvents, today)

  // ---- Trend baselines ----

  const baseline = baselineSnapRes?.error ? null : baselineSnapRes?.data
  const baselineFocus     = baseline?.focus     ?? null
  const baselineCommitment = baseline?.commitment ?? null

  // ---- Upsert today's snapshot ----
  // We re-upsert on every request — cheap and keeps the "today" value fresh
  // as the user does things during the day.
  const snapshot = await Promise.resolve(supabase
    .from('life_stats_snapshots')
    .upsert(
      {
        user_id: userId,
        snapshot_date: todayDay,
        mentality: null,
        happiness: happiness?.score ?? null,
        focus: focus.score,
        energy: energy.score,
        commitment: commitment ? commitment.score : null,
        happiness_source: happiness ? 'checkin' : null,
        computed_at: now.toISOString(),
      },
      { onConflict: 'user_id,snapshot_date' }
    )).catch(() => null)

  // No historical comparisons against discontinued estimates or streak weighting.
  if (!snapshot || snapshot.error) {
    if (requireSnapshot) throw new Error('life_stats_snapshot_unavailable')
    console.warn('life_stats_snapshot_unavailable')
  }
  const happinessResponse = happiness && toResponse(happiness, null)

  return {
    asOf: todayDay,
    stats: {
      mentality: null,
      happiness: happinessResponse
        ? { ...happinessResponse, source: 'checkin' }
        : null,
      focus:     toResponse(focus, baselineFocus),
      energy:    toResponse(energy, null),
      commitment: commitment ? toResponse(commitment, baselineCommitment) : null,
    },
    checkinPromptedToday: checkinRows.some(c => c.checkinDate.getTime() === today.getTime()),
  }
}
