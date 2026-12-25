import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { childWithoutAi, noAiFor } from '@/lib/noAiServer'
import { assistantResult } from '@/lib/assistantResult'

export const dynamic = 'force-dynamic'
export const maxDuration = 150

/**
 * ResourceHub's assistant (components/layout/AssistantWidget; Preta, December 2026): the app's assistant (backend
 * /api/assistant/chat), with the same safety check, limits and crisis lines. For someone signed in only, as in the app
 * (Autinerary is 18+, and the backend would otherwise answer anyone), and never in No-AI mode: then nothing they type
 * goes further than here (lib/noAiServer.ts; the backend refuses too, core/no_ai.py).
 */

interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

const BACKEND = (process.env.NEXT_PUBLIC_API_URL || process.env.BACKEND_URL || '').replace(/\/$/, '')
const NO_AI = 'No-AI mode is on for this account, so the assistant is off. You can turn it back on in Settings.'

/** Whether the widget shows: signed in, not in No-AI mode, and not a child's account (lib/childAccount.ts; the backend
 *  refuses those itself, and still shows the crisis lines). Nothing is sent to a model. */
export async function GET() {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ signedIn: false, noAi: false })
  return NextResponse.json({ signedIn: true, noAi: childWithoutAi(user) || await noAiFor(user.id) })
}

export async function POST(request: NextRequest) {
  let body: { messages?: ChatMessage[]; context?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const messages: ChatMessage[] = (Array.isArray(body.messages) ? body.messages : [])
    .filter(
      (m): m is ChatMessage =>
        !!m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim().length > 0
    )
    .slice(-12)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }))

  if (messages.length === 0) {
    return NextResponse.json({ error: 'Say something first.' }, { status: 400 })
  }

  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Please sign in first.' }, { status: 401 })
  if (await noAiFor(user.id)) return NextResponse.json({ reply: NO_AI, noAi: true })

  if (!BACKEND) return assistantResult('ResourceHub', 'configuration')

  try {
    const { data: { session } } = await supabase.auth.getSession()
    const pathContext = typeof body.context === 'string' ? body.context.slice(0, 500) : ''

    const res = await fetch(`${BACKEND}/api/assistant/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
      },
      body: JSON.stringify({ messages, context: pathContext, deadline_ms: Date.now() + 130_000 }),
      signal: AbortSignal.timeout(140_000),
    })

    return assistantResult('ResourceHub', res)
  } catch {
    return assistantResult('ResourceHub', 'connection')
  }
}
