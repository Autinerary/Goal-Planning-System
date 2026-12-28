'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { fetchWithTimeout } from '@/lib/backendTimeout'
import { calendarTaskSaved } from '@/lib/calendarHistory'
import { calendarRow, saveDraft, type CalendarDraft } from '@/lib/crewActions'
import { contact, isStory, isTags, MOST_PICKS, questions, record, revision, type Story, type Tag } from '@/lib/experiences'
import { privateChoices, privateLabel, privateMatches, type NormChoice } from '@/lib/norms/private'
import { FEWEST, NO_CHOICES, NONE_YET, sharedLine } from '@/lib/mix'
import { countryCodes } from '@/lib/search/worldPlace.js'
import { useTranslation } from '../context/LanguageContext'

type Submission = { revision: string; story: Story; tags: Tag[] }
type QueueItem = Submission
type Decision = 'approved' | 'rejected'
type Mine = Submission & { status: 'pending' | Decision }
type Page = {
  eligible: boolean; canReview: boolean; mine: Mine | null
  stories: Story[] | null // null means unread, never an empty result
  needsChoices?: boolean // present only for a private match
  shared?: number // how many of the picked norms every match shares, at least
  of?: number // how many were picked; none when the server picked them (the Path's “People with your mix”)
}
type View = { kind: 'read' | 'edit' | 'withdraw' }
  | { kind: 'queue'; rows: QueueItem[] | null; reviewing?: string }
  | { kind: 'task'; firstStep: string }

const blank: Story = { goal: '', tried: '', helped: '', didntHelp: '', outcome: '', firstStep: '', country: '' }
/** Country names in the language somebody chose. */
const countryName = (code: string, lang: string) => new Intl.DisplayNames([lang, 'en'], { type: 'region' }).of(code) ?? code
const countriesIn = (lang: string) => countryCodes.map(code => ({ code, label: countryName(code, lang) }))
  .sort((a, b) => a.label.localeCompare(b.label, lang))
const connections = { lived: 'lived experience', family: 'family', professional: 'professional', ally: 'ally' }
const statuses = { pending: 'Pending human review', approved: 'Approved', rejected: 'Rejected · not listed' }
const field = 'mt-1 block min-h-11 w-full min-w-0 max-w-full rounded-lg border border-slate-400 bg-white px-2 py-2 text-base font-normal text-slate-900'
const button = 'min-h-11 max-w-full rounded-lg px-3 py-2 font-semibold disabled:cursor-not-allowed disabled:opacity-60'
const secondary = `${button} border border-slate-300 bg-white text-indigo-900 hover:bg-indigo-50`
const primary = `${button} bg-indigo-700 text-white hover:bg-indigo-800`
const actions = 'flex flex-wrap items-center gap-2'
const check = 'flex min-h-11 items-start gap-3 py-1 text-slate-900'
const box = 'mt-0.5 h-5 w-5 shrink-0'
const card = 'min-w-0 space-y-3 rounded-xl border border-slate-200 bg-white p-3 sm:p-4'

function isSubmission(value: unknown): value is Submission {
  return record(value) && revision(value.revision) && isStory(value.story) && isTags(value.tags)
}

function isMine(value: unknown): value is Mine {
  return record(value) && Object.keys(value).length === 4 &&
    (value.status === 'pending' || value.status === 'approved' || value.status === 'rejected') && isSubmission(value)
}

function StoryText({ story }: { story: Story }) {
  const { lang } = useTranslation()
  return <>
    <div>
      <h3 dir="auto" translate="no" className="text-base font-bold text-slate-900">{story.goal}</h3>
      {story.country && <p translate="no" className="text-slate-600">{countryName(story.country, lang)}</p>}
    </div>
    <dl className="space-y-2">
      {questions.map(([key, label]) => key !== 'goal' && story[key] && (
        <div key={key} className={key === 'firstStep' ? 'rounded-lg bg-indigo-50 p-2' : undefined}>
          <dt className="font-semibold text-slate-900">{label}</dt>
          <dd dir="auto" translate="no" className="whitespace-pre-wrap">{story[key]}</dd>
        </div>
      ))}
    </dl>
  </>
}

type DraftTag = { id: string; connection: Tag['connection'] | '' }
type Controls = { busy: boolean; cancel: () => void }

function Editor({ mine, busy, cancel, submit }: Controls & {
  mine: Mine | null; submit: (story: Story, tags: Tag[], allowMatching: boolean) => void
}) {
  const [story, setStory] = useState(mine?.story ?? blank)
  const [tags, setTags] = useState<DraftTag[]>(mine?.tags ?? [])
  const [search, setSearch] = useState('')
  const [publish, setPublish] = useState(false)
  const [matching, setMatching] = useState(false)
  const { lang } = useTranslation()
  const countries = useMemo(() => countriesIn(lang), [lang])
  const options = search.trim() ? privateMatches(search).filter(n => !tags.some(t => t.id === n.id)) : []
  const clean = { ...story }
  for (const [key] of questions) clean[key] = story[key].trim()
  const identifying = questions.some(([key]) => contact.test(clean[key]))
  const complete = isTags(tags) ? tags : null
  const ready = isStory(clean) && !identifying && complete && publish && (!tags.length || matching)

  function resetPermission() {
    setPublish(false)
    setMatching(false)
  }

  function editTags(next: DraftTag[]) {
    resetPermission()
    setTags(next)
    setSearch('')
  }

  // No implicit submit on Enter. Permission is for this exact draft, not a previous revision.
  return <fieldset disabled={busy} className="min-w-0 max-w-3xl space-y-4" spellCheck={false}>
    <legend className="text-base font-bold">{mine ? 'Edit my experience' : 'Share one real experience'}</legend>
    <p>Write only about your own experience. Leave out names, schools, employers, exact addresses, contact details, links and rare details that could identify anyone. Use at least 3 characters per answer.</p>
    {mine && <p className="font-semibold">Submitting an edit replaces your previous story, resets approval and requires new permission and human review.</p>}
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      {questions.map(([key, label, max]) => {
        const short = !!story[key] && clean[key].length < 3 && (key !== 'didntHelp' || !!clean[key])
        const props = {
          name: key, value: story[key], className: field, required: key !== 'didntHelp', minLength: 3, maxLength: max,
          autoComplete: 'off', 'aria-invalid': short || contact.test(clean[key]),
          onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
            resetPermission()
            setStory({ ...story, [key]: e.target.value })
          },
        }
        return <label key={key} className={`min-w-0 font-semibold ${key === 'goal' ? 'sm:col-span-2' : ''}`}>
          {label}{key === 'didntHelp' && ' (optional)'}
          {key === 'goal' || key === 'firstStep' ? <input type="text" {...props} /> : <textarea rows={3} {...props} />}
          {short && <span className="font-normal text-amber-900">Use at least 3 characters.</span>}
        </label>
      })}
      <label className="min-w-0 font-semibold">Country (optional)
        <select className={field} autoComplete="off" value={story.country} onChange={e => {
          resetPermission()
          setStory({ ...story, country: e.target.value })
        }}>
          <option value="">Leave out country</option>
          {countries.map(({ code, label }) => <option key={code} value={code} translate="no">{label}</option>)}
        </select>
      </label>
    </div>
    {identifying && <p role="alert" className="text-red-800">Remove contact details and links before submitting.</p>}
    <fieldset className="min-w-0 space-y-2 rounded-xl border border-slate-200 p-3">
      <legend className="font-semibold">Matching tags (optional, up to 6)</legend>
      <p>Choose tags just for this story. Your saved private norms are not filled in or changed.</p>
      {tags.length < 6 && <div className="grid min-w-0 gap-2 sm:grid-cols-2">
        <label className="min-w-0">Search tags
          <input className={field} type="search" autoComplete="off" maxLength={100} value={search}
            onChange={e => { resetPermission(); setSearch(e.target.value) }} />
        </label>
        <label className="min-w-0">Add a tag
          <select className={field} autoComplete="off" value="" disabled={!options.length} onChange={e => {
            const id = e.target.value
            if (options.some(n => n.id === id)) editTags([...tags, { id, connection: '' }])
          }}>
            <option value="">Choose a tag</option>
            {options.map(n => <option key={n.id} value={n.id}>{n.label}</option>)}
          </select>
        </label>
        {search.trim() && !options.length && <p role="status">No new tags found.</p>}
      </div>}
      {tags.map(({ id, connection }) => <div key={id} className="flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-[1_1_12rem]">Connection to {privateLabel(id)}
          <select className={field} required autoComplete="off" value={connection} onChange={e => {
            const next = e.target.value as DraftTag['connection']
            editTags(tags.map(t => t.id === id ? { id, connection: next } : t))
          }}>
            <option value="">Choose one</option>
            <option value="lived">Lived experience</option><option value="family">Family</option>
            <option value="professional">Professional</option><option value="ally">Ally</option>
          </select>
        </label>
        <button type="button" className={secondary} aria-label={`Remove ${privateLabel(id)}`} onClick={() => editTags(tags.filter(t => t.id !== id))}>Remove</button>
      </div>)}
    </fieldset>
    <div className="space-y-2 rounded-xl bg-slate-50 p-3">
      <h4 className="font-semibold">Sharing permission · version 1</h4>
      <p>No name or account is displayed. People may still recognize you or copy your story. Withdrawing removes it from future listings, not existing copies. This gives no permission for AI or research. Any edit clears your permissions below.</p>
      <label className={check}>
        <input className={box} type="checkbox" autoComplete="off" required checked={publish} onChange={e => setPublish(e.target.checked)} />
        I agree to share my own real, non-identifying story with signed-in adults after human review.
      </label>
      {tags.length > 0 && <label className={check}>
        <input className={box} type="checkbox" autoComplete="off" required checked={matching} onChange={e => setMatching(e.target.checked)} />
        I allow reviewers to check these tags and connections and the app to match on them. Readers won’t see the tags, but may infer them from a match.
      </label>}
    </div>
    <div className={actions}>
      <button type="button" className={primary} disabled={!ready || busy} onClick={() => {
        if (ready && complete) submit(clean, complete, complete.length > 0 && matching)
      }}>{busy ? 'Submitting…' : 'Submit for review'}</button>
      <button type="button" className={secondary} onClick={cancel}>Cancel</button>
    </div>
  </fieldset>
}

function QueueCard({ story, tags, busy, feedback, decide }: {
  story: Story; tags: Tag[]; busy: boolean; feedback?: string; decide: (decision: Decision) => void
}) {
  const [checked, setChecked] = useState(false)
  return <article className={card}>
    <StoryText story={story} />
    <p>Permission v1 · {tags.length ? `Matching allowed: ${tags.map(t => `${privateLabel(t.id)} (${t.connection})`).join(', ')}` : 'No matching permission'}</p>
    <p>Verify permission to share and any separate matching permission. Reject identifiers, rare details that risk recognition, harmful advice or provider claims.</p>
    <label className={check}>
      <input type="checkbox" className={box} autoComplete="off" disabled={busy} checked={checked} onChange={e => setChecked(e.target.checked)} />
      I checked this story and its permissions.
    </label>
    <div className={actions}>
      <button type="button" className={primary} disabled={!checked || busy} onClick={() => decide('approved')}>Approve</button>
      <button type="button" className={secondary} disabled={!checked || busy} onClick={() => decide('rejected')}>Reject</button>
    </div>
    {feedback && <p role={busy ? 'status' : 'alert'} className="text-amber-900">{feedback}</p>}
  </article>
}

function TaskReview({ firstStep, busy, cancel, save }: Controls & { firstStep: string; save: (draft: CalendarDraft) => void }) {
  const [draft, setDraft] = useState<CalendarDraft>(() => ({
    kind: 'schedule', id: crypto.randomUUID(), name: firstStep, date: '', time: '', minutes: '15', repeats: false, ambiguous: false,
  }))
  const row = calendarRow(draft)
  const identifying = contact.test(draft.name)
  return <fieldset disabled={busy} className="min-w-0 max-w-2xl space-y-3" data-review="schedule">
    <legend className="text-base font-bold">Review a one-time task</legend>
    <p>Only the first step was copied. Edit the title and choose when to try it before adding it to your calendar.</p>
    <label className="block">Task title
      <input className={field} type="text" required autoComplete="off" spellCheck={false} aria-invalid={identifying} maxLength={200} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} />
    </label>
    <div className="grid min-w-0 gap-3 sm:grid-cols-3">
      <label className="min-w-0">Date<input className={field} type="date" autoComplete="off" required value={draft.date} onChange={e => setDraft({ ...draft, date: e.target.value })} /></label>
      <label className="min-w-0">Local time<input className={field} type="time" autoComplete="off" required value={draft.time} onChange={e => setDraft({ ...draft, time: e.target.value })} /></label>
      <label className="min-w-0">Minutes<input className={field} type="number" autoComplete="off" required min={1} max={1440} step={1} value={draft.minutes} onChange={e => setDraft({ ...draft, minutes: e.target.value })} /></label>
    </div>
    <p>{identifying ? 'Leave out links and contact details.' : row ? `${row.day}, ${row.scheduled_date} · ${row.time} · ${row.duration}` : 'Enter a title, date, time and 1–1,440 whole minutes.'}</p>
    <div className={actions}>
      <button type="button" className={primary} data-confirm disabled={busy || !row || identifying} onClick={() => save(draft)}>{busy ? 'Saving…' : 'Add to calendar'}</button>
      <button type="button" className={secondary} onClick={cancel}>Cancel</button>
    </div>
  </fieldset>
}

export default function Experiences({ owner }: { owner: string }) {
  return owner ? <Panel key={owner} owner={owner} /> : null
}

function Panel({ owner }: { owner: string }) {
  const [page, setPage] = useState<Page>()
  const [view, setView] = useState<View>({ kind: 'read' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  // Their own saved norms, read only when they ask to match, and the ones to match on.
  const [choices, setChoices] = useState<NormChoice[]>()
  const [picked, setPicked] = useState<string[]>([])
  const request = useRef<AbortController>()
  const content = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDetailsElement>(null)
  // What the Path's card sent them here for: ?stories=mix (theirs in full) or ?stories=share.
  const asked = useRef<string | null>(null)
  useEffect(() => {
    asked.current = new URLSearchParams(window.location.search).get('stories')
    if (panel.current && (asked.current === 'mix' || asked.current === 'share')) {
      panel.current.open = true // and so load()
      panel.current.scrollIntoView()
    }
    return () => request.current?.abort()
  }, [])
  useEffect(() => { content.current?.focus() }, [view.kind])

  function show(next: View, message = '') {
    setView(next)
    setError('')
    setNotice(message)
  }
  const back = () => show({ kind: 'read' })

  // One operation at a time, including the calendar confirmation. A late response
  // after dismissal or an account change must not update any view or notify listeners.
  async function run<T>(work: (signal: AbortSignal) => Promise<T>, receive: (result: T) => void, failure: string) {
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await work(controller.signal)
      if (!controller.signal.aborted) receive(result)
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error && err.message === 'conflict'
        ? 'This version could not be confirmed. Check the account and refresh before trying again.' : failure)
    } finally {
      if (!controller.signal.aborted) {
        request.current = undefined
        setBusy(false)
      }
    }
  }

  function api(method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH', body: object | undefined, failure: string,
    receive: (data: Record<string, unknown>) => void, path = '/api/path-experiences') {
    return run(async signal => {
      const response = await fetchWithTimeout(path, {
        method, signal, credentials: 'include', cache: 'no-store', redirect: 'error',
        headers: { 'x-hurtle-owner': owner, ...(body && { 'Content-Type': 'application/json' }) },
        ...(body && { body: JSON.stringify(body) }),
      })
      if (response.status === 409) throw Error('conflict')
      if (!response.ok || response.redirected) throw Error()
      const data: unknown = await response.json()
      if (!record(data) || data.owner !== owner || data.available === false || data.unavailable || data.error) throw Error()
      return data
    }, receive, failure)
  }

  function load() {
    if (request.current) return
    let next: (() => void) | undefined
    setPage(undefined)
    back()
    void api('GET', undefined, 'Experiences are unavailable right now.', ({ eligible, canReview, mine, stories }) => {
      if (typeof eligible !== 'boolean' || typeof canReview !== 'boolean' || (mine !== null && !isMine(mine)) ||
            (stories !== null && (!Array.isArray(stories) || !stories.every(isStory)))) throw Error()
      const first = eligible && asked.current
      asked.current = null
      // Not everyone's stories first, when it was theirs they came for.
      setPage({ eligible, canReview, mine, stories: first === 'mix' ? null : stories })
      if (first === 'share') setView({ kind: 'edit' })
      else if (first === 'mix') next = matchMix
      else if (stories === null) setError('The gallery is unavailable. You can still manage your own experience.')
    }).then(() => next?.())
  }

  function matchMix() {
    void api('POST', { action: 'mix' }, 'Private matching is unavailable. Try again or show all experiences.', ({ stories, needsChoices, shared }) => {
      if (typeof needsChoices !== 'boolean' || typeof shared !== 'number' || !Array.isArray(stories) || !stories.every(isStory) ||
          (stories.length > 0 && (needsChoices || stories.length < FEWEST || shared < 1))) throw Error()
      setPage(page => page && { ...page, stories, needsChoices, shared, of: undefined })
    })
  }

  function choose() {
    if (!page?.eligible || request.current) return
    void api('GET', undefined, 'Your private norms are unavailable. Try again or show all experiences.', data => {
      const saved = privateChoices(data.choices)
      if (!saved) throw Error()
      setChoices(saved)
      setPicked(saved.length <= MOST_PICKS ? saved.map(c => c.id) : [])
    }, '/api/me/private-norms')
  }

  function match() {
    if (!page?.eligible || !picked.length || request.current) return
    const of = picked.length
    setPage({ ...page, stories: null, needsChoices: false })
    void api('POST', { action: 'match', picked }, 'Private matching is unavailable. Try again or show all experiences.', ({ stories, needsChoices, shared }) => {
      if (typeof needsChoices !== 'boolean' || typeof shared !== 'number' || !Array.isArray(stories) || !stories.every(isStory) ||
          (needsChoices && stories.length) || (stories.length > 0 && !(shared >= 1 && shared <= of))) throw Error()
      setPage({ ...page, stories, needsChoices, shared, of })
    })
  }

  function updated(mine: Mine | null) {
    if (!page) return
    // Anonymous cards have no join key. Do not guess which card used to be ours.
    setPage({ ...page, mine, stories: page.mine?.status === 'approved' ? null : page.stories })
    show({ kind: 'read' }, mine ? 'Submitted for human review. Your story is not listed yet.'
      : 'Withdrawn from future listings. Existing copies are not removed.')
  }

  function submit(story: Story, tags: Tag[], allowMatching: boolean) {
    if (!page?.eligible || view.kind !== 'edit') return
    void api('PUT', { revision: page.mine?.revision ?? null, story, tags, publish: true, allowMatching, version: 1 },
      'Submission not confirmed. Your draft is still here. Check for identifying details and try again.', data => {
        if (!revision(data.revision) || data.status !== 'pending') throw Error()
        updated({ revision: data.revision, status: data.status, story, tags })
      })
  }

  function withdraw() {
    if (!page?.mine || view.kind !== 'withdraw') return
    void api('DELETE', { revision: page.mine.revision }, 'Withdrawal not confirmed. Please try again.', data => {
      if (data.withdrawn !== true) throw Error()
      updated(null)
    })
  }

  function queue() {
    if (!page?.canReview || request.current) return
    show({ kind: 'queue', rows: null })
    void api('POST', { action: 'queue' }, 'The review queue is unavailable.', ({ queue }) => {
      if (!Array.isArray(queue) || !queue.every(isSubmission) || new Set(queue.map(item => item.revision)).size !== queue.length) throw Error()
      setView({ kind: 'queue', rows: queue.map(({ revision, story, tags }) => ({ revision, story, tags })) })
    })
  }

  function decide(item: QueueItem, decision: Decision) {
    if (request.current || !page?.canReview || view.kind !== 'queue' || !view.rows?.includes(item)) return
    const rows = view.rows
    setView({ ...view, reviewing: item.revision })
    void api('PATCH', { revision: item.revision, decision, checked: true }, 'Decision not confirmed. Try again or refresh the queue.', data => {
      if (data.reviewed !== true) throw Error()
      show({ kind: 'queue', rows: rows.filter(row => row !== item) }, 'Review recorded.')
    })
  }

  function addTask(draft: CalendarDraft) {
    const row = calendarRow(draft)
    if (!page?.eligible || view.kind !== 'task' || !row || contact.test(row.name)) return
    // saveDraft verifies the owner and the saved row. Keep the same client ID on retry.
    void run(signal => saveDraft(draft, signal, owner), receipt => {
      if (!receipt.calendar || receipt.calendar.id !== row.client_id) throw Error()
      calendarTaskSaved(owner, receipt.calendar)
      show({ kind: 'read' }, receipt.message)
    }, 'Calendar save not confirmed. Your task draft is still here. Check it and try again.')
  }

  const matched = page?.needsChoices !== undefined
  return <details ref={panel} data-private-panel data-no-i18n="true" translate="no" data-phrases className="mb-5 min-w-0 scroll-mt-24 rounded-xl border border-indigo-200 bg-white px-3 text-sm leading-6 text-slate-800 [overflow-wrap:anywhere] sm:px-4"
    onToggle={e => {
      if (e.currentTarget.open) load()
      else {
        request.current?.abort()
        request.current = undefined
        setBusy(false)
        setPage(undefined)
        setChoices(undefined)
        setPicked([])
        back()
      }
    }}>
    <summary className="cursor-pointer rounded py-3 text-base font-bold text-indigo-900">What people tried</summary>
    <div className="space-y-3 pb-4">
      <p className="max-w-3xl">Optional for signed-in adults (18+ based on signup details). Personal stories are not evidence. What helped someone else is not proven to work for you.</p>
      {!page && busy && <p role="status">Loading experiences…</p>}
      {page && <div ref={content} tabIndex={-1} className="min-w-0 space-y-3">
        {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-emerald-900">{notice}</p>}
        {view.kind === 'read' && <>
          {!page.eligible && <p role="status">This account doesn’t meet the adult signup requirements for reading or sharing experiences.</p>}
          {page.mine && <p><strong>My experience:</strong> {statuses[page.mine.status]}</p>}
          <div className={actions}>
            {page.eligible && <button type="button" className={secondary} disabled={busy} onClick={() => show({ kind: 'edit' })}>
              {page.mine ? 'Edit my experience' : 'Share my experience'}
            </button>}
            {page.mine && <button type="button" className={secondary} disabled={busy} onClick={() => show({ kind: 'withdraw' })}>Withdraw experience</button>}
            {page.canReview && <button type="button" className={secondary} disabled={busy} onClick={queue}>Review queue</button>}
            <button type="button" className={secondary} disabled={busy} onClick={load}>{matched ? 'Show all experiences' : 'Refresh'}</button>
          </div>
          {page.eligible && <>
            <div className="space-y-2 border-t border-slate-200 pt-3">
              <p>Find stories from people who share the norms that matter most to you. Pick up to three of the ones you saved. Stories appear once at least three other people share some of them.</p>
              {choices && choices.length > 0 && <fieldset disabled={busy} className="min-w-0">
                <legend className="font-semibold">Which matter most here? Pick up to three.</legend>
                {choices.map(({ id, connection }) => <label key={id} className={check}>
                  <input className={box} type="checkbox" autoComplete="off" checked={picked.includes(id)}
                    disabled={!picked.includes(id) && picked.length >= MOST_PICKS}
                    onChange={e => setPicked(e.target.checked ? [...picked, id] : picked.filter(p => p !== id))} />
                  {privateLabel(id)} ({connections[connection]})
                </label>)}
              </fieldset>}
              {choices && !choices.length && <p role="status">Save private norms in settings first, then try matching again.</p>}
              <div className={actions}>
                {choices?.length ? <button type="button" className={primary} disabled={busy || !picked.length} onClick={match}>Find stories</button>
                  : <button type="button" className={secondary} disabled={busy} onClick={choose}>Match my private norms</button>}
                <Link className="inline-flex min-h-11 items-center px-1 font-semibold text-indigo-800" prefetch={false} href="/profile/settings#private-norms">
                  <span className="underline underline-offset-2">Private norms settings</span>
                </Link>
              </div>
            </div>
            {busy ? <p role="status">Checking for matches…</p>
              : page.stories === null ? !error && <p role="status">Refresh to see current experiences.</p>
              : page.needsChoices ? <p role="status">{page.of ? 'Save private norms in settings first, then try matching again.' : NO_CHOICES}</p>
              : !page.stories.length ? <p role="status">{matched && !page.of ? NONE_YET : matched
                ? 'No matches to show yet. There may be none, or too few people to show safely. Try other norms, or show all experiences.'
                : 'No approved experiences to show yet.'}</p>
              : <div className="grid min-w-0 items-start gap-3 md:grid-cols-2">
                {matched && <p role="status" className="font-semibold md:col-span-2">{!page.of ? sharedLine(page.shared ?? 1) : page.shared !== page.of
                  ? `These people share at least ${page.shared} of the ${page.of} you picked.`
                  : `These people share ${['', 'the norm', 'both of the norms', 'all three norms'][page.of ?? 0]} you picked.`}</p>}
                {page.stories.map((story, index) => <article className={card} key={index}>
                  <StoryText story={story} />
                  <button type="button" className={secondary} onClick={() => show({ kind: 'task', firstStep: story.firstStep })}>Review as a calendar task</button>
                </article>)}
              </div>}
          </>}
        </>}
        {view.kind === 'edit' && page.eligible && <Editor mine={page.mine} busy={busy} cancel={back} submit={submit} />}
        {view.kind === 'withdraw' && page.mine && <>
          <h3 className="font-bold">Withdraw my experience?</h3>
          <p>This removes it from future listings, not copies people already made.</p>
          <div className={actions}>
            <button type="button" className={primary} disabled={busy} onClick={withdraw}>{busy ? 'Withdrawing…' : 'Confirm withdrawal'}</button>
            <button type="button" className={secondary} disabled={busy} onClick={back}>Cancel</button>
          </div>
        </>}
        {view.kind === 'queue' && page.canReview && <>
          <h3 className="text-base font-bold">Review queue</h3>
          <div className={actions}>
            <button type="button" className={secondary} disabled={busy} onClick={back}>Back to experiences</button>
            <button type="button" className={secondary} disabled={busy} onClick={queue}>Refresh queue</button>
          </div>
          {busy && !view.rows && <p role="status">Loading queue…</p>}
          {view.rows?.length === 0 && <p role="status">No experiences waiting for review.</p>}
          {view.rows?.map(item => <QueueCard key={item.revision} story={item.story} tags={item.tags} busy={busy}
            feedback={view.reviewing === item.revision ? (busy ? 'Saving decision…' : error) : undefined}
            decide={decision => decide(item, decision)} />)}
        </>}
        {view.kind === 'task' && page.eligible && <TaskReview firstStep={view.firstStep} busy={busy} cancel={back} save={addTask} />}
      </div>}
      {error && !(view.kind === 'queue' && view.reviewing) && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-amber-900">{error}</p>}
      {!page && error && <button type="button" className={secondary} onClick={load}>Try again</button>}
    </div>
  </details>
}