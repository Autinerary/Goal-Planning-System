import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabase } from '@/lib/supabase/server'
import { evaluateFirstAchievements, evaluateFriendAchievements, listAchievementUnlocks } from '@/lib/server/achievements'
import { isAdult } from '@/lib/age'
import { childsAccount } from '@/lib/childAccount'

async function getAuthenticatedSupabase(req: NextRequest) {
  const supabase = createServerSupabase()
  const { data: { user } } = await supabase.auth.getUser()
  if (user) return { supabase, user }

  const authHeader = req.headers.get('authorization')
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice(7)
    const { data: { user: tokenUser }, error } = await supabase.auth.getUser(token)
    if (!error && tokenUser) return { supabase: createServerSupabase(token), user: tokenUser }
  }
  return { supabase, user: null }
}

export async function GET(req: NextRequest) {
  const { supabase, user } = await getAuthenticatedSupabase(req)
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  try {
    const [friendCount] = await Promise.all([evaluateFriendAchievements(user.id), evaluateFirstAchievements(user.id)])
    const unlocks = await listAchievementUnlocks(user.id)
    // By the date of birth our server recorded, as for sharing a story in Path Market.
    const adult = !childsAccount(user) && isAdult(user.app_metadata?.date_of_birth)
    return NextResponse.json({ friendCount, unlocks, adult })
  } catch (error) {
    console.error('GET /api/achievements error:', error)
    return NextResponse.json({ error: 'Could not load achievements' }, { status: 500 })
  }
}
