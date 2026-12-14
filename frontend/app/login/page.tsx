'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useAuth } from '../context/AuthContext'
import { Eye, EyeOff, LogIn, Loader2 } from 'lucide-react'
import GoogleSignIn from '../components/GoogleSignIn'
import { wakeBackend } from '@/lib/wakeBackend'
import { homeAfterSignIn, signInReturn } from '@/lib/serviceHub'
import { afterSignInPath } from '@/lib/afterSignIn'
import PublicDisplay from '../components/PublicDisplay'

export default function LoginPage() {
  const router = useRouter()
  const { login, loginAsGuest, isLoading } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  // After Your profile → Delete your account.
  const [deleted, setDeleted] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  
  // Check for return URL from ServiceHub (only store once to prevent redirect loops)
  useEffect(() => {
    // The Path loads from the backend, which sleeps when idle.
    wakeBackend()
    const params = new URLSearchParams(window.location.search)
    if (params.get('deleted') === '1') setDeleted(true)
    // ResourceHub's address, kept for this tab in case of a trip to "Forgot password?" and back. Each visit from
    // ResourceHub replaces it, and signing in uses it up (below).
    const returnTo = params.get('returnTo')
    if (returnTo) sessionStorage.setItem('returnTo', returnTo)
    sessionStorage.removeItem('returnTo_used')
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setIsSubmitting(true)

    const result = await login(email.trim().toLowerCase(), password)
    
    if (result.success) {
      // Back where they came from (lib/serviceHub.ts, signInReturn): ResourceHub through the hand-off, so it arrives
      // signed in, or a page of this app opened signed out; otherwise the Path. Only those: returnTo used to send
      // people to any address at all (lib/safeNext.ts). The kept address is used once.
      const kept = sessionStorage.getItem('returnTo')
      sessionStorage.removeItem('returnTo')
      sessionStorage.removeItem('returnTo_used')
      // Nothing asked for: ResourceHub for an account that is set up, setup for one that isn't (homeAfterSignIn).
      const to = signInReturn(window.location.search, kept) || afterSignInPath(kept) || homeAfterSignIn(result.user)
      // The hand-off page with a full load. Replace, so Back doesn't reopen the sign-in page.
      if (to.startsWith('/go/')) window.location.replace(to)
      else router.replace(to)
    } else {
      setError(result.error || 'Login failed. Please check your credentials.')
    }
    setIsSubmitting(false)
  }

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin" />
      </div>
    )
  }

  return (
    // The same layout as sign-up (Riipen Labs, Group 25): centred with
    // margins, which never cut off the top of a tall form the way flex
    // centring can, and one heading for the page (Group 27: consistent
    // headings).
    <div className="flex min-h-screen px-4 py-4 sm:py-8">
      <div className="m-auto w-full max-w-md">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-slate-700">
            <Link href="/" className="text-lg font-bold text-slate-900">Autinerary</Link>
            <span aria-hidden="true"> · </span>
            Your personalized path
          </p>
          <PublicDisplay />
        </div>

        {/* Login Card */}
        <div className="rounded-2xl p-5 sm:p-7 surface">
          <div className="mb-6">
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 flex items-center gap-2">
              <LogIn className="h-6 w-6 text-blue-600" aria-hidden="true" />
              Welcome back
            </h1>
            <p className="text-slate-700 text-sm mt-1">Sign in to continue your journey.</p>
          </div>

          {deleted && (
            <p role="status" className="mb-6 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
              Your account and everything in it have been deleted. Thank you for using Autinerary.
            </p>
          )}

          <GoogleSignIn label="Sign in with Google" />

          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Email */}
            <div>
              <label htmlFor="login-email" className="block text-sm font-medium text-slate-700 mb-2">
                Email
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full bg-white/60 border border-slate-300 rounded-lg px-4 py-3 text-slate-900 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-500 focus:border-transparent transition-all"
                placeholder="you@example.com"
                required
              />
            </div>

            {/* Password */}
            <div>
              <label htmlFor="login-password" className="block text-sm font-medium text-slate-700 mb-2">
                Password
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full bg-white/60 border border-slate-300 rounded-lg px-4 py-3 text-slate-900 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-500 focus:border-transparent transition-all pr-12"
                  placeholder="••••••••"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-600 hover:text-slate-900 transition-colors"
                >
                  {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
              {/* There was no way back in without ResourceHub (Riipen Labs, Group 34). */}
              <p className="mt-2 text-right text-sm">
                <Link href="/forgot-password" className="font-medium text-blue-700 underline-offset-2 underline">
                  Forgot password?
                </Link>
              </p>
            </div>

            {/* Error Message */}
            {error && (
              <div className="bg-red-500/10 border border-red-500/20 rounded-lg p-3 text-red-600 text-sm">
                {error}
              </div>
            )}

            {/* Submit Button */}
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 hover:from-cyan-600 hover:to-blue-600 text-white font-semibold py-3 rounded-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  Signing in...
                </>
              ) : (
                'Sign In'
              )}
            </button>

            {/* Guest mode works only with NEXT_PUBLIC_SKIP_AUTH=true (local development); on the live site the
                age page needs an account, so the button only led back to this form. */}
            {process.env.NEXT_PUBLIC_SKIP_AUTH === 'true' && (
              <button
                type="button"
                onClick={() => router.push('/auth/age')}
                className="w-full border border-slate-300 hover:border-slate-400 text-slate-700 hover:text-slate-900 font-semibold py-3 rounded-lg transition-all flex items-center justify-center gap-2"
              >
                Continue as guest
              </button>
            )}
          </form>

          {/* Sign Up Link */}
          <p className="text-center text-slate-600 mt-6">
            Don't have an account?{' '}
            <Link 
              href="/signup" 
              className="text-blue-600 hover:text-blue-700 font-medium transition-colors"
            >
              Create one
            </Link>
          </p>
        </div>

        {/*
          This line sits outside the white card, directly on the cloud
          photo background, so its contrast depends on which patch of sky
          happens to be behind it -- text-slate-500 washed out against the
          lighter parts. A tester flagged it as too light. Everything else
          on this page sits on solid white inside the card and was fine;
          this was the one line exposed to the raw background.

          Fixed the same way other hints over this background already are
          (see the .surface-veil pattern from the design pass): a small
          opaque chip guarantees contrast no matter what the photo behind
          it looks like, and text-slate-700 on it clears AA with room to
          spare rather than sitting right at the edge.
        */}
        <div className="mt-6 flex justify-center">
          <p className="surface-veil rounded-full px-4 py-2 text-sm text-slate-700">
            💡 <strong>First time?</strong> Click &quot;Create one&quot; to sign up.
          </p>
        </div>
      </div>
    </div>
  )
}
