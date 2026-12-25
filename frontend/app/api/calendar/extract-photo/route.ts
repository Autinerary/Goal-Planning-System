import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabase } from '@/lib/supabase/server'
import { childWithoutAi, noAiFor, noAiRefusal } from '@/lib/noAiServer'
import { askCloudForJson, cloudAiReady } from '@/lib/cloudAi'

export const dynamic = 'force-dynamic'
export const maxDuration = 90

/**
 * POST /api/calendar/extract-photo — Odosa: "Extract info from pic /
 * Confirm via bullet points & allow you to edit".
 *
 * Sends the photo to our cloud model (lib/cloudAi.ts), which can read
 * pictures, and asks for structured JSON back. Nothing is added to the
 * calendar here — this only returns a list of candidates for the user to
 * review, edit, or discard client-side, per the "confirm & readjust"
 * requirement.
 */
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export async function POST(req: NextRequest) {
  const supabase = createServerSupabase()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign-in required' }, { status: 401 })
  // No-AI mode (lib/noAi.ts): this route only exists to send what they gave us to a model.
  if (await noAiFor(supabase, user.id)) return noAiRefusal()
  if (childWithoutAi(user)) return noAiRefusal('child')

  if (!cloudAiReady()) {
    return NextResponse.json({ error: 'Photo import isn’t set up yet.', code: 'no_api_key' }, { status: 503 })
  }

  let body: any
  try { body = await req.json() } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const imageDataUrl = String(body?.imageDataUrl || '')
  if (!imageDataUrl.startsWith('data:image/')) {
    return NextResponse.json({ error: 'Send a base64 image data URL.' }, { status: 400 })
  }
  // Vercel refuses request bodies over 4.5 MB before this code runs (a bare 413 the page couldn't read), so the
  // page shrinks photos first (PhotoScheduleImport) and anything still over about 4 MB is turned away here, in words.
  if (imageDataUrl.length > 4_000_000) {
    return NextResponse.json({ error: 'That image is too large. Try a tighter crop or a smaller photo.' }, { status: 413 })
  }

  const today = new Date()
  const prompt = `Today is ${today.toDateString()}. Look at this image of a schedule, planner page, ` +
    `whiteboard, or note. Extract every distinct event or task you can actually read. ` +
    `For each one return: name (string), date (ISO yyyy-mm-dd if a specific date is visible, else null), ` +
    `weekday (one of Sunday..Saturday if a day is written or a date lets you compute it, else null), ` +
    `time (HH:MM 24-hour if visible, else null), and confidence ("high"|"low") — "low" for anything you ` +
    `had to guess at rather than read directly. Do not invent events that are not visibly written down. ` +
    `Respond with ONLY a JSON array, no prose, shaped like: ` +
    `[{"name":"Dentist","date":"2026-09-12","weekday":"Saturday","time":"14:00","confidence":"high"}]`

  let items: any
  try {
    items = await askCloudForJson([{
      role: 'user',
      content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: imageDataUrl } }],
    }], 'list', { maxTokens: 1200, timeoutMs: 20_000, openaiModel: process.env.OPENAI_VISION_MODEL })
  } catch (e) {
    console.error('[calendar/extract-photo]', (e as Error).message)
    return NextResponse.json({ error: 'Couldn’t read that photo just now. Please try again in a minute.', code: 'vision_error' }, { status: 502 })
  }
  if (!Array.isArray(items)) {
    return NextResponse.json({ error: 'Could not read a schedule from that image.', code: 'unparseable' }, { status: 502 })
  }

  const events = items
    .filter((it) => it && typeof it.name === 'string' && it.name.trim())
    .slice(0, 20)
    .map((it, i) => {
      let weekday = typeof it.weekday === 'string' && WEEKDAYS.includes(it.weekday) ? it.weekday : null
      if (!weekday && typeof it.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(it.date)) {
        const d = new Date(it.date + 'T00:00:00')
        if (!isNaN(d.getTime())) weekday = WEEKDAYS[d.getDay()]
      }
      return {
        id: `photo_${Date.now()}_${i}`,
        name: String(it.name).slice(0, 120),
        date: typeof it.date === 'string' ? it.date : null,
        weekday,
        time: typeof it.time === 'string' && /^\d{2}:\d{2}$/.test(it.time) ? it.time : null,
        confidence: it.confidence === 'high' ? 'high' : 'low',
      }
    })

  return NextResponse.json({ events })
}
