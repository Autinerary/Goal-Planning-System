'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { readList, type Draft } from '@/lib/crewActions'
import { goalAreas } from '@/lib/goalCategories'
import { hubPath } from '@/lib/milestoneTools'
import { ownLocalProfile } from '@/lib/personalData'
import { doneThisWeek, weekKey } from '@/lib/planTaskDone'
import { goHubHref } from '@/lib/serviceHub'
import { useAgentPath } from '../context/AgentPathContext'
import { usePreferences } from '../context/usePreferences'
import LifeAreasNote from '../components/LifeAreasNote'
import GoalsEditor from '../races/GoalsEditor'
import { sharedFor, useSharedChallenges } from '../races/GoalsTogether'
import type { Action, Crew } from './Crew'

export type Board = 'agenda' | 'notes' | 'path' | 'tools' | 'tasks' | 'goal' | 'approach'

export function LocalList({ kind }: { kind: 'agenda' | 'notes' }) {
  const [items, setItems] = useState<string[] | null>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setItems(undefined)
    readList(kind, controller.signal).then(list => {
      if (!controller.signal.aborted) setItems(list)
    }).catch(() => { if (!controller.signal.aborted) setItems(null) })
    return () => controller.abort()
  }, [kind, attempt])
  return <>
    <h3>{kind === 'agenda' ? 'Tasks you added · Next 7 days' : 'Recent private notes'}</h3>
    <p className="crew-fine">Only shown here, not sent to AI.</p>
    {items === undefined ? <p role="status">Checking…</p> : items === null ? <p role="alert">Couldn’t load this list. <button onClick={() => retry(n => n + 1)}>Try again</button></p>
      : !items.length ? <p>{kind === 'agenda' ? 'No added tasks in these seven days.' : 'No quick notes yet.'}</p>
      : <ul data-no-i18n="true">{items.map((text, i) => <li key={i}>{text}</li>)}</ul>}
  </>
}

// Keep the normal goals editor, including its separate choice to build steps.
// Never post a reconstructed profile containing just the new goal.
function GoalDesk({ crew, words }: { crew: Crew; words: string }) {
  const { payload, refresh } = useAgentPath()
  const { prefs, update } = usePreferences()
  const [note, setNote] = useState('')
  const shared = useSharedChallenges(!!payload)
  const profile = payload?.userProfile
  const goals: string[] = profile?.goals
  if (!profile || !Array.isArray(goals) || !goals.every(g => typeof g === 'string') ||
      ![profile.dreams, profile.currentChallenges].every(list => list == null || Array.isArray(list))) {
    return <p>There’s no editable plan yet. You can still talk through a goal or schedule your first task.</p>
  }
  const initial = words.replace(/^.*?\bgoal\b[\s:,-]*/i, '').trim()
  const biggest = prefs.biggestDream || profile.ultimateDream || ''
  return <>
    <h3>Goals on this path</h3>
    <p>Review your goals before saving. Building steps is a separate choice.</p>
    <GoalsEditor day goals={goals} areas={goalAreas(goals, profile.goalCategories, ownLocalProfile(crew.userId)?.goalsByCategory)}
      dreams={profile.dreams || []} obstacles={profile.currentChallenges || []} ultimateDream={biggest}
      sharedFor={g => sharedFor(g, shared)} onSaved={refresh} onUltimateDream={text => { if (text !== biggest) void update({ biggestDream: text }) }}
      progressFor={g => {
        const road = crew.goals.find(r => r.name === g)
        return road && crew.done ? Math.round(100 * road.steps.filter(m => crew.done?.has(m.id)).length / (road.steps.length + road.later)) : null
      }}
      goalsWithoutSteps={goals.filter(g => !crew.plan.steps.some(m => m.goal?.trim().toLowerCase() === g.trim().toLowerCase()))}
      note={note} setNote={setNote} initialGoal={initial} startAdding canBuild={!crew.manual} />
  </>
}

function TaskList({ crew, review }: { crew: Crew; review: (d: Draft) => void }) {
  const { prefs } = usePreferences()
  const done = doneThisWeek(prefs.planTaskDone)
  return <>
    <h3>Plan tasks · This week</h3>
    {!crew.tasks.length && <p>No plan tasks to tick off yet.</p>}
    {crew.tasks.map(({ id, name }) => <button key={id} type="button" className="crew-row" onClick={() => review({ kind: 'task', id, name, done: !done.has(id), week: weekKey() })}>
      <span data-no-i18n="true">{name}</span><b>{done.has(id) ? 'Reopen' : 'Finish'}</b>
    </button>)}
    <LifeAreasNote view={crew.plan.areas} onReveal={crew.reveal} />
  </>
}

export default function CrewBoard({ crew, board, words, act, review, close }: {
  crew: Crew; board: Board; words: string; act: (action: Action) => void; review: (draft: Draft) => void; close: () => void
}) {
  const { step, goal, done, progressError } = crew
  return <div className="crew-review" data-board={board}>
    {(board === 'agenda' || board === 'notes') && <LocalList kind={board} key={board} />}
    {board === 'goal' && <GoalDesk crew={crew} words={words} />}
    {board === 'tasks' && <TaskList crew={crew} review={review} />}
    {board === 'tools' && <>
      <h3>Resources for {step?.name || 'this step'}</h3>
      {!step?.tools.length ? <p>There are no saved resources for this step.</p> : step.tools.map(t => <div key={t.id}>
        <a className="crew-row" href={goHubHref(hubPath(t))}>{t.name}<b>ResourceHub</b></a>
        {t.description && <p data-no-i18n="true">{t.description}</p>}
      </div>)}
    </>}
    {board === 'approach' && <>
      <h3>Try a different start</h3>
      <p>{step?.tasks.length ? `Try only “${step.tasks[0].name || step.tasks[0].title}”.` : 'What part could you try for five minutes?'} You can stop there or choose a different step.</p>
      <button onClick={() => act('change')}>Make it smaller</button>
    </>}
    {board === 'path' && <>
      <h3>{goal?.name || 'Your path'}</h3>
      {goal ? <>
        {goal.steps.map(m => <button type="button" className="crew-row" key={m.id} aria-pressed={m.id === step?.id} onClick={() => crew.select(goal, m)}>
          <span data-no-i18n="true">{m.name}</span><b>{done?.has(m.id) ? 'Done' : m.id === step?.id ? 'Selected' : 'Choose'}</b>
        </button>)}
        {step && <div className="crew-current"><strong data-no-i18n="true">{step.name}</strong>
          {step.description && <p data-no-i18n="true">{step.description}</p>}
          <div className="crew-choices">
            {done && !progressError && <button onClick={() => act(done.has(step.id) ? 'undo' : 'finish')}>{done.has(step.id) ? 'Reopen step' : 'Finish step'}</button>}
            <button onClick={() => act('change')}>Make it smaller</button><button onClick={() => act('schedule')}>Set a time</button>
            <button onClick={() => act('tools')}>See resources</button>
          </div>
        </div>}
        <LifeAreasNote view={crew.plan.areas} onReveal={crew.reveal} />
      </> : <p>No saved steps yet. <Link className="underline" href="/onboarding">Set up your path</Link></p>}
    </>}
    <div className="crew-choices">
      {board === 'agenda' && <button onClick={() => act('schedule')}>Add a task</button>}
      {board === 'notes' && <button onClick={() => act('journal')}>Write a note</button>}
      {board === 'path' && <button onClick={() => act('goal')}>Edit goals</button>}
      <button type="button" onClick={close}>{crew.manual ? 'Back' : 'Back to chat'}</button>
    </div>
  </div>
}