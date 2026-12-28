'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { CheckCircle2, Send, X } from 'lucide-react'
import type { AgentKey } from '@/lib/agentInsights'
import type { NextMove, SourceCard } from '@/lib/chatLookup'
import type { OthersAnswer } from '@/lib/othersAnswer'
import { crisisIn, hiddenNotice, type Safety } from '@/lib/aiSafety'
import { calendarTaskSaved } from '@/lib/calendarHistory'
import { noteDraft, saveDraft, smallerStep, type Draft, type StepDraft } from '@/lib/crewActions'
import { proposeTime } from '@/lib/crewTime'
import { appendTurns, engineerStep, localSuggestion, question, replyTo, type ChatTurn } from '@/lib/crewReply'
import { requestFor, scheduleDraft } from '@/lib/island/requests.js'
import { team } from '@/lib/island/team.js'
import { PlanSessionError } from '@/lib/ownModelRoute'
import { taskChange, weekKey } from '@/lib/planTaskDone'
import { progressSaved } from '@/lib/raceProgress'
import { speak } from '@/lib/speech'
import { revealCare } from '@/lib/worldHelp.js'
import { useAgentPath } from '../context/AgentPathContext'
import { usePreferences } from '../context/usePreferences'
import AiChatNotice from '../components/AiChatNotice'
import AiNote from '../components/AiNote'
import ChatNext from '../components/ChatNext'
import GardenReceipt, { useGardenReceipt } from '../components/GardenReceipt'
import OthersCard from '../components/OthersCard'
import { useTaskPresentation } from '../components/TaskCompanions'
import { member, Portrait, type Action, type Crew } from './Crew'
import CrewBoard, { type Board } from './CrewBoard'
import SourceCards from '../components/SourceCards'
import Review, { Care } from './Review'

type Message = ChatTurn & { safety?: Safety | null; care?: boolean; generated?: boolean; receipt?: boolean; sources?: SourceCard[]; next?: NextMove; paths?: boolean; others?: OthersAnswer; search?: string }
type Thread = {
  input: string; firstTurn: number; messages: Message[]; busy?: 'answer' | 'save' | 'time'; error?: string; sending?: Message
  board?: Board; words?: string; draft?: Draft
  preparing?: { controller: AbortController; fallback: StepDraft }
}
const empty: Thread = { input: '', firstTurn: 0, messages: [] }
const labels: Record<Action, string> = {
  schedule: 'Schedule a task', agenda: 'My added tasks', journal: 'Private journal note', notes: 'Read my notes',
  observe: 'Reflect on my latest entry', change: 'Make it smaller', finish: 'Finish step', undo: 'Reopen step', tools: 'Saved resources',
  path: 'My steps', goal: 'Edit goals', approach: 'Try another way', tasks: 'Check off tasks',
}
const shortcuts: Record<AgentKey, Action[]> = {
  pattern_recognition: ['approach', 'path'], path_planning: ['path', 'tasks', 'goal'],
  tool_recommendation: ['tools', 'path'], calendar_optimization: ['schedule', 'agenda'],
  reflection_analysis: ['observe', 'journal', 'notes'], adaptation: ['change', 'tasks'],
}
const welcome: Record<AgentKey, string> = {
  pattern_recognition: 'Where do you usually get stuck? We can try a different way in.',
  path_planning: 'What would you like to work toward? We can choose a starting point together.',
  tool_recommendation: 'Ask about your saved picks, or tell me what help you need and the city and country to check.',
  calendar_optimization: 'What needs a spot on your calendar? Try “Put interview practice on Friday at 3.”',
  reflection_analysis: 'How did today feel? Talk here, or choose a private note to keep it just for yourself.',
  adaptation: 'Which part feels too big? We can try a smaller version without losing the original.',
}

/** Keyed by account, active path and privacy mode. There is intentionally no
 * storage adapter for a transcript. Each bot has its own turns and drafts. */
export default function CrewChat({ crew, full = false }: { crew: Crew; full?: boolean }) {
  const { visit, step, goal, manual, done } = crew
  const { prefs, synced } = usePreferences()
  const { plain, quiet } = useTaskPresentation(prefs, synced && !crew.settingsUnknown)
  const { refresh, loading, payload, error: planError, calendarOptimization } = useAgentPath()
  const [threads, setThreads] = useState<Partial<Record<AgentKey, Thread>>>({})
  const id = visit?.agent ?? 'pattern_recognition'
  const bot = member(id)
  const { input, firstTurn, messages, draft, board, words, busy, error, sending, preparing } = threads[id] ?? empty
  // Focus a newly opened review, not every edit to its fields.
  const draftKind = draft?.kind
  const dialog = useRef<HTMLDialogElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const careCard = useRef<Element | null>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const handled = useRef(0)
  const asked = useRef(false)
  const saving = useRef(false)
  const pending = useRef(new Set<AbortController>())
  const checkingTime = useRef<AbortController | null>(null)
  const shown = full || !!visit
  const receipt = useGardenReceipt(JSON.stringify([crew.scope, id, visit?.serial, shown, weekKey()]),
    task => !draft && !board && !busy && !sending && crew.weekly?.planTaskDone[task] === weekKey())
  const set = (patch: Partial<Thread>, ...add: Message[]) => {
    setThreads(prev => {
      const thread = prev[id] || empty
      return { ...prev, [id]: { ...thread, ...patch, ...(add.length ? appendTurns(thread, add) : {}) } }
    })
  }
  useEffect(() => {
    const requests = pending.current
    return () => { requests.forEach(c => c.abort()); requests.clear() }
  }, [])
  useEffect(() => () => {
    // A delayed read must not open a review in a new visit or on a different step.
    if (!checkingTime.current) return
    checkingTime.current.abort()
    checkingTime.current = null
    setThreads(prev => prev[id]?.busy === 'time' ? { ...prev, [id]: { ...prev[id], busy: undefined } } : prev)
  }, [crew.scope, id, visit?.serial, shown, goal?.id, step?.id, step?.name])
  // Selection is shared by the stations. A return to a different step, even
  // while another station is visible, must not surface an old AI proposal.
  useEffect(() => {
    for (const key of Object.keys(threads) as AgentKey[]) {
      const request = threads[key]?.preparing
      if (!request) continue
      const { fallback, controller } = request
      if (step && step.id === fallback.step.id && step.name === fallback.step.name && step.description === fallback.step.description &&
          fallback.pathId === payload?.id && fallback.generatedAt === payload?.generatedAt && !manual && !crew.progressError) continue
      controller.abort()
      setThreads(prev => {
        const thread = prev[key]
        if (thread?.preparing !== request) return prev
        return { ...prev, [key]: { ...thread, preparing: undefined, busy: undefined, error: 'The step changed. Choose it again to start a new draft.' } }
      })
    }
  }, [threads, step, payload?.id, payload?.generatedAt, manual, crew.progressError])
  useEffect(() => {
    const panel = dialog.current
    if (full || !shown || !panel) return
    const opener = document.activeElement
    panel.showModal()
    // Some phone keyboards resize only the visual viewport. Keep Send in
    // reach, but don't undo a user's pinch zoom or change the page layout.
    const viewport = window.visualViewport
    const layout = () => {
      const height = viewport?.scale === 1 ? viewport.height : innerHeight
      const bottom = Math.max(0, innerHeight - height - (viewport?.offsetTop || 0))
      panel.style.setProperty('--crew-vh', `${height}px`)
      panel.style.setProperty('--crew-bottom', `${bottom}px`)
      panel.toggleAttribute('data-compact', height < innerHeight - 32 || (viewport?.scale ?? 1) !== 1)
      window.dispatchEvent(new Event('hurtle:crew-layout'))
    }
    const observer = new ResizeObserver(layout)
    observer.observe(panel)
    viewport?.addEventListener('resize', layout)
    viewport?.addEventListener('scroll', layout)
    layout()
    return () => {
      observer.disconnect()
      viewport?.removeEventListener('resize', layout)
      viewport?.removeEventListener('scroll', layout)
      panel.close()
      window.dispatchEvent(new Event('hurtle:crew-layout'))
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [shown, full])
  useEffect(() => {
    if (!shown) return
    if (draftKind || board) {
      log.current?.scrollTo(0, 0)
      log.current?.querySelector<HTMLElement>('input:not([disabled]),textarea:not([disabled]),button:not([disabled])')?.focus({ preventScroll: true })
    } else if (!busy) {
      // A delayed answer must not steal focus from the contact links or draft.
      if (log.current?.contains(document.activeElement) && document.activeElement?.closest('[data-care-card]')) return
      // Don't raise the phone keyboard over a greeting. Keep native dialog
      // focus until the user taps the composer, not on every crew switch.
      const panel = dialog.current
      if (panel && matchMedia('(pointer: coarse)').matches && getComputedStyle(panel).getPropertyValue('--crew-portrait')) return
      field.current?.focus({ preventScroll: true })
    }
  }, [id, shown, draftKind, board, busy])
  useEffect(() => {
    const box = log.current
    if (!shown || draft || board || !box) { careCard.current = null; return }
    const turns = sending ? [sending] : messages
    careCard.current = busy && !sending ? null : revealCare(box, turns, careCard.current)
    if (!careCard.current) box.scrollTop = turns.length ? box.scrollHeight : 0
  }, [id, shown, messages, sending, draft, board, busy])

  const back = () => set({ draft: undefined, board: undefined, error: '', words: '' })
  const review = (draft: Draft) => set({ draft, board: undefined, error: '' })
  const act = (action: Action, text = '') => {
    if (busy) return
    const turns: Message[] = text ? [{ role: 'user', content: action === 'journal' || action === 'notes' || action === 'observe' ? labels[action] : text, care: crisisIn(text) }] : []
    const start = { input: '', error: '', board: undefined, draft: undefined, words: '' }
    const tell = (content: string) => set(start, ...turns, { role: 'assistant', content })
    if (action === 'schedule') {
      // “Book it” takes the day and time from the answer just above, into a form the person still has to confirm.
      const last = messages.at(-1)
      const values = scheduleDraft(text, step?.name ?? '', new Date(), id === 'calendar_optimization' && last?.role === 'assistant' && last.conversational ? last.content : '')
      const task = { ...values, kind: 'schedule' as const, id: crypto.randomUUID() }
      if (!values.freeTime || values.time || !values.date || !values.minutes) return set({ ...start, draft: task }, ...turns)
      if (crisisIn(text)) return tell('You can get support now. The step can wait.')
      if (loading || planError || !synced || (payload?.userId && payload.userId !== crew.userId)) {
        return set({ ...start, draft: { ...task, slot: 'unavailable' } }, ...turns)
      }
      const controller = new AbortController()
      checkingTime.current = controller
      set({ ...start, busy: 'time' }, ...turns)
      const timeout = window.setTimeout(() => controller.abort(), 15000)
      void proposeTime(values, {
        owner: crew.userId, signal: controller.signal, timing: prefs.planTiming, doneHours: crew.weekly?.doneHours,
        scenarios: calendarOptimization?.scenarios, schedule: payload?.schedule || calendarOptimization?.schedule,
      }).then(proposal => {
        if (checkingTime.current !== controller) return
        checkingTime.current = null
        set({ busy: undefined, draft: { ...task, ...proposal } })
      }).finally(() => window.clearTimeout(timeout))
    } else if (action === 'journal') {
      set({ ...start, draft: noteDraft(text) }, ...turns)
    } else if (action === 'change' || action === 'finish' || action === 'undo') {
      if (!goal) return tell('I need a saved step first. We can still plan a starting point here.')
      if (!done || crew.progressError) return tell('I can’t confirm your current progress yet. Please check again before changing this step.')
      const target = action === 'undo' && (!step || !done.has(step.id))
        ? [...goal.steps].reverse().find(m => done.has(m.id)) : step
      if (!target) return tell('Choose a step on your path first.')
      if (action === 'finish' && done.has(target.id)) return tell('That step is already done. Choose another step or reopen this one.')
      if (action !== 'change') return set({ ...start, draft: { kind: action, step: target } }, ...turns)
      if (crisisIn(text)) return tell('You can get support now. The step can wait.')
      const restore = /\brestore\b/i.test(text)
      const version = { pathId: payload?.id, generatedAt: payload?.generatedAt }
      const fallback = { ...smallerStep(target, restore), ...version }
      if (manual || restore) return set({ ...start, draft: fallback }, ...turns)
      const controller = new AbortController()
      pending.current.add(controller)
      set({ ...start, busy: 'answer', preparing: { controller, fallback } }, ...turns)
      void engineerStep(target, text, crew.userId, controller.signal).then(proposal => {
        if (controller.signal.aborted) return
        const ready = { busy: undefined, preparing: undefined }
        if (proposal.safety?.care) set(ready, { role: 'assistant', care: true, content: 'You can get support now. The step can wait.' })
        else set({ ...ready, draft: { ...proposal, ...version } })
      }).finally(() => pending.current.delete(controller))
    } else if (action === 'approach' && step && !manual) {
      // Explorer's own idea for this step. Without AI, the board shows the rules' suggestion instead.
      void send(`What’s another way to do “${step.name}”?`, false, 'approach')
    } else {
      set({ ...start, board: action, words: action === 'goal' ? text : '' }, ...turns)
    }
  }

  const send = async (value: string, aloud = false, button?: 'approach' | 'search') => {
    const content = value.trim()
    if (!content || busy || manual || draft || (board && !button)) return
    // This is the ONLY command dispatch. A generated answer, even one that
    // reads exactly like a command, is just text in the log. So is a step's
    // name in a question one of the buttons asks.
    const action = button ? 'talk' : requestFor(content, id)
    if (action === 'private') {
      set({ input: '' }, { role: 'assistant', content: 'Nothing saved. Your note wasn’t sent to AI.', care: crisisIn(content) })
      return
    }
    if (action !== 'talk' && !(action === 'tools' && /\b(?:in|near|around|for|adhd|autism)\b/i.test(content))) return act(action, content)
    const user: Message = { role: 'user', content, conversational: true, care: crisisIn(content) }
    set({ busy: 'answer', sending: user, input: '', error: '', board: undefined })
    const controller = new AbortController()
    pending.current.add(controller)
    try {
      const focus = id === 'tool_recommendation' ? { owner: crew.userId, pathId: payload?.id, stepId: step?.id, steps: goal?.steps.map(s => s.id) ?? [] } : undefined
      const request = question(id, [...messages, user], goal?.name, step)
      const answer = await replyTo({ ...request, searchAction: button === 'search' }, full, controller.signal, focus, crew.userId)
      if (controller.signal.aborted) return
      // Keep both halves of a rules-only exchange visible here, but neither
      // half belongs in the next request to a model.
      set({ busy: undefined, sending: undefined }, { ...user, conversational: answer.conversational },
        { role: 'assistant', ...answer, care: !user.care && !!answer.safety?.care })
      if (aloud) speak(answer.content)
    } catch (e) {
      if (controller.signal.aborted) return
      const why = e instanceof Error && e.message === 'limit' ? 'You’ve reached the chat limit for now.'
        : e instanceof PlanSessionError ? e.message
        : (e as { ownModel?: boolean })?.ownModel ? 'This device isn’t ready to chat.' : 'AI chat is unavailable. You can retry your message.'
      // Put the text back for an explicit retry, without feeding a failed
      // exchange or a local suggestion to this or any other model.
      set({ busy: undefined, sending: undefined, input: content, error: why }, { role: 'assistant', care: user.care,
        content: user.care ? 'You can get support now, even when chat is unavailable.' : `Local suggestion · not AI: ${localSuggestion(id, content, step)}` })
    } finally { pending.current.delete(controller) }
  }

  // An island visit can go straight to a review, never straight to a save.
  useEffect(() => {
    if (!visit || handled.current === visit.serial || busy) return
    const missing = visit.stepId && visit.stepId !== step?.id
    if (visit.action && (missing || ['change', 'finish', 'undo'].includes(visit.action)) && goal && !done && !crew.progressError) return
    handled.current = visit.serial
    if (draft) return
    if (missing && visit.action) {
      set({ board: undefined, error: 'That step isn’t visible on this path. Choose a step before making changes.' })
    } else if (visit.action) act(visit.action)
    else if (board) back()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visit, busy, done, crew.progressError, goal, step])

  useEffect(() => {
    if (!full || manual || asked.current || loading) return
    const url = new URL(window.location.href)
    const q = url.searchParams.get('q')
    if (!q) return
    const voice = url.searchParams.get('voice') === '1'
    const timer = window.setTimeout(() => {
      if (asked.current) return
      asked.current = true
      url.searchParams.delete('q'); url.searchParams.delete('voice')
      window.history.replaceState(window.history.state, '', url)
      void send(q, voice)
    }, goal && !done && !crew.progressError ? 2500 : 0)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [full, manual, loading, goal, done, crew.progressError])

  const confirm = async () => {
    if (!draft || busy || saving.current || loading) return
    saving.current = true
    set({ busy: 'save', error: '' })
    const controller = new AbortController()
    pending.current.add(controller)
    try {
      let message: string
      if (draft.kind === 'task') {
        if (!crew.tasks.some(t => t.id === draft.id && t.name === draft.name) || weekKey() !== draft.week) throw new Error('conflict')
        const saved = await crew.confirmTask(taskChange(draft.id, draft.done))
        if (saved === 'failed') throw new Error('unconfirmed')
        if (controller.signal.aborted) return
        if (saved === 'saved' && draft.done) receipt.show(draft.id)
        message = saved === 'unchanged' ? `“${draft.name}” is already ${draft.done ? 'checked off' : 'open'} for this week.`
          : `${draft.done ? 'Checked off' : 'Reopened'} “${draft.name}” for this week.`
      } else {
        if ('step' in draft) {
          const current = crew.goals.flatMap(g => g.steps).find(m => m.id === draft.step.id)
          if (!current || current.name !== draft.step.name || current.description !== draft.step.description || !done || crew.progressError ||
              (draft.kind === 'change' && (step?.id !== current.id || draft.pathId !== payload?.id || draft.generatedAt !== payload?.generatedAt)) ||
              (draft.kind !== 'change' && done.has(current.id) !== (draft.kind === 'undo'))) throw new Error('conflict')
        }
        const saved = await saveDraft(draft, controller.signal, crew.userId)
        if (controller.signal.aborted) return
        message = saved.message
        if (saved.calendar) calendarTaskSaved(crew.userId, saved.calendar)
        if (draft.kind === 'journal') window.dispatchEvent(new Event('hurtle:notes-changed'))
        if (draft.kind === 'change') void refresh()
        if (draft.kind === 'finish' || draft.kind === 'undo') {
          if (goal) crew.select(goal)
          progressSaved({ owner: crew.userId, id: draft.step.id, done: draft.kind === 'finish' })
        }
      }
      if (!controller.signal.aborted) set({ busy: undefined, draft: undefined }, { role: 'assistant', content: message, receipt: true })
    } catch (e) {
      if (controller.signal.aborted) return
      const conflict = e instanceof Error && e.message === 'conflict'
      if (conflict) void refresh()
      set({ busy: undefined, error: conflict ? 'Your plan changed. Cancel and choose the step or task again.'
        : draft.kind === 'journal' ? 'Save not confirmed. Your draft is still here. Check your notes before trying again to avoid a duplicate.'
        : 'Save not confirmed. Your draft is still here. Check it and try again.' })
    } finally { saving.current = false; pending.current.delete(controller) }
  }

  if (!shown) return null
  const stepTitle = step ? <span data-no-i18n="true">{step.name}</span> : <span>Choose a step</span>
  const body = <>
    <header className="crew-head">
      {!crew.plain && <Portrait id={id} size={54} />}
      <div><h2 id="crew-name">{bot.name}</h2><p>{bot.job}</p></div>
      {!full && <button type="button" aria-label="Close conversation" onClick={crew.close}><X aria-hidden="true" /></button>}
    </header>
    <div className="crew-scroll" ref={log}>
      {crew.progressError && <p role="status">Progress unavailable. <button onClick={crew.retry}>Check again</button></p>}
      {draft ? <Review draft={draft} change={review} busy={!!busy} error={error} save={confirm} cancel={back} />
        : board ? <CrewBoard crew={crew} board={board} words={words || ''} act={act} review={review} close={back} />
        : <>
          {!manual && <AiChatNotice />}
          {goal && <div className="crew-context">
            {crew.goals.length > 1 ? <label>Goal<select aria-label="Goal" disabled={!!busy} value={goal.id} onChange={e => crew.select(crew.goals.find(g => g.id === e.target.value)!)}>
              {crew.goals.map(g => <option key={g.id} value={g.id} translate="no">{g.name}</option>)}
            </select></label> : <strong data-no-i18n="true">{goal.name}</strong>}
            <button type="button" disabled={!!busy} onClick={() => act('path')}>{stepTitle} <b>Change</b></button>
          </div>}
          <div key={id} role="log" aria-label={`${bot.name} conversation`} aria-live="polite" aria-relevant="additions text">
            <p className="crew-bubble">
              <strong>Hi! I’m {bot.name}.</strong>{' '}
              {crew.settingsUnknown ? <>I couldn’t check your chat settings. The planning controls still work. <button type="button" onClick={crew.checkSettings}>Check settings again</button></>
                : manual ? 'AI chat is off. You can still use these controls.' : welcome[id]}
            </p>
            {(sending ? [...messages, sending] : messages).map((m, i) => <div key={firstTurn + i} className="crew-turn">
              <p className={`crew-bubble ${m.role === 'user' ? 'crew-mine' : m.receipt ? 'crew-receipt' : ''}`} data-no-i18n="true">
                <span data-phrases className="sr-only">{m.role === 'user' ? 'You' : m.receipt ? 'Hurtle' : bot.name}: </span>
                {m.receipt && <CheckCircle2 size={18} aria-hidden="true" />}{/* The person's words and an AI's stay as written. The app's own replies are translated on the device. */}
                <span translate="no" data-phrases={m.role === 'assistant' && !m.generated ? true : undefined}>{m.content}</span>
              </p>
              {m.role === 'assistant' && m.generated && <AiNote source={{ onDevice: m.safety?.by === 'device' }} safety={m.safety ?? null} />}
              {m.sources && <SourceCards cards={m.sources} />}
              {m.next && <ChatNext next={m.next} t={text => text} />}
              {!manual && m.search && i === messages.length - 1 && <button type="button" className="mt-2" disabled={!!busy}
                onClick={() => void send(m.search!, false, 'search')}>
                <span data-phrases>{m.search}</span>
                {m.next?.groupSearch && <span data-no-i18n="true"> · {m.next.groupSearch}</span>}
              </button>}
              {m.others && <OthersCard found={m.others} />}
              {m.paths && !m.others?.stories && <Link href="/path-market" className="underline">Browse Path Market</Link>}
              {!!m.safety?.hidden?.length && <p className="crew-fine">{hiddenNotice(m.safety.hidden)}</p>}
              {m.care && <Care />}
            </div>)}
            {busy === 'time' && <p role="status">Checking your Hurtle calendar…</p>}
            {busy === 'answer' && <p role="status">{preparing ? 'Engineer is drafting a smaller first step…' : `${bot.name} is thinking…`}</p>}
            {preparing && <button type="button" className="underline" onClick={() => {
              preparing.controller.abort()
              set({ preparing: undefined, busy: undefined, draft: preparing.fallback })
            }}>Use a local suggestion instead</button>}
            {error && <p role="alert">{error}</p>}
          </div>
          {receipt.id && <GardenReceipt plain={plain || crew.plain} quiet={quiet} />}
          <div className="crew-choices">
            {shortcuts[id].map(key => <button key={key} type="button" disabled={!!busy} onClick={() => act(key)}>{labels[key]}</button>)}
          </div>
          {full && !manual && <p className="crew-fine">{prefs.aboutMe?.shareWithAssistant ? 'Your About me is shared with this assistant.' : 'Your About me isn’t shared.'} <Link href="/about-me" className="underline">Change</Link></p>}
        </>}
    </div>
    {!draft && !board && <footer>
      {!manual && <form className="crew-composer" onSubmit={e => { e.preventDefault(); void send(input) }}>
        <textarea rows={1} ref={field} aria-label={`Message ${bot.name}`} placeholder={`Ask ${bot.name}…`} maxLength={1000} value={input} readOnly={!!busy}
          onChange={e => set({ input: e.target.value })} onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(input) }
          }} />
        <button type="submit" className="crew-primary" disabled={!input.trim() || !!busy} aria-label="Send"><Send aria-hidden="true" size={19} /></button>
      </form>}
      <label className="crew-switch">Crew
        <select aria-label="Choose a robot" value={id} onChange={e => crew.open(e.target.value as AgentKey)}>
          {team.map(b => <option key={b.id} value={b.id}>{b.name} · {b.job}</option>)}
        </select>
      </label>
    </footer>}
  </>
  return full ? <section className="crew-room crew-full" aria-labelledby="crew-name">{body}</section>
    : <dialog ref={dialog} className="crew-room" data-chat={!draft && !board || undefined} aria-labelledby="crew-name" onCancel={e => { e.preventDefault(); crew.close() }}
        onClick={e => { if (e.target === dialog.current) crew.close() }}>{body}</dialog>
}