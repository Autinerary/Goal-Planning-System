import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabase } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { activePathRow, planMilestones, planTools, updateActivePath } from '@/lib/activePath'
import {
  MAX_REACHED, MAX_TOOLS, cleanEdits, excludedKeys, resourceIdOf, toolKey, visibleTools, withAdded, withRemoved, withRestored,
  type PlanTool, type ToolEdits,
} from '@/lib/milestoneTools'
import { personPlace, rankMore, toPlanTool } from '@/lib/moreTools'
import { directoryForStep, homePlace } from '@/lib/directoryAnswer'
import { hubSearch } from '@/lib/hubSearch'
import { islandPlan } from '@/lib/islandPlan'
import { hubPool } from '@/lib/hubPool'
import { townOf } from '@/lib/townCentre'

export const dynamic = 'force-dynamic'

const HUB_URL = process.env.NEXT_PUBLIC_SERVICE_HUB_URL || 'http://localhost:3001'

/**
 * A milestone's tools (the team's notes on the Milestone view, October 2026):
 *   POST { milestoneId, action: 'preview', owner } read only, no change to the plan
 *   POST { milestoneId, action: 'remove', key }   take a tool off the list
 *   POST { milestoneId, action: 'restore', key }  put it back
 *   POST { milestoneId, action: 'more' }          add the next best one, until
 *                                                 there are 5 (MAX_REACHED)
 * Kept in the plan (payload.toolEdits), so the list is the same on every
 * device; the plan's own recommendations are never changed. Returns the
 * milestone's edits.
 */
export async function POST(req: NextRequest) {
  const supabase = createServerSupabase()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const milestoneId = typeof body?.milestoneId === 'string' ? body.milestoneId.slice(0, 200) : ''
  const action = body?.action
  const key = typeof body?.key === 'string' ? body.key.slice(0, 200) : ''
  if (!milestoneId || !['remove', 'restore', 'more', 'preview'].includes(action)) {
    return NextResponse.json({ error: 'Say which milestone, and preview, remove, restore or more.' }, { status: 400 })
  }
  if ((action === 'preview' || body.owner != null) && body.owner !== user.id) return NextResponse.json({ error: 'Account changed.' }, { status: 403 })

  const admin = createAdminClient()
  const row = await activePathRow(admin, user.id)
  if (!row || (row.payload.userId && row.payload.userId !== user.id)) return NextResponse.json({ error: 'No plan yet.' }, { status: 404 })
  const visible = islandPlan(row.payload as Parameters<typeof islandPlan>[0], new Set(), true).steps.find(m => m.id === milestoneId)
  if (!visible) return NextResponse.json({ error: 'That milestone isn’t in your plan.' }, { status: 404 })
  const milestone = { ...planMilestones(row.payload).find(m => m.id === milestoneId), name: visible.name }

  const base = planTools(row.payload, milestoneId)
  const edits = cleanEdits(row.payload.toolEdits?.[milestoneId])
  let next: ToolEdits = edits
  let added: PlanTool | null = null

  if (action === 'remove') {
    if (!visibleTools(base, edits).some((t) => toolKey(t) === key)) return NextResponse.json({ error: 'That tool isn’t on the list.' }, { status: 400 })
    next = withRemoved(edits, key)
  } else if (action === 'restore') {
    if (!edits.removed.includes(key)) return NextResponse.json({ edits, full: visibleTools(base, edits).length >= MAX_TOOLS })
    if (visibleTools(base, edits).length >= MAX_TOOLS) return NextResponse.json({ error: MAX_REACHED, full: true }, { status: 409 })
    next = withRestored(edits, key)
  } else {
    if (action === 'more' && visibleTools(base, edits).length >= MAX_TOOLS) return NextResponse.json({ error: MAX_REACHED, full: true }, { status: 409 })
    const exclude = excludedKeys(base, edits)
    const { data: profile } = await admin.from('profiles').select('location').eq('id', user.id).maybeSingle()
    const lookup = await directoryForStep({ db: supabase, search: hubSearch, home: homePlace(profile?.location) }, milestone, exclude)
    if (action === 'preview') return NextResponse.json({ answer: lookup?.answer ?? null }, { headers: { 'Cache-Control': 'private, no-store' } })
    if (lookup) {
      if (lookup.unavailable) return NextResponse.json({ error: 'Directory search is unavailable. Please try again.' }, { status: 503 })
      // Only an exact match, never a closest alternative or a client-supplied ID.
      const pick = lookup.first
      if (pick) {
        const count = pick.ratingCount ?? 0
        added = toPlanTool({ ...pick, location: personPlace(pick.location), description: pick.description ?? null,
          category: pick.category ?? null, tags: pick.tags ?? null, cost_type: pick.cost_type ?? null, price: pick.price ?? null },
          HUB_URL, count && pick.averageRating ? { count, sum: count * pick.averageRating, norms: {} } : undefined)
      }
    } else {
      const { pool, ratings } = await hubPool(admin)
      const up = row.payload.userProfile
      const place = personPlace(profile?.location, up?.location, up?.demographics?.location)
      const norms = Array.isArray(up?.barrierTypes) ? up.barrierTypes : []
      const options = { place, townOf, exclude, norms, ratings, limit: 1, hubUrl: HUB_URL }
      // For other steps prefer the plan's next pick with its current eligibility and price.
      for (const pick of base) {
        if (exclude.has(toolKey(pick))) continue
        const id = resourceIdOf(pick)
        if (!id && !place) { added = pick; break }
        const listing = pool.find(r => r.id === id)
        const current = listing && rankMore([listing], milestone, options)[0]
        if (!current) continue
        added = { ...current, id: pick.id, helpsWith: pick.helpsWith, estimatedTime: pick.estimatedTime }
        break
      }
      added ??= rankMore(pool, milestone, options)[0] ?? null
    }
    if (!added) {
      return NextResponse.json({ edits, added: null, full: false, message: lookup?.answer.reply || 'Nothing else in ResourceHub matches this milestone yet.' })
    }
    next = withAdded(base, edits, added)
  }

  const saved = await updateActivePath(admin, user.id, row.path_id, (payload) => ({
    ...payload,
    toolEdits: { ...(payload.toolEdits && typeof payload.toolEdits === 'object' ? payload.toolEdits : {}), [milestoneId]: next },
  }))
  if (!saved) return NextResponse.json({ error: 'Could not save that. Try again.' }, { status: 409 })
  return NextResponse.json({ edits: next, added, full: visibleTools(base, next).length >= MAX_TOOLS })
}
