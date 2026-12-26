'use client'

import { useState, useRef, useEffect, Suspense } from 'react'
import { useRouter, useParams, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { BookOpen, Check, Lightbulb, Music, Pause, Play, PauseCircle, Upload } from 'lucide-react'
import TaskCompanions, { useTaskPresentation } from '../../components/TaskCompanions'
import GardenReceipt, { useGardenReceipt } from '../../components/GardenReceipt'
import MotivationWheel from '../../components/MotivationWheel'
import MomentCapture from '../../components/MomentCapture'
import NoteToFutureSelf from '../../components/NoteToFutureSelf'
import PastYouNotes from '../../components/PastYouNotes'
import { recordActiveDay } from '@/lib/streak'
import { useAgentPath } from '../../context/AgentPathContext'
import { useAuth } from '../../context/AuthContext'
import { useCrew } from '../../crew/Crew'
import { playTaskCompleteSound } from '../../../lib/taskSound'
import { usePreferences } from '../../context/usePreferences'
import { planBreak, planTiming } from '@/lib/calendarModel'
import { readCalendarTask, setCalendarCompletion } from '@/lib/calendarHistory'
import { doneThisWeek, taskChange, weekKey } from '@/lib/planTaskDone'
import { guidanceFor } from '@/lib/guidanceData'
import { selectTodaysAnimal } from '@/lib/spiritAnimal'
import { socialAvailable } from '@/lib/moments'
import BackButton from '../../components/BackButton'
import CompanionSwitch from '../../components/CompanionSwitch'
import { GENERAL_TRICKS, planTaskLists, savedPlanTasks, validTaskId } from '@/lib/taskDay'
import TaskResources from '../../components/TaskResources'
import { toolsFromRecs } from '@/lib/milestoneTools'
import { taskHints } from '@/lib/stepFit.js'

/*
  Task actions first, followed by optional motivation, tips and today's other tasks.
  • "Today's trick/hack" showed the day's tasks; it now shows the tricks
    written for this task (helperTricks), then its milestone's tips.
  • One optional companion (your spirit animal).
  • Done: confirm the saved task before offering optional sharing.
  • Stop for now: a note to future you, back on your next task.
  • Resources for this task (one-click sign-up, October 2026): its step's
    resources, each with Sign me up, and "Sign up for all" (components/TaskResources).
*/

export default function TaskView() {
  const { supabaseUser, isLoading } = useAuth()
  const { payload } = useAgentPath()
  const taskId = useParams().id as string
  const owner = supabaseUser?.id || ''
  if (isLoading) return <p role="status">Checking your account…</p>
  return (
    <Suspense fallback={<div className="p-8 text-center text-lg">Loading task…</div>}>
      <TaskViewContent key={JSON.stringify([owner, taskId, payload?.id, payload?.generatedAt])} owner={owner} taskId={taskId} />
    </Suspense>
  )
}

function TaskViewContent({ owner, taskId }: { owner: string; taskId: string }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const crew = useCrew()
  const { prefs, update: updatePreferences, weekly, weeklyFailed, retryWeekly, confirmTask, synced, chatAllowed } = usePreferences(owner)
  const ready = synced && (!owner || chatAllowed !== null)
  const { companionOn, plain, quiet } = useTaskPresentation(prefs, ready)
  const completedTasks = doneThisWeek(weekly?.planTaskDone)
  const [isPlaying, setIsPlaying] = useState(false)
  const [musicFile, setMusicFile] = useState<string | null>(null)
  const [capture, setCapture] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [social, setSocial] = useState(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const { pathPlanning, calendarOptimization, toolRecommendation, payload, loading } = useAgentPath()
  const schedule: any[] = (payload?.schedule || calendarOptimization?.schedule || []) as any[]
  const planning = pathPlanning?.tasks ?? payload?.tasks
  const allTasks = savedPlanTasks(schedule, planning, calendarOptimization?.scenarios, crew?.plan.steps ?? [])
  const [own, setOwn] = useState<Awaited<ReturnType<typeof readCalendarTask>> | 'failed'>()
  const [attempt, retry] = useState(0)
  const saving = useRef<AbortController>()
  useEffect(() => {
    if (!owner || !validTaskId(taskId)) return
    const controller = new AbortController()
    setOwn(undefined)
    readCalendarTask(owner, taskId, controller.signal).then(task => {
      if (!controller.signal.aborted) setOwn(task)
    }).catch(() => { if (!controller.signal.aborted) setOwn('failed') })
    return () => { controller.abort(); saving.current?.abort() }
  }, [owner, taskId, attempt])
  // Only a successful negative lookup can identify a weekly plan task.
  const personal = own && own !== 'failed' ? own : null
  const current = own === null ? allTasks.get(taskId) : undefined
  const suppliedName = personal?.name || current?.name || searchParams.get('name')
  const taskName = suppliedName || 'Task'
  const milestone = crew?.plan.steps.find(m => m.id === current?.milestoneId)
  const minutes = current?.adjustedDuration || current?.estimatedDuration
  // The step's resources: the same list, order and edits as the Milestone view.
  const stepTools = milestone ? toolsFromRecs((toolRecommendation?.recommendations || {})[milestone.id], milestone) : []

  // Tricks for this task: its own (written with the plan), then its
  // milestone's tips, then general ones, said as such.
  const ownTricks: string[] = taskHints(current?.helperTricks, milestone?.name || '', current?.name || current?.title)
  const milestoneTips = milestone ? guidanceFor((payload as any)?.milestoneGuidance, milestone.id, milestone.name)?.tips || [] : []
  const tricks = ownTricks.length ? ownTricks : milestoneTips.length ? milestoneTips : GENERAL_TRICKS
  const tricksSource = ownTricks.length ? 'Ideas for this step.' : milestoneTips.length
    ? <>Tips for “<span translate="no">{milestone?.name}</span>”.</> : 'General ideas for getting started.'

  const dayOff = planBreak(new Date(), planTiming(prefs.planTiming).breaks)
  const todaysTasks = planTaskLists(schedule, planning, [], undefined, dayOff).today.filter(t => t.id !== taskId)
  const todaysAnimal = selectTodaysAnimal(prefs.gamification?.animals, prefs.gamification?.mode, schedule as any)
  const [marking, setMarking] = useState(false)
  const [doneError, setDoneError] = useState('')
  const isDone = personal?.completed ?? (!!current && completedTasks.has(taskId))
  const receipt = useGardenReceipt(weekKey(), id => id === taskId ? isDone : completedTasks.has(id) && todaysTasks.some(t => t.id === id))
  const finishedHere = receipt.id === taskId
  const canSave = !!personal || (!!current && !!weekly && !loading)
  const toggleTask = async (id: string) => {
    if (!weekly || !todaysTasks.some(t => t.id === id)) return
    const done = !completedTasks.has(id)
    const result = await confirmTask(taskChange(id, done))
    setDoneError(result === 'failed' ? 'Task change not confirmed. Please try again.' : '')
    if (result === 'saved' && receipt.show(done ? id : undefined) && !quiet) playTaskCompleteSound()
  }

  const handleMusicUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const url = URL.createObjectURL(file)
    setMusicFile(url)
    if (audioRef.current) {
      audioRef.current.src = url
      audioRef.current.play()
      setIsPlaying(true)
    }
  }

  const togglePlay = () => {
    if (!audioRef.current) return
    if (isPlaying) audioRef.current.pause()
    else audioRef.current.play()
    setIsPlaying(!isPlaying)
  }

  const handleDone = async () => {
    if (!canSave || saving.current) return
    const controller = new AbortController()
    saving.current = controller
    const done = !isDone
    setMarking(true)
    setDoneError('')
    try {
      if (personal) {
        const changed = await setCalendarCompletion(owner, taskId, done, controller.signal)
        setOwn({ ...personal, completed: done })
        if (!changed) return
      } else {
        const result = await confirmTask(taskChange(taskId, done))
        if (result === 'failed') throw new Error('Unconfirmed')
        if (result === 'unchanged') return
      }
      if (controller.signal.aborted) return
      if (receipt.show(done ? taskId : undefined)) {
        recordActiveDay()
        if (!quiet) playTaskCompleteSound()
      }
    } catch {
      if (!controller.signal.aborted) setDoneError('Save not confirmed. Check the task and try again.')
    } finally {
      saving.current = undefined
      setMarking(false)
    }
  }

  useEffect(() => {
    return () => {
      if (musicFile) URL.revokeObjectURL(musicFile)
    }
  }, [musicFile])

  useEffect(() => {
    socialAvailable().then(setSocial)
  }, [])

  return (
    <div className="plan-shell task-surface relative min-h-screen pb-10 pt-5 text-slate-800 sm:pt-7">
      {companionOn && (
        <TaskCompanions energized={finishedHere && isDone && !quiet} animal={todaysAnimal?.animal || null} taskName={taskName} onTurnOff={() => updatePreferences({ taskCompanion: false })} />
      )}
      <MomentCapture open={capture} kind="task" refId={taskId} title={taskName} onClose={() => setCapture(false)} />
      <NoteToFutureSelf
        open={stopping}
        taskRef={taskId}
        taskTitle={taskName}
        onClose={(saved) => {
          setStopping(false)
          if (saved) router.replace('/calendar')
        }}
      />
      <audio ref={audioRef} loop onEnded={() => setIsPlaying(false)} />
      <input ref={fileInputRef} type="file" accept="audio/*" className="hidden" onChange={handleMusicUpload} />

      <div className="relative z-10 mx-auto w-full max-w-5xl space-y-4">
        {/* The task */}
        <header className="rounded-2xl p-4 surface md:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <BackButton fallback="/calendar" />
            <CompanionSwitch on={companionOn} disabled={!ready} onChange={(on) => updatePreferences({ taskCompanion: on })} />
          </div>
          <p className="mb-1 mt-4 text-sm font-bold text-indigo-800">Task</p>
          <h1 className="plan-title">{suppliedName ? <span translate="no">{suppliedName}</span> : taskName}</h1>
          <p className="mt-1 text-sm text-slate-800">
            {milestone ? (
              <>
                Part of{' '}
                <Link href={`/milestones/${encodeURIComponent(milestone.id)}`} translate="no" className="font-medium text-indigo-800 underline underline-offset-2">
                  {milestone.name}
                </Link>
              </>
            ) : null}
            {milestone && minutes ? ' · ' : null}
            {minutes ? `About ${minutes} min` : null}
            {isDone ? (
              <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-900">
                <Check className="h-3 w-3" aria-hidden="true" /> {personal ? 'Done' : 'Done this week'}
              </span>
            ) : null}
          </p>
        </header>

        <div className="grid items-start gap-4 lg:grid-cols-3">
          {/* Start, do, finish */}
          <section aria-label="Do the task" className="min-w-0 space-y-4">
            <div className="space-y-2 rounded-2xl p-4 text-center surface">
              <button
                type="button"
                onClick={handleDone}
                disabled={!canSave || marking}
                className="plan-action w-full disabled:opacity-80"
              >
                <Check size={18} aria-hidden="true" /> {marking ? 'Saving…' : isDone ? 'Reopen task' : 'I’ve done it'}
              </button>
              {!canSave && <p role="status" className="text-sm">
                {!owner ? 'Sign in to save task progress.' : !validTaskId(taskId) ? 'Invalid task link.' : own === 'failed' ? <>
                  Calendar unavailable. <button type="button" className="font-bold underline" onClick={() => retry(n => n + 1)}>Check again</button>
                </> : own === undefined || loading || !synced ? 'Checking saved tasks…' : !current ? 'This task isn’t on your plan or calendar.' : <>
                  Progress unavailable. <button type="button" className="font-bold underline" onClick={retryWeekly}>Check again</button>
                </>}
              </p>}
              {current && weekly && weeklyFailed && <p role="status">Showing last saved progress. <button className="underline" onClick={retryWeekly}>Check again</button></p>}
              {doneError && <p role="alert" className="text-sm text-red-700">{doneError}</p>}
              {isDone && <div className="space-y-2 rounded-xl bg-emerald-50 p-3 text-emerald-950">
                {finishedHere ? <GardenReceipt plain={plain} quiet={quiet} detail /> : <p role="status" className="font-bold">Task complete.</p>}
                <div className="flex flex-wrap justify-center gap-x-4 gap-y-2 text-sm font-bold underline [&>*]:py-2">
                  {!!crew?.plan.steps.length && <Link href="/races?view=island">View my island</Link>}
                  <Link href="/calendar">Back to Calendar</Link>
                  {social && <button type="button" onClick={() => setCapture(true)}>Capture this moment (optional)</button>}
                </div>
              </div>}
              {canSave && !isDone && social && (
                <button
                  type="button"
                  onClick={() => setStopping(true)}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-slate-300 px-3 py-2 font-bold text-slate-800 hover:bg-slate-50"
                >
                  <PauseCircle className="h-5 w-5" aria-hidden="true" /> Stop for now
                </button>
              )}
              <div className="flex flex-wrap items-center justify-center gap-2 text-sm font-bold text-indigo-800 [&>*]:inline-flex [&>*]:min-h-[44px] [&>*]:items-center [&>*]:gap-1 [&>*]:px-2">
                <button type="button" onClick={() => fileInputRef.current?.click()} className="hover:underline">
                  <Upload size={16} aria-hidden="true" /> Music
                </button>
                {musicFile && (
                  <button type="button" onClick={togglePlay} className="hover:underline">
                    {isPlaying ? <Pause className="h-3 w-3" aria-hidden="true" /> : <Play className="h-3 w-3" aria-hidden="true" />}
                    {isPlaying ? 'Pause' : 'Play'}
                  </button>
                )}
                <Link
                  href={`/reflection?contextType=task&contextId=${encodeURIComponent(taskId)}&mode=write`}
                  className="hover:underline"
                >
                  <BookOpen size={16} aria-hidden="true" /> Journal
                </Link>
              </div>
              {musicFile && (
                <p className="text-sm text-slate-700">
                  <Music className="inline h-3 w-3" aria-hidden="true" /> Your music plays while you work.
                </p>
              )}
            </div>
            {canSave && !isDone && <details className="surface rounded-2xl px-4 py-1 open:pb-4">
              <summary className="min-h-[44px] cursor-pointer py-2.5 font-bold">{plain ? 'Two-minute start' : 'Motivation wheel · 2 minutes'}</summary>
              <MotivationWheel taskId={taskId} taskName={taskName} types={prefs.motivation?.types} plain={plain} quiet={quiet} />
            </details>}
          </section>

          <section aria-labelledby="tricks-heading" className="surface min-w-0 rounded-2xl p-4">
            <h2 id="tricks-heading" className="flex items-center gap-2 text-lg font-bold">
              <Lightbulb className="h-5 w-5 shrink-0 text-indigo-700" aria-hidden="true" /> Tips for this task
            </h2>
            <p className="mt-1 text-sm text-slate-600">{tricksSource}</p>
            <ul className="mt-3 list-disc space-y-2 pl-5 marker:text-indigo-700" translate={tricks === GENERAL_TRICKS ? undefined : 'no'}>
              {tricks.slice(0, 5).map((tip, i) => <li key={i}>{tip}</li>)}
            </ul>
          </section>

          {/* Notes from past you, and the rest of today */}
          <div className="space-y-4">
            <PastYouNotes />
            <section aria-labelledby="today-heading" className="rounded-2xl p-4 surface">
              <h2 id="today-heading" className="text-lg font-bold text-slate-900">
                Today&apos;s other tasks
              </h2>
              {todaysTasks.length > 0 && !weekly ? <p role="status">{weeklyFailed
                ? <>Task progress unavailable. <button className="underline" onClick={retryWeekly}>Check again</button></>
                : 'Checking saved tasks…'}</p> : todaysTasks.length === 0 ? (
                <p className="mt-2 text-sm text-slate-700">
                  Nothing else today.{' '}
                  <Link href="/calendar" className="font-semibold text-indigo-800 underline underline-offset-2">
                    Open your Calendar
                  </Link>
                </p>
              ) : (
                <ul className="mt-2 space-y-1.5">
                  {todaysTasks.map((task) => {
                    const done = completedTasks.has(task.id)
                    return (
                      <li key={task.id}>
                        <button
                          type="button"
                          onClick={() => toggleTask(task.id)}
                          disabled={!weekly}
                          aria-pressed={done}
                          className={`flex min-h-[44px] w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm ${
                            done ? 'border-indigo-300 bg-indigo-50 text-indigo-900 line-through' : 'border-slate-200 text-slate-900 hover:border-indigo-500'
                          }`}
                        >
                          <span className="grid h-5 w-5 shrink-0 place-items-center rounded border border-current" aria-hidden="true">{done && <Check size={15} />}</span>
                          <span className="min-w-0 flex-1" translate="no">{task.name}</span>
                        </button>
                        {receipt.id === task.id && <GardenReceipt plain={plain} quiet={quiet} />}
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          </div>
        </div>

        {milestone && (
          <TaskResources
            milestoneId={milestone.id}
            milestoneName={milestone.name || milestone.title || 'this step'}
            baseTools={stepTools}
            initialEdits={(payload as any)?.toolEdits?.[milestone.id]}
          />
        )}
      </div>
    </div>
  )
}
