/**
 * The tools recommended for one milestone (the team's notes on the Milestone
 * view, October 2026): "Wishlist", "Currently Using" and "Used", where
 * clicking the chosen one again clears it; "How well did it help" only once
 * it is "Used", and for that tool alone; remove a tool; "recommend more"
 * until the milestone has 5 ("max resources for this milestone reached");
 * and "View in ResourceHub" instead of the service's own site.
 *
 * Statuses are ResourceHub's own (saved_resources.status: 'wishlist',
 * 'current', and 'past', which it shows as "Completed"), so they show there
 * too, and "Used" counts as experience for rating there (can_rate(), STEP 79).
 */

import { audienceMatcher, stepMatcher, type Step } from './stepFit.js'
import { costRank, planCost, type CostEvidence } from './listingCost.js'
import { eventEnded } from './search/events.js'

// Display requires evidence even on old plans and when current labels are unavailable.
export { costLabel, costRank, priceLabel } from './listingCost.js'

export type ToolStatus = 'wishlist' | 'current' | 'past'

export const STATUS_OPTIONS: ReadonlyArray<{ id: ToolStatus; label: string }> = [
  { id: 'wishlist', label: 'Wishlist' },
  { id: 'current', label: 'Currently Using' },
  { id: 'past', label: 'Used' },
]

export const isToolStatus = (v: unknown): v is ToolStatus => v === 'wishlist' || v === 'current' || v === 'past'

/** The most tools one milestone shows. */
export const MAX_TOOLS = 5

export const MAX_REACHED = 'Max resources for this milestone reached'

export interface PlanTool extends CostEvidence {
  /** The agent's id, e.g. "sh_<uuid>" for a ResourceHub resource. */
  id: string
  /** The ResourceHub resource, when the tool is one. */
  resourceId?: string | null
  name: string
  description?: string
  /** service | product | commentary | other */
  type?: string
  url?: string
  rating?: number | null
  reviews?: number
  estimatedTime?: number
  category?: string | null
  helpsWith?: { category: string; points: string[] }[]
  /** Where the service is ("Toronto, ON"), and whether it also works online or by phone. */
  place?: string | null
  online?: boolean
  /** Added with "Recommend more". */
  added?: boolean
}

const SELF_NAME = /^\s*(autinerary|resource\s*hub|service\s*hub)\b/i
const HUB_URL = (process.env.NEXT_PUBLIC_SERVICE_HUB_URL || 'http://localhost:3001').replace(/\/$/, '')

// Resolve legacy links for identity only. Never reuse the stored host or query.
function listingLink(t: PlanTool) {
  const resourceId = resourceIdOf(t)
  return resourceId ? { resourceId, url: `${HUB_URL}/resources/${resourceId}` } : {}
}

/**
 * The plan's recommendations for one milestone (tool_recommendation's
 * `recommendations[milestoneId]`), as the pages and the server both read
 * them: free first, then the cheapest; plans made before the agent ordered
 * them that way get the same order. Ties keep the agent's order.
 */
export function toolsFromRecs(recs: unknown, step?: Step): PlanTool[] {
  const matches = step && stepMatcher(step)
  const eligible = step && audienceMatcher(step)
  return (Array.isArray(recs) ? recs : [])
    // Never Autinerary's or ResourceHub's own listing: the agent leaves it
    // out now (is_self_listing), and plans made before still hold it.
    .filter((t: any) => t && typeof t === 'object' && t.name && !SELF_NAME.test(String(t.name)))
    // Check the original fields before projection, without renumbering saved fallback IDs.
    .map((t: any, i: number): PlanTool | null => eligible && !eligible(t) ? null : ({
      id: String(t.id || `t${i}`),
      resourceId: null,
      ...listingLink(t),
      name: String(t.name),
      description: t.description || '',
      type: t.type === 'service' || t.type === 'commentary' || t.type === 'product' ? t.type : 'other',
      rating: verifiedRating(t),
      reviews: Number.isSafeInteger(t.reviews) && t.reviews > 0 ? t.reviews : 0,
      ...(Number.isFinite(t.estimatedTime) && t.estimatedTime > 0 && { estimatedTime: t.estimatedTime }),
      ...planCost(t),
      ...(t.kind === 'product' && { kind: 'product' }),
      category: t.category ?? null,
      ...(typeof t.place === 'string' && t.place && { place: t.place.slice(0, 120) }),
      ...(t.online === true && { online: true }),
      helpsWith: Array.isArray(t.helpsWith) ? t.helpsWith.flatMap((h: any) => {
        const points = Array.isArray(h?.points) ? h.points.filter((p: unknown) => typeof p === 'string' && (!matches || matches(p))) : []
        return points.length ? [{ category: String(h.category || ''), points }] : []
      }) : undefined,
    }))
    .filter((t): t is PlanTool => t !== null && !eventEnded(t) && (!matches || matches([t.name, t.category, t.description].join(' '))))
    .map((t, i) => ({ t, i }))
    .sort((a, b) => {
      const [ga, pa] = costRank(a.t)
      const [gb, pb] = costRank(b.t)
      return ga - gb || pa - pb || a.i - b.i
    })
    .map(({ t }) => t)
}

/** What the person changed about a milestone's list (kept in the plan: payload.toolEdits). */
export interface ToolEdits {
  removed: string[]
  added: PlanTool[]
}

export const NO_EDITS: ToolEdits = { removed: [], added: [] }

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

/** The ResourceHub resource a tool is, from its id ("sh_<uuid>") or a /resources/<uuid> link. */
export function resourceIdOf(tool: Pick<PlanTool, 'id' | 'resourceId' | 'url'>): string | null {
  if (typeof tool.resourceId === 'string' && tool.resourceId.length === 36 && UUID.test(tool.resourceId)) return tool.resourceId
  const fromId = typeof tool.id === 'string' && tool.id.startsWith('sh_') ? tool.id.slice(3) : ''
  if (UUID.test(fromId) && fromId.length === 36) return fromId
  const m = typeof tool.url === 'string' && tool.url.match(new RegExp(`/resources/(${UUID.source})(?:[/?#]|$)`, 'i'))
  return m ? m[1] : null
}

/** One key per tool for its status, rating and removal: the resource when it is one. */
export const toolKey = (tool: Pick<PlanTool, 'id' | 'resourceId' | 'url'>): string => resourceIdOf(tool) || tool.id

/** Clicking a status: the one already chosen clears it; another replaces it. */
export function nextStatus(current: ToolStatus | null | undefined, clicked: ToolStatus): ToolStatus | null {
  return current === clicked ? null : clicked
}

/** Rating is asked only once the tool has been used. */
export const canRate = (status: ToolStatus | null | undefined): boolean => status === 'past'

// Manual additions on older plans can carry raw prices and links too. Keep
// their order and other details, but don't spread those fields back over the offer.
function savedTool(t: PlanTool): PlanTool {
  const { resourceId, url, price, currency, costType, costSource, sourceType, sourceRef, importBatch, usualCost,
    cost_type, cost_source, source_type, source_ref, import_batch, ...details } = t
  const hadCost = price !== undefined || costType !== undefined || cost_type !== undefined || usualCost !== undefined
  return { ...details, ...listingLink(t), ...(hadCost && planCost(t)) }
}

/** Clean the stored edits (they come back from JSON). */
export function cleanEdits(raw: unknown): ToolEdits {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<ToolEdits>
  const removed = Array.isArray(r.removed) ? r.removed.filter((x): x is string => typeof x === 'string').slice(0, 100) : []
  const added = Array.isArray(r.added)
    ? r.added.filter((t): t is PlanTool => !!t && typeof t === 'object' && typeof t.id === 'string' && typeof t.name === 'string' && !eventEnded(t)).slice(0, MAX_TOOLS).map(savedTool)
    : []
  return { removed, added }
}

/**
 * The list shown: the plan's first five (free first, as the agent ordered
 * them), less any removed, then any added with "Recommend more"; never more
 * than five, and each tool once.
 */
/**
 * A plan's tools without the listings ResourceHub has taken down. A tool is hidden only when its listing was checked
 * and is no longer approved (rejected or removed): a tool that isn't a ResourceHub listing, or a listing not checked
 * yet (or whose check failed), stays. On 22 October 2026, 54 plans still showed listings rejected on 22 September.
 */
export function stillListed<T extends Pick<PlanTool, 'id' | 'resourceId' | 'url'>>(
  tools: readonly T[],
  checked: ReadonlySet<string>,
  listed: ReadonlySet<string>,
): T[] {
  return tools.filter((t) => {
    const id = resourceIdOf(t)
    return !id || !checked.has(id) || listed.has(id)
  })
}

export function visibleTools(base: readonly PlanTool[], edits: ToolEdits = NO_EDITS, max = MAX_TOOLS): PlanTool[] {
  const removed = new Set(edits.removed)
  const seen = new Set<string>()
  const out: PlanTool[] = []
  // Reserve room for the person's additions even when filtering old generated
  // recommendations brings a different tool inside the first five.
  const added = new Map(edits.added.filter(t => !removed.has(toolKey(t))).map(t => [toolKey(t), { ...savedTool(t), added: true }]))
  for (const tool of base.slice(0, max)) {
    const key = toolKey(tool)
    if (removed.has(key) || added.has(key) || seen.has(key) || out.length >= max - added.size) continue
    seen.add(key)
    out.push(savedTool(tool))
  }
  return [...out, ...added.values()].slice(0, max)
}

/** Keys not to suggest again for a milestone: shown, removed, or already suggested. */
export function excludedKeys(base: readonly PlanTool[], edits: ToolEdits): Set<string> {
  return new Set([...visibleTools(base, edits).map(toolKey), ...edits.removed, ...edits.added.map(toolKey)])
}

/** The edits after removing a tool (it may be one added earlier). */
export function withRemoved(edits: ToolEdits, key: string): ToolEdits {
  return {
    removed: edits.removed.includes(key) ? edits.removed : [...edits.removed, key],
    added: edits.added.filter((t) => toolKey(t) !== key),
  }
}

/** The edits after putting a removed tool back. */
export function withRestored(edits: ToolEdits, key: string): ToolEdits {
  return { ...edits, removed: edits.removed.filter((k) => k !== key) }
}

/** The edits after "Recommend more" found one; unchanged when the list is full. */
export function withAdded(base: readonly PlanTool[], edits: ToolEdits, tool: PlanTool): ToolEdits {
  if (visibleTools(base, edits).length >= MAX_TOOLS) return edits
  const key = toolKey(tool)
  return { removed: edits.removed.filter((k) => k !== key), added: [...edits.added.filter((t) => toolKey(t) !== key), { ...savedTool(tool), added: true }] }
}

/** "Toronto, ON · online too": where a service is, so nobody opens one they can't get to. */
export function whereLabel(t: Pick<PlanTool, 'place' | 'online'>): string | null {
  return t.place ? `${t.place}${t.online ? ' · online too' : ''}` : t.online ? 'Online' : null
}

/** Where "View in ResourceHub" goes: the resource's page there, or a search for it. */
export function hubPath(tool: Pick<PlanTool, 'id' | 'resourceId' | 'url' | 'name'>): string {
  const id = resourceIdOf(tool)
  return id ? `/resources/${id}` : `/search?${new URLSearchParams({ q: tool.name })}`
}

/** "View these resources & more in ResourceHub": a search for what the milestone is about. */
export function hubSearchPath(milestoneName: string): string {
  const words = milestoneName
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2)
    .slice(0, 5)
    .join(' ')
  return words ? `/search?${new URLSearchParams({ q: words })}` : '/search'
}

export function verifiedRating(t: Pick<PlanTool, 'rating' | 'reviews'>) {
  return Number.isSafeInteger(t.reviews) && t.reviews! > 0 && typeof t.rating === 'number' && t.rating > 0 && t.rating <= 5 ? t.rating : null
}

export function reviewLabel(t: Pick<PlanTool, 'rating' | 'reviews'>) {
  const rating = verifiedRating(t)
  return rating === null ? 'No rating listed' : `${rating.toFixed(1)} out of 5 · ${t.reviews} ${t.reviews === 1 ? 'review' : 'reviews'}`
}
