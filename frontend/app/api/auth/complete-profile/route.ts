import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabase } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { birthDateState, computeAge, MIN_SIGNUP_AGE } from '@/lib/age'
import { TERMS_VERSION } from '@/lib/legal'

export const dynamic = 'force-dynamic'

/**
 * POST /api/auth/complete-profile  { dateOfBirth: 'YYYY-MM-DD', owner }
 *
 * Adds a date of birth to a signed-in account that has none: new Google
 * accounts (Google does not share it) and accounts made before the 18+ rule.
 * Stored where /api/auth/signup puts it (app_metadata, which only the server
 * can write and the backend checks, plus user_metadata and profiles).
 * Under 18: nothing is stored, and the answer is the same as at sign-up.
 * A date of birth that is already set cannot be changed here.
 */
export async function POST(req: NextRequest) {
  const supabase = createServerSupabase()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  let body: any
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  const dateOfBirth = typeof body?.dateOfBirth === 'string' ? body.dateOfBirth : ''

  if (!user.id || body?.owner !== user.id) {
    return NextResponse.json({ error: 'Account changed. Reload before continuing.' }, { status: 409 })
  }
  const state = birthDateState(user)
  if (state === 'managed' || user.is_anonymous || user.app_metadata?.provider === 'anonymous') {
    return NextResponse.json({ error: 'Use an independent adult account.' }, { status: 403 })
  }
  if (state !== 'missing') {
    // An interrupted first attempt may have saved an adult date. Never treat an
    // account change or a date needing review as a successful completion.
    return NextResponse.json({ error: 'Your date of birth is already saved.',
      ...(state === 'adult' && body?.owner === user.id && { code: 'already_saved', owner: user.id }),
    }, { status: 409, headers: { 'Cache-Control': 'private, no-store' } })
  }
  const age = computeAge(dateOfBirth)
  if (age === null) return NextResponse.json({ error: 'Please enter your date of birth.' }, { status: 400 })
  if (age < MIN_SIGNUP_AGE) {
    return NextResponse.json(
      {
        error: 'under_age',
        message: 'Sorry, Autinerary is only for people 18 or older right now. A parent or legal guardian can add you from their own account, on their Family page.',
      },
      { status: 403 }
    )
  }

  const admin = createAdminClient()
  const { data, error } = await admin.auth.admin.updateUserById(user.id, {
    app_metadata: { date_of_birth: dateOfBirth },
    user_metadata: { date_of_birth: dateOfBirth },
  })
  if (error || data?.user?.id !== user.id || data.user.app_metadata?.date_of_birth !== dateOfBirth) {
    console.error('[complete-profile] Could not confirm account update', error?.status)
    return NextResponse.json({ error: 'Could not save. Please try again.' }, { status: 500 })
  }

  try {
    await admin.from('profiles').upsert({ id: user.id, email: user.email, date_of_birth: dateOfBirth }, { onConflict: 'id' })
  } catch {
    /* non-fatal, as at sign-up */
  }
  // The terms, agreed to by continuing (STEP 79; nothing before the table exists).
  await admin.from('terms_acceptances').upsert({ user_id: user.id, version: TERMS_VERSION, via: 'signup' }, { onConflict: 'user_id,version', ignoreDuplicates: true })
  return NextResponse.json({ ok: true, owner: user.id }, { headers: { 'Cache-Control': 'no-store' } })
}
