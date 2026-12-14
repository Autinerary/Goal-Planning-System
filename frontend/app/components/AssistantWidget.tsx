'use client'

import { useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { Send, X, Loader2, Sparkles } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { usePreferences } from '../context/usePreferences'
import { useAgentPath } from '../context/AgentPathContext'
import { normalizeGamification } from '@/lib/gamification'
import { selectTodaysAnimal } from '@/lib/spiritAnimal'
import { ownLocalProfile } from '@/lib/personalData'
import { toLlmConfig } from '@/lib/modelPrefs'
import { withOwnModel, wordsFor } from '@/lib/ownModelRoute'
import { noAiOn } from '@/lib/noAi'
import { hiddenNotice, readSafety, type Safety } from '@/lib/aiSafety'
import AiNote from './AiNote'
import AiChatNotice from './AiChatNotice'
import CrisisLines from './CrisisLines'
import { useGroupLines } from './useGroupLines'

/**
 * The assistant, a tap away on every page (Preta, December 2026): the same chat as /assistant, through the same
 * route, so it gets the same care. Only for someone signed in (the assistant page is, and Autinerary is 18+), never
 * in No-AI mode (lib/noAi.ts), and not on /assistant itself. Each answer a model wrote carries its AI label, and the
 * crisis lines go under any answer the safety check thinks needs them (backend core/moderation.py).
 */
const HIDE_ON = ['/', '/login', '/signup', '/forgot-password', '/reset-password', '/auth/age', '/onboarding', '/checkin', '/assistant']

const INTRO = "Hi! I'm your assistant. Stuck on a goal or milestone? Ask me anything."

const STARTERS = [
  "I'm stuck on my current milestone",
  'Help me break a goal into steps',
  'I feel overwhelmed. Where do I start?',
]

interface Msg {
  role: 'user' | 'assistant'
  content: string
  /** An answer a model wrote: its name and what the safety check did. */
  ai?: { model: string | null; safety: Safety | null }
  /** Someone may be at risk: the crisis lines go under this answer. */
  care?: boolean
}

function buildContext(payload: any, userId: string | null): string {
  const parts: string[] = []
  const profile = typeof window === 'undefined' ? null : ownLocalProfile(userId)
  const up = payload?.userProfile || {}
  const goals = [...(up.goals || []), ...(profile?.goals || [])].filter((g: any) => typeof g === 'string' && g.trim())
  const norms = [...(up.barrierTypes || []), ...(profile?.barriers || [])].filter((b: any) => typeof b === 'string' && b.trim())
  if (goals.length) parts.push(`Goals: ${Array.from(new Set(goals)).slice(0, 6).join('; ')}`)
  if (norms.length) parts.push(`Norms: ${Array.from(new Set(norms)).slice(0, 8).join(', ')}`)
  return parts.join('\n')
}

/** The crisis lines, with the person's groups' own: mounted only under an answer that needs them, so their groups
 *  are looked up then, not on every page. */
function CareLines() {
  const groups = useGroupLines()
  return <CrisisLines heading="Talk to someone now" headingLevel={3} className="mt-2" groups={groups} reachOut />
}

export default function AssistantWidget() {
  const pathname = usePathname()
  const { supabaseUser } = useAuth()
  const { prefs } = usePreferences()
  const { payload } = useAgentPath()
  const userId = supabaseUser?.id || null

  const [mounted, setMounted] = useState(false)
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState<Msg[]>([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [context, setContext] = useState('')
  // "We hid the phone number in your message from the AI": until the next message.
  const [hidden, setHidden] = useState('')
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)

  useEffect(() => { setMounted(true) }, [])
  useEffect(() => setContext(buildContext(payload, userId)), [payload, userId])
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

  if (!mounted || !userId || noAiOn(prefs)) return null
  if (HIDE_ON.includes(pathname)) return null

  // Spirit animal
  const chosen = prefs.gamification ? normalizeGamification(prefs.gamification) : null
  const todaysAnimal = chosen ? selectTodaysAnimal(chosen.animals, chosen.mode, undefined) : null
  const animalImg = todaysAnimal?.animal?.type ? `/spirit-animals/${todaysAnimal.animal.type}.png` : '/spirit-animals/bunny.png'
  const animalAlt = todaysAnimal ? `${todaysAnimal.animal.type} assistant` : 'bunny assistant'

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
      const request = { messages: next.map(({ role, content }) => ({ role, content })), context }
      // On their own model when "Use my own model" is on; if it isn't ready, nothing is sent anywhere (ask: false).
      const data: any = await withOwnModel('assistant', request, async () => {
        const res = await fetch('/api/assistant/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...request, llm_config: toLlmConfig() }),
        })
        return res.json().catch(() => null)
      }, { ask: false })
      const reply = data?.reply || "Sorry, I couldn't respond just now. Try again."
      const safety = readSafety(data?.safety)
      const model = typeof data?.modelLabel === 'string' ? data.modelLabel : typeof data?.model === 'string' ? data.model : null
      // Labelled as AI only when a model wrote it: the crisis answer given without one is ours.
      setMessages([...next, { role: 'assistant', content: reply, care: !!safety?.care, ai: data?.reply && model ? { model, safety } : undefined }])
      setHidden(hiddenNotice(safety?.hidden ?? []))
    } catch (e) {
      setMessages([...next, { role: 'assistant', content: wordsFor(e, 'Something went wrong. Please try again.') }])
    }
    setSending(false)
  }

  return (
    <div className="fixed bottom-5 right-5 z-40 flex flex-col items-end gap-3">
      {/* Chat panel */}
      {open && (
        <section
          id="assistant-widget-panel"
          aria-label="Assistant"
          className="w-80 sm:w-96 rounded-2xl border border-slate-200 bg-white shadow-2xl flex flex-col overflow-hidden"
          style={{ maxHeight: '70vh' }}
        >
          {/* Header */}
          <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-100 bg-gradient-to-r from-indigo-50 to-white">
            <span className="keep-colors inline-flex shrink-0"><img src={animalImg} alt="" width={32} height={32} className="rounded-full border border-indigo-100" /></span>
            <div className="flex-1 min-w-0">
              <h2 className="text-sm font-semibold text-slate-900 leading-tight">Your assistant</h2>
              <p className="text-xs text-slate-600 flex items-center gap-1"><Sparkles className="w-3 h-3" aria-hidden="true" /> AI-powered</p>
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
            {/* That this is AI, once, as on /assistant (shared "seen" mark). */}
            <AiChatNotice />
            {/* Intro */}
            <div className="flex gap-2 items-start">
              <span className="keep-colors inline-flex mt-0.5 shrink-0"><img src={animalImg} alt="" width={24} height={24} className="rounded-full border border-indigo-100" /></span>
              <p className="rounded-2xl rounded-tl-sm bg-indigo-50 px-3 py-2 text-sm text-slate-800">{INTRO}</p>
            </div>

            {/* Starters — only before any messages */}
            {messages.length === 0 && (
              <div className="flex flex-wrap gap-2 pl-8">
                {STARTERS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => send(s)}
                    className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs text-indigo-800 hover:bg-indigo-100 transition-colors"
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
                    <span className="keep-colors inline-flex mt-0.5 shrink-0"><img src={animalImg} alt="" width={24} height={24} className="rounded-full border border-indigo-100" /></span>
                  )}
                  <p className={`rounded-2xl px-3 py-2 text-sm max-w-[85%] whitespace-pre-wrap ${
                    m.role === 'user'
                      ? 'rounded-tr-sm bg-indigo-600 text-white'
                      : 'rounded-tl-sm bg-indigo-50 text-slate-800'
                  }`}>
                    {m.content}
                  </p>
                </div>
                {m.ai && <AiNote source={{ model: m.ai.model }} safety={m.ai.safety} className="pl-8" />}
                {m.care && <div className="w-full"><CareLines /></div>}
              </div>
            ))}

            {sending && (
              <div className="flex gap-2 items-center pl-8">
                <Loader2 className="w-4 h-4 animate-spin text-indigo-500" aria-hidden="true" />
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
              className="flex-1 rounded-full border border-slate-300 px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400 disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!input.trim() || sending}
              aria-label="Send"
              className="rounded-full bg-indigo-600 p-2 text-white hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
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
        className="relative rounded-full border-2 border-indigo-200 bg-white shadow-lg hover:shadow-xl hover:border-indigo-400 transition-all active:scale-95"
        style={{ padding: 4 }}
      >
        <span className="keep-colors inline-flex">
          <img
            src={animalImg}
            alt={animalAlt}
            width={48}
            height={48}
            className="rounded-full"
          />
        </span>
        {/* Sparkle badge */}
        <span className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-white shadow-sm" aria-hidden="true">
          <Sparkles className="w-3 h-3" />
        </span>
      </button>
    </div>
  )
}
