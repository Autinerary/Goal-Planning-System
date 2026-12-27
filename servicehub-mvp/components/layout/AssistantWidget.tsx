'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Send, X, Loader2, Sparkles, ChefHat } from 'lucide-react'
import { useAuth } from '@/lib/auth/AuthContext'
import { conversationRequest, conversationResult, crisisIn, type AssistantMessage } from '@/lib/assistantConversation'
import { lookupContext } from '@/lib/chatLookup'
import { revealCare } from '@/lib/worldHelp.js'
import ChatNext from '../ChatNext'
import HelpContacts from '../HelpContacts'
import { useLanguage } from './Language'

/**
 * Autinerary's assistant on ResourceHub (Preta, December 2026), through app/api/assistant/chat: the app's assistant,
 * with its safety check and limits. Shown only to someone signed in and not in No-AI mode (asked of the route once a
 * session). Directory questions can return checked ResourceHub cards instead of generated service details.
 * Each answer a model wrote says so. Show help immediately for locally recognized
 * questions and under the answer if only the server recognized the need.
 */
const HIDE_ON = ['/login', '/signup', '/help']

const INTRO = "Hi! I'm Autinerary's assistant. Ask me about a goal, a next step, or what to look for in a resource."

const STARTERS = [
  'What should I look for in a resource for sensory sensitivities?',
  'Help me plan what to ask a service',
  'Help me write a short tip from my own experience',
]

/** Told to the assistant with each question, as information (the backend fences it). */
const CONTEXT = "They are using ResourceHub, Autinerary's directory of services, products and Tidbits."

// Give translated links separate touch targets, even when their labels wrap.
const noticeLink = 'flex min-h-[44px] min-w-0 items-center font-semibold underline underline-offset-2'

const HIDDEN_WORDS: Record<string, string> = {
  email: 'email address', phone: 'phone number', id_number: 'ID number', address: 'address', password: 'password',
}
function hiddenNote(kinds: unknown): string {
  const words = (Array.isArray(kinds) ? kinds : []).map((k) => HIDDEN_WORDS[String(k)]).filter(Boolean)
  if (!words.length) return ''
  const list = words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`
  return `We hid the ${list} in your message from the AI.`
}

function CareLines() {
  const { lang, t } = useLanguage()
  return (
    <section data-care-card aria-label={t('Talk to someone now')} className="mt-2 w-full rounded-xl border-2 border-amber-300 bg-amber-50 p-2 sm:p-3 text-left">
      <h3 className="text-base font-bold text-slate-900">{t('Talk to someone now')}</h3>
      <HelpContacts lang={lang} />
    </section>
  )
}

export default function AssistantWidget() {
  const { user } = useAuth()
  const pathname = usePathname()
  if (pathname === '/help') return null
  // Both the draft and the entire conversation belong to this sign-in.
  return user?.id ? <AccountAssistant key={user.id} owner={user.id} /> : null
}

type Attempt =
  | { pending: string; notice?: never; care: boolean }
  | { pending?: never; notice: string; care: boolean }

function AccountAssistant({ owner }: { owner: string }) {
  const pathname = usePathname()
  const { lang, t } = useLanguage()
  const [allowed, setAllowed] = useState(false)
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState<AssistantMessage[]>([])
  const [input, setInput] = useState('')
  const [attempt, setAttempt] = useState<Attempt>()
  const notice = attempt?.notice
  const sending = !!attempt?.pending
  const [off, setOff] = useState(false)
  const request = useRef<AbortController>()
  const [hidden, setHidden] = useState('')
  const scrollRef = useRef<HTMLDivElement>(null)
  const careCard = useRef<Element | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)

  // A failure restores the question in the composer, not the log. Keep any
  // open help card in place, without storing a failed turn in the history.
  const displayed = useMemo<AssistantMessage[]>(() => {
    if (!attempt || (!attempt.pending && !attempt.care)) return messages
    return [...messages, { role: 'user', content: attempt.pending ?? '', local: true, care: attempt.care }]
  }, [attempt, messages])

  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/assistant/chat', { cache: 'no-store', signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!controller.signal.aborted) setAllowed(d?.signedIn === true && d?.noAi === false)
      })
      .catch(() => {})
    return () => { controller.abort(); request.current?.abort() }
  }, [])
  // Escape closes the panel wherever the focus is: while an answer is on its way the message box is disabled, and
  // the focus falls to the page.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      toggleRef.current?.focus()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])
  useEffect(() => {
    const log = scrollRef.current
    if (!open || !log) { careCard.current = null; return }
    careCard.current = notice && !attempt?.care ? null : revealCare(log, displayed, careCard.current)
    if (!careCard.current) log.scrollTo({ top: log.scrollHeight, behavior: 'smooth' })
    if (log.contains(document.activeElement) && document.activeElement?.closest('[data-care-card]')) return
    if (!sending) inputRef.current?.focus({ preventScroll: true })
  }, [displayed, open, sending, notice, attempt?.care])

  if (!allowed) return null
  if (HIDE_ON.includes(pathname)) return null

  const formPage = pathname === '/onboarding' || pathname === '/profile'
  const action = t(open ? 'Close chat' : 'Ask the assistant')
  const close = () => {
    setOpen(false)
    toggleRef.current?.focus()
  }

  const send = async (text: string) => {
    const content = text.trim()
    if (!content || request.current || off) return
    const controller = new AbortController()
    request.current = controller
    const timeout = setTimeout(() => controller.abort(), 150_000)
    const care = crisisIn(content)
    setAttempt({ pending: content, care })
    setInput('')
    setHidden('')
    try {
      const res = await fetch('/api/assistant/chat', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'x-hurtle-owner': owner },
        body: JSON.stringify({
          messages: conversationRequest(messages, content),
          ...(!care && lookupContext(messages)),
          context: CONTEXT,
        }),
      })
      const data = await res.json().catch(() => null)
      const result = conversationResult(res.status, data, content)
      if (!result.exchange) {
        setOff(result.off)
        setAttempt({ notice: result.notice, care })
        if (!result.off) setInput(content)
        return
      }
      setAttempt(undefined)
      setMessages([...messages, ...result.exchange])
      setHidden(hiddenNote(data?.safety?.hidden))
    } catch {
      setInput(content)
      setAttempt({ notice: 'AI chat is unavailable right now. Please try again.', care })
    } finally {
      clearTimeout(timeout)
      request.current = undefined
    }
  }

  return (
    <div data-assistant-state={open ? 'open' : 'closed'} className={`fixed bottom-5 right-5 ${open ? 'z-[55]' : 'z-40'} flex flex-col items-end gap-3 ${formPage ? 'assistant-on-form' : ''}`}>
      {open && (
        <section
          id="assistant-widget-panel"
          aria-label={t('Assistant')}
          className="w-80 sm:w-96 max-w-[calc(100vw-2.5rem)] rounded-2xl border border-slate-200 bg-white shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-100 bg-gradient-to-r from-amber-50 to-white">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-amber-100 text-amber-700 shrink-0" aria-hidden="true">
              <ChefHat className="h-5 w-5" />
            </span>
            <div className="flex-1 min-w-0">
              <h2 className="text-sm font-semibold text-slate-900 leading-tight">{lang === 'en' ? 'ResourceHub assistant' : t('Autinerary’s assistant')}</h2>
              <p className="text-xs text-slate-600 flex items-center gap-1">
                <Sparkles className="w-3 h-3" aria-hidden="true" /> AI-powered
              </p>
            </div>
            <button
              type="button"
              onClick={close}
              aria-label={lang === 'en' ? 'Close assistant' : t('Close chat')}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Messages */}
          <div ref={scrollRef} role="log" aria-live="polite" aria-label="Conversation" className="flex-1 overflow-y-auto px-2 sm:px-4 py-3 space-y-3 min-h-0">
            <p className="rounded-xl border border-violet-200 bg-violet-50 p-3 text-xs text-slate-800">
              <strong>You&apos;re talking with AI, not a person.</strong> It can be wrong, and it isn&apos;t medical, legal
              or clinical advice. For local listings, include a city and country or{' '}
              <Link href="/search" className="font-medium text-violet-800 underline underline-offset-2">use Search</Link>. Listing cards come from ResourceHub, not AI.
              {' '}<Link href="/help#talk-now" prefetch={false} className="font-semibold text-violet-800 underline">{t('Help right now')}</Link>
            </p>
            {/* Intro */}
            <div className="flex gap-2 items-start">
              <span className="flex h-6 w-6 mt-0.5 items-center justify-center rounded-full bg-amber-100 text-amber-700 shrink-0 text-xs" aria-hidden="true">
                <ChefHat className="h-3.5 w-3.5" />
              </span>
              <p className="rounded-2xl rounded-tl-sm bg-amber-50 px-3 py-2 text-sm text-slate-800">{INTRO}</p>
            </div>

            {/* Starters */}
            {displayed.length === 0 && !off && (
              <div className="flex flex-wrap gap-2 pl-8">
                {STARTERS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => send(t(s))}
                    className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs text-amber-900 hover:bg-amber-100 transition-colors"
                  >
                    {t(s)}
                  </button>
                ))}
              </div>
            )}

            {/* Conversation */}
            {displayed.map((m, i) => (
              <div key={i} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                {m.content && <div className={`flex gap-2 items-start w-full ${m.role === 'user' ? 'flex-row-reverse' : ''}`}>
                  {m.role === 'assistant' && (
                    <span className="flex h-6 w-6 mt-0.5 items-center justify-center rounded-full bg-amber-100 text-amber-700 shrink-0 text-xs" aria-hidden="true">
                      <ChefHat className="h-3.5 w-3.5" />
                    </span>
                  )}
                  <p data-no-i18n={m.role === 'user' || m.ai ? 'true' : undefined}
                    className={`rounded-2xl px-3 py-2 text-sm max-w-[85%] whitespace-pre-wrap break-words ${
                      m.role === 'user'
                        ? 'rounded-tr-sm bg-violet-600 text-white'
                        : 'rounded-tl-sm bg-amber-50 text-slate-800'
                    }`}
                  >
                    {m.content}
                  </p>
                </div>}
                {m.ai && <p className="mt-1 pl-8 text-xs text-slate-600">Written by AI · {m.ai.model}. It can be wrong: check anything important.</p>}
                {m.sources?.map(card => <Link key={card.id} href={`/resources/${encodeURIComponent(card.id)}`} className="mt-1 max-w-full break-words rounded-lg border border-emerald-200 bg-emerald-50 p-2 text-sm text-slate-900">
                  <strong className="underline" data-no-i18n="true">{card.name}</strong><span className="block">ResourceHub · {card.cost}</span>
                  {card.note && <span className="block font-medium text-amber-900">{card.note}</span>}
                </Link>)}
                {m.next && <ChatNext next={m.next} t={t} />}
                {m.care && <CareLines />}
              </div>
            ))}

            {sending && (
              <div className="flex gap-2 items-center pl-8">
                <Loader2 className="w-4 h-4 animate-spin text-amber-600" aria-hidden="true" />
                <span className="text-xs text-slate-600">Thinking…</span>
              </div>
            )}
            {hidden && <p className="text-xs text-slate-700" role="status">{hidden}</p>}
          </div>
          {notice && <p role="alert" className="tap-dense px-3 pt-1 text-sm leading-snug text-slate-900">{t(notice)}{' '}
            <span className="flex items-center gap-2">
              {!attempt?.care && <>
                <Link href="/search" className={noticeLink}>{t('Search resources')}</Link>
                <span aria-hidden="true">{' · '}</span>
              </>}
              <Link href="/help#talk-now" prefetch={false} className={noticeLink}>{t('Help right now')}</Link>
            </span>
          </p>}

          {/* Input */}
          {!off && <form
            onSubmit={(e) => { e.preventDefault(); send(input) }}
            className="flex gap-2 px-3 py-3 border-t border-slate-100 bg-white"
          >
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={lang === 'en' ? 'Ask anything…' : t('Ask a question…')}
              aria-label={lang === 'en' ? 'Your message to the assistant' : t('Ask the assistant')}
              maxLength={4000}
              disabled={sending}
              className="min-w-0 flex-1 rounded-full border border-slate-300 px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!input.trim() || sending}
              aria-label={t('Send')}
              className="rounded-full bg-violet-600 p-2 text-white hover:bg-violet-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
            </button>
          </form>}
        </section>
      )}

      {/* Toggle button */}
      <button
        ref={toggleRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={lang === 'en' && !formPage ? (open ? 'Close assistant' : 'Open assistant') : action}
        aria-expanded={open}
        aria-controls={open ? 'assistant-widget-panel' : undefined}
        className="relative flex h-14 w-14 items-center justify-center rounded-full border-2 border-amber-200 bg-white shadow-lg hover:shadow-xl hover:border-amber-400 transition-all active:scale-95"
      >
        <ChefHat className="h-7 w-7 shrink-0 text-amber-700" aria-hidden="true" />
        {formPage && <span className="assistant-action hidden text-sm font-medium text-slate-900">{action}</span>}
        <span className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-violet-600 text-white shadow-sm" aria-hidden="true">
          <Sparkles className="w-3 h-3" />
        </span>
      </button>
    </div>
  )
}
