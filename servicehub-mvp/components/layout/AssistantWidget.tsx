'use client'

import { useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { Send, X, Loader2, Sparkles, ChefHat } from 'lucide-react'
import { useAuth } from '@/lib/auth/AuthContext'

const HIDE_ON = ['/login', '/signup']

const INTRO = "Hi! I'm your ResourceHub assistant. Ask me anything about resources, Tidbits, or finding support."

const STARTERS = [
  'Help me find a resource for sensory sensitivities',
  'What makes a good Tidbit?',
  'How do I rate a resource?',
]

interface Msg {
  role: 'user' | 'assistant'
  content: string
}

export default function AssistantWidget() {
  const pathname = usePathname()
  // Auth is used only by the send handler (session token for the API proxy).
  const { user } = useAuth()

  const [mounted, setMounted] = useState(false)
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState<Msg[]>([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => { setMounted(true) }, [])
  useEffect(() => {
    if (open) {
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })
      setTimeout(() => inputRef.current?.focus(), 50)
    }
  }, [messages, open])

  if (!mounted) return null
  if (HIDE_ON.includes(pathname)) return null

  const send = async (text: string) => {
    const content = text.trim()
    if (!content || sending) return
    const next: Msg[] = [...messages, { role: 'user', content }]
    setMessages(next)
    setInput('')
    setSending(true)
    try {
      const res = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: next,
          context: `Page: ${pathname}`,
        }),
      })
      const data = await res.json().catch(() => null)
      setMessages([...next, { role: 'assistant', content: data?.reply || "Sorry, I couldn't respond just now. Try again." }])
    } catch {
      setMessages([...next, { role: 'assistant', content: 'Something went wrong. Please try again.' }])
    }
    setSending(false)
  }

  return (
    <div className="fixed bottom-5 right-5 z-[9999] flex flex-col items-end gap-3">
      {open && (
        <div
          className="w-80 sm:w-96 rounded-2xl border border-slate-200 bg-white shadow-2xl flex flex-col overflow-hidden"
          style={{ maxHeight: '70vh' }}
        >
          {/* Header */}
          <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-100 bg-gradient-to-r from-amber-50 to-white">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-amber-100 text-amber-700 shrink-0">
              <ChefHat className="h-5 w-5" />
            </span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-slate-900 leading-tight">ResourceHub assistant</p>
              <p className="text-xs text-slate-500 flex items-center gap-1">
                <Sparkles className="w-3 h-3" /> AI-powered
              </p>
            </div>
            <button
              onClick={() => setOpen(false)}
              aria-label="Close assistant"
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Messages */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-3 space-y-3 min-h-0">
            {/* Intro */}
            <div className="flex gap-2 items-start">
              <span className="flex h-6 w-6 mt-0.5 items-center justify-center rounded-full bg-amber-100 text-amber-700 shrink-0 text-xs">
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
              <div key={i} className={`flex gap-2 items-start ${m.role === 'user' ? 'flex-row-reverse' : ''}`}>
                {m.role === 'assistant' && (
                  <span className="flex h-6 w-6 mt-0.5 items-center justify-center rounded-full bg-amber-100 text-amber-700 shrink-0 text-xs">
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
            ))}

            {sending && (
              <div className="flex gap-2 items-center pl-8">
                <Loader2 className="w-4 h-4 animate-spin text-amber-500" />
                <span className="text-xs text-slate-500">Thinking…</span>
              </div>
            )}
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
              disabled={sending}
              className="flex-1 rounded-full border border-slate-300 px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!input.trim() || sending}
              aria-label="Send"
              className="rounded-full bg-violet-600 p-2 text-white hover:bg-violet-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}

      {/* Toggle button */}
      <button
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? 'Close assistant' : 'Open assistant'}
        className="relative flex h-14 w-14 items-center justify-center rounded-full border-2 border-amber-200 bg-white shadow-lg hover:shadow-xl hover:border-amber-400 transition-all active:scale-95"
      >
        <ChefHat className="h-7 w-7 text-amber-700" />
        <span className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-violet-600 text-white shadow-sm">
          <Sparkles className="w-3 h-3" />
        </span>
      </button>
    </div>
  )
}
