import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 150

interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

const BACKEND = (process.env.NEXT_PUBLIC_API_URL || process.env.BACKEND_URL || '').replace(/\/$/, '')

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

  if (!BACKEND) {
    return NextResponse.json({
      configured: false,
      reply: "I'm almost ready — the assistant backend isn't connected yet. Once it's set up I'll be able to help here.",
    })
  }

  try {
    const supabase = createClient()
    const { data: { session } } = await supabase.auth.getSession()
    const pathContext = typeof body.context === 'string' ? body.context : ''

    const res = await fetch(`${BACKEND}/api/assistant/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
      },
      body: JSON.stringify({ messages, context: pathContext }),
      signal: AbortSignal.timeout(140_000),
    })

    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      if (res.status === 429) {
        let message = 'You have reached the usage limit for now. Please try again shortly.'
        try {
          const parsed = JSON.parse(detail)
          if (typeof parsed?.detail === 'string') message = parsed.detail
        } catch { /* keep default */ }
        return NextResponse.json({ reply: message, rateLimited: true }, { status: 200 })
      }
      return NextResponse.json(
        { reply: "Sorry — I couldn't reach the assistant just now. Please try again in a moment.", failed: true },
        { status: 200 }
      )
    }

    const data = await res.json().catch(() => null)
    return NextResponse.json({
      reply: data?.reply || "I'm not sure how to answer that — could you tell me a bit more?",
    })
  } catch (err) {
    console.error('[assistant] proxy failed:', err)
    return NextResponse.json(
      { reply: 'Something went wrong reaching the assistant. Please try again.', failed: true },
      { status: 200 }
    )
  }
}
