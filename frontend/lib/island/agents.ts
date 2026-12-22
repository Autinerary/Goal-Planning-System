/**
 * The six agents as the island's robots (after the team's Hurtle 3D prototype, public/preview/hurtle-3d.html): their
 * island names, colours and props, and what each one's bubble and card say, from what that agent really did for this
 * plan. Nothing here is made up: an agent with nothing to say says what it does instead.
 *
 * The order is the prototype's (its robots carry tools by index): Explorer, Architect, Scout, Timekeeper, Observer,
 * Engineer. Pure, so it can be tested (lib/island/agents.test.mjs).
 */
import { insightMessage, type AgentKey } from '../agentInsights'
import { tasksThisWeek, type Energy } from '../todayView'
import type { PropKind } from './world'

export interface IslandAgent {
  key: AgentKey
  /** Its name on the island. */
  name: string
  /** Its name everywhere else in the app (My agents). */
  plain: string
  paint: string
  prop: PropKind
  /** What it does, in a line. */
  job: string
}

export const ISLAND_AGENTS: IslandAgent[] = [
  { key: 'pattern_recognition', name: 'Explorer', plain: 'Pattern Recognition', paint: '#27b3b8', prop: 'observatory', job: 'Looks at what worked for people like you.' },
  { key: 'path_planning', name: 'Architect', plain: 'Path Planning', paint: '#efa32b', prop: 'board', job: 'Breaks your goals into small steps.' },
  { key: 'tool_recommendation', name: 'Scout', plain: 'Tool Recommendation', paint: '#62b66a', prop: 'stall', job: 'Picks services and tools from ResourceHub for each step.' },
  { key: 'calendar_optimization', name: 'Timekeeper', plain: 'Calendar Optimization', paint: '#438be2', prop: 'clock', job: 'Puts your tasks into your week, with rest built in.' },
  { key: 'reflection_analysis', name: 'Observer', plain: 'Reflection Analysis', paint: '#ac7be4', prop: 'bench', job: 'Reads how it’s going from your journal and your steps.' },
  { key: 'adaptation', name: 'Engineer', plain: 'Adaptation', paint: '#f17154', prop: 'workbench', job: 'Changes your plan when your progress says it should.' },
]

/**
 * How a robot is doing, from what its agent really did (as Botpelago's robots show what their agents did):
 *   done     it did something for this plan (the bubble says what)
 *   waiting  it needs something from you first (a plan, a journal entry)
 *   ready    nothing for it to do yet
 *   paused   it can't work now: No-AI mode, or your own model is on (lib/island/agentPower.ts says why)
 */
export type AgentStatus = 'done' | 'waiting' | 'ready' | 'paused'
export const STATUS_WORDS: Record<AgentStatus, string> = { done: 'Done', waiting: 'Waiting on you', ready: 'Ready', paused: 'Paused' }

export interface AgentNote {
  /** A few words over its head. */
  bubble: string
  /** What it said about this plan, when it said anything. */
  says: string | null
  /** One thing to do next. */
  action: { label: string; href: string; external?: boolean }
  status: AgentStatus
  /** Where its robot goes to work: the id of the step it worked on, or null for its own place on the home island. */
  workAt: string | null
}

export interface NotesInput {
  slices: Partial<Record<AgentKey, any>>
  /** The plan as stored (schedule, lastAdaptation, updatedAt). */
  payload?: any
  /** The step you're on. */
  current?: { id: string; n: number; name: string } | null
  steps: number
  done: number
  areas: number
  energy?: Energy
  /** ResourceHub's address from here (lib/serviceHub.ts goHubHref). */
  hubHref: string
  now?: Date
  /** The plan's step ids, so a robot only goes to a step that is on the island. */
  stepIds?: string[]
  /** Agents that can't work now, and why in a few words ("Off in No-AI mode"). */
  paused?: Partial<Record<AgentKey, string>>
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** "on 3 Dec": short, and in words a screen reader reads well. */
function onDay(iso: unknown, now: Date): string {
  const d = new Date(String(iso || ''))
  if (isNaN(d.getTime())) return ''
  const sameYear = d.getFullYear() === now.getFullYear()
  return `on ${d.getDate()} ${d.toLocaleString('en-CA', { month: 'short' })}${sameYear ? '' : ` ${d.getFullYear()}`}`
}

export function agentNotes(input: NotesInput): AgentNote[] {
  const { slices, payload, current, steps, done, areas, hubHref } = input
  const now = input.now ?? new Date()
  const onIsland = (id: unknown): string | null => (typeof id === 'string' && (!input.stepIds || input.stepIds.includes(id)) ? id : null)
  const here = onIsland(current?.id)

  // Explorer: what worked for people like you.
  const patterns = Array.isArray(slices.pattern_recognition?.patterns) ? slices.pattern_recognition.patterns.length : 0
  const explorerSays = insightMessage('pattern_recognition', slices.pattern_recognition)
  const explorer: AgentNote = {
    bubble: patterns ? `${plural(patterns, 'pattern')} found` : explorerSays ? 'Has a note for you' : 'Looking at paths like yours',
    says: explorerSays,
    action: { label: 'People on the same goals', href: '/hare-world' },
    status: patterns || explorerSays ? 'done' : 'ready',
    workAt: null,
  }

  // Architect: the plan itself.
  const architect: AgentNote = {
    bubble: !steps ? 'Waiting for a goal to plan' : current ? `Step ${current.n} is next` : 'Every step is done',
    says: insightMessage('path_planning', slices.path_planning) ||
      (steps ? `${plural(steps, 'step')}${areas > 1 ? ` in ${plural(areas, 'life area')}` : ''}, ${done} done so far.` : null),
    action: steps ? { label: 'See every step', href: '/races?view=list' } : { label: 'Make my plan', href: '/onboarding' },
    status: steps ? 'done' : 'waiting',
    workAt: here,
  }

  // Scout: picks for the step you're on.
  const recs = slices.tool_recommendation?.recommendations
  const picks = current && recs && typeof recs === 'object' && !Array.isArray(recs) && Array.isArray(recs[current.id]) ? recs[current.id].length : 0
  const scout: AgentNote = {
    bubble: picks && current ? `${plural(picks, 'pick')} for step ${current.n}` : 'Finds tools for you',
    says: picks && current
      ? `${plural(picks, 'service or tool', 'services and tools')} picked for “${current.name}”, ranked by how well they fit you.`
      : insightMessage('tool_recommendation', slices.tool_recommendation),
    action: { label: 'Open ResourceHub', href: hubHref, external: true },
    status: picks ? 'done' : 'ready',
    workAt: picks ? here : null,
  }

  // Timekeeper: this week.
  const cal = slices.calendar_optimization
  const weekTasks = tasksThisWeek({
    scenarios: cal?.scenarios,
    schedule: (Array.isArray(payload?.schedule) ? payload.schedule : cal?.schedule) as unknown[] | undefined,
    planTasks: slices.path_planning?.tasks as unknown[] | undefined,
  }, input.energy ?? 'average')
  const week = weekTasks.length
  // It goes to the step this week's first task belongs to.
  const weekStep = weekTasks.map((t) => onIsland(t.milestoneId)).find(Boolean) ?? null
  const timekeeper: AgentNote = {
    bubble: week ? `${plural(week, 'task')} this week` : 'Plans your week',
    says: insightMessage('calendar_optimization', cal) || (week ? `${plural(week, 'task')} in your week, with rest between them.` : null),
    action: { label: 'Open my calendar', href: '/calendar' },
    status: week ? 'done' : 'ready',
    workAt: week ? weekStep ?? here : null,
  }

  // Observer: how it's going.
  const observerSays = insightMessage('reflection_analysis', slices.reflection_analysis)
  const observer: AgentNote = {
    bubble: observerSays ? 'Has a note for you' : 'Waiting for your journal',
    says: observerSays,
    action: { label: 'Write in my journal', href: '/reflection' },
    status: observerSays ? 'done' : 'waiting',
    workAt: null,
  }

  // Engineer: the last change to the plan, and why.
  const last = payload?.lastAdaptation
  const changed = last && typeof last === 'object' ? onDay(payload?.updatedAt, now) : ''
  const engineer: AgentNote = {
    bubble: changed ? `Changed your plan ${changed}` : 'Watching your pace',
    says: (last && typeof last === 'object' ? insightMessage('adaptation', last) : null) || insightMessage('adaptation', slices.adaptation),
    action: { label: 'See all my agents', href: '/agents' },
    status: changed ? 'done' : 'ready',
    workAt: changed ? here : null,
  }

  const notes = [explorer, architect, scout, timekeeper, observer, engineer]
  // An agent that can't work now stays at home and says why.
  ISLAND_AGENTS.forEach((a, i) => {
    const why = input.paused?.[a.key]
    if (why) notes[i] = { ...notes[i], bubble: why, status: 'paused', workAt: null }
  })
  return notes
}

/** What a robot's button says to a screen reader: its name, its job, and its bubble. */
export function agentLabel(i: number, note: AgentNote | undefined): string {
  const a = ISLAND_AGENTS[i]
  return `${a.name}, your ${a.plain} agent${note ? `: ${note.bubble}` : ''}`
}

