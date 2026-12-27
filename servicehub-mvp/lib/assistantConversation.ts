import type { NextMove, SourceCard } from './chatLookup'
import { CRISIS_PATTERNS } from './crisisPatterns.js'

// Show help without waiting for the server. The usual authenticated safety
// check still runs and can also identify cases these narrow rules miss.
const crisis = CRISIS_PATTERNS.map(pattern => new RegExp(pattern, 'i'))
export function crisisIn(text: string) {
  // Small letters, no accents: as the server reads them (backend core/crisis_words.py, bare).
  const words = text.trim().replace(/[’‘ʼ]/g, "'").toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/œ/g, 'oe')
  return crisis.some(pattern => pattern.test(words))
}

/** The UI may show rules-only safety responses. Only complete model exchanges
 * can be sent back as context, never a failed attempt or its replacement. */
export type AssistantMessage = {
  role: 'user' | 'assistant'
  content: string
  ai?: { model: string }
  care?: boolean
  local?: boolean
  sources?: SourceCard[]
  next?: NextMove
}

export function conversationRequest(history: AssistantMessage[], question: string) {
  const prior = history.filter(m => !m.local).slice(-10)
  return [...prior.map(({ role, content }) => ({ role, content })), { role: 'user', content: question }]
}

type Answer = {
  reply?: unknown; model?: unknown; modelLabel?: unknown
  local?: boolean; sources?: SourceCard[]; next?: NextMove
  noAi?: boolean; childAccount?: boolean; failed?: boolean; configured?: boolean; rateLimited?: boolean
  safety?: { care?: boolean; dropped?: boolean }
}

export function conversationResult(status: number, data: Answer | null, question: string) {
  if (data?.childAccount) return { off: true, notice: 'Chat is off for accounts under 18. You can still use Search.' } as const
  if (data?.noAi) return { off: true, notice: 'No-AI mode is on. Chat is off.' } as const
  const reply = typeof data?.reply === 'string' ? data.reply.trim() : ''
  if (status < 200 || status >= 300 || data?.failed || data?.configured === false || data?.rateLimited || !reply) {
    const notice = status === 401 ? 'Please sign in again to use the assistant.' : status === 429 || data?.rateLimited
      ? 'Chat limit reached. Please try again later.' : 'AI chat is unavailable right now. Please try again.'
    return { off: false, notice } as const
  }
  const model = typeof data?.modelLabel === 'string' && data.modelLabel || (typeof data?.model === 'string' ? data.model : null)
  const userCare = crisisIn(question)
  const care = userCare || data?.safety?.care === true
  // Keep the original question and the entire care exchange out of later turns,
  // even if a model provided some of the reply. Retain honest AI attribution.
  const fixed = data?.local === true || data?.safety?.dropped === true
  const local = fixed || care
  const exchange: AssistantMessage[] = [
    { role: 'user', content: question, local, care: userCare },
    { role: 'assistant', content: reply, care: care && !userCare, local, ai: !fixed && model ? { model } : undefined,
      ...(data?.local && Array.isArray(data.sources) && { sources: data.sources }), ...(data?.local && data.next && { next: data.next }) },
  ]
  return { exchange }
}