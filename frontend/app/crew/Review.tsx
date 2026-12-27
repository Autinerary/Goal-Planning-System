'use client'

import { useState } from 'react'
import { Check, Lock } from 'lucide-react'
import { calendarRow, smallerStep, type Draft } from '@/lib/crewActions'
import { MAX_STEP_NAME, MAX_STEP_DESCRIPTION } from '@/lib/stepEdits'
import { crisisIn } from '@/lib/aiSafety'
import { useGroupLines } from '../components/useGroupLines'
import CrisisLines from '../components/CrisisLines'
import AiNote from '../components/AiNote'
import { LocalList } from './CrewBoard'

export function Care() {
  const groups = useGroupLines()
  return <CrisisLines heading="Talk to someone now" headingLevel={3} groups={groups} reachOut />
}

/** Not a form: Enter in a text field must not silently confirm a change. */
export default function Review({ draft, change, busy, save, cancel, error }: {
  draft: Draft; change: (value: Draft) => void; busy: boolean; save: () => void; cancel: () => void; error?: string
}) {
  const [checking, setChecking] = useState(false)
  const valid = draft.kind === 'schedule' ? !!calendarRow(draft)
    : draft.kind === 'journal' ? !!draft.text.trim() && draft.text.length <= 1000
    : draft.kind === 'change' ? draft.restore || (draft.name.trim().length > 1 && (draft.name.trim() !== draft.step.name || draft.description !== draft.step.description))
    : true
  const saveLabel = draft.kind === 'schedule' ? 'Add to calendar' : draft.kind === 'journal' ? 'Save private note'
    : draft.kind === 'change' ? (draft.restore ? 'Restore original' : 'Save step')
    : draft.kind === 'task' ? (draft.done ? 'Mark task done' : 'Reopen task')
    : draft.kind === 'finish' ? 'Mark step done' : 'Reopen step'
  return (
    <div className="crew-review" data-review={draft.kind}>
      {draft.kind === 'schedule' && <>
        <h3 tabIndex={-1}>One-time task</h3>
        {draft.slot === 'found' && <p role="status">This time looks free on your Hurtle calendar. Nothing is booked yet.</p>}
        {draft.slot === 'tomorrow' && <p role="status">No room left today before 10 PM. How about tomorrow instead?</p>}
        {draft.slot === 'full' && <p role="status">No gap found between 9 AM and 10 PM. Try a different date or a shorter task.</p>}
        {draft.slot === 'unavailable' && <p role="status">I couldn’t check your calendar. Choose a time yourself or try again.</p>}
        {draft.repeats && <p>This adds just one date, not a repeating task. Choose the date you want.</p>}
        <label>Task<input required disabled={busy} value={draft.name} onChange={e => change({ ...draft, name: e.target.value })} maxLength={200} /></label>
        <div className="crew-fields">
          <label>Date<input type="date" required disabled={busy} value={draft.date} onChange={e => change({ ...draft, date: e.target.value, slot: undefined })} /></label>
          <label>Local time<input type="time" required disabled={busy} value={draft.time} onChange={e => change({ ...draft, time: e.target.value, ambiguous: false, slot: undefined })} /></label>
          <label>Minutes<input type="number" required disabled={busy} min={1} max={1440} step={1} value={draft.minutes} onChange={e => change({ ...draft, minutes: e.target.value, slot: undefined })} /></label>
        </div>
        {draft.ambiguous && <p>Is {draft.time} right? Check AM or PM before adding it.</p>}
        {valid ? <p>{calendarRow(draft)?.day}, {draft.date} · {draft.time} · {draft.minutes} min</p>
          : <p>Enter a name, date, time and 1–1,440 whole minutes.</p>}
        {valid && new Date(`${draft.date}T${draft.time}`) < new Date() && <p role="status">This time has already passed. Choose a later one, unless you’re adding something you did.</p>}
      </>}
      {draft.kind === 'journal' && <>
        <h3 tabIndex={-1}><Lock size={17} aria-hidden="true" /> Journal · Quick Note to Self</h3>
        <p>Just for you. This note doesn’t go into chat or to AI.</p>
        <label>Private note<textarea data-no-i18n="true" disabled={busy} rows={5} maxLength={1000} value={draft.text} onChange={e => change({ ...draft, text: e.target.value })} /></label>
        {draft.text.length > 1000 && <p>Please shorten this to 1,000 characters.</p>}
        <label className="crew-check"><input type="checkbox" disabled={busy} checked={draft.later} onChange={e => change({ ...draft, later: e.target.checked })} /> Show me this later when I open a task</label>
        {crisisIn(draft.text) && <Care />}
      </>}
      {draft.kind === 'change' && <>
        <h3 tabIndex={-1}>{draft.restore ? 'Use the original wording?' : 'Make this step smaller'}</h3>
        {draft.suggestion === 'ai' && <AiNote source={{ onDevice: draft.safety?.by === 'device' }} safety={draft.safety ?? null} />}
        {draft.suggestion === 'local' && <p role="status">No usable AI draft. This is a local suggestion you can change.</p>}
        <p>Now: <strong data-no-i18n="true">{draft.step.name}</strong></p>
        {draft.step.description && <p data-no-i18n="true">{draft.step.description}</p>}
        <label>Step name<input disabled={busy} value={draft.name} readOnly={draft.restore} required maxLength={MAX_STEP_NAME} onChange={e => change({ ...draft, name: e.target.value })} /></label>
        <label>How to start<textarea disabled={busy} readOnly={draft.restore} rows={3} maxLength={MAX_STEP_DESCRIPTION} value={draft.description} onChange={e => change({ ...draft, description: e.target.value })} /></label>
        <p>This changes the wording, not your progress.</p>
        {draft.step.original && <button type="button" disabled={busy} onClick={() => change({ ...smallerStep(draft.step, !draft.restore), pathId: draft.pathId, generatedAt: draft.generatedAt })}>{draft.restore ? 'Edit instead' : 'Preview original'}</button>}
      </>}
      {(draft.kind === 'finish' || draft.kind === 'undo') && <>
        <h3 tabIndex={-1}>{draft.kind === 'finish' ? 'Finished this step?' : 'Reopen this step?'}</h3>
        <p data-no-i18n="true">{draft.step.goal}</p>
        <strong data-no-i18n="true">{draft.step.name}</strong>
        <p>{draft.kind === 'finish' ? 'This counts toward your goal. People watching your progress may be notified.' : 'This puts the step back on your path and updates your island. It won’t recall any notifications.'}</p>
      </>}
      {draft.kind === 'task' && <>
        <h3 tabIndex={-1}>{draft.done ? 'Finish this task?' : 'Reopen this task?'}</h3>
        <strong data-no-i18n="true">{draft.name}</strong>
        <p>Just for this week. Your milestone stays as it is.</p>
      </>}
      {error && <p role="alert">{error}</p>}
      {error && draft.kind === 'journal' && <>
        <button type="button" aria-expanded={checking} onClick={() => setChecking(!checking)}>
          {checking ? 'Hide recent notes' : 'Check recent notes'}
        </button>
        {checking && <LocalList kind="notes" />}
      </>}
      <div className="crew-choices">
        <button type="button" data-confirm className="crew-primary" disabled={!valid || busy} onClick={save}><Check size={17} aria-hidden="true" />{busy ? 'Saving…' : saveLabel}</button>
        <button type="button" disabled={busy} onClick={cancel}>Cancel</button>
      </div>
    </div>
  )
}