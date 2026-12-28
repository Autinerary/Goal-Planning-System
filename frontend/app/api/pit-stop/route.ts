import { NextResponse } from 'next/server'
import { createServerSupabase } from '@/lib/supabase/server'
import { activePathRow } from '@/lib/activePath'
import { homePlace } from '@/lib/directoryAnswer'
import { hubSearch } from '@/lib/hubSearch'
import { pitPicks, planNeeds } from '@/lib/pitPicks'

export const dynamic = 'force-dynamic'

const answer = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })

/** The signed-in person's Pit Stop: ResourceHub listings matched to their plan (lib/pitPicks.ts). */
export async function GET() {
  const supabase = createServerSupabase()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || user.is_anonymous) return answer({ error: 'Sign in.' }, 401)
  try {
    // Their own rows only, through their own session.
    const plan = (await activePathRow(supabase, user.id))?.payload?.userProfile as { barrierTypes?: unknown; audience?: unknown } | undefined
    const needs = planNeeds(plan?.barrierTypes)
    const { data } = needs.length ? await supabase.from('profiles').select('location').eq('id', user.id).maybeSingle() : { data: null }
    // A plan made for a child gets children's listings too.
    const found = await pitPicks(hubSearch, needs, homePlace(data?.location), plan?.audience === 'child' ? 'child' : undefined)
    return answer({ owner: user.id, plan: Boolean(plan), ...found })
  } catch {
    return answer({ error: 'Unavailable' }, 503)
  }
}
