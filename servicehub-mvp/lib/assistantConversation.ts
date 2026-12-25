/** The UI may show rules-only safety responses. Only complete model exchanges
 * can be sent back as context, never a failed attempt or its replacement. */
export type AssistantMessage = {
  role: 'user' | 'assistant'
  content: string
  ai?: { model: string }
  care?: boolean
  local?: boolean
}

export function conversationRequest(history: AssistantMessage[], question: string) {
  const prior = history.filter(m => !m.local).slice(-10)
  return [...prior.map(({ role, content }) => ({ role, content })), { role: 'user', content: question }]
}

type Answer = {
  reply?: unknown; model?: unknown; modelLabel?: unknown
  noAi?: boolean; failed?: boolean; configured?: boolean; rateLimited?: boolean
  safety?: { care?: boolean; dropped?: boolean }
}

export function conversationResult(status: number, data: Answer | null, question: string) {
  if (data?.noAi) return { off: true, notice: 'No-AI mode is on. Chat is off.' } as const
  const reply = typeof data?.reply === 'string' ? data.reply.trim() : ''
  if (status < 200 || status >= 300 || data?.failed || data?.configured === false || data?.rateLimited || !reply) {
    const notice = status === 401 ? 'Please sign in again to use the assistant.' : status === 429 || data?.rateLimited
      ? 'Chat limit reached. Please try again later.' : 'AI chat is unavailable right now. Please try again.'
    return { off: false, notice } as const
  }
  const model = typeof data?.modelLabel === 'string' && data.modelLabel || (typeof data?.model === 'string' ? data.model : null)
  const care = data?.safety?.care === true
  const local = data?.safety?.dropped === true || (care && !model)
  const exchange: AssistantMessage[] = [
    { role: 'user', content: question, local },
    { role: 'assistant', content: reply, care, local, ai: !local && model ? { model } : undefined },
  ]
  return { exchange }
}