'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Send, X, Loader2, Sparkles, ChefHat } from 'lucide-react'
import { useAuth } from '@/lib/auth/AuthContext'

/**
 * Autinerary's assistant on ResourceHub (Preta, December 2026), through app/api/assistant/chat: the app's assistant,
 * with its safety check and limits. Shown only to someone signed in and not in No-AI mode (asked of the route once a
 * session). It doesn't know ResourceHub's listings, so it says so and points to Search for services and products,
 * which are checked. Each answer a model wrote says so, and the crisis lines go under any answer the safety check
 * thinks needs them (backend core/moderation.py).
 */
const HIDE_ON = ['/login', '/signup']

const INTRO = "Hi! I'm Autinerary's assistant. Ask me about a goal, a next step, or what to look for in a resource."

const STARTERS = [
  'What should I look for in a resource for sensory sensitivities?',
  'Help me plan what to ask a service',
  'Help me write a short tip from my own experience',
]

/** Told to the assistant with each question, as information (the backend fences it). */
const CONTEXT = "They are using ResourceHub, Autinerary's directory of services, products and Tidbits."

/** The same lines as the app's (frontend/lib/crisis.ts, CRISIS_LINES), text first where a line takes texts. */
const CRISIS_LINES: { name: string; how: string; tel?: string; sms?: string; smsBody?: string }[] = [
  { name: 'Emergency services', how: 'call 911 if you or someone else is in danger now', tel: '911' },
  { name: '9-8-8 Suicide Crisis Helpline (Canada)', how: 'text or call 9-8-8, any time', tel: '988', sms: '988' },
  { name: 'Good2Talk, for college and university students in Ontario', how: 'text GOOD2TALKON to 686868, or call 1-866-925-5454, any time', tel: '18669255454', sms: '686868', smsBody: 'GOOD2TALKON' },
  { name: 'Kids Help Phone, for children and young people', how: 'text CONNECT to 686868, or call 1-800-668-6868, any time', tel: '18006686868', sms: '686868', smsBody: 'CONNECT' },
]
const smsHref = (to: string, body?: string) => `sms:${to}${body ? `?&body=${encodeURIComponent(body)}` : ''}`

const HIDDEN_WORDS: Record<string, string> = {
  email: 'email address', phone: 'phone number', id_number: 'ID number', address: 'address', password: 'password',
}
function hiddenNote(kinds: unknown): string {
  const words = (Array.isArray(kinds) ? kinds : []).map((k) => HIDDEN_WORDS[String(k)]).filter(Boolean)
  if (!words.length) return ''
  const list = words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`
  return `We hid the ${list} in your message from the AI.`
}

interface Msg {
  role: 'user' | 'assistant'
  content: string
  /** Written by a model: its name, for the label. */
  ai?: { model: string }
  /** Someone may be at risk: the crisis lines go under this answer. */
  care?: boolean
}

function CareLines() {
  const link = 'font-medium text-violet-800 underline underline-offset-2'
  return (
    <section aria-label="Talk to someone now" className="mt-2 w-full rounded-xl border-2 border-amber-300 bg-amber-50 p-3 text-left">
      <h3 className="text-base font-bold text-slate-900">Talk to someone now</h3>
      <p className="mt-1 text-sm text-slate-800">If things are really hard right now, you don&apos;t have to work it out alone. These are free:</p>
      <ul className="mt-2 space-y-1.5 text-sm text-slate-900">
        {CRISIS_LINES.map((l) => (
          <li key={l.name}>
            <strong>{l.name}:</strong> {l.how}
            {l.sms && <>{' '}<a href={smsHref(l.sms, l.smsBody)} className={link}>Text now</a></>}
            {l.sms && l.tel && ' or'}
            {l.tel && <>{' '}<a href={`tel:${l.tel}`} className={link}>Call now</a></>}.
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-slate-700">Autinerary isn&apos;t a crisis service, and nothing in it is medical advice.</p>
    </section>
  )
}

export default function AssistantWidget() {
  const pathname = usePathname()
  const { user } = useAuth()
  const userId = user?.id || null

  const [mounted, setMounted] = useState(false)
  // Whether this person may use it: signed in and not in No-AI mode (the route says; kept for the session).
  const [allowed, setAllowed] = useState(false)
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState<Msg[]>([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [hidden, setHidden] = useState('')
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)

  useEffect(() => { setMounted(true) }, [])
  useEffect(() => {
    setAllowed(false)
    if (!userId) return
    const key = `rh_assistant_ok:${userId}`
    try {
      const kept = sessionStorage.getItem(key)
      if (kept !== null) { setAllowed(kept === '1'); return }
    } catch { /* no storage: ask */ }
    let live = true
    fetch('/api/assistant/chat', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const ok = !!d?.signedIn && !d?.noAi
        try { sessionStorage.setItem(key, ok ? '1' : '0') } catch { /* fine */ }
        if (live) setAllowed(ok)
      })
      .catch(() => {})
    return () => { live = false }
  }, [userId])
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
    if (open) {
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })
      setTimeout(() => inputRef.current?.focus(), 50)
    }
  }, [messages, open])

  if (!mounted || !userId || !allowed) return null
  if (HIDE_ON.includes(pathname)) return null

  const close = () => {
    setOpen(false)
    toggleRef.current?.focus()
  }

  const send = async (text: string) => {
    const content = text.trim()
    if (!content || sending) return
    const next: Msg[] = [...messages, { role: 'user', content }]
    setMessages(next)
    setInput('')
    setHidden('')
    setSending(true)
    try {
      const res = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: next.map(({ role, content }) => ({ role, content })),
          context: CONTEXT,
        }),
      })
      const data = await res.json().catch(() => null)
      // Turned on since this session began: say so now, and stay away from the next page on.
      if (data?.noAi) {
        try { sessionStorage.setItem(`rh_assistant_ok:${userId}`, '0') } catch { /* fine */ }
      }
      const reply = data?.reply || (res.status === 401 ? 'Please sign in again to use the assistant.' : "Sorry, I couldn't respond just now. Try again.")
      const model = typeof data?.modelLabel === 'string' ? data.modelLabel : typeof data?.model === 'string' ? data.model : null
      const care = !!(data?.safety && typeof data.safety === 'object' && data.safety.care)
      // Labelled as AI only when a model wrote it: the crisis answer given without one is ours.
      setMessages([...next, { role: 'assistant', content: reply, care, ai: data?.reply && model ? { model } : undefined }])
      setHidden(hiddenNote(data?.safety?.hidden))
    } catch {
      setMessages([...next, { role: 'assistant', content: 'Something went wrong. Please try again.' }])
    }
    setSending(false)
  }

  return (
    <div className="fixed bottom-5 right-5 z-40 flex flex-col items-end gap-3">
      {open && (
        <section
          id="assistant-widget-panel"
          aria-label="Assistant"
          className="w-80 sm:w-96 rounded-2xl border border-slate-200 bg-white shadow-2xl flex flex-col overflow-hidden"
          style={{ maxHeight: '70vh' }}
        >
          {/* Header */}
          <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-100 bg-gradient-to-r from-amber-50 to-white">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-amber-100 text-amber-700 shrink-0" aria-hidden="true">
              <ChefHat className="h-5 w-5" />
            </span>
            <div className="flex-1 min-w-0">
              <h2 className="text-sm font-semibold text-slate-900 leading-tight">ResourceHub assistant</h2>
              <p className="text-xs text-slate-600 flex items-center gap-1">
                <Sparkles className="w-3 h-3" aria-hidden="true" /> AI-powered
              </p>
            </div>
            <button
              type="button"
              onClick={close}
              aria-label="Close assistant"
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Messages */}
          <div ref={scrollRef} role="log" aria-live="polite" aria-label="Conversation" className="flex-1 overflow-y-auto px-4 py-3 space-y-3 min-h-0">
            <p className="rounded-xl border border-violet-200 bg-violet-50 p-3 text-xs text-slate-800">
              <strong>You&apos;re talking with AI, not a person.</strong> It can be wrong, and it isn&apos;t medical, legal
              or clinical advice. It doesn&apos;t know our listings: for services and products,{' '}
              <Link href="/search" className="font-medium text-violet-800 underline underline-offset-2">use Search</Link>, where they&apos;re checked.
            </p>
            {/* Intro */}
            <div className="flex gap-2 items-start">
              <span className="flex h-6 w-6 mt-0.5 items-center justify-center rounded-full bg-amber-100 text-amber-700 shrink-0 text-xs" aria-hidden="true">
                <ChefHat className="h-3.5 w-3.5" />
              </span>
              <p className="rounded-2xl rounded-tl-sm bg-amber-50 px-3 py-2 text-sm text-slate-800">{INTRO}</p>
            </div>

            {/* Starters */}
            {messages.length === 0 && (
              <div className="flex flex-wrap gap-2 pl-8">
                {STARTERS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => send(s)}
                    className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs text-amber-900 hover:bg-amber-100 transition-colors"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}

            {/* Conversation */}
            {messages.map((m, i) => (
              <div key={i} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                <div className={`flex gap-2 items-start w-full ${m.role === 'user' ? 'flex-row-reverse' : ''}`}>
                  {m.role === 'assistant' && (
                    <span className="flex h-6 w-6 mt-0.5 items-center justify-center rounded-full bg-amber-100 text-amber-700 shrink-0 text-xs" aria-hidden="true">
                      <ChefHat className="h-3.5 w-3.5" />
                    </span>
                  )}
                  <p
                    className={`rounded-2xl px-3 py-2 text-sm max-w-[85%] whitespace-pre-wrap ${
                      m.role === 'user'
                        ? 'rounded-tr-sm bg-violet-600 text-white'
                        : 'rounded-tl-sm bg-amber-50 text-slate-800'
                    }`}
                  >
                    {m.content}
                  </p>
                </div>
                {m.ai && <p className="mt-1 pl-8 text-xs text-slate-600">Written by AI · {m.ai.model}. It can be wrong: check anything important.</p>}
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

          {/* Input */}
          <form
            onSubmit={(e) => { e.preventDefault(); send(input) }}
            className="flex gap-2 px-3 py-3 border-t border-slate-100 bg-white"
          >
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask anything…"
              aria-label="Your message to the assistant"
              disabled={sending}
              className="flex-1 rounded-full border border-slate-300 px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!input.trim() || sending}
              aria-label="Send"
              className="rounded-full bg-violet-600 p-2 text-white hover:bg-violet-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
            </button>
          </form>
        </section>
      )}

      {/* Toggle button */}
      <button
        ref={toggleRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? 'Close assistant' : 'Open assistant'}
        aria-expanded={open}
        aria-controls={open ? 'assistant-widget-panel' : undefined}
        className="relative flex h-14 w-14 items-center justify-center rounded-full border-2 border-amber-200 bg-white shadow-lg hover:shadow-xl hover:border-amber-400 transition-all active:scale-95"
      >
        <ChefHat className="h-7 w-7 text-amber-700" aria-hidden="true" />
        <span className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-violet-600 text-white shadow-sm" aria-hidden="true">
          <Sparkles className="w-3 h-3" />
        </span>
      </button>
    </div>
  )
}
