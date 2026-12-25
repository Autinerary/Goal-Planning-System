import { NextRequest, NextResponse } from 'next/server'
import { isDeepStrictEqual } from 'node:util'
import { activePlanHas } from '@/lib/activePath'
import { createServerSupabase } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { NO_AI_KEY } from '@/lib/noAi'
import { childWithoutAi } from '@/lib/noAiServer'
import { applyTaskChange, type TaskChange } from '@/lib/planTaskDone'

const SERVER_ONLY_KEYS = ['lookups', 'planTaskVersion']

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
 * widget size, accent, view preference, etc. — across devices.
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

  return NextResponse.json({ owner: user.id, preferences: data?.preferences ?? null, noSavedPreferences: data?.preferences == null,
    // Chat is off on a child's account (lib/childAccount.ts), as in No-AI mode.
    ...(childWithoutAi(user) && { childAccount: true }) })
}

/**
 * POST /api/me/preferences
 * Merge-update the signed-in user's preferences JSON on their profiles row.
 * Used by in-app customization controls (layout placement/size/color, view
 * preference) so changes made after onboarding persist server-side.
 *
 * Body: a partial preferences object, e.g.
 *   { layout: { widgetSize: 'large', accent: 'rose' } }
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

  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    return NextResponse.json({ error: 'Invalid body' }, { status: 400 })
  }
  const taskChange: TaskChange | undefined = patch.planTaskChange
  const owner = req.headers.get('x-hurtle-owner')
  if ((owner && owner !== user.id) || 'planTaskDone' in patch || 'planTaskAt' in patch || 'doneHours' in patch ||
      ('planTaskChange' in patch && (!taskChange || Object.keys(patch).length !== 1 || owner !== user.id))) {
    return NextResponse.json({ error: 'Reload the task checklist and try again.' }, { status: 409 })
  }
  if ('planTiming' in patch) {
    const timing = patch.planTiming
    if (!['auto', 'morning', 'afternoon', 'evening'].includes(timing?.start) || !['winter', 'ontario', 'none'].includes(timing?.breaks)) {
      return NextResponse.json({ error: 'Invalid task timing' }, { status: 400 })
    }
    patch.planTiming = { start: timing.start, breaks: timing.breaks }
  }

  // Read current preferences so we can shallow-merge (and deep-merge layout).
  const { data: existing, error: readError } = await supabase
    .from('profiles')
    .select('preferences')
    .eq('id', user.id)
    .maybeSingle()

  if (readError) return NextResponse.json({ error: 'Preferences unavailable' }, { status: 503 })
  const current = (existing?.preferences as Record<string, any>) || {}
  // Keys only the server writes: a page can't set or clear them (the old look-up counter lived here).
  for (const key of SERVER_ONLY_KEYS) delete (patch as Record<string, unknown>)[key]
  const taskResult = taskChange && applyTaskChange(current, taskChange)
  if (taskChange && !taskResult) return NextResponse.json({ error: 'Check your task and week.' }, { status: 409 })
  if (taskChange && 'id' in taskChange && !await activePlanHas(supabase, user.id, 'task', taskChange.id)) {
    return NextResponse.json({ error: 'Check your active plan.' }, { status: 409 })
  }
  const receipt = taskChange && taskResult ? {
    taskChanged: taskResult.changed,
    ...('id' in taskChange && { taskId: taskChange.id, week: taskChange.week }),
  } : {}
  if (taskResult) {
    if (!taskResult.changed) return NextResponse.json({ owner: user.id, ...receipt, preferences: taskResult.progress })
    patch = taskResult.progress
  }
  // No-AI mode (lib/noAi.ts) is on or off, nothing in between: anything else is dropped, not saved.
  if (NO_AI_KEY in patch && typeof patch[NO_AI_KEY] !== 'boolean') delete (patch as Record<string, unknown>)[NO_AI_KEY]
  // Advance on every write: an in-flight task must not overwrite a newer
  // privacy setting, just as a layout update must not erase a new tick.
  const merged: Record<string, any> = { ...current, ...patch, planTaskVersion: crypto.randomUUID() }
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

  // A concurrent task save in another tab/device must not be overwritten by
  // this older JSON snapshot, even when this request only changes layout.
  const write = existing ? supabase.from('profiles').update({ preferences: merged }).eq('id', user.id)
    : supabase.from('profiles').insert({ id: user.id, preferences: merged })
  if (existing) {
    if (current.planTaskVersion) write.eq('preferences->>planTaskVersion', current.planTaskVersion)
    else write.is('preferences->>planTaskVersion', null)
  }
  const { data: saved, error } = await write.select('preferences').maybeSingle()

  if (error || !saved?.preferences || saved.preferences.planTaskVersion !== merged.planTaskVersion) {
    return NextResponse.json({ error: 'Could not confirm preferences' }, { status: 503 })
  }
  if (taskResult && Object.entries(taskResult.progress).some(([key, value]) => !isDeepStrictEqual(saved.preferences[key], value))) {
    return NextResponse.json({ error: 'Could not confirm task' }, { status: 503 })
  }

  // Turning No-AI mode on: their vectors come out of "people like you" matching, here and in ResourceHub
  // (the backend and ResourceHub stop making new ones). Best effort: the mode itself is already saved.
  if (patch[NO_AI_KEY] === true && current[NO_AI_KEY] !== true) await forgetVectors(user.id)

  return NextResponse.json({ owner: user.id, ...receipt, preferences: taskResult ? taskResult.progress : saved.preferences })
}
