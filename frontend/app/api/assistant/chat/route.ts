import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabase } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { birthDateState, isAdult } from '@/lib/age'
import { noAiFor } from '@/lib/noAiServer'
import { aboutMeForAssistant } from '@/lib/aboutMe'
import { assistantResult } from '@/lib/assistantResult'
import { childsAccount } from '@/lib/childAccount'
import { directoryAnswer, homePlace, narrows, readEarlier } from '@/lib/directoryAnswer'
import { hubSearch } from '@/lib/hubSearch'
import { storiesForMix } from '@/lib/mixStories'
import { othersAnswer, type Looked } from '@/lib/othersAnswer'
import { scoutPicks, type Focus } from '@/lib/scoutPicks'

// Proxies at request time (never prerendered).
export const dynamic = 'force-dynamic'
// Long enough for the backend to wake from sleep (it can take over a minute) and then answer.
export const maxDuration = 150

/**
 * POST /api/assistant/chat — proxies the chat to the FastAPI backend's
 * /api/assistant/chat, so the assistant uses the same LLM (model/config) as the
 * agent orchestrator and can be enriched with the user's full path context.
 * No faked replies: if the backend URL isn't configured, we say so honestly.
 */

interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

const BACKEND = (process.env.NEXT_PUBLIC_API_URL || process.env.BACKEND_URL || '').replace(/\/$/, '')

export async function POST(request: NextRequest) {
  let body: { messages?: ChatMessage[]; context?: string; llm_config?: unknown; agent?: unknown; focus?: Focus; owner?: string; earlier?: unknown; afterLookup?: unknown; searchAction?: unknown; step?: unknown; stories?: unknown }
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

  if (!messages.length || messages[messages.length - 1]?.role !== 'user') {
    return NextResponse.json({ error: 'Say something first.' }, { status: 400 })
  }

  if (!BACKEND) return assistantResult('Hurtle', 'configuration')

  try {
    // Forwarded so the backend can attribute usage to a verified account. Read
    // from the auth cookie here rather than trusting anything the browser sent.
    const supabase = createServerSupabase()
    const { data: { user } } = await supabase.auth.getUser()
    const {
      data: { session },
    } = await supabase.auth.getSession()
    if ((user || session || body.focus || body.owner !== undefined) && (!user || !session?.access_token || session.user?.id !== user.id ||
      (body.owner !== undefined && (user.is_anonymous || body.owner !== user.id)) ||
        (body.focus && (body.focus.owner !== user.id || user.is_anonymous)))) {
      return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 })
    }
    if (user && childsAccount(user)) return NextResponse.json({ noAi: true, childAccount: true })

    // About me, only when its owner turned on "Share with the assistant"
    // (app/about-me). Read here from their own row, never from the browser.
    // It goes first: the backend keeps the first 2,000 characters of context.
    // One of the person's own agents (app/agents): its name, purpose, instructions and lens, checked here. It sees only
    // what its owner allowed (the context the browser built), so About me isn't added for it.
    const agent = agentSpec(body.agent)
    let aboutMe = ''
    // "Words we use" (Settings; Riipen Labs, Group 15): identity-first or
    // person-first, read from their own row like About me.
    let languageStyle: string | null = null
    // No-AI mode (lib/noAi.ts): what they typed goes no further. The backend refuses too (core/no_ai.py).
    if (user && await noAiFor(supabase, user.id)) {
      return NextResponse.json({ reply: 'No-AI mode is on, so the assistant is off. You can turn it back on in Settings.', noAi: true })
    }
    const latest = messages[messages.length - 1]
    // A city, “any free ones?” or a confirmed category button: only looked up, never a prompt for a model.
    const followUp = Boolean(user) && ((body.afterLookup === true && narrows(latest.content)) ||
      (body.searchAction === true && /^Find (?:a (?:support group|therapist|doctor|walk-in clinic)|an assessment)$/.test(latest.content)))
    if (user && !agent && !followUp) {
      const { data: row } = await supabase.from('profiles').select('aboutMe:preferences->aboutMe, languageStyle:preferences->>languageStyle').eq('id', user.id).maybeSingle()
      aboutMe = aboutMeForAssistant((row as { aboutMe?: any } | null)?.aboutMe)
      const style = (row as { languageStyle?: string | null } | null)?.languageStyle
      languageStyle = style === 'identity' || style === 'person' ? style : null
    }
    const pathContext = typeof body.context === 'string' ? body.context : ''

    const res = await fetch(`${BACKEND}/api/assistant/chat`, {
      method: 'POST',
      redirect: 'error',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        ...(session?.access_token
          ? { Authorization: `Bearer ${session.access_token}` }
          : {}),
      },
      body: JSON.stringify({
        messages: followUp ? [latest] : messages,
        deadline_ms: Date.now() + 130_000, // leave time for the response and availability alert
        ...(followUp ? { directory_only: true } : { context: [aboutMe, pathContext].filter(Boolean).join('\n\n') }),
        llm_config: body.llm_config ?? null,
        language_style: languageStyle,
        ...(agent && !followUp ? { agent } : {}),
      }),
      // The backend sleeps when idle, and waking it took over 60 s on 17 Nov 2026, before the model and the two
      // safety checks run. 75 s gave up on cold first messages that the backend then finished (and billed).
      signal: AbortSignal.timeout(140_000),
    })

    // Listings are public, so anyone can look one up. Saved picks and a saved place are the person's own.
    return assistantResult('Hurtle', res, async () => {
      const member = user && !user.is_anonymous ? user.id : null
      const [picks, home] = await Promise.all([
        member && body.focus ? scoutPicks(supabase, member, body.focus) : undefined,
        member ? supabase.from('profiles').select('location').eq('id', member).maybeSingle().then(({ data }) => homePlace(data?.location)) : undefined,
      ])
      return directoryAnswer({ db: supabase, search: hubSearch, words: latest.content, earlier: readEarlier(body.earlier), picks, home })
    }, body.stories !== true ? undefined : async () => {
      // “What worked for others?”: the Path's matched stories, for signed-in adults. Nothing here goes to a model.
      // Only for a chat that can show them: the others get the words saying where stories are.
      const member = user && !user.is_anonymous && user.app_metadata?.provider !== 'anonymous' ? user : null
      const looked: Looked = !member ? 'visitor'
        : isAdult(member.app_metadata?.date_of_birth) ? await storiesForMix(createAdminClient(), member.id).catch(() => 'unavailable' as const)
        : birthDateState(member) === 'missing' ? 'no-birth-date' : 'not-adult'
      return othersAnswer(looked, latest.content, readEarlier(body.earlier), typeof body.step === 'string' ? body.step.slice(0, 200) : undefined)
    })
  } catch {
    return assistantResult('Hurtle', 'connection')
  }
}

/** An agent from the browser, cut to the backend's limits, or null. */
function agentSpec(raw: unknown): { name: string; purpose: string; instructions: string; lens: string[] } | null {
  if (!raw || typeof raw !== 'object') return null
  const a = raw as Record<string, unknown>
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
  const name = text(a.name, 60)
  if (name.length < 2) return null
  return {
    name,
    purpose: text(a.purpose, 200),
    instructions: text(a.instructions, 2000),
    lens: (Array.isArray(a.lens) ? a.lens : []).filter((t): t is string => typeof t === 'string').map((t) => t.slice(0, 40)).slice(0, 6),
  }
}
