import { NextRequest, NextResponse } from 'next/server'
import { activePlanHas } from '@/lib/activePath'
import { createServerSupabase } from '@/lib/supabase/server'
import { notifyWatchers } from '@/lib/watchers'
import { recordAchievement } from '@/lib/server/achievements'

const ALLOWED_KIND = new Set(['completed', 'hearted'])

/**
 * GET /api/me/progress?kind=completed|hearted (optional)
 * Returns milestone ids the user has completed/hearted.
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

  const kind = (req.nextUrl.searchParams.get('kind') || '').trim()
  let q = supabase
    .from('race_progress')
    .select('milestone_id, kind, completed_at', { count: 'exact' })
    .eq('user_id', user.id)
  if (kind && ALLOWED_KIND.has(kind)) q = q.eq('kind', kind)

  const { data, error, count } = await q
  if (error || !data || count !== data.length) return NextResponse.json({ error: 'Incomplete progress.' }, { status: 503 })
  return NextResponse.json({ owner: user.id, progress: data })
}

/**
 * POST /api/me/progress
 * Body: { milestone_id: string, kind?: 'completed'|'hearted' }
 * Upserts by (user_id, milestone_id, kind) — calling twice is a no-op.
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
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const owner = req.headers.get('x-hurtle-owner')
  if (owner && owner !== user.id) return NextResponse.json({ error: 'Account changed.' }, { status: 409 })
  const milestone_id = typeof body?.milestone_id === 'string' ? body.milestone_id : ''
  const kind = body?.kind === undefined ? 'completed' : body.kind

  if (!ALLOWED_KIND.has(kind) || !milestone_id || milestone_id !== milestone_id.trim() || milestone_id.length > 120) {
    return NextResponse.json({ error: 'Invalid progress change' }, { status: 400 })
  }
  if (kind === 'completed' && !await activePlanHas(supabase, user.id, 'step', milestone_id)) {
    return NextResponse.json({ error: 'Check your active plan.' }, { status: 409 })
  }

  const { data, error } = await supabase
    .from('race_progress')
    .upsert(
      { user_id: user.id, milestone_id, kind },
      { onConflict: 'user_id,milestone_id,kind', ignoreDuplicates: true }
    )
    .select('milestone_id, kind')

  if (error) return NextResponse.json({ error: 'Progress not confirmed' }, { status: 503 })

  // An ignored duplicate returns no inserted rows. Confirm it still exists,
  // but don't tell watchers or celebrate the same completion twice.
  const changed = !!data && data.length === 1 && data[0].milestone_id === milestone_id && data[0].kind === kind
  if (!changed) {
    const existing = await supabase.from('race_progress').select('milestone_id').eq('user_id', user.id)
      .eq('milestone_id', milestone_id).eq('kind', kind).maybeSingle()
    if (existing.error || existing.data?.milestone_id !== milestone_id) return NextResponse.json({ error: 'Progress not confirmed' }, { status: 503 })
  } else if (kind === 'completed') {
    await Promise.all([notifyWatchers(user.id).catch(() => 0), recordAchievement(user.id, 'first_step')])
  }

  return NextResponse.json({ ok: true, owner: user.id, milestone_id, kind, changed })
}

/**
 * DELETE /api/me/progress?milestone_id=...&kind=completed|hearted
 */
export async function DELETE(req: NextRequest) {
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
  const milestone_id = req.nextUrl.searchParams.get('milestone_id') || ''
  const kind = req.nextUrl.searchParams.get('kind') ?? 'completed'
  if (!ALLOWED_KIND.has(kind) || !milestone_id || milestone_id !== milestone_id.trim() || milestone_id.length > 120) {
    return NextResponse.json({ error: 'Invalid progress change' }, { status: 400 })
  }
  if (kind === 'completed' && !await activePlanHas(supabase, user.id, 'step', milestone_id)) {
    return NextResponse.json({ error: 'Check your active plan.' }, { status: 409 })
  }

  const { data, error } = await supabase
    .from('race_progress')
    .delete()
    .eq('user_id', user.id)
    .eq('milestone_id', milestone_id)
    .eq('kind', kind)
    .select('milestone_id')

  if (error || !Array.isArray(data) || data.length > 1 || (data.length && data[0].milestone_id !== milestone_id)) {
    return NextResponse.json({ error: 'Progress not confirmed' }, { status: 503 })
  }

  return NextResponse.json({ ok: true, owner: user.id, milestone_id, kind, changed: !!data?.length })
}
