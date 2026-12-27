import { backendAuthHeaders } from './backendAuth'
import { fetchWithTimeout } from './backendTimeout'
import { loadOwnModel } from './localModel'
import { loadPreferences } from './preferences'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000'
const RETRY_MS = 10 * 60 * 1000 // as in backend/core/step_lines.py

type Line = { name?: unknown; general?: unknown }
type Plan = { id?: string; stepLines?: { triedAt?: string }; agentResponses?: { agentId?: string; result?: { tasks?: Line[] } }[] }

// The same five lines every step got while the AI couldn't answer (plans made before 26 December 2026).
const OLD = /^(?:Research and gather information|Create action plan|Take first small step|Review and adjust approach|Complete and celebrate): /

/** Whether a saved plan still has lines the AI never wrote. */
export function needsStepLines(plan: Plan | null | undefined, now = Date.now()): boolean {
  const tasks = plan?.agentResponses?.find(r => r?.agentId === 'path_planning')?.result?.tasks
  if (!Array.isArray(tasks)) return false
  const tried = Date.parse(plan?.stepLines?.triedAt || '')
  const due = !(now - tried < RETRY_MS)
  return tasks.some(t => typeof t?.name === 'string' && (OLD.test(t.name) || (due && t.general === true)))
}

const asked = new Set<string>()

/** Has them written, once a visit (POST /api/paths/me/step-lines). True when the plan changed. */
export async function writeStepLines(plan: Plan): Promise<boolean> {
  // “Use my own model” is on: their plan never goes to a cloud model unasked.
  if (!plan.id || asked.has(plan.id) || !needsStepLines(plan) || loadOwnModel().enabled) return false
  asked.add(plan.id)
  try {
    const auth = await backendAuthHeaders()
    if (!auth.Authorization) return false
    const res = await fetchWithTimeout(`${API_URL}/api/paths/me/step-lines`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...auth },
      body: JSON.stringify({ languageStyle: loadPreferences().languageStyle || null }),
    })
    return res.ok && Number((await res.json())?.written) > 0
  } catch {
    return false // the lines stay as they are; the next visit asks again
  }
}
