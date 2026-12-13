'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { BatteryLow, BatteryMedium, BatteryFull, ArrowRight, type LucideIcon } from 'lucide-react'
import { useAgentPath } from '../context/AgentPathContext'
import { usePreferences } from '../context/usePreferences'
import { loadPreferences } from '@/lib/preferences'
import { recordEnergy } from '@/lib/dayTheme'
import { doneThisWeek } from '@/lib/planTaskDone'
import { GENERAL_TRICKS } from '@/lib/taskDay'
import { cleanEdits, hubPath, hubSearchPath, toolsFromRecs, visibleTools } from '@/lib/milestoneTools'
import { goHubHref } from '@/lib/serviceHub'
import {
  ENERGY_CHOICES, ENERGY_KEY, SET_ASIDE_KEY, areaSaid, energyRecord, energyToday, minutesSaid, offeredToday,
  pickTask, readSetAside, setAside, shorterThan, tasksForToday, tasksThisWeek, weekProgress,
  type Energy, type SetAside, type TodayTask,
} from '@/lib/todayView'

const ENERGY_ICONS: Record<Energy, LucideIcon> = { worst: BatteryLow, average: BatteryMedium, best: BatteryFull }
const INTRO_KEY = 'autinerary_today_intro_seen'

const card = 'rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5'
const primary =
  'flex min-h-[3rem] w-full items-center justify-center rounded-xl bg-indigo-700 px-4 text-base font-bold text-white hover:bg-indigo-800 focus:outline-none focus-visible:ring-4 focus-visible:ring-indigo-300'
const secondary =
  'flex min-h-[3rem] w-full items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 px-4 text-base font-bold text-indigo-950 hover:bg-indigo-100 focus:outline-none focus-visible:ring-4 focus-visible:ring-indigo-300'
const quiet = 'text-sm font-medium text-indigo-900 underline underline-offset-2 hover:text-indigo-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 rounded'

interface Step { id: string; name?: string; title?: string }

/**
 * The Today view's Home (lib/todayView.ts): the team's "Hurtle ADHD Simplified
 * View" draft, December 2026. One calm line, how much energy there is today,
 * one next step with three ways to answer it, the week so far with no streak
 * to lose, and one thing from ResourceHub.
 *
 * Everything shown is what the plan already holds: the Calendar's version of
 * today for the energy chosen, the ticks saved with the account, the tricks
 * written with the plan (or the general ones), and the step's resources.
 * Choosing energy here is choosing it in the Calendar, and the other way round.
 */
export default function TodayFocus({ nextStep, stepsDone, stepsTotal, chosenInSettings }: { nextStep?: Step; stepsDone: number; stepsTotal: number; chosenInSettings: boolean }) {
  const { payload, pathPlanning, calendarOptimization, toolRecommendation } = useAgentPath()
  const { prefs, update } = usePreferences()
  const [energy, setEnergy] = useState<Energy>('average')
  const [energyChosen, setEnergyChosen] = useState(false)
  const [aside, setAsideState] = useState<SetAside>(() => readSetAside(null))
  const [easier, setEasier] = useState(false)
  const [swapTo, setSwapTo] = useState<string | null>(null)
  const [said, setSaid] = useState('')
  const [intro, setIntro] = useState(false)

  // What this browser holds: today's energy (the Calendar's), what was set aside this week, and the first-visit note.
  useEffect(() => {
    try {
      const saved = energyToday(localStorage.getItem(ENERGY_KEY))
      if (saved) { setEnergy(saved); setEnergyChosen(true) }
      setAsideState(readSetAside(localStorage.getItem(SET_ASIDE_KEY)))
      setIntro(!chosenInSettings && !localStorage.getItem(INTRO_KEY))
    } catch {}
  }, [chosenInSettings])

  const src = {
    scenarios: calendarOptimization?.scenarios,
    schedule: ((payload as any)?.schedule || calendarOptimization?.schedule) as unknown[] | undefined,
    planTasks: pathPlanning?.tasks as unknown[] | undefined,
  }
  const done = doneThisWeek(prefs.planTaskDone)
  const today = tasksForToday(src, energy)
  const offered = offeredToday(today, aside, done)
  const task: TodayTask | null = (swapTo ? offered.find((t) => t.id === swapTo) : null) || pickTask(offered, energy)
  const milestones = (((payload as any)?.milestones || pathPlanning?.milestones || []) as any[])
  const milestone = task?.milestoneId ? milestones.find((m) => m?.id === task.milestoneId) : milestones.find((m) => m?.id === nextStep?.id)
  const milestoneName: string = milestone?.name || milestone?.title || ''
  const area = areaSaid(milestone)
  const week = weekProgress(tasksThisWeek(src, energy), done)
  const shorter = task ? shorterThan(offered, task) : null

  // Tricks written with the plan for this task, else the general ones, said as such (as the task's own page does).
  const planTask = task ? ((src.planTasks as any[]) || []).find((t) => t?.id === task.id) : null
  const own: string[] = Array.isArray(planTask?.helperTricks) ? planTask.helperTricks.filter((t: unknown) => typeof t === 'string' && t.trim()) : []
  const tricks = (own.length ? own : GENERAL_TRICKS).slice(0, 3)

  // One of the step's resources, as the Milestone view lists them (its order, and without the ones taken out).
  const tool = milestone?.id
    ? visibleTools(toolsFromRecs((toolRecommendation?.recommendations || {})[milestone.id]), cleanEdits((payload as any)?.toolEdits?.[milestone.id]))[0]
    : undefined
  const toolLine = tool?.helpsWith?.[0]?.points?.[0] || (tool?.category ? `${tool.category}, for this step.` : 'Suggested for this step.')
  const hubHref = goHubHref(tool ? hubPath(tool) : milestoneName ? hubSearchPath(milestoneName) : '/')

  const chooseEnergy = (next: Energy) => {
    setEnergy(next)
    setEnergyChosen(true)
    setSwapTo(null)
    setEasier(false)
    setSaid('')
    try { localStorage.setItem(ENERGY_KEY, energyRecord(next)) } catch {}
    // Kept with the account, a day at a time, as the Calendar does (for its Analysis).
    update({ energyByDay: recordEnergy(loadPreferences().energyByDay, next) })
  }

  const notToday = () => {
    if (!task) return
    const next = setAside(aside, task)
    setAsideState(next)
    setSwapTo(null)
    setEasier(false)
    try { localStorage.setItem(SET_ASIDE_KEY, JSON.stringify(next)) } catch {}
    setSaid(`“${task.name}” is set aside. It will be back later this week, and nothing is lost.`)
  }

  const closeIntro = () => {
    setIntro(false)
    try { localStorage.setItem(INTRO_KEY, '1') } catch {}
  }

  const chosen = ENERGY_CHOICES.find((e) => e.id === energy)
  const meta = [minutesSaid(task?.minutes ?? null), milestoneName].filter(Boolean).join(' · ')

  return (
    <div className="mb-6 space-y-4" data-today-view>
      {intro && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-white p-3 text-sm text-slate-800" role="status" data-today-intro>
          <p className="min-w-0 flex-1">
            This is the Today view: one thing at a time. “Full view” shows the whole app, and Settings can turn this off.
          </p>
          <button type="button" onClick={closeIntro} className="shrink-0 rounded-lg border border-slate-400 bg-white px-3 py-1.5 font-semibold text-slate-900 hover:bg-slate-50">
            Got it
          </button>
        </div>
      )}

      {/* Welcome */}
      <div className="rounded-2xl bg-indigo-50 p-5">
        <p className="text-2xl font-bold leading-tight text-slate-900 sm:text-[1.65rem]">Small steps count, too.</p>
        <p className="mt-2 text-base text-slate-700">Choose one thing to do today. The rest can wait.</p>
      </div>

      {/* Energy: the Calendar's three versions of the day */}
      <section aria-labelledby="today-energy-heading">
        <h2 id="today-energy-heading" className="text-lg font-bold text-slate-900">How much energy do you have?</h2>
        <div className="mt-3 grid grid-cols-3 gap-2" role="radiogroup" aria-labelledby="today-energy-heading">
          {ENERGY_CHOICES.map((e) => {
            const Icon = ENERGY_ICONS[e.id]
            const on = energyChosen && energy === e.id
            return (
              <button
                key={e.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => chooseEnergy(e.id)}
                data-info={`${e.said}: ${e.hint.toLowerCase()}. The Calendar shows the same version of your day.`}
                className={`flex min-h-[5.5rem] flex-col items-center justify-center gap-1.5 rounded-xl border-2 px-2 py-3 text-sm font-bold transition-colors focus:outline-none focus-visible:ring-4 focus-visible:ring-indigo-300 ${
                  on ? 'border-indigo-700 bg-indigo-100 text-indigo-950' : 'border-transparent bg-slate-100 text-slate-800 hover:bg-indigo-50'
                }`}
              >
                <span>{e.label}</span>
                <Icon className="h-6 w-6" aria-hidden="true" />
              </button>
            )
          })}
        </div>
        <p className="mt-2 text-sm text-slate-700" role="status" data-today-energy>
          {energyChosen && chosen ? `Selected: ${chosen.said} • change anytime` : 'Not chosen yet today, so this is a balanced day. Choose anytime.'}
        </p>
      </section>

      {/* One next step */}
      <section aria-labelledby="today-next-heading" className={card} data-today-next>
        {task ? (
          <>
            <h2 id="today-next-heading" className="text-xs font-bold uppercase tracking-wide text-indigo-900">
              Next step{area ? <span> <span aria-hidden="true">•</span> {area}</span> : null}
            </h2>
            <p className="mt-2 text-[1.4rem] font-bold leading-snug text-slate-900" data-today-task>{task.name}</p>
            {meta && <p className="mt-1 text-sm text-slate-700">{meta}</p>}
            <div className="mt-3 space-y-2">
              <Link href={`/tasks/${encodeURIComponent(task.id)}?name=${encodeURIComponent(task.name)}`} className={primary}>
                Start task
              </Link>
              <button type="button" onClick={() => setEasier((v) => !v)} aria-expanded={easier} aria-controls="today-easier" className={secondary}>
                Make this easier
              </button>
            </div>
            {easier && (
              <div id="today-easier" className="mt-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-800" data-today-easier>
                <p className="font-semibold text-slate-900">{own.length ? 'Written for this task:' : 'Tricks that help many people:'}</p>
                <ul className="mt-1 list-disc space-y-1 pl-5">
                  {tricks.map((t) => <li key={t}>{t}</li>)}
                </ul>
                {shorter && (
                  <button
                    type="button"
                    onClick={() => { setSwapTo(shorter.id); setEasier(false); setSaid(`Here is a shorter one${minutesSaid(shorter.minutes) ? `: ${minutesSaid(shorter.minutes)}` : ''}.`) }}
                    className={`${quiet} mt-3 block text-left`}
                  >
                    Give me a shorter one instead{minutesSaid(shorter.minutes) ? ` (${minutesSaid(shorter.minutes)})` : ''}
                  </button>
                )}
              </div>
            )}
            <p className="mt-3 text-sm text-slate-700">
              <button type="button" onClick={notToday} className={quiet} data-today-not-today>Not today</button>
              <span aria-hidden="true"> · </span>
              <span>Reschedule without losing progress</span>
            </p>
          </>
        ) : today.length > 0 ? (
          <>
            <h2 id="today-next-heading" className="text-xs font-bold uppercase tracking-wide text-indigo-900">Today</h2>
            <p className="mt-2 text-[1.4rem] font-bold leading-snug text-slate-900">Nothing else for today.</p>
            <p className="mt-1 text-sm text-slate-700">Rest counts too. Anything you set aside comes back later this week.</p>
            <Link href="/calendar" className={`${quiet} mt-3 inline-block`}>See your week in the Calendar</Link>
          </>
        ) : nextStep ? (
          <>
            <h2 id="today-next-heading" className="text-xs font-bold uppercase tracking-wide text-indigo-900">
              Next step{area ? <span> <span aria-hidden="true">•</span> {area}</span> : null}
            </h2>
            <p className="mt-2 text-[1.4rem] font-bold leading-snug text-slate-900" data-today-task>{nextStep.name || nextStep.title || 'Your next step'}</p>
            <div className="mt-3">
              <Link href={`/milestones/${encodeURIComponent(nextStep.id)}`} className={primary}>Open this step</Link>
            </div>
          </>
        ) : (
          <>
            <h2 id="today-next-heading" className="text-xs font-bold uppercase tracking-wide text-indigo-900">Your plan</h2>
            <p className="mt-2 text-[1.4rem] font-bold leading-snug text-slate-900">Every step done.</p>
            <Link href="/milestones" className={`${quiet} mt-3 inline-block`}>See your whole path</Link>
          </>
        )}
        <p className="sr-only" role="status" aria-live="polite">{said}</p>
        {said && <p className="mt-3 rounded-lg bg-indigo-50 p-2.5 text-sm text-slate-900" aria-hidden="true" data-today-said>{said}</p>}
      </section>

      {/* The week so far: no streak to lose */}
      <section aria-labelledby="today-week-heading" className={card} data-today-week>
        <h2 id="today-week-heading" className="text-base font-bold text-slate-900">
          {week.total > 0 ? `This week: ${week.done} of ${week.total} steps` : `Your plan: ${stepsDone} of ${stepsTotal} steps`}
        </h2>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200" aria-hidden="true">
          <div className="h-2 rounded-full bg-indigo-600" style={{ width: `${week.total > 0 ? week.percent : stepsTotal ? Math.round((stepsDone / stepsTotal) * 100) : 0}%` }} />
        </div>
        <p className="mt-2 text-sm text-slate-700">Returning counts. No streak penalty.</p>
      </section>

      {/* One thing from ResourceHub */}
      <section aria-labelledby="today-help-heading" className={card} data-today-help>
        <h2 id="today-help-heading" className="text-base font-bold text-slate-900">Something that might help</h2>
        <p className="mt-2 text-sm text-slate-800">
          {tool ? <><span className="font-semibold">{tool.name}.</span> {toolLine}</> : milestoneName ? `Services and tools for “${milestoneName}”.` : 'Services and tools, rated by people with similar needs.'}
        </p>
        <a href={hubHref} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1.5 text-sm font-bold text-indigo-900 underline underline-offset-2 hover:text-indigo-950">
          View in ResourceHub <ArrowRight className="h-4 w-4" aria-hidden="true" />
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      </section>
    </div>
  )
}
