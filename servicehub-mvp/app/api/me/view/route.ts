import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { VIEW_COOKIE, cleanView, parentViewWanted, viewFor, type HubView } from '@/lib/parentView'

export const dynamic = 'force-dynamic'

const YEAR = 60 * 60 * 24 * 365

/** The signed-in person's role and the app's preferences, or null signed out. */
async function wantedFor(): Promise<boolean | null> {
  const supabase = createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null
  const { data } = await supabase.from('profiles').select('role, preferences').eq('id', user.id).maybeSingle()
  return parentViewWanted(data?.role, data?.preferences)
}

/** Answers with the view, and keeps the cookie the pages read in step with it. */
function answer(view: HubView | null, wanted: boolean, signedIn: boolean) {
  const response = NextResponse.json({ signedIn, wanted, view })
  // Read by the page before its first paint (VIEW_SCRIPT), so it is not httpOnly. It is a layout choice only.
  if (view) response.cookies.set({ name: VIEW_COOKIE, value: view, path: '/', maxAge: YEAR, sameSite: 'lax' })
  else response.cookies.delete(VIEW_COOKIE)
  return response
}

/**
 * GET /api/me/view
 *
 * Which ResourceHub this person sees (lib/parentView.ts): "parent" for the
 * parent view, "all" for a parent who chose to see everything, or null. Read
 * from their role and the app's preferences each time, so a change made in
 * the app's Settings shows here on the next visit.
 */
export async function GET(request: NextRequest) {
  const wanted = await wantedFor()
  if (wanted === null) return answer(null, false, false)
  return answer(viewFor(wanted, request.cookies.get(VIEW_COOKIE)?.value), wanted, true)
}

/**
 * POST /api/me/view  { view: 'all' | 'parent' }
 *
 * "Show all of ResourceHub", and back. Kept in this browser's cookie; the
 * switch that turns the parent view off for the account is in the app's
 * Settings. Someone who isn't a parent has no view to choose.
 */
export async function POST(request: NextRequest) {
  const wanted = await wantedFor()
  if (wanted === null) return NextResponse.json({ error: 'Please sign in first.' }, { status: 401 })
  let body: any
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  const asked = cleanView(body?.view)
  if (!asked) return NextResponse.json({ error: 'Choose "parent" or "all".' }, { status: 400 })
  return answer(viewFor(wanted, asked), wanted, true)
}
