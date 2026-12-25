import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabase } from '@/lib/supabase/server'

/**
 * DELETE /api/me/calendar/[id]
 * id may be either the row's uuid OR the client_id string the calendar UI uses.
 */
export async function DELETE(_req: NextRequest, ctx: { params: { id: string } }) {
  const supabase = createServerSupabase()
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()
  if (authError || !user) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const id = (ctx.params?.id || '').trim()
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  const builder = supabase.from('calendar_tasks').delete().eq('user_id', user.id)
  const { error } = await (isUuid ? builder.eq('id', id) : builder.eq('client_id', id))

  if (error) {
    console.error('DELETE /api/me/calendar/[id] error:', error)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}

/**
 * PATCH /api/me/calendar/[id]
 * Body: { completed?: boolean }
 */
export async function PATCH(req: NextRequest, ctx: { params: { id: string } }) {
  const supabase = createServerSupabase()
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()
  if (authError || !user) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const id = (ctx.params?.id || '').trim()
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  const owner = req.headers.get('x-hurtle-owner')
  if (owner && owner !== user.id) return NextResponse.json({ error: 'Account changed.' }, { status: 409 })

  let body: any
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  // Two independent operations share this handler: ticking a task off, and
  // rescheduling it by dragging it on the week grid. Only the fields actually
  // supplied are written, so a drag never silently clears `completed` and a
  // tick never moves the task.
  const completed = typeof body?.completed === 'boolean' ? body.completed : undefined

  const rawDate = typeof body?.scheduled_date === 'string' ? body.scheduled_date.trim() : ''
  const scheduledDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : undefined

  const rawTime = typeof body?.time === 'string' ? body.time.trim() : ''
  const time = /^\d{2}:\d{2}$/.test(rawTime) ? rawTime : undefined

  if (completed === undefined && scheduledDate === undefined && time === undefined) {
    return NextResponse.json(
      { error: 'Supply completed (boolean), and/or scheduled_date (yyyy-mm-dd) + time (HH:MM).' },
      { status: 400 }
    )
  }

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  const update: Record<string, unknown> = {}
  if (completed !== undefined) {
    update.completed = completed
    update.completed_at = completed ? new Date().toISOString() : null
  }
  if (scheduledDate !== undefined) {
    update.scheduled_date = scheduledDate
    // Dragging a weekly-recurring task onto a specific date turns it into a
    // one-time task on that date. `day` is kept in sync so the two never
    // disagree about which weekday the task sits on.
    const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
    const [y, m, d] = scheduledDate.split('-').map(Number)
    update.day = WEEKDAYS[new Date(y, m - 1, d).getDay()]
  }
  if (time !== undefined) update.time = time
  const builder = supabase.from('calendar_tasks').update(update).eq('user_id', user.id)
  // Task detail resolves the exact row first. A UUID can itself be a client_id.
  const tick = owner && typeof completed === 'boolean' && !scheduledDate && !time
  if (tick) builder.eq('completed', !completed)
  const { data: changed, error } = await (isUuid && !owner ? builder.eq('id', id) : builder.eq('client_id', id))
    .select('id, client_id, completed, completed_at')

  if (error || !Array.isArray(changed)) return NextResponse.json({ error: 'Calendar change not confirmed.' }, { status: 503 })
  if (!changed.length && tick) {
    // A first response can be lost even though the change reached storage.
    // Acknowledge a retry without rewriting completed_at or celebrating again.
    const check = await supabase.from('calendar_tasks').select('id, client_id, completed, completed_at')
      .eq('user_id', user.id).eq('client_id', id).maybeSingle()
    if (check.error) return NextResponse.json({ error: 'Calendar change not confirmed.' }, { status: 503 })
    if (check.data?.client_id === id && check.data.completed === completed) {
      return NextResponse.json({ ok: true, owner: user.id, task: check.data, changed: false })
    }
  }
  // Nothing matched (the task was deleted, or isn't this person's): say so, so a page doesn't show it as done.
  if (!changed?.length) return NextResponse.json({ error: 'That task wasn’t found.' }, { status: 404 })

  return NextResponse.json({ ok: true, owner: user.id, task: changed[0], changed: true })
}
