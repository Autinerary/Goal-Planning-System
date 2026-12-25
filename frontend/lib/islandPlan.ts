import type { AgentPathPayload } from '@/app/context/AgentPathContext'
import { hiddenGoalSet } from './hiddenGoals'
import { lifeAreaView, visibleMilestones, type AreaMilestone } from './lifeAreas'
import { cleanEdits, toolsFromRecs, visibleTools, type PlanTool, type ToolEdits } from './milestoneTools'
import { raceRoads, routeSteps, type RaceRoad } from './raceRoads'
import type { StepEdit } from './stepEdits'
import { doneThisWeek, weekKey, type WeeklyProgress } from './planTaskDone'
import { validTaskId } from './taskDay'

type Task = { id?: string; name?: string; title?: string; milestoneId?: string }
export type IslandStep = AreaMilestone & {
  id: string; name: string; goal?: string; raceId?: string; description: string
  nameSource?: string; title?: string
  tasks: Task[]; tools: PlanTool[]; original?: StepEdit['original']
}
export type Goal = RaceRoad<IslandStep>
type Plan = AgentPathPayload & { stepEdits?: Record<string, StepEdit>; toolEdits?: Record<string, ToolEdits> }
const text = (value: unknown) => typeof value === 'string' ? value.trim() : ''
const list = <T,>(value: T[] | undefined) => Array.isArray(value) ? value : []

/** Read the same milestones as Races, including older nested plans. Never use
 * a list position, robot station or unaffiliated demo step as a saved ID. */
export function islandPlan(plan: Plan | null, done = new Set<string>(), revealed = false) {
  const result = (id: string) => plan?.agentResponses?.find(r => r.agentId === id)?.result
  const planning = result('path_planning')
  const recs = result('tool_recommendation')?.recommendations ?? plan?.recommendations
  const hidden = hiddenGoalSet(plan)
  const visible = (name: unknown) => !hidden.has(text(name).toLowerCase())
  const hiddenRaceIds = new Set(list(plan?.races).filter(r => !visible(r?.goal) || !visible(r?.name)).map(r => r?.id).filter(Boolean))
  const races = list(plan?.races).filter(r => visible(r?.goal) && visible(r?.name))
  const goals = list<string>(plan?.userProfile?.goals).filter(g => text(g) && visible(g))
  // A filtered plan can still have stale copies under path.milestones. Never
  // fall back to that unfiltered branch when goals have been taken out.
  const flat = [planning?.milestones, plan?.milestones, !hidden.size && plan?.path?.milestones]
    .find(items => Array.isArray(items) && items.length)
  const tasks = list<Task>(planning?.tasks ?? plan?.tasks)
  const nestedSteps = new Map(routeSteps([], races).map(m => [m.id, m as IslandStep]))
  const steps: IslandStep[] = routeSteps(flat, races).filter(m =>
    visible(m.goal) && visible(nestedSteps.get(m.id)?.goal) && !hiddenRaceIds.has(m.raceId) && m.id === m.id.trim() && m.id.length <= 120
  ).map(m => {
    const nested = nestedSteps.get(m.id)
    const detail = m as Partial<IslandStep>
    const own = list<Task>(detail.tasks?.length ? detail.tasks : nested?.tasks)
    return {
      id: m.id, name: text(m.name) || text(m.title) || 'Untitled step',
      nameSource: m.nameSource, dimension: m.dimension ?? nested?.dimension, category: m.category ?? nested?.category, dimensionLabel: m.dimensionLabel,
      goal: text(m.goal) || text(nested?.goal), raceId: text(m.raceId) || text(nested?.raceId),
      description: text(detail.description) || text(nested?.description),
      original: plan?.stepEdits?.[m.id]?.original,
      tasks: (own.length ? own : tasks.filter(t => t?.milestoneId === m.id)).filter(t => text(t?.name) || text(t?.title)),
      tools: visibleTools(toolsFromRecs(recs?.[m.id], { ...m, description: detail.description || nested?.description }), cleanEdits(plan?.toolEdits?.[m.id])),
    }
  })
  const areas = lifeAreaView(steps, done, revealed)
  const shown = visibleMilestones(steps, areas)
  return { steps, areas, goals: raceRoads(steps, shown, { goals, races }).filter(g => g.steps.length) }
}

/** Three landmarks, any number of real milestones. A single-step goal
 * unlocks all three together. Missing progress is not zero progress. */
export function earned(goal: Goal | undefined, done: Set<string> | null) {
  if (!goal || !done || !goal.steps.length) return null
  const total = goal.steps.length + goal.later
  const count = goal.steps.filter(m => done.has(m.id)).length
  const bridge = Math.min(total, Math.max(2, Math.ceil(total / 2)))
  return {
    count, total, next: goal.steps.find(m => !done.has(m.id)),
    buildings: { start: count ? 'library' : '', route: count >= bridge ? 'desk' : '', question: count === total ? 'break' : '' },
    milestone: count === total ? 'The lighthouse is lit.' : !count ? 'First step: build the library.'
      : count < bridge ? `Bridge at ${bridge} steps.` : 'Last step: light the lighthouse.',
  }
}

/** The garden spans goals. A calendar item has no implied goal, and a task
 * never unlocks a permanent building. A dragged copy and the source tick
 * identify the same occurrence in the original week. */
export function gardenTasks(known: ReadonlyMap<string, unknown>, weekly: WeeklyProgress | null,
  calendar: ReadonlySet<string> | null, now = new Date()) {
  if (!weekly || !calendar) return null
  const ids = new Set<string>()
  for (const id of doneThisWeek(weekly.planTaskDone, now)) if (validTaskId(id) && known.has(id)) ids.add(id)
  for (const id of calendar) {
    if (!validTaskId(id)) continue
    const moved = /^(.+)~(\d{4}-\d{2}-\d{2})$/.exec(id)
    const original = moved && new Date(`${moved[2]}T12:00:00`)
    ids.add(moved && original && weekKey(original) === weekKey(now) && (known.has(moved[1]) || calendar.has(moved[1])) ? moved[1] : id)
  }
  return ids.size
}