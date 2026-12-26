'use client'

import { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef, ReactNode } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { homeAfterSignIn, hubReturnHref } from '@/lib/serviceHub'
import { isHalloween } from '@/lib/achievements'
import { birthDateState } from '@/lib/age'
import type { User as SupabaseUser } from '@supabase/supabase-js'
import { trackArea, trackDailyOpen } from '@/lib/funnel'
import { markSeenToday } from '@/lib/checkin'
import { claimBrowserFor, noSessionHere, releaseBrowser } from '@/lib/personalData'
import { wakeBackendThisSession } from '@/lib/wakeBackend'
import { afterSignInPath, loginHrefFor } from '@/lib/afterSignIn'

interface User {
  id: string
  email: string
  name?: string
  hasCompletedOnboarding: boolean
  /** Chose "Skip for now" in setup (Riipen Labs, Group 33: "Add a clear 'Skip
   *  Onboarding' option"): they can use the app without a plan, and the Path
   *  offers to make one. Saved on the account, like hasCompletedOnboarding. */
  skippedSetup?: boolean
  /** No date of birth yet (a new Google account, or one made before the 18+
   *  rule) and setup not finished: asked at /auth/age first. */
  needsDateOfBirth?: boolean
}

type SignupResult = { success: boolean; error?: string; owner?: string }

interface AuthContextType {
  user: User | null
  supabaseUser: SupabaseUser | null
  isLoading: boolean
  login: (email: string, password: string) => Promise<{ success: boolean; error?: string; user?: User }>
  loginAsGuest: () => Promise<{ success: boolean; error?: string }>
  signup: (email: string, password: string, name: string, dateOfBirth?: string) => Promise<SignupResult>
  logout: () => void
  completeOnboarding: (pathId: string) => Promise<void>
  /** Leave setup for now and go to the Path, without a plan. */
  skipSetup: (to?: 'path' | 'resources', href?: string) => Promise<void>
  fetchWithAuth: (url: string, options?: RequestInit) => Promise<Response> // 👈 Add this line
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

// '/start' is the guided "Start here", open to everyone (campaign links land there).
// The newsletter links, the weekly email's stop link and the choices in a
// reminder to finish setup work from an email, signed in or not (app/newsletter,
// app/emails), and so does stopping the first two weeks' emails. The starter
// kits for parents (app/kits) need no account. /go/servicehub only passes
// people on to ResourceHub, signed in or not, so setup never interrupts it.
// The terms, the newsletter's sign-up and Community's Choice (its vote comes
// from the newsletter) are for anyone too.
const publicRoutes = ['/', '/start', '/login', '/signup', '/forgot-password', '/reset-password', '/checkin', '/privacy', '/terms', '/newsletter', '/community-choice', '/spot-guides', '/petition', '/pricing', '/providers/survey', '/help', '/newsletter/confirm', '/newsletter/unsubscribe', '/emails/weekly-stop', '/emails/setup-reminder', '/emails/first-weeks', '/emails/requests-stop', '/go/servicehub',
  // Shared agents and models: someone given a private link may not have an account yet (they read it, then sign in to use it).
  '/agents/community', '/settings/models/community',
  // Who we are, the cookie and refund policies, deleting your data, credits, and "Stop these emails" from an email
  // (the compliance checklist, November 2026): for anyone, with or without an account.
  '/about', '/cookies', '/refunds', '/delete-my-data', '/credits', '/emails/stop',
  // What Autinerary does for parents (app/parents), December 2026.
  '/parents']
const isPublicRoute = (pathname: string) => publicRoutes.includes(pathname) || pathname === '/kits' || pathname.startsWith('/kits/')
const AGE_ROUTE = '/auth/age'

/** Supabase's sign-in errors, in plain words. */
function signInErrorMessage(error: { message?: string; status?: number } | null): string {
  const message = error?.message || ''
  if (error?.status === 429 || /rate limit|too many/i.test(message)) {
    return 'Too many sign-in attempts in a short time. Please wait a few minutes, then try again.'
  }
  if (/invalid login credentials/i.test(message)) {
    return 'That email and password don’t match. Check them and try again, or use “Forgot password?”.'
  }
  return message || 'Sign-in didn’t work. Please try again.'
}

function profileFromSupabase(su: SupabaseUser): User {
  const hasCompletedOnboarding = su.user_metadata?.has_completed_onboarding === true
  return {
    id: su.id,
    email: su.email || '',
    name: su.user_metadata?.full_name || su.user_metadata?.name || undefined,
    hasCompletedOnboarding,
    skippedSetup: !hasCompletedOnboarding && su.user_metadata?.setup_skipped === true,
    needsDateOfBirth: !hasCompletedOnboarding && birthDateState(su) === 'missing',
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [supabaseUser, setSupabaseUser] = useState<SupabaseUser | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const router = useRouter()
  const pathname = usePathname()
  const isInitRef = useRef(true)

  const supabase = useMemo(() => {
    try {
      return createClient()
    } catch {
      return null
    }
  }, [])

  // Helper function to make authenticated requests to backend/Next API routes
  const fetchWithAuth = useCallback(async (url: string, options: RequestInit = {}) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('access_token') : null
    const headers = new Headers(options.headers || {})
    
    if (token) {
      headers.set('Authorization', `Bearer ${token}`)
    }

    return fetch(url, {
      ...options,
      headers,
    })
  }, [])

  // Achievements (lib/achievements.ts): Spooky Season is opening Autinerary on Halloween, signed in, in the person's
  // own time zone. Most people stay signed in, so this goes by a visit, not by typing a password. It asks the server
  // only on 31 October, once per signed-in visit; every other day of the year it does nothing.
  const halloweenAsked = useRef<string | null>(null)
  useEffect(() => {
    const id = supabaseUser?.id
    if (!id || halloweenAsked.current === id) return
    let timeZone: string | undefined
    try { timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone } catch {}
    if (!isHalloween(timeZone)) return
    halloweenAsked.current = id
    void fetchWithAuth('/api/achievements/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ timeZone }),
    }).catch(() => {})
  }, [supabaseUser?.id, fetchWithAuth])

  useEffect(() => {
    // The placeholder backend login stored "mock_token" here. It is not a
    // session, but while it was set, signing out elsewhere (or a session
    // running out) left this browser looking signed in.
    try { if (localStorage.getItem('access_token') === 'mock_token') localStorage.removeItem('access_token') } catch {}
    // 1. Check if we have a locally stored custom session first
    const storedUser = typeof window !== 'undefined' ? localStorage.getItem('app_user') : null
    if (storedUser) {
      try {
        setUser(JSON.parse(storedUser))
      } catch (e) {
        localStorage.removeItem('app_user')
      }
    }

    if (!supabase) {
      setIsLoading(false)
      return
    }

    let cancelled = false
    const timeout = setTimeout(() => {
      if (isInitRef.current) {
        setIsLoading(false)
        isInitRef.current = false
      }
    }, 5000)

    async function init() {
      try {
        const { data: { session }, error } = await supabase!.auth.getSession()
        if (cancelled) return
        if (session?.user) {
          // Someone else's things in this browser are cleared before any page shows them (lib/personalData.ts).
          claimBrowserFor(session.user.id)
          setSupabaseUser(session.user)
          setUser(profileFromSupabase(session.user))
        } else {
          // No session at all (not a network error): the last person's words and answers go, as at sign-out,
          // unless they already went then, so what a visitor answers before signing up (Start here) is kept.
          if (!error) noSessionHere()
          // No session (signed out elsewhere, or it ran out): drop the copy
          // this page started from. Kept, it made the app act signed in:
          // sign-in sent a ResourceHub visitor straight back to ResourceHub
          // with no session, which sent them back here, round and round
          // (11 October 2026). The sign-in form shows instead.
          setSupabaseUser(null)
          setUser(null)
          try { localStorage.removeItem('app_user') } catch {}
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') console.error('Auth init error:', err)
      } finally {
        if (!cancelled) {
          setIsLoading(false)
          isInitRef.current = false
          clearTimeout(timeout)
        }
      }
    }

    init()

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event: any, session: any) => {
      if (isInitRef.current) return
      
      // Only clear user on SIGNED_OUT if we don't have a custom bearer token stored
      if (session?.user) {
        claimBrowserFor(session.user.id)
        setSupabaseUser(session.user)
        setUser(profileFromSupabase(session.user))
      } else if (event === 'SIGNED_OUT' && !localStorage.getItem('access_token')) {
        // Signed out (here, in another tab, or everywhere): their things leave this browser too.
        releaseBrowser()
        setSupabaseUser(null)
        setUser(null)
        localStorage.removeItem('app_user')
      }
      setIsLoading(false)
    })

    return () => {
      cancelled = true
      clearTimeout(timeout)
      subscription.unsubscribe()
    }
  }, [supabase])

  // Funnel: one "app_open" per day per signed-in browser, for the
  // returned-within-7-days measure; and the last-seen day the check-in email
  // uses to tell who has been away.
  useEffect(() => {
    if (!user) return
    trackDailyOpen()
    markSeenToday()
    // The backend sleeps when idle: wake it once per visit, so the Path, the Journal and the assistant don't wait
    // for it (lib/wakeBackend.ts).
    wakeBackendThisSession()
  }, [user])

  // Which parts of the app people use, once they have a path or chose to skip
  // making one (lib/funnel.ts; Riipen Labs, Group 5; Group 24's "time to first
  // resource" counts people who skipped straight to resources).
  useEffect(() => {
    if (!user?.hasCompletedOnboarding && !user?.skippedSetup) return
    trackArea(pathname, window.location.search)
  }, [user, pathname])

  // Redirect logic
  useEffect(() => {
    if (isLoading) return
    // A page that is not there (app/not-found.tsx) is shown to everyone as it
    // is: a mistyped link must not turn into a sign-in or setup page.
    if (document.documentElement.dataset.notFound === 'true') return
    const isPublic = isPublicRoute(pathname)
    const isOnboarding = pathname === '/onboarding'

    // replace, not push: a redirect that adds itself to the history made Back
    // land on the page that redirects again, a loop (Riipen Labs, Groups 31
    // and 32: "broken back-button loops").
    // Sent here by ResourceHub to sign in, but already signed in: go straight
    // back through the hand-off, set up or not (Riipen Labs, Group 24: "Secondary
    // login wall"). It used to do this only after setup, so anyone else saw the
    // sign-in form again.
    const hubBack = user && pathname === '/login' ? hubReturnHref(new URLSearchParams(window.location.search).get('returnTo')) : null
    if (hubBack) {
      window.location.replace(hubBack)
    } else if (!user && !isPublic && !isOnboarding && process.env.NEXT_PUBLIC_SKIP_AUTH !== 'true') {
      // The page asked for goes along, so signing in leads back to it (a link to a step, from an email or a
      // friend, used to end on the Path instead). Only this site's own pages (lib/afterSignIn.ts).
      router.replace(loginHrefFor(`${pathname}${window.location.search}${window.location.hash}`))
    } else if (user && user.needsDateOfBirth && !isPublic) {
      // The 18+ check: an account with no date of birth yet (a Google sign-up, say) answers it before setup.
      if (pathname !== AGE_ROUTE) router.replace(AGE_ROUTE)
    } else if (user && !user.hasCompletedOnboarding && !user.skippedSetup && !isOnboarding && !isPublic) {
      router.replace('/onboarding')
    } else if (user && (user.hasCompletedOnboarding || user.skippedSetup) && (pathname === '/login' || pathname === '/signup' || pathname === '/')) {
      const next = pathname === '/login' ? afterSignInPath(new URLSearchParams(window.location.search).get('next')) : null
      // Signing in lands in ResourceHub, with the plan one click away (lib/serviceHub.ts, homeAfterSignIn). The
      // front page while already signed in still opens the plan, as the installed app and bookmarks expect.
      const to = next || (pathname === '/' ? '/path' : homeAfterSignIn(user))
      if (to.startsWith('/go/')) window.location.replace(to)
      else router.replace(to)
    }
  }, [user, isLoading, pathname, router])

  const signup = useCallback(async (email: string, password: string, name: string, dateOfBirth?: string): Promise<SignupResult> => {
    if (!supabase) return { success: false, error: 'Auth not available' }

    try {
      const normalizedEmail = email.trim().toLowerCase()

      const res = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: normalizedEmail, password, name, dateOfBirth }),
      })
      const body = await res.json()
      if (!res.ok) return { success: false, error: body.message || body.error || 'Signup failed' }

      const { data: signedIn, error: signInErr } = await supabase.auth.signInWithPassword({ email: normalizedEmail, password })
      if (signInErr) return { success: false, error: signInErrorMessage(signInErr) }
      const owner = signedIn.user?.id
      if (!owner || owner !== body?.user?.id || signedIn.session?.user.id !== owner) {
        return { success: false, error: 'Could not confirm the new sign-in. Please sign in again.' }
      }
      // A new account never starts from the last person's setup draft (lib/personalData.ts).
      claimBrowserFor(owner)
      return { success: true, owner }
    } catch (err: any) {
      console.error('Signup error:', err)
      return { success: false, error: 'Network error during signup' }
    }
  }, [supabase])

  const loginAsGuest = useCallback(async (): Promise<{ success: boolean; error?: string }> => {
    if (!supabase) return { success: false, error: 'Auth not available' }
    try {
      const { data, error } = await supabase.auth.signInAnonymously()
      if (error || !data.user) return { success: false, error: error?.message || 'Could not start guest session' }
      // Skip onboarding so the guest lands on the Path, same as a returning user.
      await supabase.auth.updateUser({ data: { setup_skipped: true, setup_skipped_to: 'path' } })
      claimBrowserFor(data.user.id)
      const userProfile = { ...profileFromSupabase(data.user), skippedSetup: true }
      localStorage.setItem('app_user', JSON.stringify(userProfile))
      setSupabaseUser(data.user)
      setUser(userProfile)
      router.replace('/path')
      return { success: true }
    } catch (err: any) {
      return { success: false, error: 'Could not start guest session' }
    }
  }, [supabase, router])

  // Signs in straight from the browser. It used to post to /api/auth/login,
  // which asked the backend first (a placeholder that accepted any password
  // and returned "mock_token", stored below as if it were real) and, when the
  // backend was asleep, signed in again from the server. Every server-side
  // sign-in came from the same few hosting addresses, so a group signing in
  // together shared one Supabase limit and saw "Too many requests" (Riipen
  // Labs, Group 34); waiting on a sleeping backend also made signing in slow.
  const login = useCallback(async (email: string, password: string): Promise<{ success: boolean; error?: string; user?: User }> => {
    if (!supabase) return { success: false, error: 'Sign-in is not available right now. Please try again in a minute.' }
    try {
      const normalizedEmail = email.trim().toLowerCase()
      const { data, error } = await supabase.auth.signInWithPassword({ email: normalizedEmail, password })
      if (error || !data.user) return { success: false, error: signInErrorMessage(error) }

      // Another person's things left in this browser are cleared first (lib/personalData.ts).
      claimBrowserFor(data.user.id)
      localStorage.removeItem('access_token')
      const userProfile = profileFromSupabase(data.user)
      localStorage.setItem('app_user', JSON.stringify(userProfile))
      setSupabaseUser(data.user)
      setUser(userProfile)
      return { success: true, user: userProfile }
    } catch (err: any) {
      console.error('Login error:', err)
      return { success: false, error: 'Network error during login' }
    }
  }, [supabase])

  const logout = useCallback(async () => {
    try {
      if (supabase) await supabase.auth.signOut()
    } catch {}
    // Their setup draft, plan answers, preferences and the rest leave with them, so the next person to use this
    // browser starts clean (bug audit, 17 November 2026: it resumed the last person's setup).
    releaseBrowser()
    localStorage.removeItem('access_token')
    localStorage.removeItem('app_user')
    setUser(null)
    setSupabaseUser(null)
    router.push('/')
  }, [supabase, router])

  // `to`: where they went instead (Riipen Labs, Group 24: "Skip to Resources"),
  // kept for the funnel report; `href`: the page to open.
  const skipSetup = useCallback(async (to: 'path' | 'resources' = 'path', href = '/path') => {
    if (!user || !supabase) return
    const { data, error } = await supabase.auth.updateUser({ data: { setup_skipped: true, setup_skipped_to: to } })
    if (error || !data?.user) throw new Error(error?.message || 'Could not skip setup')
    setSupabaseUser(data.user)
    const next = profileFromSupabase(data.user)
    setUser(next)
    // The copy a page load starts from, so the next page doesn't send them
    // back to setup before the session is read.
    try { localStorage.setItem('app_user', JSON.stringify(next)) } catch {}
    router.replace(href)
  }, [user, supabase, router])

  // Saves that setup is finished. It throws when that couldn't be saved: the error used to be logged and ignored, so
  // the page cleared the setup draft and moved on, and the next visit sent the person back to an empty setup.
  const completeOnboarding = useCallback(async (pathId: string) => {
    if (!user) return

    if (supabase) {
      let saved: SupabaseUser | null = null
      try {
        const { data, error } = await supabase.auth.updateUser({
          data: { has_completed_onboarding: true, path_id: pathId },
        })
        if (error) console.error('Error saving onboarding status:', error)
        saved = error ? null : data?.user ?? null
      } catch (err) {
        console.error('Error saving onboarding status:', err)
      }
      if (!saved) throw Object.assign(new Error('Setup could not be marked as finished.'), { setupNotSaved: true })
      setSupabaseUser(saved)
      void fetch('/api/me/welcome', { method: 'POST' }).catch(() => {})
    }

    const updatedUser = { ...user, hasCompletedOnboarding: true }
    setUser(updatedUser)
    localStorage.setItem('app_user', JSON.stringify(updatedUser))
  }, [user, supabase])

  return (
    <AuthContext.Provider value={{ user, supabaseUser, isLoading, login, loginAsGuest, signup, logout, completeOnboarding, skipSetup, fetchWithAuth }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
