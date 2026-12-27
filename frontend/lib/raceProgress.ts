// Real progress computation for races.
//
// A race's progress = the percentage of that race's milestones the user has
// actually marked complete. Completion is persisted server-side in the
// `race_progress` table and surfaced via GET /api/me/progress. Milestones are
// attributed to a race by `raceId` first (e.g. "race_0" from the path agent),
// then by matching the goal text. When nothing can be attributed we return
// null so the caller can fall back to a stored/placeholder value instead of
// showing a misleading 0%.

export interface ProgressMilestone {
  id: string
  goal?: string
  raceId?: string
  dimension?: string
}

const norm = (s?: string) => (s || '').trim().toLowerCase()

/** A failed read must not clear the island, or unlock a second completion. */
export async function readCompletedProgress(expectedOwner?: string, signal?: AbortSignal) {
  const res = await fetch('/api/me/progress?kind=completed', { cache: 'no-store', credentials: 'include', signal })
  if (!res.ok) throw new Error('Progress unavailable')
  const { progress, owner } = await res.json()
  if (!Array.isArray(progress) || (expectedOwner && owner !== expectedOwner)) throw new Error('Progress unavailable')
  const ids = new Set<string>()
  const dates: Date[] = []
  for (const row of progress) {
    if (row?.kind !== 'completed' || typeof row.milestone_id !== 'string' || !row.milestone_id) throw new Error('Invalid progress')
    if (!ids.has(row.milestone_id) && typeof row.completed_at === 'string') {
      const date = new Date(row.completed_at)
      if (Number.isFinite(date.getTime())) dates.push(date)
    }
    ids.add(row.milestone_id)
  }
  return { ids, dates }
}

export async function readCompletedMilestoneIds(owner?: string): Promise<Set<string>> {
  return (await readCompletedProgress(owner)).ids
}

export const PROGRESS_CHANGED = 'hurtle:progress-changed'
export type ProgressChange = { owner: string; id: string; done: boolean }
export function progressSaved(change: ProgressChange) {
  window.dispatchEvent(new CustomEvent(PROGRESS_CHANGED, { detail: change }))
}

export function confirmedMilestone(data: any, owner: string, id: string) {
  return data?.ok === true && data.owner === owner && data.milestone_id === id &&
    data.kind === 'completed' && typeof data.changed === 'boolean'
}

/** Legacy callers without an unavailable state. */
export async function fetchCompletedMilestoneIds(): Promise<Set<string>> {
  return readCompletedMilestoneIds().catch(() => new Set<string>())
}

/**
 * Progress for a single race = % of that race's milestones marked completed.
 * Returns null when no milestones can be attributed to the race.
 */
export function computeRaceProgress(
  race: { id?: string; name?: string },
  milestones: ProgressMilestone[],
  completedIds: Set<string>
): number | null {
  if (!milestones.length) return null

  const byRaceId = race.id
    ? milestones.filter((m) => m.raceId && norm(m.raceId) === norm(race.id))
    : []
  const matched = byRaceId.length
    ? byRaceId
    : milestones.filter((m) => m.goal && norm(m.goal) === norm(race.name))

  if (!matched.length) return null
  const done = matched.filter((m) => completedIds.has(m.id)).length
  return Math.round((done / matched.length) * 100)
}

/** Overall progress = % of ALL milestones completed. Null when none exist. */
export function computeOverallProgress(
  milestones: ProgressMilestone[],
  completedIds: Set<string>
): number | null {
  if (!milestones.length) return null
  const done = milestones.filter((m) => completedIds.has(m.id)).length
  return Math.round((done / milestones.length) * 100)
}
