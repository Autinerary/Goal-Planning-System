import { NextResponse } from 'next/server'
import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { homeAfterSignInFor } from '@/lib/serviceHub'
import { cookies } from 'next/headers'
import { safeNextPath } from '@/lib/safeNext'

export async function GET(request: Request) {
  const requestUrl = new URL(request.url)
  const code = requestUrl.searchParams.get('code')
  const origin = requestUrl.origin
  // Where to go afterwards, for links the app asked for (changing your email
  // address on Your profile, or a page opened signed out before Google
  // sign-in). Only a page of this app: resolved the way the browser will,
  // so tab, newline and backslash tricks can't leave the site (lib/safeNext.ts).
  const next = safeNextPath(requestUrl.searchParams.get('next'))

  if (code) {
    const cookieStore = await cookies()
    
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          get(name: string) {
            return cookieStore.get(name)?.value
          },
          set(name: string, value: string, options: CookieOptions) {
            try {
              cookieStore.set({ name, value, ...options })
            } catch (error) {
              // Ignore - can be called from Server Component
            }
          },
          remove(name: string, options: CookieOptions) {
            try {
              cookieStore.set({ name, value: '', ...options })
            } catch (error) {
              // Ignore - can be called from Server Component
            }
          },
        },
      }
    )
    
    const { data, error } = await supabase.auth.exchangeCodeForSession(code)
    
    if (error) {
      console.error('Error exchanging code for session:', error)
      // A link opened on another device can't sign in here, but the change
      // it confirmed (a new email address) is done; go where it was headed.
      return NextResponse.redirect(`${origin}${next || '/login?error=auth_error'}`)
    }
    
    // Email confirmations and Google sign-ins both land here. Google does not
    // share a date of birth, so a new Google account answers that first
    // (the 18+ rule; setup cannot finish without it). Everyone else goes on
    // to setup, or to their Path if setup is done.
    if (data?.user) {
      const u = data.user
      const onboarded = u.user_metadata?.has_completed_onboarding === true
      if (!onboarded && !u.app_metadata?.date_of_birth && !u.user_metadata?.date_of_birth) {
        return NextResponse.redirect(`${origin}/auth/age`)
      }
      // Setup skipped for now (Riipen Labs, Group 33) goes to the app too. With nothing asked for, signing in lands
      // in ResourceHub, with the plan one click away (lib/serviceHub.ts, homeAfterSignInFor).
      const inApp = onboarded || u.user_metadata?.setup_skipped === true
      return NextResponse.redirect(`${origin}${inApp ? next || homeAfterSignInFor(u.user_metadata) : '/onboarding'}`)
    }
  }

  // Redirect to home page after successful authentication. With secure email
  // change, the first of the two links arrives here without a code.
  return NextResponse.redirect(`${origin}${next || '/'}`)
}
