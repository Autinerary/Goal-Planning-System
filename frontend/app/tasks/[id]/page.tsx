'use client'

import { useState, useRef, useEffect, Suspense } from 'react'
import { useRouter, useParams, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { BookOpen, Check, Lightbulb, Music, Pause, Play, PauseCircle, Upload } from 'lucide-react'
import TaskCompanions from '../../components/TaskCompanions'
import StreakCelebration from '../../components/StreakCelebration'
import MotivationWheel from '../../components/MotivationWheel'
import MomentCapture from '../../components/MomentCapture'
import NoteToFutureSelf from '../../components/NoteToFutureSelf'
import PastYouNotes from '../../components/PastYouNotes'
import { recordActiveDay, getPendingCelebration, markCelebrated, getStreak } from '@/lib/streak'
import { notify } from '@/lib/notifications'
import { useAgentPath } from '../../context/AgentPathContext'
import { isTaskSoundEnabled, playTaskCompleteSound } from '../../../lib/taskSound'
import { usePreferences } from '../../context/usePreferences'
import { loadPreferences } from '@/lib/preferences'
import { doneThisWeek, tickPlanTask } from '@/lib/planTaskDone'
import { guidanceFor } from '@/lib/guidanceData'
import { selectTodaysAnimal } from '@/lib/spiritAnimal'
import { socialAvailable } from '@/lib/moments'
import BackButton from '../../components/BackButton'
import CompanionSwitch from '../../components/CompanionSwitch'
import { GENERAL_TRICKS, todayIn } from '@/lib/taskDay'
import TaskResources from '../../components/TaskResources'
import { toolsFromRecs } from '@/lib/milestoneTools'

/*
  Task actions first, followed by optional motivation, tips and today's other tasks.
  • "Today's trick/hack" showed the day's tasks; it now shows the tricks
    written for this task (helperTricks), then its milestone's tips.
  • One companion (your spirit animal), off unless you turn it on.
  • Done: celebrate, then "Capture this moment" (Hare World Social).
  • Stop for now: a note to future you, back on your next task.
  • Resources for this task (one-click sign-up, October 2026): its step's
    resources, each with Sign me up, and "Sign up for all" (components/TaskResources).
*/

export default function TaskView() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-lg">Loading task…</div>}>
      <TaskViewContent />
    </Suspense>
  )
}

function TaskViewContent() {
  const router = useRouter()
  const params = useParams()
  const searchParams = useSearchParams()
  // Ticks are saved with the account, shared with the calendar (lib/planTaskDone.ts).
  const { prefs, update: updatePreferences } = usePreferences()
  const completedTasks = doneThisWeek(prefs.planTaskDone)
  const [isPlaying, setIsPlaying] = useState(false)
  const [musicFile, setMusicFile] = useState<string | null>(null)
  const [completed, setCompleted] = useState(false)
  const [isDoneDancing, setIsDoneDancing] = useState(false)
  const [streakCelebration, setStreakCelebration] = useState<number | null>(null)
  const [capture, setCapture] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [social, setSocial] = useState(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const { pathPlanning, calendarOptimization, toolRecommendation, payload } = useAgentPath()
  const schedule: any[] = (payload?.schedule || calendarOptimization?.schedule || []) as any[]
  // Today is today's weekday in the schedule (it used to be the first day).
  const today = todayIn(schedule)
  const allTasks: any[] = [...schedule.flatMap((d) => d?.tasks || []), ...((pathPlanning?.tasks as any[]) || [])]

  const taskId = params.id as string
  const current = allTasks.find((t) => t?.id === taskId)
  // ?name= when opened from the calendar, so the real title shows.
  const nameParam = searchParams.get('name')
  const taskName = nameParam || current?.name || current?.title || taskId.replace(/_/g, ' ').replace(/-/g, ' ')
  const milestone = ((pathPlanning?.milestones as any[]) || []).find((m) => m?.id && m.id === current?.milestoneId)
  const minutes = current?.adjustedDuration || current?.estimatedDuration
  // The step's resources: the same list, order and edits as the Milestone view.
  const stepTools = milestone ? toolsFromRecs((toolRecommendation?.recommendations || {})[milestone.id]) : []

  // Tricks for this task: its own (written with the plan), then its
  // milestone's tips, then general ones, said as such.
  const ownTricks: string[] = Array.isArray(current?.helperTricks) ? current.helperTricks.filter((t: unknown) => typeof t === 'string' && t.trim()) : []
  const milestoneTips = milestone ? guidanceFor((payload as any)?.milestoneGuidance, milestone.id, milestone.name)?.tips || [] : []
  const tricks = ownTricks.length ? ownTricks : milestoneTips.length ? milestoneTips : GENERAL_TRICKS
  const tricksSource = ownTricks.length ? 'Written for this task.' : milestoneTips.length ? `Tips for “${milestone?.name}”.` : 'General tricks that help many people.'

  const todaysTasks = ((today?.tasks || pathPlanning?.tasks || []) as any[])
    .slice(0, 8)
    .map((t: any, idx: number) => ({ id: t.id || `t${idx + 1}`, name: t.name || t.title || 'Task' }))
    .filter((t) => t.id !== taskId)

  // One companion, your spirit animal; off unless you turn it on.
  const companionOn = prefs.taskCompanion === true
  const todaysAnimal = selectTodaysAnimal(prefs.gamification?.animals, prefs.gamification?.mode, schedule as any)

  const toggleTask = (id: string) => {
    // Its week, and when it was done (for the Calendar's Analysis).
    const { done, ...patch } = tickPlanTask(loadPreferences(), id)
    updatePreferences(patch)
    if (done) playTaskCompleteSound()
  }

  // Your own tasks (added in the Calendar, imported, or one week of a plan task
  // moved on its own) are done in the Calendar's list (calendar_tasks), as its
  // tick does; plan tasks are ticked for the week (lib/planTaskDone.ts). "I've
  // done it" only did the second, so your own task never showed as done (bug
  // audit, 17 November 2026).
  const ownTaskRead = useRef<{ id: string; promise: Promise<{ completed: boolean } | null> } | null>(null)
  const [ownTask, setOwnTask] = useState<{ completed: boolean } | null>(null)
  const readOwnTask = () => {
    if (ownTaskRead.current?.id !== taskId) {
      ownTaskRead.current = {
        id: taskId,
        promise: fetch('/api/me/calendar', { cache: 'no-store', credentials: 'include' })
          .then((r) => (r.ok ? r.json() : null))
          .then((j) => {
            const row = Array.isArray(j?.tasks) ? j.tasks.find((t: any) => t?.client_id === taskId) : null
            return row ? { completed: Boolean(row.completed) } : null
          })
          .catch(() => null),
      }
    }
    return ownTaskRead.current.promise
  }
  useEffect(() => {
    let cancelled = false
    readOwnTask().then((t) => { if (!cancelled) setOwnTask(t) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId])
  const [marking, setMarking] = useState(false)
  const [doneError, setDoneError] = useState('')
  const isDone = completed || completedTasks.has(taskId) || Boolean(ownTask?.completed)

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
    if (marking) return
    setMarking(true)
    setDoneError('')
    try {
      const own = await readOwnTask()
      if (own) {
        if (!own.completed) {
          const saved = await fetch(`/api/me/calendar/${encodeURIComponent(taskId)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ completed: true }),
          }).then((r) => r.ok, () => false)
          if (!saved) {
            setDoneError('That couldn’t be saved just now. Please try again.')
            return
          }
          setOwnTask({ completed: true })
        }
      } else {
        const current = loadPreferences()
        if (!doneThisWeek(current.planTaskDone).has(taskId)) {
          const { planTaskDone, doneHours, planTaskAt } = tickPlanTask(current, taskId)
          updatePreferences({ planTaskDone, doneHours, planTaskAt })
        }
      }
    } finally {
      setMarking(false)
    }
    setCompleted(true)
    setIsDoneDancing(true)
    playCelebrationMusic()
    // Streak: completing a task marks today active.
    recordActiveDay()
    const streakMilestone = getPendingCelebration()
    if (streakMilestone) {
      setStreakCelebration(streakMilestone)
      markCelebrated(streakMilestone)
      notify({ title: `${streakMilestone}-day streak! 🔥`, body: 'You’re on a roll. Keep it going.', icon: '🔥', href: '/path' })
    } else {
      const { current: streak } = getStreak()
      notify({ title: 'Task complete! 🎉', body: streak > 0 ? `Nice work. You’re on a ${streak}-day streak.` : 'Nice work today.', icon: '✅', href: '/path' })
    }
    // A moment to celebrate, then "Capture this moment" (Hare World Social),
    // or straight back to the Calendar where that isn't switched on yet.
    socialAvailable().then((on) => {
      if (on) window.setTimeout(() => setCapture(true), streakMilestone ? 2600 : 1200)
      else window.setTimeout(() => router.replace('/calendar'), streakMilestone ? 5200 : 4000)
    })
  }

  // After capturing (or not): back to the Calendar. replace: Back from the
  // Calendar goes where you were before the task (Riipen Labs, Group 31).
  const afterCapture = () => {
    setCapture(false)
    router.replace('/calendar')
  }

  // The fanfare follows the sound setting (it used to always play).
  const playCelebrationMusic = () => {
    if (!isTaskSoundEnabled()) return
    try {
      const ctx = new AudioContext()
      const notes = [
        { freq: 523.25, start: 0.0, dur: 0.15 }, { freq: 659.25, start: 0.15, dur: 0.15 }, { freq: 783.99, start: 0.3, dur: 0.15 },
        { freq: 1046.5, start: 0.45, dur: 0.3 }, { freq: 783.99, start: 0.8, dur: 0.12 }, { freq: 1046.5, start: 0.95, dur: 0.12 },
        { freq: 1318.5, start: 1.1, dur: 0.4 },
      ]
      for (const n of notes) {
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = 'triangle'
        osc.frequency.value = n.freq
        gain.gain.setValueAtTime(0.16, ctx.currentTime + n.start)
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + n.start + n.dur)
        osc.connect(gain)
        gain.connect(ctx.destination)
        osc.start(ctx.currentTime + n.start)
        osc.stop(ctx.currentTime + n.start + n.dur + 0.05)
      }
      setTimeout(() => ctx.close(), 1800)
    } catch {
      // Web Audio not available: celebrate silently.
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
    <div className="plan-shell relative min-h-screen pb-10 pt-5 text-slate-800 sm:pt-7">
      {companionOn && (
        <TaskCompanions energized={isDoneDancing} animal={todaysAnimal?.animal || null} taskName={taskName} onTurnOff={() => updatePreferences({ taskCompanion: false })} />
      )}
      <StreakCelebration milestone={streakCelebration} onDone={() => setStreakCelebration(null)} />
      <MomentCapture open={capture} kind="task" refId={taskId} title={taskName} onClose={afterCapture} />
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

      <div className="relative z-10 mx-auto max-w-5xl space-y-4">
        {/* The task */}
        <header className="rounded-2xl p-4 surface md:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <BackButton fallback="/calendar" />
            <CompanionSwitch on={companionOn} onChange={(on) => updatePreferences({ taskCompanion: on })} />
          </div>
          <p className="mb-1 mt-4 text-sm font-bold text-indigo-800">Task</p>
          <h1 className="plan-title">{taskName}</h1>
          <p className="mt-1 text-sm text-slate-800">
            {milestone ? (
              <>
                Part of{' '}
                <Link href={`/milestones/${encodeURIComponent(milestone.id)}`} className="font-medium text-indigo-800 underline underline-offset-2">
                  {milestone.name}
                </Link>
              </>
            ) : null}
            {milestone && minutes ? ' · ' : null}
            {minutes ? `About ${minutes} min` : null}
            {isDone ? (
              <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-900">
                <Check className="h-3 w-3" aria-hidden="true" /> Done this week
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
                disabled={isDone || marking}
                className="plan-action w-full disabled:opacity-80"
              >
                <Check size={18} aria-hidden="true" /> {isDone ? 'Done' : 'I’ve done it'}
              </button>
              {doneError && <p role="alert" className="text-sm text-red-700">{doneError}</p>}
              {!isDone && social && (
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
            <details className="pref-gamify surface rounded-2xl px-4 py-1 open:pb-4">
              <summary className="min-h-[44px] cursor-pointer py-2.5 font-bold">Motivation wheel</summary>
              <MotivationWheel taskId={taskId} types={prefs.motivation?.types} />
            </details>
          </section>

          <section aria-labelledby="tricks-heading" className="surface min-w-0 rounded-2xl p-4">
            <h2 id="tricks-heading" className="flex items-center gap-2 text-lg font-bold">
              <Lightbulb className="h-5 w-5 shrink-0 text-indigo-700" aria-hidden="true" /> Tips for this task
            </h2>
            <p className="mt-1 text-sm text-slate-600">{tricksSource}</p>
            <ul className="mt-3 list-disc space-y-2 pl-5 marker:text-indigo-700">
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
              {todaysTasks.length === 0 ? (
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
                          aria-pressed={done}
                          className={`flex min-h-[44px] w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm ${
                            done ? 'border-indigo-300 bg-indigo-50 text-indigo-900 line-through' : 'border-slate-200 text-slate-900 hover:border-indigo-500'
                          }`}
                        >
                          <span className="grid h-5 w-5 shrink-0 place-items-center rounded border border-current" aria-hidden="true">{done && <Check size={15} />}</span>
                          <span className="min-w-0 flex-1">{task.name}</span>
                        </button>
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
