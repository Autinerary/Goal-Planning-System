import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { childWithoutAi, noAiFor } from '@/lib/noAiServer'
import { childsAccount } from '@/lib/childAccount'
import { assistantResult } from '@/lib/assistantResult'
import { directoryAnswer, homePlace, narrows, readEarlier } from '@/lib/directoryAnswer'
import { GET as search } from '@/app/api/search/route'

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

// ResourceHub is a separate Vercel project. Its Vertex key powers sentence
// search, not chat. Keep chat on the same safety, privacy and quota path as Hurtle.
// Never infer an upstream from a request header, browser input or preview URL.
function chatBackend(): string | null {
  const official = process.env.VERCEL_ENV === 'production' &&
    process.env.VERCEL_PROJECT_PRODUCTION_URL === 'servicehub-six.vercel.app'
  const configured = process.env.BACKEND_URL?.trim() || process.env.NEXT_PUBLIC_API_URL?.trim() || process.env.API_URL?.trim()
  const base = configured || (official ? 'https://goal-planning-app-mup2.onrender.com' : '')
  try {
    const url = new URL(base)
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    if (url.username || url.password || url.search || url.hash || !/^\/(?:api\/?)?$/.test(url.pathname)) return null
    if (loopback && (process.env.VERCEL_ENV || process.env.NODE_ENV === 'production')) return null
    if (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) return null
    return url.origin
  } catch { return null }
}
const NO_AI = 'No-AI mode is on for this account, so the assistant is off. You can turn it back on in Settings.'

/** Whether the widget shows: signed in, not in No-AI mode, and not a child's account (lib/childAccount.ts; the backend
 *  refuses those itself, and still shows the crisis lines). Nothing is sent to a model. */
export async function GET() {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || user.is_anonymous) return NextResponse.json({ signedIn: false, noAi: false })
  return NextResponse.json({ signedIn: true, noAi: childWithoutAi(user) || await noAiFor(user.id) || childsAccount(user) },
    { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: NextRequest) {
  let body: { messages?: ChatMessage[]; context?: string; earlier?: unknown; afterLookup?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const messages: ChatMessage[] = (Array.isArray(body?.messages) ? body.messages : [])
    .filter(
      (m): m is ChatMessage =>
        !!m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim().length > 0
    )
    .slice(-12)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }))

  if (messages.length === 0 || messages.at(-1)?.role !== 'user') {
    return NextResponse.json({ error: 'Say something first.' }, { status: 400 })
  }

  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const owner = request.headers?.get('x-hurtle-owner')
  if (!user || user.is_anonymous || (owner && owner !== user.id)) return NextResponse.json({ error: 'Please sign in first.' }, { status: 401 })
  if (childsAccount(user)) return NextResponse.json({ noAi: true, childAccount: true })
  if (await noAiFor(user.id)) return NextResponse.json({ reply: NO_AI, noAi: true })

  const BACKEND = chatBackend()
  if (!BACKEND) return assistantResult('ResourceHub', 'configuration')

  try {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session?.access_token || session.user?.id !== user.id) {
      return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 })
    }
    const pathContext = typeof body.context === 'string' ? body.context.slice(0, 500) : ''
    const latest = messages[messages.length - 1]
    // A city, or “any free ones?”, right after a search: only looked up, and never a prompt for a model.
    const followUp = body.afterLookup === true && narrows(latest.content)

    const res = await fetch(`${BACKEND}/api/assistant/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      redirect: 'error',
      cache: 'no-store',
      body: JSON.stringify({ ...(followUp ? { messages: [latest], directory_only: true } : { messages, context: pathContext }),
        deadline_ms: Date.now() + 130_000 }),
      signal: AbortSignal.timeout(140_000),
    })

    return assistantResult('ResourceHub', res, async () => {
      const { data } = await supabase.from('profiles').select('location').eq('id', user.id).maybeSingle()
      return directoryAnswer({
        db: supabase, words: latest.content, earlier: readEarlier(body.earlier), home: homePlace(data?.location),
        // ResourceHub's own search, so the chat and the search page agree.
        search: async (params) => {
          const res = await search(new NextRequest(new URL(`/api/search?${new URLSearchParams(params)}`, request.url)))
          if (!res.ok) throw new Error('search')
          return res.json()
        },
      })
    })
  } catch {
    return assistantResult('ResourceHub', 'connection')
  }
}
