import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabase } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { withoutOtherPeople } from '@/lib/pathPrivacy'

/**
 * Data & Progress management for the signed-in user.
 *
 *   GET  /api/me/data                     -> full backup of the user's data (JSON)
 *   POST /api/me/data  { scope }          -> reset ('progress') or wipe ('all')
 *   PUT  /api/me/data  { backup }         -> restore rows from a backup JSON
 *
 * Auth is verified with the cookie-based client; the actual table operations
 * use the service-role admin client so we can also touch `user_paths` (which
 * has RLS enabled with no policies). Every operation is hard-scoped to the
 * caller's own user_id — a backup can never write another user's rows.
 */

const BACKUP_VERSION = 2
const reply = (data: object, status = 200) => NextResponse.json(data, {
  status, headers: { 'Cache-Control': 'private, no-store' },
})

// Tables that make up "progress" (cleared by both reset + full wipe).
const PROGRESS_TABLES = [
  'race_progress',
  'calendar_tasks',
  'life_stats_snapshots',
  'life_stats_checkins',
  'ideal_self_portraits',
] as const

// The generated plan. Only wiped on a full restart.
const PLAN_TABLE = 'user_paths'
// Private account-level personalization data. Included in backups and removed
// on a full restart, but preserved when the user resets progress only.
const PRIVATE_PROFILE_TABLES = ['user_diagnostic_profiles'] as const

const ALL_TABLES = [...PROGRESS_TABLES, PLAN_TABLE, ...PRIVATE_PROFILE_TABLES] as const
// In the download, so you have everything you saved, but not restored and not
// cleared by starting over: your moments (their captions and which task or
// milestone; the photos and videos stay in Memories), notes to yourself, and
// your Relationships profile (STEP 87); and the services Sign me up signed
// you up for (STEP 90: an account made stays made); and which of your items
// you approved for a training set, when and with which scrubber (STEP 95: ids,
// never text); and the achievements you've earned, and when (STEP 104: they
// stay earned, so starting over keeps them).
const EXPORT_ONLY_TABLES = ['moments', 'future_notes', 'match_profiles', 'service_signups', 'training_set_consents', 'achievement_unlocks'] as const
// Made from the plan by the database (STEP 92): which steps each version of
// your plan had, in categories and numbers only. In the download and cleared
// by starting over; never restored (saving the plan records it again).
// The private records from STEPs 111–112 have the same lifecycle. Consent must
// be given again after removal. Never import it or moderator decisions from a backup.
const NON_RESTORABLE_TABLES = ['plan_step_history', 'private_norms', 'path_experiences', 'signup_price_interest'] as const

// Per-table conflict targets used when restoring.
const CONFLICT: Record<string, string> = {
  race_progress: 'user_id,milestone_id,kind',
  calendar_tasks: 'user_id,client_id',
  life_stats_snapshots: 'user_id,snapshot_date',
  life_stats_checkins: 'user_id,checkin_date',
  ideal_self_portraits: 'user_id',
  // A person can have several paths: the key is (user_id, path_id). An upsert on user_id alone is
  // rejected by Postgres (42P10), which used to leave the plan out of every restore.
  user_paths: 'user_id,path_id',
  user_diagnostic_profiles: 'user_id',
}

/** A table this database doesn't have yet (its STEP isn't applied): not a failure, nothing to clear or restore. */
function missingTable(error: { code?: string; message?: string } | null | undefined): boolean {
  return Boolean(error && (error.code === '42P01' || error.code === 'PGRST205' || /does not exist|Could not find the table/i.test(error.message || '')))
}

async function requireUser(req: NextRequest) {
  const supabase = createServerSupabase()
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser()
  if (error || !user || req.headers.get('x-hurtle-owner') !== user.id) return null
  if (req.method !== 'GET' && (req.headers.get('origin') !== new URL(req.url).origin ||
    !/^application\/json(?:;|$)/i.test(req.headers.get('content-type') || ''))) return null
  return user
}

// ── GET: export everything ────────────────────────────────────────────
export async function GET(req: NextRequest) {
  const user = await requireUser(req)
  if (!user) return reply({ error: 'Could not verify your account.' }, 401)

  const admin = createAdminClient()
  const tables: Record<string, any[]> = {}
  const incomplete = () => reply({ error: 'Could not confirm a complete backup. Please try again.' }, 503)

  for (const table of [...ALL_TABLES, ...EXPORT_ONLY_TABLES, ...NON_RESTORABLE_TABLES]) {
    try {
      const { data, error } = await admin.from(table).select('*').eq('user_id', user.id)
      if (error) {
        if (!missingTable(error)) return incomplete()
        tables[table] = []
      } else if (!Array.isArray(data) || data.some(row => row?.user_id !== user.id)) {
        return incomplete()
      } else if (table === PLAN_TABLE) {
        // A backup holds the person's own data, not the other people their
        // plan was matched with (lib/pathPrivacy.ts).
        tables[table] = (data || []).map((row: any) => ({ ...row, payload: withoutOtherPeople(row.payload) }))
      } else {
        tables[table] = data || []
      }
    } catch {
      return incomplete()
    }
  }

  const backup = {
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    userId: user.id,
    tables,
  }

  return reply({ backup })
}

// ── POST: reset (progress) or full wipe (all) ─────────────────────────
export async function POST(req: NextRequest) {
  const user = await requireUser(req)
  if (!user) return reply({ error: 'Could not verify your account.' }, 401)

  let body: any = {}
  try {
    body = await req.json()
  } catch {
    body = {}
  }
  const scope = body?.scope
  if (scope !== 'all' && scope !== 'progress') return reply({ error: 'Choose what to reset.' }, 400)
  const targets = scope === 'all' ? [...ALL_TABLES, ...NON_RESTORABLE_TABLES] : PROGRESS_TABLES

  const admin = createAdminClient()
  const cleared: string[] = []
  const skipped: string[] = []

  for (const table of targets) {
    try {
      const { error } = await admin.from(table).delete().eq('user_id', user.id)
      if (error) {
        if (missingTable(error)) continue
        skipped.push(table)
      } else {
        cleared.push(table)
      }
    } catch {
      skipped.push(table)
    }
  }

  return reply({ ok: true, owner: user.id, scope, cleared, skipped })
}

// ── PUT: restore from a backup ────────────────────────────────────────
export async function PUT(req: NextRequest) {
  const user = await requireUser(req)
  if (!user) return reply({ error: 'Could not verify your account.' }, 401)

  let body: any
  try {
    body = await req.json()
  } catch {
    return reply({ error: 'Invalid JSON body' }, 400)
  }

  const backup = body?.backup
  if (!backup || typeof backup !== 'object' || !backup.tables || typeof backup.tables !== 'object') {
    return reply({ error: 'A valid backup object is required' }, 400)
  }

  const admin = createAdminClient()
  const restored: Record<string, number> = {}
  const skipped: string[] = []

  for (const table of ALL_TABLES) {
    const rows = backup.tables[table]
    if (!Array.isArray(rows) || rows.length === 0) continue

    // Force ownership to the current user — a backup can only ever restore into
    // the caller's own account, never someone else's.
    const scoped = rows.map((r: any) => {
      const row = { ...r, user_id: user.id }
      // Older backups can have a path without its id; give it the id a first path gets.
      if (table === 'user_paths' && !row.path_id) row.path_id = `path_${user.id}`
      return row
    })

    try {
      const { error } = await admin
        .from(table)
        .upsert(scoped, { onConflict: CONFLICT[table] || 'user_id' })
      if (error) {
        if (missingTable(error)) continue
        skipped.push(table)
      } else {
        restored[table] = scoped.length
      }
    } catch {
      skipped.push(table)
    }
  }

  return reply({ ok: true, owner: user.id, restored, skipped })
}

export const dynamic = 'force-dynamic'
