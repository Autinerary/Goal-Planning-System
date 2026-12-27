import type { SupabaseClient } from '@supabase/supabase-js'
import { toolsFromRecs, type PlanTool } from './milestoneTools'
import { savedPlanTasks } from './taskDay'

/**
 * The signed-in person's active plan (user_paths, the row /api/me/path
 * reads), for the server routes that change one part of it: a milestone's
 * tools (app/api/me/path/tools) and the goals, dreams and obstacles
 * (app/api/me/path/profile). Each change reads the row again just before
 * writing and sets only its own part, so another change saved meanwhile is
 * kept. Server only (the service role, after the route has checked who is
 * asking).
 */

export interface PathRow {
  path_id: string
  payload: Record<string, any>
  updated_at: string
  is_active: boolean
}

export async function activePathRow(admin: SupabaseClient, userId: string): Promise<PathRow | null> {
  const { data, error } = await admin
    .from('user_paths')
    .select('path_id, payload, updated_at, is_active')
    .eq('user_id', userId)
    .order('is_active', { ascending: false })
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error || !data || !data.payload || typeof data.payload !== 'object') return null
  return data as PathRow
}

/**
 * Change the plan and save it: `change` gets the latest payload and returns
 * it changed. Returns the saved payload, or null when the plan changed hands
 * (another plan became active) or could not be saved.
 */
export async function updateActivePath(
  admin: SupabaseClient,
  userId: string,
  pathId: string,
  change: (payload: Record<string, any>) => Record<string, any>,
): Promise<Record<string, any> | null> {
  const latest = await activePathRow(admin, userId)
  if (!latest || latest.path_id !== pathId) return null
  const next = change(latest.payload)
  if (next === latest.payload) return latest.payload
  // The plan is a single JSON document. Don't overwrite an intervening edit
  // or a path switch between the last read and the write.
  const { data, error } = await admin.from('user_paths').update({ payload: next, updated_at: new Date().toISOString() })
    .eq('user_id', userId).eq('path_id', pathId).eq('is_active', latest.is_active).eq('updated_at', latest.updated_at)
    .select('path_id').maybeSingle()
  return error || data?.path_id !== pathId ? null : next
}

/** One agent's stored result in the plan ('path_planning', 'tool_recommendation'). */
export function agentResult(payload: Record<string, any>, agentId: string): Record<string, any> | null {
  const found = (Array.isArray(payload?.agentResponses) ? payload.agentResponses : []).find((r: any) => r?.agentId === agentId)
  return found?.result && typeof found.result === 'object' ? found.result : null
}

/** A route parameter is not a saved identity. Recheck the active row on
 * writes, including older flat/nested plans and energy-specific tasks. */
export async function activePlanHas(client: SupabaseClient, owner: string, kind: 'task' | 'step', id: string) {
  const row = await activePathRow(client, owner)
  if (!row) return false
  const { payload } = row
  const planning = agentResult(payload, 'path_planning')
  const calendar = agentResult(payload, 'calendar_optimization')
  const array = (items: unknown): any[] => Array.isArray(items) ? items : []
  const steps = [
    ...array(planning?.milestones), ...array(payload.milestones), ...array(payload.path?.milestones),
    ...array(payload.races).flatMap(r => array(r?.milestones)),
  ].filter(m => typeof m?.id === 'string' && m.id.trim())
  if (kind === 'step') return steps.some(m => m.id === id)
  return savedPlanTasks(payload.schedule || calendar?.schedule, planning?.tasks ?? payload.tasks, calendar?.scenarios, steps).has(id)
}

export interface PlanMilestone {
  id: string
  name: string
  description?: string
  goal?: string
  forPerson?: string
  audience?: string | null
  dimension?: string
}

/** Every milestone in the plan, once (its races first, then path planning's list). */
export function planMilestones(payload: Record<string, any>): PlanMilestone[] {
  const seen = new Map<string, PlanMilestone>()
  const add = (m: any) => {
    if (m && typeof m.id === 'string' && !seen.has(m.id)) {
      seen.set(m.id, {
        id: m.id, name: String(m.name || m.title || ''), description: m.description, goal: m.goal, dimension: m.dimension || m.category,
        forPerson: m.forPerson, audience: m.audience ?? payload.userProfile?.audience,
      })
    }
  }
  for (const race of Array.isArray(payload?.races) ? payload.races : []) for (const m of Array.isArray(race?.milestones) ? race.milestones : []) add(m)
  for (const m of agentResult(payload, 'path_planning')?.milestones || []) add(m)
  for (const list of [payload.milestones, payload.path?.milestones]) if (Array.isArray(list)) for (const m of list) add(m)
  return Array.from(seen.values())
}

/** The tools the plan recommended for a milestone, as the pages show them. */
export function planTools(payload: Record<string, any>, milestoneId: string): PlanTool[] {
  const step = planMilestones(payload).find(m => m.id === milestoneId)
  const recommendations = agentResult(payload, 'tool_recommendation')?.recommendations ?? payload.recommendations
  return step ? toolsFromRecs(recommendations?.[milestoneId], step) : []
}
