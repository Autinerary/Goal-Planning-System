'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, ArrowRight, Check, ExternalLink } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { track } from '@/lib/funnel'
import { goHubHref } from '@/lib/serviceHub'
import { savePreferences } from '@/lib/preferences'
import { entryLine, sharedListUrl } from '@/lib/campaign'
import {
  START_ROLES, START_GOALS, START_FOR_KEY, START_NEED_KEY,
  isStartRole, isStartGoal, pathwayFor, pathwayTitle, searchPath,
  START_REFINE_KEY, orderForAnswers, refineQuestionsFor, answersFor, kitOrder, offerTmu, type RefineAnswers,
} from '@/lib/startHere'
import type { StarterItem } from '@/lib/starterItems'
import { STARTER_KITS } from '@/lib/starterKits'
import CrisisLines from './CrisisLines'

/**
 * "Start here", on the home page and on its own at /start.
 *
 * Riipen Labs, Group 3: there was no clear "step one". Group 4: a guided,
 * role- and goal-based "Start Here" before the full ecosystem: who you are
 * here for (with "Not sure yet"), what you need today, then a first pathway
 * of real resources with one plain-language explanation and one primary
 * action, "Save this path". No account is needed to see it.
 *
 * One question at a time, with where you are shown above it. Choices are
 * buttons rather than radio buttons, so arrow keys never jump ahead a step.
 * Answers are kept in this browser, setup starts with them (so nobody is
 * asked twice), and they are saved to the account with the path.
 *
 * A link of someone's own list (/start?for=child&need=services, from "Send
 * this list to yourself" or the emailed list) opens straight on it. A
 * campaign link (one with utm_source) never answers for the person: everyone
 * gets the same two questions, and only a welcome line changes with where they
 * came from (lib/campaign.ts; Riipen Labs' cohort report: "channel should not
 * be used as a proxy for identity or need").
 */

const HUB = (process.env.NEXT_PUBLIC_SERVICE_HUB_URL || 'http://localhost:3001').replace(/\/$/, '')

const PRIMARY =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-700 px-6 py-3 text-lg font-semibold text-white hover:bg-indigo-800 focus:outline-none focus-visible:ring-4 focus-visible:ring-indigo-300'
const CHOICE =
  'w-full rounded-xl border px-4 py-3 text-left font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-1'
const TEXT_BUTTON = 'font-medium text-indigo-800 underline underline-offset-2 hover:text-indigo-950'
// Shared with the home page's weekly-email offer (components/NewsletterPrompt).
export const NEWSLETTER_KEY = 'autinerary_newsletter_prompt'

type Step = 'role' | 'goal' | 'pathway'

function remember(key: string, value: string | null) {
  try {
    if (value) localStorage.setItem(key, value)
    else localStorage.removeItem(key)
  } catch {}
}

function recall(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export default function StartHere({ standalone = false }: { standalone?: boolean }) {
  const { user } = useAuth()
  const [role, setRole] = useState('')
  const [goal, setGoal] = useState('')
  const [step, setStep] = useState<Step>('role')
  const [items, setItems] = useState<StarterItem[] | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [useful, setUseful] = useState<'' | 'yes' | 'no'>('')
  const [savedAs, setSavedAs] = useState('')
  const [saveNote, setSaveNote] = useState('')
  const [shareNote, setShareNote] = useState('')
  // "Share this list" (Riipen Labs, Group 15: "Lead with a concrete,
  // shareable first win" for people from Facebook groups; a parent who
  // "trusts the source enough to share it in their own group" by day 14).
  const [groupShareNote, setGroupShareNote] = useState('')
  const [entry, setEntry] = useState<ReturnType<typeof entryLine>>(null)
  // The optional questions after the resources (lib/startHere.ts,
  // REFINE_QUESTIONS), kept in this browser. Only the ones asked for this
  // role count (answersFor): an age kept from another role does not.
  const [refine, setRefine] = useState<RefineAnswers>({})
  const [refineOpen, setRefineOpen] = useState(false)
  useEffect(() => {
    try {
      const kept = JSON.parse(localStorage.getItem(START_REFINE_KEY) || '{}')
      if (kept && typeof kept === 'object') setRefine(kept)
    } catch {}
  }, [])
  const answerRefine = (q: string, a: string) => {
    const next = { ...refine, [q]: refine[q as keyof RefineAnswers] === a ? undefined : a }
    setRefine(next)
    try { localStorage.setItem(START_REFINE_KEY, JSON.stringify(next)) } catch {}
    if (next[q as keyof RefineAnswers]) track('start_refine', `${q}.${a}`)
  }
  // "Or get this list by email" (Riipen Labs, Group 11: "Want these saved and
  // emailed to you?"), confirmed by email first (app/api/newsletter).
  const [emailOpen, setEmailOpen] = useState(false)
  const [email, setEmail] = useState('')
  const [weekly, setWeekly] = useState(false)
  const [trap, setTrap] = useState('')
  const [emailNote, setEmailNote] = useState('')
  const [emailing, setEmailing] = useState(false)
  const stepHeading = useRef<HTMLHeadingElement>(null)
  // Focus follows the person between steps, never on page load.
  const moved = useRef(false)
  // Once the person has chosen (or a link chose), a saved path never overrides it.
  const decided = useRef(false)

  const roleInfo = START_ROLES.find((r) => r.id === role)
  const goalInfo = START_GOALS.find((g) => g.id === goal)
  const pathway = role && goal ? pathwayFor(role, goal) : null
  const parentKits = kitOrder(STARTER_KITS.map(k => k.id), goal, answersFor(role, refine))
  const answer = `${role}.${goal}`

  // The answers in a link to someone's own list first, then the ones this
  // browser kept. A campaign link brings a welcome line instead.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const source = params.get('utm_source')
    setEntry(entryLine(source))
    // A campaign link asks everyone the questions; a list someone shared
    // (utm_source=share) opens on that list.
    const shared = source === 'share'
    const linkRole = source && !shared ? null : params.get('for')
    const linkGoal = source && !shared ? null : params.get('need')
    let r = isStartRole(linkRole) ? linkRole : null
    let g = isStartGoal(linkGoal) ? linkGoal : null
    if (r || g) {
      decided.current = true
      if (r) remember(START_FOR_KEY, r)
      if (g) remember(START_NEED_KEY, g)
      if (r && g) track('start_pathway', `${r}.${g}`)
      // Someone arriving at the home page from a link wants this section.
      if (!standalone) document.getElementById('start')?.scrollIntoView()
    } else {
      const keptRole = recall(START_FOR_KEY)
      const keptGoal = recall(START_NEED_KEY)
      r = isStartRole(keptRole) ? keptRole : null
      g = isStartGoal(keptGoal) ? keptGoal : null
    }
    if (r) setRole(r)
    if (g) setGoal(g)
    setStep(r && g ? 'pathway' : r ? 'goal' : 'role')
  }, [standalone])

  // Signed in: open on the path saved to the account, unless already choosing.
  useEffect(() => {
    if (!user) return
    let cancelled = false
    fetch('/api/me/preferences', { cache: 'no-store', credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        const saved = json?.preferences?.startPath
        if (cancelled || !saved || !isStartRole(saved.for) || !isStartGoal(saved.need)) return
        setSavedAs(`${saved.for}.${saved.need}`)
        if (decided.current) return
        setRole(saved.for)
        setGoal(saved.need)
        setStep('pathway')
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [user])

  useEffect(() => {
    if (step !== 'pathway' || !role || !goal) return
    let cancelled = false
    setItems(null)
    setLoadFailed(false)
    fetch(`/api/starter-resources?need=${encodeURIComponent(goal)}&for=${encodeURIComponent(role)}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((json) => {
        if (!cancelled) setItems(Array.isArray(json?.items) ? json.items : [])
      })
      .catch(() => {
        if (!cancelled) {
          setItems([])
          setLoadFailed(true)
        }
      })
    return () => {
      cancelled = true
    }
  }, [step, role, goal])

  useEffect(() => {
    if (moved.current) stepHeading.current?.focus()
  }, [step])

  const go = (next: Step) => {
    moved.current = true
    setUseful('')
    setSaveNote('')
    setShareNote('')
    setStep(next)
  }

  const chooseRole = (id: string) => {
    decided.current = true
    setRole(id)
    remember(START_FOR_KEY, id)
    track('start_role', id)
    if (goal) track('start_pathway', `${id}.${goal}`)
    go(goal ? 'pathway' : 'goal')
  }

  const chooseGoal = (id: string) => {
    decided.current = true
    setGoal(id)
    remember(START_NEED_KEY, id)
    track('start_pathway', `${role}.${id}`)
    go('pathway')
  }

  const startOver = () => {
    decided.current = true
    setRole('')
    setGoal('')
    remember(START_FOR_KEY, null)
    remember(START_NEED_KEY, null)
    go('role')
  }

  const rate = (value: 'yes' | 'no') => {
    setUseful(value)
    track('start_useful', `${answer}.${value}`)
  }

  // Signed in, saving keeps the path on the account; signed out, "Save this
  // path" is the free account (setup then saves it, app/onboarding).
  const save = async () => {
    track('start_save', answer)
    const startPath = { for: role, need: goal, savedAt: new Date().toISOString() }
    savePreferences({ startPath })
    const ok = await fetch('/api/me/preferences', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ startPath }),
    })
      .then((res) => res.ok)
      .catch(() => false)
    if (ok) setSavedAs(answer)
    setSaveNote(ok ? 'Saved. You can open it again from Quick Links on your Path.' : 'This could not be saved just now. Please try again.')
  }

  // Not ready for an account: keep the list without one (Riipen Labs, Group
  // 11 suggested "Want these saved and emailed to you?"). The link reopens
  // this pathway, and the phone's share sheet can email it to themselves, so
  // Autinerary never collects an address from someone without an account.
  const sendToSelf = async () => {
    const url = `${window.location.origin}/start?for=${encodeURIComponent(role)}&need=${encodeURIComponent(goal)}`
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: `Autinerary: ${pathwayTitle(role, goal)}`, url })
        return
      }
      await navigator.clipboard.writeText(url)
      setShareNote('Link copied. Paste it into an email or a note to come back to this list.')
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return
      setShareNote(`Keep this link to come back to this list: ${url}`)
    }
  }

  // For someone else: the same list, marked as shared so the funnel report
  // can count who arrives from one (lib/campaign.ts, sharedListUrl).
  const shareList = async () => {
    const url = sharedListUrl(window.location.origin, role, goal)
    track('feature_use', 'share_list')
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: `Autinerary: ${pathwayTitle(role, goal)}`, text: 'Places to start, from Autinerary. Free, and no account needed.', url })
        return
      }
      await navigator.clipboard.writeText(url)
      setGroupShareNote('Link copied. Paste it into your group, a message or an email.')
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return
      setGroupShareNote(`Copy this link to share the list: ${url}`)
    }
  }

  const emailList = async (e: React.FormEvent) => {
    e.preventDefault()
    setEmailing(true)
    setEmailNote('')
    const res = await fetch('/api/newsletter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, weekly, sendList: true, role, need: goal, website: trap }),
    }).catch(() => null)
    const json = await res?.json().catch(() => ({}))
    setEmailing(false)
    if (res?.ok) {
      setEmailNote('Check your inbox: confirm your email, and we will send the list.')
      try { localStorage.setItem(NEWSLETTER_KEY, 'asked') } catch {}
    } else setEmailNote(json?.error || 'This could not be sent just now. Please try again later.')
  }

  const hubHref = (path: string) => (user ? goHubHref(path) : `${HUB}${path}`)

  const H = standalone ? 'h1' : 'h2'
  const StepH = standalone ? 'h2' : 'h3'

  const progress: { id: Step; label: string; value?: string }[] = [
    { id: 'role', label: 'Who you are here for', value: roleInfo?.label },
    { id: 'goal', label: 'What you need today', value: goalInfo?.label },
    { id: 'pathway', label: 'Your starter resources' },
  ]
  const order: Step[] = ['role', 'goal', 'pathway']
  const at = order.indexOf(step)

  return (
    <section
      id="start"
      aria-labelledby="start-heading"
      className={standalone ? 'px-4 py-8 md:py-12' : 'bg-white px-4 py-8 md:py-10'}
    >
      <div className="mx-auto max-w-3xl [overflow-wrap:anywhere]">
        <H id="start-heading" className="plan-title">
          Find resources that fit your situation
        </H>
        <p className="mt-2 text-slate-600">Two quick questions. No account needed.</p>

        {entry && step === 'role' && (
          <div className="mt-4 rounded-xl bg-indigo-50 px-4 py-3 text-sm text-slate-800">
            <p>
              <span className="font-semibold text-slate-900">{entry.welcome}</span> {entry.line}
            </p>
            {entry.lead === 'sources' && (
              <div className="mt-3">
                <p className="font-semibold text-slate-900">Why we ask, and where the lists come from</p>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
                  <li>Your two answers only choose which list you see. They stay in this browser, and are counted without your name, as which answers were picked.</li>
                  <li>The lists are real listings from ResourceHub, chosen by fixed rules from your answers, not by AI. Ratings on them come from people who used them.</li>
                  <li>The starter kits for parents are written from the Government of Ontario&apos;s own pages, linked in each kit, with the date they were checked.</li>
                  <li>Nothing here is medical or clinical advice. <Link href="/privacy" className={TEXT_BUTTON}>What we collect</Link></li>
                </ul>
              </div>
            )}
            {entry.lead === 'preview' && (
              <p className="mt-2 text-sm">
                <Link href="/#inside" className={TEXT_BUTTON}>See the app with a sample plan</Link>
                <span aria-hidden="true"> &middot; </span>
                no account, no email
              </p>
            )}
          </div>
        )}

        {/* Horizontal step progress bar */}
        <ol className="mt-6 grid grid-cols-3 gap-2" aria-label="Your progress">
          {progress.map((p, i) => {
            const done = i < at
            const current = i === at
            return (
              <li key={p.id} aria-current={current ? 'step' : undefined} className="flex min-w-0 items-start">
                <div className="flex w-full flex-col items-center gap-2">
                  <span
                    className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold transition-colors ${
                      done ? 'bg-emerald-600 text-white' : current ? 'bg-indigo-700 text-white ring-4 ring-indigo-100' : 'bg-slate-100 text-slate-500'
                    }`}
                    aria-hidden="true"
                  >
                    {done ? <Check className="h-3.5 w-3.5" /> : i + 1}
                  </span>
                  <span className={`text-center text-sm leading-tight ${current ? 'font-bold text-slate-900' : 'text-slate-600'}`}>
                    {done && p.value ? p.value : p.label}
                    {done && <span className="sr-only"> (done)</span>}
                  </span>
                  {done && step === 'pathway' && (
                    <button type="button" onClick={() => go(p.id)} className="text-xs font-medium text-indigo-700 underline underline-offset-2 hover:text-indigo-900">
                      Change<span className="sr-only"> {p.label.toLowerCase()}</span>
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ol>

        {step === 'role' && (
          <div className="mt-6">
            <StepH ref={stepHeading} tabIndex={-1} className="text-base font-semibold text-slate-800 focus:outline-none">
              Who are you here for?
            </StepH>
            <div className="mt-3 grid gap-2 sm:grid-cols-2" role="group" aria-label="Who are you here for?">
              {START_ROLES.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => chooseRole(r.id)}
                  aria-pressed={role === r.id}
                  className={`w-full rounded-xl border-2 px-4 py-3 text-left text-sm font-medium transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                    role === r.id
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-900'
                      : 'border-slate-200 bg-white text-slate-800 hover:border-indigo-300 hover:bg-slate-50'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
            <p className="mt-3 text-xs text-slate-500">
              More than one fits? Pick who this list is for first &mdash; you can switch any time.
            </p>
            {goal && (
              <button type="button" onClick={() => go('pathway')} className={`mt-4 inline-flex items-center gap-1 text-sm ${TEXT_BUTTON}`}>
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back to your resources
              </button>
            )}
          </div>
        )}

        {step === 'goal' && (
          <div className="mt-6">
            <StepH ref={stepHeading} tabIndex={-1} className="text-base font-semibold text-slate-800 focus:outline-none">
              What do you need today?
            </StepH>
            <p className="mt-1 text-xs text-slate-500">Pick the one that matters most right now.</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2" role="group" aria-label="What do you need today?">
              {START_GOALS.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => chooseGoal(g.id)}
                  aria-pressed={goal === g.id}
                  className={`w-full rounded-xl border-2 px-4 py-3 text-left transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                    goal === g.id
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-900'
                      : g.id === 'urgent'
                        ? 'border-amber-400 bg-amber-50 text-slate-900 hover:border-amber-500'
                        : 'border-slate-200 bg-white text-slate-800 hover:border-indigo-300 hover:bg-slate-50'
                  }`}
                >
                  <span className="block text-sm font-semibold">{g.label}</span>
                  <span className="mt-0.5 block text-xs text-slate-500">{g.hint}</span>
                </button>
              ))}
            </div>
            <button type="button" onClick={() => go('role')} className={`mt-4 inline-flex items-center gap-1 text-sm ${TEXT_BUTTON}`}>
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back
            </button>
          </div>
        )}

        {step === 'pathway' && pathway && roleInfo && (
          <div className="mt-6">
            <StepH ref={stepHeading} tabIndex={-1} className="text-base font-semibold text-slate-900 focus:outline-none">
              {pathwayTitle(role, goal)}
            </StepH>
            {/* Who to call comes first (Riipen Labs, Group 24's "Crisis Support"). */}
            {(goal === 'urgent' || refine.soon === 'today') && (
              <CrisisLines className="mt-3" headingLevel={3} ontario={['child', 'family', 'work'].includes(role) && refine.where !== 'outside' && refine.where !== 'canada'} />
            )}
            <p className="mt-2 text-slate-800">{pathway.explanation}</p>
            {/* For people supporting someone: a short language guide (Riipen
                Labs, Group 15's ally: "I want to get this right, but I'm
                worried about saying the wrong thing"; success by day 7 is
                "one short, practical action (a language guide ...)"). */}
            {['ally', 'work', 'family'].includes(role) && (
              <div className="mt-3 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-800">
                <p className="font-semibold text-slate-900">Worried about saying the wrong thing?</p>
                <p className="mt-1">
                  Both &ldquo;autistic person&rdquo; and &ldquo;person with autism&rdquo; are used. Ask which the person
                  prefers, and use the words they use for themselves. Say plainly what they find hard or easy, rather than
                  what is &ldquo;wrong&rdquo;.{' '}
                  <Link href="/help#words" className={TEXT_BUTTON}>More in What things are called</Link>
                </p>
              </div>
            )}
            {/* From a Facebook or parent group: the list is the first win, and
                sharing it back is one tap (Riipen Labs, Group 15). */}
            {entry?.lead === 'share' && (
              <p className="mt-3 text-sm text-slate-800">
                <button type="button" onClick={shareList} className="rounded-lg border-2 border-indigo-700 bg-white px-4 py-2 font-semibold text-indigo-800 hover:bg-indigo-50">
                  Share this list with your group
                </button>
                {groupShareNote && <span role="status" className="mt-1 block break-all">{groupShareNote}</span>}
              </p>
            )}

            {/* The starter kits for parents (Riipen Labs, Group 24: "Caregiver
                Starter Kits"), step by step, from the Government of Ontario's
                own pages (lib/starterKits.ts). */}
            {offerTmu(role, goal, refine) && (
              <div className="mt-4 rounded-xl border border-emerald-300 bg-emerald-50 p-4">
                <Link href="/kits/tmu" className={TEXT_BUTTON}>Studying at Toronto Metropolitan University?</Link>
                <p className="mt-1 text-sm text-slate-800">Draft one message about accommodations, assessment costs and a remote appointment. No sign-in needed.</p>
              </div>
            )}
            {['child', 'family', 'work'].includes(role) && refine.where !== 'outside' && parentKits.length > 0 && (
              <div className="mt-4 rounded-xl border border-emerald-300 bg-emerald-50 p-4">
                <p className="font-semibold text-slate-900">Starter kits for parents in Ontario</p>
                <ul className="mt-2 space-y-1">
                  {/* Their order follows the goal and the age (lib/startHere.ts, kitOrder). */}
                  {parentKits.map((id) => STARTER_KITS.find((k) => k.id === id)!).map((kit) => (
                    <li key={kit.id}>
                      <Link href={`/kits/${kit.id}`} onClick={() => track('start_open', `${answer}.kit_${kit.id}`)} className={TEXT_BUTTON}>
                        {kit.title}
                      </Link>
                      <span className="text-sm text-slate-700">: {kit.summary}</span>
                    </li>
                  ))}
                </ul>
                {refine.where === 'canada' && (
                  <p className="mt-2 text-sm text-slate-800">These follow Ontario&apos;s rules. Your province or territory has its own.</p>
                )}
              </div>
            )}

            {/* Announce how many were found, not the whole list. */}
            <p role="status" className="sr-only">
              {items === null
                ? 'Finding starter resources'
                : items.length > 0
                  ? `${items.length} starter resources found`
                  : loadFailed ? 'Starter resources could not be loaded' : 'No starter resources found'}
            </p>
            <div>
              {items === null ? (
                <p className="mt-4 text-sm text-slate-500" aria-hidden="true">Finding starter resources&hellip;</p>
              ) : items.length === 0 ? (
                <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-slate-800">
                  {loadFailed ? 'These could not be loaded just now.' : 'Nothing was found for this yet.'}{' '}
                  <a href={hubHref(searchPath(pathway.more.params))} target="_blank" rel="noopener noreferrer" className={TEXT_BUTTON}>
                    {pathway.more.label}
                  </a>{' '}
                  instead, or try a different need.
                </p>
              ) : (
                <ol className="mt-4 space-y-2">
                  {orderForAnswers(items, answersFor(role, refine)).map((it) => (
                    <li key={it.path} className="rounded-xl bg-slate-50 px-4 py-3">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <a
                          href={hubHref(it.path)}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => track('start_open', `${answer}.${it.id}`)}
                          className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-700 underline underline-offset-2 hover:text-indigo-900"
                        >
                          {it.label}
                          <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span className="sr-only"> (opens ResourceHub in a new tab)</span>
                        </a>
                        {typeof it.count === 'number' && (
                          <span className="text-xs text-slate-500">
                            {it.count.toLocaleString()} {it.count === 1 ? 'place' : 'places'}
                          </span>
                        )}
                        {it.needsAccount && !user && (
                          <span className="rounded-full bg-white border border-slate-300 px-2 py-0.5 text-xs text-slate-600">
                            Free account
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">{it.detail}</p>
                    </li>
                  ))}
                </ol>
              )}
            </div>

            <p className="mt-4 text-sm text-slate-700">
              These are places to start looking, not medical or clinical advice. For health decisions, talk with a professional you trust.
            </p>
            {refine.where === 'outside' && (
              <p className="mt-2 text-sm text-slate-800">Most places in ResourceHub are in Canada for now, so few may be near you. Tidbits and the shop work from anywhere.</p>
            )}
            {refine.how === 'place' && (
              <p className="mt-2 text-sm text-slate-800">
                {user ? 'Set your location in ResourceHub to see the places nearest you first.' : 'With a free account, ResourceHub can show the places nearest you first.'}
              </p>
            )}
            {refine.how === 'plan' && (
              <p className="mt-2 text-sm text-slate-800">
                You said you&apos;d like a plan:{' '}
                <Link href={user ? '/onboarding' : '/signup'} className={TEXT_BUTTON}>
                  {user ? 'make one, in two quick questions' : 'make a free one, in two quick questions'}
                </Link>
                . Each goal becomes small steps, with tools for each.
              </p>
            )}

            {/* The one next action. */}
            <div className="mt-5 rounded-2xl bg-indigo-700 p-5 text-white">
              {user ? (
                savedAs === answer ? (
                  <p className="flex items-center gap-2 font-semibold">
                    <Check className="h-5 w-5" aria-hidden="true" /> Saved to your account
                  </p>
                ) : (
                  <button type="button" onClick={save} className="rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-indigo-800 hover:bg-indigo-50">
                    Save this path
                  </button>
                )
              ) : (
                <Link href="/signup" onClick={() => track('start_save', answer)} className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-indigo-800 hover:bg-indigo-50">
                  Save this path
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              )}
              <p className="mt-2 text-sm text-indigo-100" role={saveNote ? 'status' : undefined}>
                {saveNote || (user ? 'Saved paths open from Quick Links on your Path.' : roleInfo.account)}
              </p>
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                {!user && (
                  <button type="button" onClick={sendToSelf} className="font-medium text-indigo-200 underline underline-offset-2 hover:text-white">
                    Send this list to yourself
                    {shareNote && <span role="status" className="mt-1 block font-normal text-indigo-100 no-underline">{shareNote}</span>}
                  </button>
                )}
                {entry?.lead !== 'share' && (
                  <button type="button" onClick={shareList} className="font-medium text-indigo-200 underline underline-offset-2 hover:text-white">
                    Share this list
                    {groupShareNote && <span role="status" className="mt-1 block font-normal text-indigo-100 no-underline">{groupShareNote}</span>}
                  </button>
                )}
                <a href={hubHref(searchPath(pathway.more.params))} target="_blank" rel="noopener noreferrer" className="font-medium text-indigo-200 underline underline-offset-2 hover:text-white">
                  {pathway.more.label}
                  <span className="sr-only"> (opens ResourceHub in a new tab)</span>
                </a>
              </div>
            </div>

            {!user && emailOpen ? (
              <form onSubmit={emailList} className="mt-3 space-y-2 rounded-xl border border-slate-200 bg-white p-4">
                <label className="block text-sm font-medium text-slate-900">
                  Your email
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-300"
                  />
                </label>
                <label className="flex items-start gap-2 text-sm text-slate-700">
                  <input type="checkbox" className="mt-0.5" checked={weekly} onChange={(e) => setWeekly(e.target.checked)} />
                  Also send weekly ideas and practical tips. No spam; stop anytime.
                </label>
                <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" value={trap} onChange={(e) => setTrap(e.target.value)} className="hidden" />
                <button type="submit" disabled={emailing} className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:bg-slate-200 disabled:text-slate-500">
                  {emailing ? 'Sending…' : 'Email me this list'}
                </button>
                <p className="text-xs text-slate-500">
                  We email you once to confirm first.{' '}
                  <Link href="/privacy" className={TEXT_BUTTON}>Privacy</Link>
                </p>
                {emailNote && <p role="status" className="text-sm">{emailNote}</p>}
              </form>
            ) : !user && (
              <button type="button" onClick={() => setEmailOpen(true)} className={`mt-2 text-sm ${TEXT_BUTTON}`}>
                Or get this list by email
              </button>
            )}

            {/* Was this useful? */}
            <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
              {useful ? (
                <p role="status" className="text-sm text-slate-600">
                  Thank you &mdash; this helps us choose better resources.
                  {useful === 'no' && (
                    <> <button type="button" onClick={() => go('goal')} className={TEXT_BUTTON}>Try a different need</button></>
                  )}
                </p>
              ) : (
                <>
                  <span id="start-useful" className="text-sm font-medium text-slate-700">Was this useful?</span>
                  <div role="group" aria-labelledby="start-useful" className="flex gap-2">
                    <button type="button" onClick={() => rate('yes')} className="rounded-full border border-slate-300 bg-white px-3 py-1 text-sm text-slate-700 hover:border-indigo-400">Yes</button>
                    <button type="button" onClick={() => rate('no')} className="rounded-full border border-slate-300 bg-white px-3 py-1 text-sm text-slate-700 hover:border-indigo-400">Not really</button>
                  </div>
                </>
              )}
            </div>

            {/* Refine questions */}
            <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50 p-4">
              {!refineOpen && !Object.values(answersFor(role, refine)).some(Boolean) ? (
                <button type="button" onClick={() => setRefineOpen(true)} aria-expanded={false} className={`text-sm ${TEXT_BUTTON}`}>
                  Make this list fit you better ({refineQuestionsFor(role).length} optional questions)
                </button>
              ) : (
                <div>
                  <p className="text-sm font-medium text-slate-800">Make this list fit you better <span className="font-normal text-slate-500">(optional)</span></p>
                  {refineQuestionsFor(role).map((q) => (
                    <div key={q.id} role="group" aria-labelledby={`refine-${q.id}`} className="mt-3">
                      <p id={`refine-${q.id}`} className="text-xs font-medium text-slate-700">{q.label}</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {q.options.map((o) => {
                          const on = refine[q.id] === o.id
                          return (
                            <button
                              key={o.id}
                              type="button"
                              aria-pressed={on}
                              onClick={() => answerRefine(q.id, o.id)}
                              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${on ? 'border-indigo-600 bg-indigo-50 text-indigo-800' : 'border-slate-300 bg-white text-slate-700 hover:border-indigo-300'}`}
                            >
                              {on && <Check className="mr-1 inline h-3 w-3" aria-hidden="true" />}
                              {o.label}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button type="button" onClick={startOver} className={`mt-4 text-xs ${TEXT_BUTTON}`}>
              Start over
            </button>
          </div>
        )}
      </div>
    </section>
  )
}
