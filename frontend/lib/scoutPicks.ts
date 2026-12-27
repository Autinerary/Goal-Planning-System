import type { SupabaseClient } from '@supabase/supabase-js'
import { islandPlan } from './islandPlan'
import { cleanEdits, resourceIdOf, toolKey } from './milestoneTools'
import { audienceMatcher } from './stepFit.js'
import type { Picks } from './directoryAnswer'

export type Focus = { owner: string; pathId?: string; stepId?: string; steps: string[] }

/** User-scoped RLS client. Step IDs can narrow a goal to what is on the
 * island, never expand it or select rows from a different goal or plan. */
export async function scoutPicks(db: SupabaseClient, owner: string, focus: Focus): Promise<Picks> {
  if (focus?.owner !== owner || !Array.isArray(focus.steps) || focus.steps.length > 500) throw new Error('scope')
  const saved: Picks['saved'] = new Map()
  const removed = new Set<string>()
  // Match /api/me/path: some older accounts have no explicitly active row.
  // Still require the exact path, owner and visible step before using a pick.
  const { data, error } = await db.from('user_paths').select('path_id,payload').eq('user_id', owner)
    .order('is_active', { ascending: false }).order('updated_at', { ascending: false })
    .limit(1).abortSignal(AbortSignal.timeout(3500)).maybeSingle()
  if (error) throw new Error('read')
  if (!data) return { summary: 'There’s no active plan to check.', saved, removed }
  if (!focus.stepId) return { summary: 'Choose a visible step to check saved picks.', saved, removed }
  if (!data.payload || data.path_id !== focus.pathId || (data.payload.userId && data.payload.userId !== owner)) throw new Error('stale')
  const { goals } = islandPlan(data.payload, new Set(), true)
  const goal = goals.find(g => g.steps.some(s => s.id === focus.stepId))
  if (!goal || !focus.steps.includes(focus.stepId) || !focus.steps.every(id => goal.steps.some(s => s.id === id))) throw new Error('step')
  const visible = goal.steps.filter(s => focus.steps.includes(s.id))
  const current = visible.find(s => s.id === focus.stepId)!
  const all = new Set<string>()
  for (const step of [current, ...visible.filter(s => s !== current)]) {
    for (const key of cleanEdits(data.payload.toolEdits?.[step.id]).removed) removed.add(key.replace(/^sh_/, '').toLowerCase())
    for (const tool of step.tools) {
      all.add(toolKey(tool))
      const id = resourceIdOf(tool)?.toLowerCase()
      if (id && !saved.has(id)) saved.set(id, { here: step === current, accepts: audienceMatcher(step) })
    }
  }
  const summary = `Saved picks: ${current.tools.length} on this step, ${all.size} across this goal.` +
    (all.size > saved.size ? ' Some saved tools have no directory ID to check.' : '')
  return { summary, step: current.name, saved, removed }
}