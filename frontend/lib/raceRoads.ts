/**
 * The parallel roads for Track View's Separate, from the steps
 * themselves. Each step was made for a goal, and says which (`goal`, and a
 * `raceId`), so grouping by that can't come up empty while there are steps.
 *
 * The first version joined the plan's race list to the person's goals by name
 * and then to the steps by race id. Plans where those don't line up (goals
 * edited after the plan was made, or race ids missing from the race list)
 * showed "No races yet" to someone with 32 steps (20 October 2026).
 * Plain data and a pure function (lib/raceRoads.test.mjs).
 */

export interface RoadStep {
  id: string
  goal?: string
  raceId?: string
}

interface SavedStep extends RoadStep {
  name?: string
  title?: string
  nameSource?: string
  dimension?: string
  category?: string
  dimensionLabel?: string
}

/** Older signed-in plans sometimes have steps only inside their races. Use
 * the containing race when a step has no attribution of its own. Never make
 * up an ID for a step: the same ID is used for navigation and completion. */
export function routeSteps(
  flat: SavedStep[] = [],
  nested: { id?: string; name?: string; goal?: string; milestones?: SavedStep[] }[] = [],
): SavedStep[] {
  const steps = new Map<string, SavedStep>()
  function add(step: SavedStep, race?: typeof nested[number]) {
    if (typeof step?.id !== 'string' || !step.id.trim() || steps.has(step.id)) return
    steps.set(step.id, race ? {
      ...step, goal: step.goal || race.goal || race.name, raceId: step.raceId || race.id,
    } : step)
  }
  if (Array.isArray(flat)) for (const step of flat) add(step)
  if (!steps.size && Array.isArray(nested)) {
    for (const race of nested) {
      if (Array.isArray(race?.milestones)) for (const step of race.milestones) add(step, race)
    }
  }
  return Array.from(steps.values())
}

export interface RaceRoad<T> {
  /** Stable key for the race: its goal, else its race id. */
  id: string
  name: string
  /** Its steps you can see now (one life area first may hide some). */
  steps: T[]
  /** Its steps in areas not open yet. */
  later: number
}

const norm = (s: unknown) => String(s || '').trim().toLowerCase()
const keyOf = (m: RoadStep) => norm(m.goal) || (m.raceId ? `race:${m.raceId}` : 'your-race')

/**
 * @param all      every step in the plan, in order
 * @param visible  the steps shown now (a subset of `all`, same ids)
 * @param names    what to call a race: the person's goals and the plan's races
 */
export function raceRoads<T extends RoadStep>(
  all: RoadStep[],
  visible: T[],
  names: { goals?: string[]; races?: { id?: string; name?: string; goal?: string }[] } = {},
): RaceRoad<T>[] {
  // A goal can be any text, including a property name such as "constructor".
  const roads = new Map<string, { first: RoadStep; total: number; steps: T[] }>()
  const shown = new Map(visible.map(step => [step.id, step]))
  for (const m of all) {
    const k = keyOf(m)
    const road = roads.get(k) ?? { first: m, total: 0, steps: [] as T[] }
    road.total++
    const step = shown.get(m.id)
    if (step) road.steps.push(step)
    roads.set(k, road)
  }
  const nameFor = (m: RoadStep, i: number) => {
    // The person's own wording of the goal when it matches, else the step's.
    const goal = (names.goals || []).find((g) => norm(g) === norm(m.goal))
    if (goal) return goal
    if (m.goal && String(m.goal).trim()) return String(m.goal).trim()
    const race = (names.races || []).find((r) => r.id && r.id === m.raceId)
    if (race?.name || race?.goal) return String(race.name || race.goal)
    return (names.goals || [])[i] || (roads.size > 1 ? `Race ${i + 1}` : 'Your race')
  }
  return Array.from(roads, ([id, { first, total, steps }], i) => ({
    id, name: nameFor(first, i), steps, later: total - steps.length,
  }))
}

export interface RaceLane<T> extends RaceRoad<T> {
  /** Only present when the lanes are the areas of a single goal. */
  area?: string
}

/** Multiple goals run in parallel. For one goal, put its life areas alongside
 * one another instead. Split *after* computing the route: a later area must
 * not acquire a new unlocked first step or restart its numbering at one. */
export function separateLanes<T extends { area: string; label: string }>(
  roads: RaceRoad<T>[],
  hidden: { area: string; label: string; count: number }[] = [],
): RaceLane<T>[] {
  if (roads.length !== 1) return roads
  const lanes = new Map<string, RaceLane<T>>()
  const laneFor = (area: string, label: string) => {
    const lane = lanes.get(area) ?? { id: `area:${area}`, area, name: label, steps: [] as T[], later: 0 }
    lanes.set(area, lane)
    return lane
  }
  for (const step of roads[0].steps) laneFor(step.area, step.label).steps.push(step)
  for (const { area, label, count } of hidden) laneFor(area, label).later += count
  return lanes.size > 1 ? Array.from(lanes.values()) : roads
}
