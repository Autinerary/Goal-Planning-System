import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabase } from '@/lib/supabase/server'
import { validTaskId } from '@/lib/taskDay'

const ALLOWED_PRIORITY = new Set(['essential', 'high', 'medium', 'low', 'wellness', 'growth'])
const ALLOWED_SCENARIO = new Set(['worst', 'average', 'best'])

function clamp(s: unknown, max: number, fallback = ''): string {
  if (typeof s !== 'string') return fallback
  return s.trim().slice(0, max)
}

/**
 * GET /api/me/calendar
 * Returns all of the signed-in user's calendar tasks.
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

  // The island needs only confirmed identities, not anyone's agenda.
  if (req.nextUrl.searchParams.get('completed') === '1') {
    const { data, error, count } = await supabase.from('calendar_tasks').select('client_id', { count: 'exact' })
      .eq('user_id', user.id).eq('completed', true)
    if (error || !data || count !== data.length) return NextResponse.json({ error: 'Could not read completed tasks.' }, { status: 503 })
    return NextResponse.json({ owner: user.id, ids: data.map(t => t.client_id) })
  }

  const { data, error, count } = await supabase
    .from('calendar_tasks')
    .select('id, client_id, day, time, scheduled_date, duration_minutes, name, duration, priority, source, scenario, completed, completed_at, created_at', { count: 'exact' })
    .eq('user_id', user.id)
    // Dated tasks first in real chronological order, then the weekly
    // template rows. `day` was previously the primary sort — a weekday NAME,
    // so it ordered Friday before Monday alphabetically.
    .order('scheduled_date', { ascending: true, nullsFirst: false })
    .order('time', { ascending: true })

  if (error || !data || count !== data.length) return NextResponse.json({ error: 'Incomplete calendar.' }, { status: 503 })
  return NextResponse.json({ owner: user.id, tasks: data })
}

/**
 * POST /api/me/calendar
 * Body: { client_id, day, time, name, duration?, priority?, source?, scenario? }
 * Upserts by (user_id, client_id) so adding the same task twice is a no-op.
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

  let body: any
  const owner = req.headers.get('x-hurtle-owner')
  if (owner && owner !== user.id) return NextResponse.json({ error: 'Account changed.' }, { status: 409 })
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const client_id = body?.client_id
  const day = clamp(body?.day, 40)
  const time = clamp(body?.time, 20)
  const name = clamp(body?.name, 200)
  if (!validTaskId(client_id) || !day || !time || !name) {
    return NextResponse.json({ error: 'client_id, day, time, and name are required' }, { status: 400 })
  }

  const duration = clamp(body?.duration, 40, '30 min')

  // Real date for a one-time task. Omitted/null means the row recurs weekly
  // on `day`, which is what the path-planning agents produce.
  const rawDate = clamp(body?.scheduled_date, 10)
  const scheduled_date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null

  // Numeric length, for sizing a block on the time grid. Falls back to
  // parsing the display string rather than assuming a default here — the DB
  // column is nullable precisely so "unknown" stays distinguishable.
  const rawMinutes = Number(body?.duration_minutes)
  let duration_minutes: number | null =
    Number.isFinite(rawMinutes) && rawMinutes > 0 && rawMinutes <= 1440
      ? Math.round(rawMinutes)
      : null
  if (duration_minutes === null) {
    const m = /^\s*(\d+)\s*(min|mins|minute|minutes|hr|hrs|hour|hours)\s*$/i.exec(duration)
    if (m) {
      const n = Number(m[1])
      duration_minutes = /^h/i.test(m[2]) ? n * 60 : n
    }
  }
  const rawPriority = clamp(body?.priority, 20, 'medium')
  const priority = ALLOWED_PRIORITY.has(rawPriority) ? rawPriority : 'medium'
  const source = clamp(body?.source, 120) || null
  const rawScenario = clamp(body?.scenario, 20)
  const scenario = rawScenario && ALLOWED_SCENARIO.has(rawScenario) ? rawScenario : null
  const completedAt = clamp(body?.completed_at, 40)
  const completionTime = completedAt && !Number.isNaN(Date.parse(completedAt)) ? new Date(completedAt).toISOString() : null

  const { data, error } = await supabase
    .from('calendar_tasks')
    .upsert(
      {
        user_id: user.id,
        client_id,
        day,
        time,
        scheduled_date,
        duration_minutes,
        name,
        duration,
        priority,
        source,
        scenario,
        ...(typeof body.completed === 'boolean' ? { completed: body.completed, completed_at: body.completed ? completionTime : null } : {}),
      },
      { onConflict: 'user_id,client_id' }
    )
    .select('id, client_id, day, time, scheduled_date, duration_minutes, name, duration, priority, source, scenario, completed, completed_at, created_at')
    .single()

  if (error || data?.client_id !== client_id) return NextResponse.json({ error: 'Calendar change not confirmed.' }, { status: 503 })

  return NextResponse.json({ owner: user.id, task: data })
}

export async function DELETE(req: NextRequest) {
  const supabase = createServerSupabase()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  const owner = req.headers.get('x-hurtle-owner')
  if (owner && owner !== user.id) return NextResponse.json({ error: 'Account changed.' }, { status: 409 })
  const clientId = req.nextUrl.searchParams.get('client_id')
  if (!validTaskId(clientId)) return NextResponse.json({ error: 'client_id is required' }, { status: 400 })
  const { error } = await supabase.from('calendar_tasks').delete().eq('user_id', user.id).eq('client_id', clientId)
  if (error) return NextResponse.json({ error: 'Could not remove this calendar task.' }, { status: 500 })
  return NextResponse.json({ owner: user.id, client_id: clientId, deleted: true })
}
