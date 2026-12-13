import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabase } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { NO_AI_KEY } from '@/lib/noAi'

const SERVER_ONLY_KEYS = ['lookups']

/** The two places a summary of a person is kept as a vector: the app's pattern index, and ResourceHub's. */
async function forgetVectors(userId: string) {
  try {
    const admin = createAdminClient()
    const results = await Promise.all([
      admin.from('pattern_user_embeddings').delete().eq('user_id', userId),
      admin.from('user_embeddings').delete().eq('user_id', userId),
    ])
    for (const { error } of results) if (error) console.error('[preferences] no-AI: a vector was not removed:', error.message)
  } catch (e) {
    console.error('[preferences] no-AI: vectors not removed:', (e as Error).message)
  }
}

/**
 * GET /api/me/preferences
 * Returns the signed-in user's stored view/interaction preferences (the JSON
 * blob on profiles.preferences) so the app can hydrate customizations —
 * pinwheel side, widget size, accent, view preference, etc. — across devices.
 */
export async function GET() {
  const supabase = createServerSupabase()
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()

  if (authError || !user) {
    return NextResponse.json({ preferences: null })
  }

  const { data, error } = await supabase
    .from('profiles')
    .select('preferences')
    .eq('id', user.id)
    .maybeSingle()

  if (error) {
    return NextResponse.json({ preferences: null })
  }

  return NextResponse.json({ preferences: data?.preferences ?? null })
}

/**
 * POST /api/me/preferences
 * Merge-update the signed-in user's preferences JSON on their profiles row.
 * Used by in-app customization controls (layout placement/size/color, view
 * preference) so changes made after onboarding persist server-side.
 *
 * Body: a partial preferences object, e.g.
 *   { layout: { pinwheelSide: 'right', widgetSize: 'large', accent: 'rose' } }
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

  let patch: any
  try {
    patch = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  if (!patch || typeof patch !== 'object') {
    return NextResponse.json({ error: 'Invalid body' }, { status: 400 })
  }

  // Read current preferences so we can shallow-merge (and deep-merge layout).
  const { data: existing } = await supabase
    .from('profiles')
    .select('preferences')
    .eq('id', user.id)
    .maybeSingle()

  const current = (existing?.preferences as Record<string, any>) || {}
  // Keys only the server writes: a page can't set or clear them (the old look-up counter lived here).
  for (const key of SERVER_ONLY_KEYS) delete (patch as Record<string, unknown>)[key]
  // No-AI mode (lib/noAi.ts) is on or off, nothing in between: anything else is dropped, not saved.
  if (NO_AI_KEY in patch && typeof patch[NO_AI_KEY] !== 'boolean') delete (patch as Record<string, unknown>)[NO_AI_KEY]
  const merged: Record<string, any> = { ...current, ...patch }
  if (patch.layout || current.layout) {
    merged.layout = { ...(current.layout || {}), ...(patch.layout || {}) }
  }
  if (patch.accessibility || current.accessibility) {
    merged.accessibility = { ...(current.accessibility || {}), ...(patch.accessibility || {}) }
  }
  // The first two weeks' emails (lib/firstWeeks.ts): the hourly run stamps
  // which were sent and the first link opened. A page's older copy must never
  // undo those, or an email could go twice.
  if (patch.firstWeeks && current.firstWeeks && typeof patch.firstWeeks === 'object') {
    merged.firstWeeks = {
      ...current.firstWeeks,
      ...patch.firstWeeks,
      sent: { ...(current.firstWeeks.sent || {}), ...(patch.firstWeeks.sent || {}) },
      clicked: current.firstWeeks.clicked || patch.firstWeeks.clicked,
    }
  }

  const { error } = await supabase
    .from('profiles')
    .upsert({ id: user.id, preferences: merged }, { onConflict: 'id' })

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  // Turning No-AI mode on: their vectors come out of "people like you" matching, here and in ResourceHub
  // (the backend and ResourceHub stop making new ones). Best effort: the mode itself is already saved.
  if (patch[NO_AI_KEY] === true && current[NO_AI_KEY] !== true) await forgetVectors(user.id)

  return NextResponse.json({ preferences: merged })
}
