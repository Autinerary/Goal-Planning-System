'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { fetchWithTimeout } from '@/lib/backendTimeout'
import { AFTERNOON_REVIEW, entryWords, journalSignals } from '@/lib/journalSignals'
import { createClient } from '@/lib/supabase/client'
import { firstMove } from '@/lib/stepStart'
import { readList, type Draft, type Listed } from '@/lib/crewActions'
import { goalAreas } from '@/lib/goalCategories'
import type { DirectoryResult, SourceCard } from '@/lib/chatLookup'
import { ownLocalProfile } from '@/lib/personalData'
import { doneThisWeek, weekKey } from '@/lib/planTaskDone'
import { goHubHref } from '@/lib/serviceHub'
import { useAgentPath } from '../context/AgentPathContext'
import { usePreferences } from '../context/usePreferences'
import LifeAreasNote from '../components/LifeAreasNote'
import GoalsEditor from '../races/GoalsEditor'
import { sharedFor, useSharedChallenges } from '../races/GoalsTogether'
import type { Action, Crew } from './Crew'

export type Board = 'agenda' | 'notes' | 'observe' | 'path' | 'tools' | 'tasks' | 'goal' | 'approach'

export function SourceCards({ cards }: { cards: SourceCard[] }) {
  return <div className="space-y-2 text-sm">
    {cards.map(card => <a key={card.id} className="block break-words rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-slate-900" href={goHubHref(`/resources/${encodeURIComponent(card.id)}`)}>
      <span className="block text-xs">ResourceHub · {card.from}</span>
      <strong className="underline" data-no-i18n="true">{card.name}</strong>
      <span className="block">{card.cost}</span>
      {card.note && <span className="block font-medium text-amber-900">{card.note}</span>}
    </a>)}
    <a href={goHubHref('/search')} className="underline">Search ResourceHub</a>
  </div>
}

function SavedPicks({ crew }: { crew: Crew }) {
  const { payload } = useAgentPath()
  const [result, setResult] = useState<DirectoryResult>()
  const body = JSON.stringify({ owner: crew.userId, pathId: payload?.id, stepId: crew.step?.id, steps: crew.goal?.steps.map(s => s.id) ?? [] })
  useEffect(() => {
    const controller = new AbortController()
    setResult(undefined)
    fetchWithTimeout('/api/me/path/picks', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body, cache: 'no-store', signal: controller.signal }).then(async r => {
      const data = r.ok && await r.json()
      if (typeof data?.reply !== 'string' || !Array.isArray(data?.sources)) throw new Error()
      if (!controller.signal.aborted) setResult(data)
    }).catch(() => { if (!controller.signal.aborted) setResult({ reply: 'Saved listings could not be checked. Reopen to retry.', sources: [] }) })
    return () => controller.abort()
  }, [body])
  return <><p role="status">{result?.reply || 'Checking this goal’s saved resources…'}</p>{result && <SourceCards cards={result.sources} />}</>
}

// User-initiated and ephemeral: no future-notes read, no chat history and no model call.
function LatestEntry({ userId }: { userId: string }) {
  const [result, show] = useState('')
  const [later, setLater] = useState(false)
  const [busy, setBusy] = useState(false)
  const pending = useRef<AbortController>()
  useEffect(() => () => pending.current?.abort(), [])
  const review = async () => {
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    setLater(false)
    show('')
    try {
      const { data: { session } } = await createClient().auth.getSession()
      if (!session || session.user.id !== userId || controller.signal.aborted) throw new Error()
      const base = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000'
      const res = await fetchWithTimeout(`${base}/api/reflections/user/${encodeURIComponent(userId)}?latest_only=true&include_text=true`, {
        headers: { Authorization: `Bearer ${session.access_token}` }, cache: 'no-store', signal: controller.signal,
      })
      if (!res.ok) throw new Error()
      const items = await res.json()
      if (!Array.isArray(items)) throw new Error()
      if (!controller.signal.aborted) {
        const hint = items.length ? journalSignals(entryWords(items[0])) : null
        setLater(!!hint?.later)
        show(hint?.observation ?? 'No saved Journal entries yet.')
      }
    } catch {
      if (!controller.signal.aborted) show('I couldn’t load that entry. You can try again or check your Journal.')
    } finally { if (!controller.signal.aborted) setBusy(false) }
  }
  return <>
    <h3>Reflect on your latest entry</h3>
    <p>Check your latest Journal entry for practical clues on this device. This skips Quick Notes and sends nothing to AI. Nothing is saved.</p>
    <button className="crew-row" disabled={busy} onClick={review}>{busy ? 'Checking…' : 'Check my latest entry here'}</button>
    <p role="status">{result}</p>
    {later && <Link className="crew-row" href={AFTERNOON_REVIEW}>Review afternoon times</Link>}
    <Link className="underline" href="/reflection/history">Review Journal entries</Link>
  </>
}

export function LocalList({ kind }: { kind: 'agenda' | 'notes' }) {
  const [items, setItems] = useState<Listed[] | null>()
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
      : <ul>{items.map(({ text, when, done }, i) => <li key={i}>{when && `${when} — `}<span data-no-i18n="true">{text}</span>{done && ' (done)'}</li>)}</ul>}
  </>
}

// Keep the normal goals editor, including its separate choice to build steps.
// Never post a reconstructed profile containing just the new goal.
function GoalDesk({ crew, words }: { crew: Crew; words: string }) {
  const { payload, refresh } = useAgentPath()
  const { prefs, update } = usePreferences(crew.userId)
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
    <GoalsEditor owner={crew.userId} day goals={goals} areas={goalAreas(goals, profile.goalCategories, ownLocalProfile(crew.userId)?.goalsByCategory)}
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
  if (!crew.weekly) return <p role="status">Task progress unavailable. <button type="button" onClick={crew.checkSettings}>Check again</button></p>
  const done = doneThisWeek(crew.weekly.planTaskDone)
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
    {board === 'observe' && <LatestEntry userId={crew.userId} />}
    {(board === 'agenda' || board === 'notes') && <LocalList kind={board} key={board} />}
    {board === 'goal' && <GoalDesk crew={crew} words={words} />}
    {board === 'tasks' && <TaskList crew={crew} review={review} />}
    {board === 'tools' && <>
      <h3><span>Resources for {step?.name ? <span translate="no">{step.name}</span> : 'this step'}</span></h3>
      <SavedPicks crew={crew} key={step?.id} />
    </>}
    {board === 'approach' && <>
      <h3>Try a different start</h3>
      <p>{step ? firstMove(step).description : 'What is one thing you need before you start?'}</p>
      <button onClick={() => act('change')}>Make it smaller</button>
    </>}
    {board === 'path' && <>
      <h3>{goal?.name ? <span translate="no">{goal.name}</span> : 'Your path'}</h3>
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