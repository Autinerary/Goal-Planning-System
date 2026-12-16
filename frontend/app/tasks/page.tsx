'use client'

import { useState, useRef, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, BookOpen, CheckCircle2, Circle, Lightbulb, Play, Pause, Upload } from 'lucide-react'
import { useAgentPath } from '../context/AgentPathContext'
import AgentInsightsBanner from '../components/AgentInsightsBanner'
import TaskCompanions from '../components/TaskCompanions'
import { playTaskCompleteSound } from '../../lib/taskSound'
import { usePreferences } from '../context/usePreferences'
import { loadPreferences } from '@/lib/preferences'
import { doneThisWeek, tickPlanTask } from '@/lib/planTaskDone'
import { selectTodaysAnimal } from '@/lib/spiritAnimal'
import { todayIn, trickForToday } from '@/lib/taskDay'
import CompanionSwitch from '../components/CompanionSwitch'

function CheckItem({ name, done, onToggle }: { name: string; done: boolean; onToggle: () => void }) {
  const Icon = done ? CheckCircle2 : Circle
  return (
    <button type="button" onClick={onToggle} aria-pressed={done}
      className={`flex min-h-[44px] w-full min-w-0 items-center gap-2 rounded-lg border px-3 py-2 text-left hover:border-indigo-500 ${done ? 'border-indigo-200 bg-indigo-50 text-indigo-900 line-through' : 'border-slate-200 text-slate-800'}`}>
      <Icon className="shrink-0 text-indigo-700" aria-hidden="true" size={18} />
      <span className="min-w-0 flex-1">{name}</span>
    </button>
  )
}

export default function TasksPage() {
  const router = useRouter()
  const { pathPlanning, calendarOptimization, payload } = useAgentPath()
  const schedule = payload?.schedule || calendarOptimization?.schedule || []
  // Prefer today's weekday in the calendar, then the plan. Never fill gaps with demo tasks.
  const todaysDay: any = todayIn(schedule as any[])
  const agentDayTasks: any[] = todaysDay?.tasks || []
  const tasksToRender = (agentDayTasks.length ? agentDayTasks : (pathPlanning?.tasks || []).slice(0, 6))
    .slice(0, 8)
    .map((t: any, idx: number) => ({
      id: t.id || `t${idx + 1}`,
      name: t.name || t.title || 'Task',
      helperTricks: t.helperTricks,
    }))
  const profileGoals: string[] = (payload?.userProfile?.goals || []) as string[]
  const firstMilestoneName: string | undefined = pathPlanning?.milestones?.[0]?.name
  const goalsToRender = profileGoals.length
    ? [
        ...profileGoals.slice(0, 3).map((g: string, idx: number) => ({ id: `g${idx + 1}`, name: g })),
        ...(firstMilestoneName ? [{ id: 'g_ms', name: `Advance: ${firstMilestoneName}` }] : []),
      ]
    : []
  // Task ticks are shared with the calendar; the goals checklist stays local.
  const { prefs, update: updatePreferences } = usePreferences()
  const completedTasks = doneThisWeek(prefs.planTaskDone)
  const [completedGoals, setCompletedGoals] = useState<Set<string>>(new Set())
  const [isPlaying, setIsPlaying] = useState(false)
  const [musicFile, setMusicFile] = useState<string | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const completionCount = tasksToRender.filter((t: { id: string }) => completedTasks.has(t.id)).length
  const totalTasks = tasksToRender.length
  const todaysTrick = trickForToday(tasksToRender, completedTasks)
  const allDone = totalTasks > 0 && completionCount === totalTasks

  const toggleTask = (id: string) => {
    const { done, ...patch } = tickPlanTask(loadPreferences(), id)
    updatePreferences(patch)
    if (done) playTaskCompleteSound()
  }

  const toggleGoal = (id: string) => {
    setCompletedGoals(prev => {
      const s = new Set(prev)
      if (s.has(id)) s.delete(id); else s.add(id)
      return s
    })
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
    if (isPlaying) { audioRef.current.pause() } else { audioRef.current.play() }
    setIsPlaying(!isPlaying)
  }

  useEffect(() => {
    return () => { if (musicFile) URL.revokeObjectURL(musicFile) }
  }, [musicFile])

  return (
    <div className="plan-shell relative min-h-screen pb-10 pt-5 sm:pt-7">
      {prefs.taskCompanion === true && (
        <TaskCompanions
          energized={allDone}
          animal={selectTodaysAnimal(prefs.gamification?.animals, prefs.gamification?.mode, schedule as any)?.animal || null}
          onTurnOff={() => updatePreferences({ taskCompanion: false })}
        />
      )}
      <div className="space-y-3">
        <AgentInsightsBanner agent="path_planning" />
        <AgentInsightsBanner agent="calendar_optimization" />
      </div>
      <audio ref={audioRef} loop onEnded={() => setIsPlaying(false)} />
      <input ref={fileInputRef} type="file" accept="audio/*" className="hidden" onChange={handleMusicUpload} />

      <header className="mb-5 flex flex-wrap items-center gap-3">
        <button onClick={() => router.back()} aria-label="Back" className="grid h-11 w-11 place-items-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:border-indigo-500">
          <ArrowLeft size={20} aria-hidden="true" />
        </button>
        <h1 className="plan-title mr-auto">Tasks</h1>
        <div className="flex flex-wrap items-center gap-3">
          <CompanionSwitch on={prefs.taskCompanion === true} onChange={(on) => updatePreferences({ taskCompanion: on })} />
          <Link href="/reflection?contextType=task&mode=write" className="flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-indigo-800 hover:border-indigo-500">
            <BookOpen size={17} aria-hidden="true" />Journal
          </Link>
        </div>
      </header>

      {/* Equal-width work areas on desktop. On phones the checklist comes first. */}
      <div className="surface grid grid-cols-1 divide-y divide-slate-200 rounded-2xl md:grid-cols-3 md:divide-x md:divide-y-0">
        <section className="min-w-0 p-4 lg:p-6">
          <h2 className="mb-4 text-lg font-bold">Today&apos;s tasks</h2>
          {!totalTasks && (
            <p>No tasks scheduled yet. <Link href="/calendar" className="font-bold text-indigo-800 underline">Open your calendar</Link></p>
          )}
          <div className="space-y-2">
            {tasksToRender.map((task: { id: string; name: string }) => (
              <div key={task.id} className="flex items-stretch gap-1">
                <CheckItem name={task.name} done={completedTasks.has(task.id)} onToggle={() => toggleTask(task.id)} />
                <Link href={`/tasks/${encodeURIComponent(task.id)}?name=${encodeURIComponent(task.name)}`}
                  aria-label={`Open ${task.name}`} className="flex shrink-0 items-center rounded-lg px-2 text-sm font-bold text-indigo-800 hover:bg-indigo-50">Open</Link>
              </div>
            ))}
          </div>
          {totalTasks > 0 && (
            <aside className="mt-5 border-t border-slate-200 pt-4" data-todays-trick>
              <h3 className="flex items-center gap-2 font-bold"><Lightbulb size={18} className="text-amber-700" aria-hidden="true" /> Today&apos;s trick</h3>
              <p className="mt-2">{todaysTrick.trick}</p>
              {todaysTrick.task && <p className="mt-1 text-sm text-slate-600">For “{todaysTrick.task}”</p>}
            </aside>
          )}
        </section>

        <section className="flex min-w-0 flex-col bg-indigo-50">
          <div className="flex-1 p-4 lg:p-6">
            <h2 className="mb-4 text-lg font-bold">Today&apos;s progress</h2>
            {totalTasks > 0 && (
              <>
                <p className="text-xl font-bold text-indigo-900" aria-live="polite">{completionCount} of {totalTasks} tasks done</p>
                <progress aria-label="Tasks completed" value={completionCount} max={totalTasks} className="my-3 block h-2 w-full overflow-hidden rounded-full" />
              </>
            )}
            <p className="text-slate-700">{allDone ? 'You’ve finished today’s tasks.' : totalTasks ? 'Check off a task when you finish it. Open it for tips.' : 'Add a task to your calendar to get started.'}</p>
            {isPlaying && prefs.taskCompanion !== true && (
              <div aria-hidden="true" className="pref-gamify pref-gamify-motion mt-5 text-center text-4xl motion-safe:animate-[bounce_.8s_ease-in-out_3]">🐰</div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-indigo-100 px-4 py-3 lg:px-6">
            <button onClick={() => fileInputRef.current?.click()} className="flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-indigo-800 hover:border-indigo-500">
              <Upload size={16} aria-hidden="true" />Choose music
            </button>
            {musicFile && (
              <button onClick={togglePlay} className="plan-action text-sm">
                {isPlaying ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
                {isPlaying ? 'Pause' : 'Play'}
              </button>
            )}
          </div>
        </section>

        <section className="min-w-0 p-4 lg:p-6">
          <h2 className="mb-4 text-lg font-bold">Today&apos;s goals</h2>
          {!goalsToRender.length && (
            <p>No goals set yet. <Link href="/races?goals=add" className="font-bold text-indigo-800 underline">Add your goals</Link></p>
          )}
          <div className="space-y-2">
            {goalsToRender.map(goal => (
              <CheckItem key={goal.id} name={goal.name} done={completedGoals.has(goal.id)} onToggle={() => toggleGoal(goal.id)} />
            ))}
          </div>
        </section>
      </div>
      <div className="mt-5 flex justify-end"><Link href="/calendar" className="plan-action">Back to calendar</Link></div>
    </div>
  )
}