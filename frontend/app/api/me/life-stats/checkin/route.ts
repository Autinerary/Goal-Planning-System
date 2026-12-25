import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabase } from '@/lib/supabase/server'
import { loadAndComputeForUser, personTimeZone, validCheckin } from '@/lib/life-stats/loader'
import { localParts } from '@/lib/reminderSchedule'

/**
 * POST /api/me/life-stats/checkin
 *
 * Body: { mood: 1..10, note?: string, timeZone?: string (the browser's) }
 *
 * Upserts today's mood check-in for the user and returns the freshly
 * recomputed life-stats payload so the UI can update without a follow-up
 * GET. One row per (user_id, checkin_date), so editing today's mood is
 * idempotent.
 */
export async function POST(req: NextRequest) {
  const supabase = createServerSupabase()
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()
  if (authError || !user) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }
  const owner = req.headers.get('x-hurtle-owner')
  if (owner && owner !== user.id) return NextResponse.json({ error: 'Account changed.' }, { status: 409 })

  let body: any
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const moodRaw = body?.mood
  if (!Number.isInteger(moodRaw) || moodRaw < 1 || moodRaw > 10) {
    return NextResponse.json(
      { error: 'mood must be an integer between 1 and 10' },
      { status: 400 }
    )
  }
  const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 500) : null

  // Today where the person is (their browser sends its time zone): the UTC date filed evening check-ins in the
  // Americas under tomorrow.
  const zone = await personTimeZone(supabase, user.id, body?.timeZone)
  const now = new Date()
  const todayDay = localParts(now, zone).date

  const saved = await Promise.resolve(supabase
    .from('life_stats_checkins')
    .upsert(
      {
        user_id: user.id,
        checkin_date: todayDay,
        mood: moodRaw,
        note,
      },
      { onConflict: 'user_id,checkin_date' }
    )
    .select('checkin_date, mood')
    .single()).catch(() => null)

  if (!saved || saved.error || saved.data?.checkin_date !== todayDay || saved.data.mood !== moodRaw) {
    console.error('checkin_save_unconfirmed')
    return NextResponse.json({ error: 'Could not confirm your check-in. Please try again.' }, { status: 503 })
  }

  // Re-run the pipeline so the response reflects the new check-in.
  try {
    const payload = await loadAndComputeForUser(supabase, user.id, now, zone)
    return NextResponse.json(payload)
  } catch {
    console.warn('checkin_activity_refresh_unavailable')
    // Check-in was saved; just return success without the recomputed payload.
    return NextResponse.json({ ok: true })
  }
}

/**
 * GET /api/me/life-stats/checkin?days=35
 *
 * The caller's own mood check-ins for the last `days` days (7 to 92), oldest
 * first, as { date, mood }. They were saved and averaged into Happiness but
 * never shown back; the mood calendar on /stats reads this (Riipen Labs,
 * Group 34: "improve the ... happiness calendar").
 */
export async function GET(req: NextRequest) {
  const supabase = createServerSupabase()
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()
  if (authError || !user) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }
  const owner = req.headers.get('x-hurtle-owner')
  if (owner && owner !== user.id) return NextResponse.json({ error: 'Account changed.' }, { status: 409 })

  const days = Math.min(92, Math.max(7, Math.trunc(Number(req.nextUrl.searchParams.get('days')) || 35)))
  const zone = await personTimeZone(supabase, user.id, req.nextUrl.searchParams.get('tz'))
  const today = localParts(new Date(), zone).date
  const since = new Date(Date.parse(today) - (days - 1) * 86_400_000).toISOString().slice(0, 10)

  const result = await Promise.resolve(supabase
    .from('life_stats_checkins')
    .select('checkin_date, mood', { count: 'exact' })
    .eq('user_id', user.id)
    .gte('checkin_date', since)
    .lte('checkin_date', today)
    .order('checkin_date', { ascending: true })).catch(() => null)

  if (!result || result.error || !Array.isArray(result.data) || result.count !== result.data.length || !result.data.every(validCheckin)) {
    console.error('checkins_unavailable')
    return NextResponse.json({ error: 'Your check-ins could not be loaded.' }, { status: 503 })
  }

  return NextResponse.json({
    days,
    checkins: result.data.map(row => ({ date: row.checkin_date, mood: row.mood })),
  })
}

export const dynamic = 'force-dynamic'
