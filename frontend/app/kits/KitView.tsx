'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ExternalLink, ShieldCheck } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { goHubHref } from '@/lib/serviceHub'
import { searchPath } from '@/lib/startHere'
import { KIT_PROGRESS_KEY, kitDate, kitNoticeState, kitScopeLabel, type KitNotice, type StarterKit } from '@/lib/starterKits'
import { DisplayButton, DisplayPanel, useDisplayToggle } from '../components/DisplayToggle'
import PublicLanguage from '../components/PublicLanguage'

const HUB = (process.env.NEXT_PUBLIC_SERVICE_HUB_URL || 'http://localhost:3001').replace(/\/$/, '')
const linkClass = 'font-medium text-indigo-800 underline underline-offset-2 hover:text-indigo-950'

function readProgress(): Record<string, number[]> {
  try {
    const v = JSON.parse(localStorage.getItem(KIT_PROGRESS_KEY) || '{}')
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}

function TemporaryNotice({ notice }: { notice: KitNotice }) {
  // Static HTML and the first client render agree, even if the build was months ago.
  const [active, setActive] = useState(false)
  useEffect(() => {
    let timer: number | undefined
    function refresh() {
      window.clearTimeout(timer)
      const now = Date.now()
      const state = kitNoticeState(notice, now)
      setActive(state.active)
      if (state.nextChangeAt !== null) {
        // Browsers limit one timeout to a signed 32-bit millisecond delay.
        timer = window.setTimeout(refresh, Math.min(state.nextChangeAt - now, 2_147_483_647))
      }
    }
    refresh()
    // A suspended or restored tab can miss a scheduled boundary.
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('pageshow', refresh)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('pageshow', refresh)
    }
  }, [notice])

  if (!active) return null
  const time = new Intl.DateTimeFormat('en-US', {
    timeZone: notice.timeZone, month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
  })
  return (
    <div role="status" className="mt-4 space-y-1 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-slate-900">
      <p className="font-semibold">{notice.text}</p>
      <p>
        Starts: <time dateTime={notice.startsAt}>{time.format(Date.parse(notice.startsAt))}</time>. Ends:{' '}
        <time dateTime={notice.endsAt}>{time.format(Date.parse(notice.endsAt))}</time> ({notice.timeZoneLabel}).
      </p>
      <p>
        <a href={notice.source.href} target="_blank" rel="noopener noreferrer" className={linkClass}>{notice.source.title} (new tab)</a>,{' '}
        {notice.source.publisher}, checked {kitDate(notice.checked)}.
      </p>
    </div>
  )
}

function Inquiry({ inquiry }: { inquiry: NonNullable<StarterKit['inquiry']> }) {
  const [draft, setDraft] = useState(inquiry.template)
  const [includeSupport, setIncludeSupport] = useState(false)
  const [notice, setNotice] = useState('')
  const [manual, setManual] = useState(false)
  const message = draft.trim() + (includeSupport ? `\n\n${inquiry.optionalLine}` : '')
  async function copy() {
    try {
      await navigator.clipboard.writeText(message)
      setManual(false)
      setNotice('Copied to your clipboard. Nothing was sent.')
    } catch {
      setManual(true)
      setNotice('Copy the text below manually. Nothing was sent.')
    }
  }
  return (
    <div className="mt-3 space-y-3 rounded-xl bg-slate-50 p-3 text-slate-900 sm:ml-8">
      <label className="block font-semibold" htmlFor="intake-draft">Edit your draft</label>
      <textarea id="intake-draft" className="w-full rounded-lg border border-slate-400 bg-white p-3" rows={6}
        autoComplete="off" spellCheck={false} aria-describedby="draft-privacy" value={draft}
        onChange={e => { setDraft(e.target.value); setNotice('') }} />
      <p id="draft-privacy" className="text-sm">Edits stay on this page. Hurtle doesn’t save or send them. Leave out names, student numbers and private records here.</p>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={includeSupport} onChange={e => { setIncludeSupport(e.target.checked); setNotice('') }} />
        <span>Include this optional line when copying: “{inquiry.optionalLine}”</span>
      </label>
      <button type="button" className="rounded-lg bg-indigo-800 px-4 py-3 font-semibold text-white disabled:opacity-50" disabled={!draft.trim()} onClick={copy}>Copy draft</button>
      <p role="status" className="text-sm">{notice}</p>
      {manual && <textarea aria-label="Full message for manual copying" className="w-full rounded-lg border border-slate-400 p-3" rows={5} readOnly value={message} onFocus={e => e.target.select()} />}
      <p className="break-words text-sm">For AAS intake: <strong>{inquiry.contact}</strong>. Copying doesn’t mark this step done.</p>
      <details className="text-sm">
        <summary className="cursor-pointer font-semibold">Another option for Black students</summary>
        <p className="my-2">{inquiry.support.detail}</p>
        <a className={linkClass} href={inquiry.support.href} target="_blank" rel="noopener noreferrer">{inquiry.support.label} (new tab)</a>
      </details>
    </div>
  )
}

/**
 * One starter kit (lib/starterKits.ts): its steps as a checklist kept on this
 * device, the places in ResourceHub that can help, and who wrote it, from
 * what, when it was checked, and whether anyone has reviewed it (Riipen Labs,
 * Group 24: authorship, disclaimers and a "Clinically Reviewed" stamp only
 * once a real reviewer has read it).
 */
export default function KitView({ kit }: { kit: StarterKit }) {
  const { user } = useAuth()
  const display = useDisplayToggle()
  const [done, setDone] = useState<number[]>([])
  const [storageError, setStorageError] = useState(false)
  useEffect(() => {
    const saved = readProgress()[kit.id]
    setDone(kit.steps.map((_, i) => i).filter(i => Array.isArray(saved) && saved.includes(i)))
  }, [kit.id, kit.steps])
  const toggle = (i: number) => {
    const next = done.includes(i) ? done.filter((x) => x !== i) : [...done, i]
    setDone(next)
    try {
      localStorage.setItem(KIT_PROGRESS_KEY, JSON.stringify({ ...readProgress(), [kit.id]: next }))
      setStorageError(false)
    } catch { setStorageError(true) }
  }
  const hubHref = (path: string) => (user ? goHubHref(path) : `${HUB}${path}`)

  return (
    <main className="mx-auto max-w-3xl break-words px-4 py-8 md:py-12">
      <PublicLanguage />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <Link href="/kits" className={`text-sm ${linkClass}`}>All starter kits</Link>
        <DisplayButton open={display.open} onToggle={display.toggle} />
      </div>
      {display.open && <DisplayPanel onClose={display.close} visitor={!user} />}

      <p className="text-sm font-semibold text-emerald-800">Starter kit · {kitScopeLabel(kit)}</p>
      <h1 className="mt-1 text-2xl sm:text-3xl font-bold text-slate-900">{kit.title}</h1>
      <p className="mt-1 text-sm text-slate-700">{kit.forWhom}</p>
      <p className="mt-2 text-slate-800">{kit.summary}</p>
      {kit.notice && <TemporaryNotice notice={kit.notice} />}

      {/* Who wrote it, from what, when (NN/G's authorship and disclaimers). */}
      <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-800">
        {kit.review ? (
          <p className="flex items-center gap-2 font-semibold text-emerald-800">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            Reviewed by {kit.review.by}, {kit.review.role}, on {kitDate(kit.review.on)}
          </p>
        ) : null}
        <p className={kit.review ? 'mt-1' : ''}>
          {kit.scope === 'local'
            ? `Autinerary guide based on ${kit.sources[0].publisher} pages, checked ${kitDate(kit.checked)}.`
            : 'Autinerary planning questions, not a guide to local rules or available services.'}
          {!kit.review && (kit.inquiry ? ' Draft. No paid review by Black neurodivergent students yet.' : ' Not yet reviewed by a clinician or advocate.')}
        </p>
        <p className="mt-1">General information, not medical or legal advice. {kit.scope === 'local' ? 'Check the linked pages for changes.' : 'Confirm details directly with the organisation.'}</p>
      </div>

      <h2 className="mt-8 text-xl font-bold text-slate-900">Step by step</h2>
      <p className="mt-1 text-sm text-slate-700">Tick a step when it&apos;s done. Ticks are stored in this browser, visible to anyone sharing it. This won’t change a saved plan.</p>
      {storageError && <p role="alert" className="text-sm text-amber-900">Couldn’t save your latest ticks. They’ll only show until you leave this page.</p>}
      <p role="status" className="mt-1 text-sm font-medium text-slate-800">{`${done.length} of ${kit.steps.length} done`}</p>
      <ol className="mt-3 space-y-3">
        {kit.steps.map((step, i) => {
          const on = done.includes(i)
          return (
            <li key={step.title} className={`rounded-xl border p-4 ${on ? 'border-emerald-300 bg-emerald-50' : 'border-slate-200 bg-white'}`}>
              <label className="flex cursor-pointer items-start gap-3">
                <input type="checkbox" checked={on} onChange={() => toggle(i)} className="mt-1 h-5 w-5 shrink-0 rounded border-slate-400 text-emerald-700" />
                <span>
                  <span className="font-semibold text-slate-900">{i + 1}. {step.title}</span>
                  <span className="mt-1 block text-slate-800">{step.body}</span>
                </span>
              </label>
              {i === 0 && kit.inquiry && <Inquiry key={user?.id ?? 'visitor'} inquiry={kit.inquiry} />}
              {step.link && (
                <a href={step.link.href} target="_blank" rel="noopener noreferrer" className={`ml-8 mt-2 inline-flex items-center gap-1 text-sm ${linkClass}`}>
                  {step.link.label} <ExternalLink className="h-4 w-4" aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span>
                </a>
              )}
            </li>
          )
        })}
      </ol>

      {(kit.places.length > 0 || kit.ask) && <>
      <h2 className="mt-8 text-xl font-bold text-slate-900">Places that can help</h2>
      <ul className="mt-3 space-y-2">
        {kit.places.map((place) => (
          <li key={place.id} className="rounded-xl border border-slate-200 bg-white p-4">
            <a href={hubHref(searchPath(place.params))} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-1 ${linkClass}`}>
              {place.label} <ExternalLink className="h-4 w-4" aria-hidden="true" /><span className="sr-only"> (opens ResourceHub in a new tab)</span>
            </a>
            <p className="mt-1 text-sm text-slate-700">{place.detail}</p>
          </li>
        ))}
        {kit.ask && <li className="rounded-xl border border-slate-200 bg-white p-4">
          <a href={hubHref('/community')} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-1 ${linkClass}`}>
            Ask other parents in Tidbits <ExternalLink className="h-4 w-4" aria-hidden="true" /><span className="sr-only"> (opens ResourceHub in a new tab)</span>
          </a>
          <p className="mt-1 text-sm text-slate-700">For example: “{kit.ask}”{!user && ' A free account is needed to ask.'}</p>
        </li>}
      </ul>
      </>}

      {kit.scope === 'local' && <>
        <h2 className="mt-8 text-xl font-bold text-slate-900">Sources</h2>
        <ul className="mt-2 space-y-1 text-sm text-slate-800">
          {kit.sources.map((src) => (
            <li key={src.href}>
              <a href={src.href} target="_blank" rel="noopener noreferrer" className={linkClass}>{src.title}</a>, {src.publisher}{src.updated && `, updated ${src.updated}`}.
            </li>
          ))}
        </ul>
      </>}

      <p className="mt-8 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-slate-800">
        Need help right now? <Link href="/help#talk-now" className={linkClass}>Find urgent help</Link>.
      </p>
      <p className="mt-6 text-sm">
        {user ? <Link href="/path" className={linkClass}>Back to your Path</Link> : <Link href="/start" className={linkClass}>More starter resources</Link>}
      </p>
    </main>
  )
}
