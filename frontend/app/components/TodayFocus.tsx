'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, Check } from 'lucide-react'
import PathArt from './brand/PathArt'
import { useAgentPath } from '../context/AgentPathContext'
import { useAuth } from '../context/AuthContext'
import { usePreferences } from '../context/usePreferences'
import { loadPreferences } from '@/lib/preferences'
import { recordEnergy } from '@/lib/dayTheme'
import { planBreak, planTiming } from '@/lib/calendarModel'
import { doneThisWeek } from '@/lib/planTaskDone'
import { GENERAL_TRICKS } from '@/lib/taskDay'
import { cleanEdits, hubPath, hubSearchPath, toolsFromRecs, visibleTools } from '@/lib/milestoneTools'
import { taskHints } from '@/lib/stepFit.js'
import { goHubHref } from '@/lib/serviceHub'
import {
  ENERGY_CHOICES, ENERGY_KEY, SET_ASIDE_KEY, areaSaid, energyRecord, energyToday, minutesSaid, offeredToday,
  pickTask, readSetAside, setAside, shorterThan, tasksForToday, tasksThisWeek, weekProgress,
  type Energy, type SetAside, type TodayTask,
} from '@/lib/todayView'

const INTRO_KEY = 'autinerary_today_intro_seen'

// A low-energy day is a choice, not a red warning.
function EnergyPicture({ level }: { level: Energy }) {
  const [bars, fill] = level === 'worst' ? [1, '#aa9cdd'] as const : level === 'average' ? [2, '#61bca7'] as const : [3, '#ffa957'] as const
  return (
    <svg viewBox="0 0 68 40" width="54" height="32" fill="none" stroke="#32364a" strokeWidth="2.5" strokeLinecap="round"
      className="keep-colors" aria-hidden="true">
      <rect x="53" y="15" width="7" height="12" rx="3" fill="#adb4c9" />
      <rect x="7" y="8" width="48" height="26" rx="7" fill="#fffef6" />
      {[0, 1, 2].map(i => <rect key={i} x={12 + i * 13} y="13" width="11" height="16" rx="3" stroke="none" fill={i < bars ? fill : '#e4e7ef'} />)}
      <path d="m57 7 4-4m-1 8 5-1" strokeWidth="2" />
    </svg>
  )
}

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
  const { supabaseUser } = useAuth()
  const { prefs, update, weekly, weeklyFailed, retryWeekly } = usePreferences(supabaseUser?.id)
  const [energy, setEnergy] = useState<Energy>('average')
  const [energyChosen, setEnergyChosen] = useState(false)
  const [aside, setAsideState] = useState<SetAside>(() => readSetAside(null))
  const [easier, setEasier] = useState(false)
  const [swapTo, setSwapTo] = useState<string | null>(null)
  const [said, setSaid] = useState('')
  const [intro, setIntro] = useState(false)
  const nextRef = useRef<HTMLElement>(null)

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
    planTasks: (pathPlanning?.tasks ?? payload?.tasks) as unknown[] | undefined,
  }
  const done = doneThisWeek(weekly?.planTaskDone)
  const now = new Date()
  const dayOff = planBreak(now, planTiming(prefs.planTiming).breaks)
  const today = tasksForToday(src, energy, now, dayOff).filter(t => t.id)
  const scheduled = tasksThisWeek(src, energy)
  const available = new Set([...today, ...scheduled].map(t => t.id))
  // Set-aside items can outlive a plan. Never revive them on a break or
  // suggest a task before its completion state has been checked.
  const offered = weekly ? offeredToday(today, dayOff ? readSetAside(null) : aside, done, now).filter(t => available.has(t.id)) : []
  const task: TodayTask | null = (swapTo ? offered.find((t) => t.id === swapTo) : null) || pickTask(offered, energy)
  const milestones = (((payload as any)?.milestones || pathPlanning?.milestones || []) as any[])
  const milestone = task?.milestoneId ? milestones.find((m) => m?.id === task.milestoneId) : milestones.find((m) => m?.id === nextStep?.id)
  const milestoneName: string = milestone?.name || milestone?.title || ''
  const area = areaSaid(milestone)
  const week = weekProgress(scheduled, done)
  const shorter = task ? shorterThan(offered, task) : null

  // Tricks written with the plan for this task, else the general ones, said as such (as the task's own page does).
  const planTask = task ? ((src.planTasks as any[]) || []).find((t) => t?.id === task.id) : null
  const own: string[] = taskHints(planTask?.helperTricks, milestoneName, task?.name)
  const tricks = (own.length ? own : GENERAL_TRICKS).slice(0, 3)

  // One of the step's resources, as the Milestone view lists them (its order, and without the ones taken out).
  const tool = milestone?.id
    ? visibleTools(toolsFromRecs((toolRecommendation?.recommendations || {})[milestone.id], milestone), cleanEdits((payload as any)?.toolEdits?.[milestone.id]))[0]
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
    nextRef.current?.focus()
  }

  const closeIntro = () => {
    setIntro(false)
    try { localStorage.setItem(INTRO_KEY, '1') } catch {}
  }

  const chosen = ENERGY_CHOICES.find((e) => e.id === energy)
  const meta = [minutesSaid(task?.minutes ?? null), milestoneName].filter(Boolean).join(' · ')

  return (
    <div className="today-focus mb-6" data-today-view>
      {intro && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-white p-3 text-sm text-slate-800" role="status" data-today-intro>
          <p className="min-w-0 flex-1">
            Today shows one task at a time. Choose “Full view” for everything or change this in Settings.
          </p>
          <button type="button" onClick={closeIntro} className="shrink-0 rounded-lg border border-slate-400 bg-white px-3 py-1.5 font-semibold text-slate-900 hover:bg-slate-50">
            Got it
          </button>
        </div>
      )}

      {/* Energy: the Calendar's three versions of the day */}
      <section aria-labelledby="today-energy-heading" className="today-choices">
        <h2 id="today-energy-heading" className="text-lg font-bold text-slate-900">How’s your energy?</h2>
        <div className="mt-2 grid grid-cols-3 gap-2" role="radiogroup" aria-labelledby="today-energy-heading">
          {ENERGY_CHOICES.map((e) => {
            const on = energyChosen && energy === e.id
            return (
              <label key={e.id} className="today-energy-choice" data-energy={e.id}
                data-info={`${e.said}: ${e.hint.toLowerCase()}. The Calendar shows the same version of your day.`}>
                <input type="radio" name="today-energy" value={e.id} checked={on} onChange={() => chooseEnergy(e.id)} className="sr-only" />
                <EnergyPicture level={e.id} />
                <span>{e.label}</span>
                {on && <Check className="absolute right-1 top-1" size={16} strokeWidth={3} aria-hidden="true" />}
              </label>
            )
          })}
        </div>
        <p className="mt-2 text-sm text-slate-700" role="status" data-today-energy>
          {energyChosen && chosen ? `${chosen.said} · Change anytime.` : 'Your day starts balanced. Change anytime.'}
        </p>
      </section>

      {/* One next step */}
      <section ref={nextRef} tabIndex={-1} aria-labelledby="today-next-heading" className={card} data-today-next>
        {today.length > 0 && !weekly ? <h2 id="today-next-heading" role="status">
          {weeklyFailed ? <>Task progress unavailable. <button className={quiet} onClick={retryWeekly}>Check again</button></> : 'Checking saved tasks…'}
        </h2> : task ? (
          <>
            <h2 id="today-next-heading" className="text-xs font-bold uppercase tracking-wide text-indigo-900">
              Next step{area ? <span> <span aria-hidden="true">•</span> {area}</span> : null}
            </h2>
            <p data-no-i18n="true" className="path-step-name mt-2 text-slate-900" data-today-task>{task.name}</p>
            {meta && <p className="mt-1 text-sm text-slate-700">{meta}</p>}
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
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
                    onClick={() => { setSwapTo(shorter.id); setEasier(false); setSaid(`Here is a shorter one${minutesSaid(shorter.minutes) ? `: ${minutesSaid(shorter.minutes)}` : ''}.`); nextRef.current?.focus() }}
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
              <span>Set it aside without losing progress.</span>
            </p>
          </>
        ) : today.length > 0 ? (
          <>
            <h2 id="today-next-heading" className="text-xs font-bold uppercase tracking-wide text-indigo-900">Today</h2>
            <p className="mt-2 text-[1.4rem] font-bold leading-snug text-slate-900">Nothing else for today.</p>
            <p className="mt-1 text-sm text-slate-700">Rest counts too. Anything you set aside comes back later this week.</p>
            <Link href="/calendar" className={`${quiet} mt-3 inline-block`}>See your week in the Calendar</Link>
          </>
        ) : dayOff ? (
          <h2 id="today-next-heading" className="font-bold">Day off for flexible suggestions.</h2>
        ) : nextStep ? (
          <>
            <h2 id="today-next-heading" className="text-xs font-bold uppercase tracking-wide text-indigo-900">
              Next step{area ? <span> <span aria-hidden="true">•</span> {area}</span> : null}
            </h2>
            <p className="path-step-name mt-2 text-slate-900" data-today-task>{nextStep.name || nextStep.title || 'Your next step'}</p>
            <div className="mt-3">
              <Link href={`/milestones/${encodeURIComponent(nextStep.id)}`} className={primary}>Open this step</Link>
            </div>
          </>
        ) : (
          <>
            <h2 id="today-next-heading" className="text-xs font-bold uppercase tracking-wide text-indigo-900">Your plan</h2>
            <p className="path-step-name mt-2 text-slate-900">{stepsTotal > 0 && stepsTotal === stepsDone ? 'Every step done.' : 'No step scheduled today.'}</p>
            <Link href="/milestones" className={`${quiet} mt-3 inline-block`}>See your whole path</Link>
          </>
        )}
        <p className="sr-only" role="status" aria-live="polite">{said}</p>
        {said && <p className="mt-3 rounded-lg bg-indigo-50 p-2.5 text-sm text-slate-900" aria-hidden="true" data-today-said>{said}</p>}
      </section>

      {/* The week so far: no streak to lose */}
      {(week.total > 0 ? !!weekly : stepsTotal > 0) && <section aria-labelledby="today-week-heading" className={card} data-today-week>
        <h2 id="today-week-heading" className="text-base font-bold text-slate-900">
          {week.total > 0 ? `This week: ${week.done} of ${week.total} steps` : `Your plan: ${stepsDone} of ${stepsTotal} steps`}
        </h2>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200" aria-hidden="true">
          <div className="h-2 rounded-full bg-indigo-600" style={{ width: `${week.total > 0 ? week.percent : stepsTotal ? Math.round((stepsDone / stepsTotal) * 100) : 0}%` }} />
        </div>
        <p className="mt-2 text-sm text-slate-700">Small steps count. No streak penalty.</p>
      </section>}

      {/* One thing from ResourceHub */}
      <section aria-labelledby="today-help-heading" className={card} data-today-help>
        <PathArt place="resourcehub" className="float-right ml-3 w-14" />
        <h2 id="today-help-heading" className="text-base font-bold text-slate-900">Something that might help</h2>
        <p className="mt-2 text-sm text-slate-800">
          {tool ? <><span className="font-semibold">{tool.name}.</span> {toolLine}</> : milestoneName ? `Services and tools for “${milestoneName}”.` : 'Find services and tools nearby or online.'}
        </p>
        <a href={hubHref} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1.5 text-sm font-bold text-indigo-900 underline underline-offset-2 hover:text-indigo-950">
          View in ResourceHub <ArrowRight className="h-4 w-4" aria-hidden="true" />
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      </section>
    </div>
  )
}
