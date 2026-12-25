import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabase } from '@/lib/supabase/server'
import { loadAndComputeForUser } from '@/lib/life-stats/loader'

/**
 * GET /api/me/life-stats
 *
 * Recorded activity and optional self-reported mood. No wellbeing estimate.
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

  try {
    // ?tz= is the browser's time zone, for "today"; without it, the one saved with their reminders, or Eastern.
    const tz = req.nextUrl.searchParams.get('tz') || undefined
    const payload = await loadAndComputeForUser(supabase, user.id, new Date(), tz)
    return NextResponse.json(payload)
  } catch {
    console.error('life_stats_unavailable')
    return NextResponse.json({ error: 'Could not load activity.' }, { status: 503 })
  }
}

// Always run this fresh — the snapshot upsert is part of the response.
export const dynamic = 'force-dynamic'
