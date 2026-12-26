import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabase } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { activePathRow, updateActivePath } from '@/lib/activePath'
import { islandPlan } from '@/lib/islandPlan'
import { cleanStepText, stepCopies, withStepEdit, withStepRestored } from '@/lib/stepEdits'

export const dynamic = 'force-dynamic'

/**
 * A step of the plan in the person's own words (the step's page, "Put this step in your own words"):
 *   POST { milestoneId, name, description }   save it in their words, everywhere the plan keeps the step
 *   POST { milestoneId, action: 'restore' }   put the planner's version back
 * The planner's version is kept (payload.stepEdits, lib/stepEdits.ts). Edited steps can go into the person's
 * training set (Settings, Models, Build my training set).
 */
export async function POST(req: NextRequest) {
  const supabase = createServerSupabase()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })
  const owner = req.headers.get('x-hurtle-owner')
  const conflict = () => NextResponse.json({ error: 'Your account or step changed. Please review it again.' }, { status: 409 })
  if (owner !== null && owner !== user.id) return conflict()
  const body = await req.json().catch(() => ({}))
  const milestoneId = typeof body?.milestoneId === 'string' ? body.milestoneId.slice(0, 200) : ''
  if (!milestoneId) return NextResponse.json({ error: 'Say which step.' }, { status: 400 })
  const restore = body?.action === 'restore'
  const text = restore ? null : cleanStepText(body?.name, body?.description)
  if (text && 'error' in text) return NextResponse.json({ error: text.error }, { status: 400 })

  const admin = createAdminClient()
  const row = await activePathRow(admin, user.id)
  if (!row) return NextResponse.json({ error: 'No plan yet.' }, { status: 404 })
  if (body.pathId !== undefined && body.pathId !== row.path_id) return conflict()
  if (!stepCopies(row.payload, milestoneId).length) return NextResponse.json({ error: 'That step isn’t in your plan.' }, { status: 404 })

  let changed = false, stale = false
  const saved = await updateActivePath(admin, user.id, row.path_id, (payload) => {
    const visible = body.before && islandPlan(payload, new Set(), true).steps.find(s => s.id === milestoneId)
    if ((body.generatedAt !== undefined && body.generatedAt !== payload.generatedAt) ||
      (body.before && (!visible || visible.name !== body.before.name || visible.description !== body.before.description))) {
      stale = true
      return payload
    }
    const next = restore ? withStepRestored(payload, milestoneId) : withStepEdit(payload, milestoneId, text as { name: string; description: string })
    changed = !!next
    return next ?? payload
  })
  if (stale || !saved) return conflict()
  const receipt = await activePathRow(admin, user.id)
  if (receipt?.path_id !== row.path_id) return conflict()
  const step = stepCopies(receipt.payload, milestoneId)[0]
  return NextResponse.json({
    owner: user.id, milestoneId, pathId: row.path_id,
    name: step?.name ?? '',
    description: step?.description ?? '',
    edited: !!receipt.payload.stepEdits?.[milestoneId],
    changed,
  })
}
