import { createServerSupabase } from '@/lib/supabase/server'
import { directoryAnswer } from '@/lib/directoryAnswer'
import { hubSearch } from '@/lib/hubSearch'
import { scoutPicks } from '@/lib/scoutPicks'

// User-initiated Saved resources panel, also available without AI. No prompt
// or transcript is accepted, and no model is called.
export async function POST(req: Request) {
  const json = (body: object, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
  try {
    const db = createServerSupabase()
    const { data: { user } } = await db.auth.getUser()
    const focus = await req.json()
    if (!user || user.is_anonymous || user.id !== focus?.owner) return json({ error: 'Sign in again.' }, 401)
    const picks = await scoutPicks(db, user.id, focus)
    return json(await directoryAnswer({ db, search: hubSearch, words: '', picks }))
  } catch { return json({ error: 'Could not confirm this plan or its listings.' }, 503) }
}