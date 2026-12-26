import { NextRequest, NextResponse } from 'next/server'
import { noAiHere } from '@/lib/noAiServer'
import { askCloud, cloudAiReady } from '@/lib/cloudAi'
import { HELP_SYSTEM } from '@/lib/helpKnowledge'
import { ipHash } from '@/lib/newsletter'
import { HELP_CARE_REPLY, crisisIn } from '@/lib/aiSafety'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const PER_HOUR = 30
const seen = new Map<string, number[]>()

/**
 * POST /api/help/chat { messages: [{role, content}] }: the help chat (the
 * products round's planning note, Goal 11), answering from lib/helpKnowledge.ts
 * only, through our cloud model (lib/cloudAi.ts). Nothing is saved; a scrambled
 * network address limits floods (30 questions an hour per server).
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const messages = (Array.isArray(body?.messages) ? body.messages : [])
    .filter((m: any) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-8)
    .map((m: any) => ({ role: m.role, content: String(m.content).slice(0, 1500) }))
  const last = messages.at(-1)
  if (last?.role !== 'user') return NextResponse.json({ error: 'Ask a question first.' }, { status: 400 })
  // Rules-only care must work even without a configured model or remaining quota.
  if (crisisIn(last.content)) return NextResponse.json({ reply: HELP_CARE_REPLY, crisis: true }, { headers: { 'Cache-Control': 'no-store' } })
  if (!cloudAiReady()) return NextResponse.json({ local: true, reply: 'The help chat isn’t set up yet. Please email heydevs@autinerary.ca.' })
  const who = ipHash(req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip')) || 'unknown'
  const now = Date.now()
  const recent = (seen.get(who) || []).filter((t) => now - t < 3_600_000)
  if (recent.length >= PER_HOUR) return NextResponse.json({ reply: 'That’s a lot of questions in an hour. Please try again later, or email heydevs@autinerary.ca.' }, { status: 429 })
  seen.set(who, [...recent, now])
  if (seen.size > 5000) seen.clear()

  // No-AI mode (lib/noAi.ts), or a child's account (lib/childAccount.ts): the question isn't sent to a model. The
  // crisis answer above is word rules, and stays.
  const off = await noAiHere()
  if (off) return NextResponse.json({ reply: `${off === 'child' ? 'The help chat is AI, and AI answers aren’t available on accounts for people under 18.' : 'No-AI mode is on, so the help chat can’t answer.'} Every answer is on the Help page in words, and a person answers heydevs@autinerary.ca.`, noAi: true })

  try {
    // Start fresh after a crisis exchange, even when an old browser submits it as history.
    let start = 0
    for (let i = 0; i < messages.length - 1; i++) {
      if (messages[i].role === 'user' && crisisIn(messages[i].content)) start = i + 1
    }
    while (messages[start].role !== 'user') start++
    const reply = await askCloud([{ role: 'system', content: HELP_SYSTEM }, ...messages.slice(start)],
      { maxTokens: 350, temperature: 0.2, timeoutMs: 10_000, openaiModel: process.env.OPENAI_HELP_MODEL })
    return NextResponse.json(reply ? { reply } : { local: true, reply: 'I’m not sure. Please email heydevs@autinerary.ca.' })
  } catch {
    console.error('[help-chat] unavailable')
    return NextResponse.json({ reply: 'The help chat can’t answer just now. Please try again, or email heydevs@autinerary.ca.' }, { status: 502 })
  }
}
