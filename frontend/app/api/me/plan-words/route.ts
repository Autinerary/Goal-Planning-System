import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabase } from '@/lib/supabase/server'
import { childWithoutAi, noAiFor, noAiRefusal } from '@/lib/noAiServer'
import { askCloudForJson, cloudAiReady } from '@/lib/cloudAi'
import { withoutOtherPeople } from '@/lib/pathPrivacy'
import { askFor, canTranslateTo, usable } from '@/lib/planTranslate'
import { parts, planTexts, type Words } from '@/lib/planWords'
import { rateLimited, TOO_MANY_MESSAGE } from '@/lib/rateLimit'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * POST /api/me/plan-words { lang, texts } -> { words: { [english]: translation } }
 *
 * Steps of the caller's own plan in the language they read the app in (lib/planWords.ts). Only texts that are in
 * their plan are sent to our cloud model, and nothing is kept here: their browser keeps the answer. A text that
 * couldn't be translated is left out, and stays in English on the page.
 */
export async function POST(req: NextRequest) {
  const supabase = createServerSupabase()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign-in required' }, { status: 401 })
  // AI turned off (lib/noAi.ts), or an account for someone under 18: their plan isn't sent to a model.
  if (await noAiFor(supabase, user.id)) return noAiRefusal()
  if (childWithoutAi(user)) return noAiRefusal('child')
  if (!cloudAiReady()) return NextResponse.json({ error: 'Translation isn’t set up yet.' }, { status: 503 })

  const body = await req.json().catch(() => null) as { lang?: unknown; texts?: unknown } | null
  const lang = body?.lang
  if (!canTranslateTo(lang) || !Array.isArray(body?.texts)) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  if (rateLimited('plan-words', user.id, 30, 60 * 60_000)) return NextResponse.json({ error: TOO_MANY_MESSAGE }, { status: 429 })

  // The plan the app shows (app/api/me/path).
  const { data, error } = await supabase.from('user_paths').select('payload').eq('user_id', user.id)
    .order('is_active', { ascending: false }).order('updated_at', { ascending: false }).limit(1).maybeSingle()
  if (error) return NextResponse.json({ error: 'Your plan couldn’t be loaded just now.' }, { status: 503 })
  const theirs = new Set(planTexts(withoutOtherPeople(data?.payload || null)))
  const texts = [...new Set(body.texts as unknown[])].filter((text): text is string => typeof text === 'string' && theirs.has(text))
  const [now = []] = parts(texts)

  const answers = await Promise.all(parts(now, 20, 3000).map(async (some): Promise<Words> => {
    try {
      const letters = some.reduce((n, text) => n + text.length, 0)
      return usable(some, await askCloudForJson(askFor(some, lang), 'object', { maxTokens: 400 + letters, temperature: 0.2, timeoutMs: 20_000 }), lang)
    } catch (e) {
      console.error('[plan-words]', (e as Error).message)
      return {}
    }
  }))
  return NextResponse.json({ words: Object.assign({}, ...answers) })
}
