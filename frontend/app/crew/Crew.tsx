'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import type { AgentKey } from '@/lib/agentInsights'
import { useCalendarCompletions } from '@/lib/calendarHistory'
import { portrait, team } from '@/lib/island/team.js'
import { earned, gardenTasks, islandPlan, type Goal, type IslandStep } from '@/lib/islandPlan'
import { noAiOn } from '@/lib/noAi'
import { isPaused } from '@/lib/pause'
import { PERSONAL_CLEARED_EVENT } from '@/lib/personalData'
import { computeEnergy } from '@/lib/preferences'
import { PROGRESS_CHANGED, readCompletedMilestoneIds, type ProgressChange } from '@/lib/raceProgress'
import { planTaskLists, savedPlanTasks } from '@/lib/taskDay'
import { useAgentPath } from '../context/AgentPathContext'
import { useAuth } from '../context/AuthContext'
import { AI_SETTING_SAVED, usePreferences } from '../context/usePreferences'
import { useLifeAreasRevealed } from '../components/LifeAreasNote'

export type Action = 'schedule' | 'agenda' | 'journal' | 'notes' | 'observe' | 'change' | 'finish' | 'undo' | 'tools' | 'path' | 'goal' | 'approach' | 'tasks'
type Visit = { agent: AgentKey; action?: Action; stepId?: string; serial: number }
export type Crew = {
  userId: string; scope: string; available: boolean; manual: boolean; paused: boolean; plain: boolean
  settingsUnknown: boolean; checkSettings: () => void
  visit: Visit | null; open: (agent: AgentKey, action?: Action, stepId?: string) => void; close: () => void
  goals: Goal[]; goal?: Goal; step?: IslandStep; select: (goal: Goal, step?: IslandStep) => void
  tasks: ReturnType<typeof planTaskLists>['week']
  weekly: ReturnType<typeof usePreferences>['weekly']; confirmTask: ReturnType<typeof usePreferences>['confirmTask']
  garden: { tasks: number | null; failed: boolean; retry: () => void }
  plan: ReturnType<typeof islandPlan>; reveal: () => void
  done: Set<string> | null; progressError: boolean; retry: () => void; progress: ReturnType<typeof earned>
}
const Context = createContext<Crew | null>(null)
export const useCrew = () => useContext(Context)
export const member = (id: AgentKey) => team.find(robot => robot.id === id)!
const pictures = team.map((_, i) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(portrait(i)))

export function Portrait({ id, size = 40 }: { id: AgentKey; size?: number }) {
  // The SVG comes from the same fixed set as the offline game. No Three.js in the page chrome.
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="crew-portrait keep-colors" alt="" width={size} height={size} src={pictures[team.findIndex(bot => bot.id === id)]} />
}

export function Roster({ crew }: { crew: Crew }) {
  return <div className="crew-roster" role="group" aria-label="Island crew">
    {team.map(bot => <button key={bot.id} type="button" data-bot={bot.id} aria-haspopup="dialog"
      title={bot.job} onClick={() => crew.open(bot.id)}>
      {!crew.plain && <Portrait id={bot.id} size={48} />}
      <span>{bot.name}</span>
    </button>)}
  </div>
}

export function CrewButton({ id, action, stepId, children }: { id: AgentKey; action?: Action; stepId?: string; children?: ReactNode }) {
  const crew = useCrew()
  if (!crew?.available) return null
  return <button type="button" aria-haspopup="dialog" data-bot={id} className="crew-call" onClick={() => crew.open(id, action, stepId)}>
    {!crew.plain && <Portrait id={id} size={32} />}
    {children ?? (crew.manual ? member(id).job : `Ask ${member(id).name}`)}
  </button>
}

// The other planning pages have their own readers (including hearts and
// celebrations on Races); invalidate them only after a confirmed change.
export function useProgressRevision() {
  const [revision, bump] = useState(0)
  useEffect(() => {
    const notify = () => bump(n => n + 1)
    window.addEventListener(PROGRESS_CHANGED, notify)
    return () => window.removeEventListener(PROGRESS_CHANGED, notify)
  }, [])
  return revision
}

function useProgress(owner: string, scope: string, enabled: boolean) {
  const [snapshot, setSnapshot] = useState<{ scope: string; ids: Set<string> | null; failed: boolean }>()
  const epoch = useRef(0)
  const load = useCallback(async () => {
    if (!enabled) return
    const run = ++epoch.current
    try {
      const ids = await readCompletedMilestoneIds(owner)
      if (run === epoch.current) setSnapshot({ scope, ids, failed: false })
    } catch {
      if (run === epoch.current) setSnapshot(last => ({ scope, ids: last?.scope === scope ? last.ids : null, failed: true }))
    }
  }, [owner, scope, enabled])
  useEffect(() => {
    if (!enabled) { setSnapshot(undefined); return }
    const visible = () => { if (!document.hidden) void load() }
    const changed = (event: Event) => {
      const value = (event as CustomEvent<ProgressChange>).detail
      if (value?.owner === owner) setSnapshot(last => {
        if (last?.scope !== scope || !last.ids) return last
        const ids = new Set(last.ids)
        if (value.done) ids.add(value.id); else ids.delete(value.id)
        return { ...last, ids }
      })
      void load()
    }
    void load()
    window.addEventListener('focus', visible)
    window.addEventListener(PROGRESS_CHANGED, changed)
    document.addEventListener('visibilitychange', visible)
    return () => {
      epoch.current += 1
      window.removeEventListener('focus', visible)
      window.removeEventListener(PROGRESS_CHANGED, changed)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [enabled, owner, scope, load])
  const current = snapshot?.scope === scope ? snapshot : null
  return { done: current?.ids ?? null, progressError: !!current?.failed, retry: load }
}

// One visit at a time, regardless of which page, scene or portrait opened it.
// Only this provider holds the selection; chat turns are never saved as preferences.
const outside = /^\/(?:$|login|signup|forgot-password|reset-password|auth|onboarding|checkin|admin|privacy|terms|cookies|billing|go)(?:\/|$)/
export function CrewProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const { supabaseUser, isLoading } = useAuth()
  const { payload, loading, pathPlanning, calendarOptimization } = useAgentPath()
  const [revealed, reveal] = useLifeAreasRevealed()
  const userId = supabaseUser?.id || ''
  const [generation, reset] = useState(0)
  const [attempt, recheck] = useState(0)
  const { prefs, synced, chatAllowed, weekly, weeklyFailed, retryWeekly, confirmTask } = usePreferences(`${userId}:${generation}:${attempt}`, userId)
  const manual = noAiOn(prefs) || chatAllowed !== true
  // Retrying a failed settings read keeps the chosen station, but never
  // carries turns or drafts across a change in chat permission.
  const station = JSON.stringify([userId, payload?.id ?? supabaseUser?.user_metadata?.path_id, payload?.generatedAt, generation])
  const scope = `${station}:${manual}`
  const available = !!userId && !isLoading && synced && !!pathname && !outside.test(pathname) && !(loading && !payload)
  const [pick, setPick] = useState<{ scope: string; goal: string; step?: string }>()
  const [shown, show] = useState<Visit & { scope: string; pathname: string } | null>(null)
  const sequence = useRef(0)
  const visit = available && shown?.scope === station && shown.pathname === pathname ? shown : null
  useEffect(() => {
    const clear = () => { reset(g => g + 1); show(null); setPick(undefined) }
    window.addEventListener(PERSONAL_CLEARED_EVENT, clear)
    window.addEventListener(AI_SETTING_SAVED, clear)
    return () => {
      window.removeEventListener(PERSONAL_CLEARED_EVENT, clear)
      window.removeEventListener(AI_SETTING_SAVED, clear)
    }
  }, [])
  useEffect(() => {
    show(s => s?.scope === station && s.pathname === pathname ? s : null)
    setPick(p => p?.scope === station ? p : undefined)
  }, [station, pathname])

  const state = useProgress(userId, station, available && !!payload && (pathname === '/path' || pathname === '/assistant' || pathname === '/recommend-choices' || !!visit))
  const plan = useMemo(() => islandPlan(payload, state.done ?? undefined, revealed), [payload, state.done, revealed])
  const calendar = useCalendarCompletions(userId, available && !!payload && (pathname === '/path' || pathname === '/races' || pathname === '/assistant'))
  const known = useMemo(() => savedPlanTasks(payload?.schedule || calendarOptimization?.schedule, pathPlanning?.tasks ?? payload?.tasks,
    calendarOptimization?.scenarios, plan.steps), [payload, calendarOptimization, pathPlanning, plan.steps])
  const garden = { tasks: gardenTasks(known, weekly, calendar.ids), failed: calendar.failed || weeklyFailed,
    retry: () => { calendar.retry(); if (weeklyFailed) retryWeekly() } }
  const { goals } = plan
  const chosen = pick?.scope === station ? pick : undefined
  // A step selected on Races can belong to an area still hidden until the
  // first progress read. Resolve it by ID on every projection, not by index.
  const target = chosen?.step && goals.find(g => g.steps.some(m => m.id === chosen.step))
  const goal = target || goals.find(g => g.id === chosen?.goal) || goals.find(g => g.steps.some(m => !state.done?.has(m.id))) || goals[0]
  const progress = earned(goal, state.done)
  const step = chosen?.step ? goal?.steps.find(m => m.id === chosen.step) : progress?.next ?? (progress ? goal?.steps[goal.steps.length - 1] : undefined)
  const tasks = useMemo(() => planTaskLists(payload?.schedule || calendarOptimization?.schedule,
    pathPlanning?.tasks ?? payload?.tasks, step?.tasks, new Set(goals.flatMap(g => g.steps.map(m => m.id)))).week,
  [payload, calendarOptimization, pathPlanning, step, goals])
  const select = (goal: Goal, step?: IslandStep) => setPick({ scope: station, goal: goal.id, step: step?.id })
  const open: Crew['open'] = (agent, action, stepId) => {
    if (!available) return
    if (!stepId && !visit && pathname.startsWith('/milestones')) {
      const slug = pathname.split('/')[2]
      try { stepId = slug ? decodeURIComponent(slug) : new URLSearchParams(window.location.search).get('m') ?? undefined } catch { /* invalid link */ }
    }
    if (stepId) setPick({ scope: station, goal: goal?.id ?? '', step: stepId })
    show({ scope: station, pathname, agent, action, stepId, serial: ++sequence.current })
  }
  return <Context.Provider value={{ userId, scope, available, manual, paused: isPaused(prefs), plain: computeEnergy(prefs) === 0,
    settingsUnknown: synced && chatAllowed === null, checkSettings: () => recheck(n => n + 1),
    goals, goal, step, tasks, weekly, confirmTask, garden, plan, reveal, progress, ...state, visit, open, select, close: () => show(null) }}>
    {children}
  </Context.Provider>
}