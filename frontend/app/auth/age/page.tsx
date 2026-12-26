'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { Loader2 } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { createClient } from '@/lib/supabase/client'
import { birthDateState, computeAge, MIN_SIGNUP_AGE } from '@/lib/age'
import { dateKey } from '@/lib/dayTheme'
import { track } from '@/lib/funnel'
import { PRICE_RESEARCH_ON, sendSignupPrice, signupWindow, type PriceDraft } from '@/lib/signupPrice'
import { SignupPrice } from '../../components/SignupPrice'
import PublicLanguage from '../../components/PublicLanguage'

/**
 * One question before setup for accounts without a date of birth: new Google
 * accounts (Google does not share it) and accounts made before the 18+ rule.
 * Setup cannot finish without it, so AuthContext sends those accounts here.
 */
export default function DateOfBirthPage() {
  const { supabaseUser } = useAuth()
  return <DateForm key={supabaseUser?.id ?? 'guest'} />
}

function DateForm() {
  const { user, supabaseUser, isLoading, logout } = useAuth()
  const [dob, setDob] = useState('')
  const [price, setPrice] = useState<PriceDraft>(null)
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
  const [status, setStatus] = useState<'idle' | 'saving' | 'under_age' | 'error'>('idle')
  const [error, setError] = useState('')

  const dobAge = dob ? computeAge(dob) : null
  const underAge = status === 'under_age' || (dobAge !== null && dobAge < MIN_SIGNUP_AGE)
  const owner = supabaseUser?.id
  const newGoogle = !!supabaseUser && user?.id === owner && !user?.hasCompletedOnboarding && !user?.skippedSetup &&
    !supabaseUser.is_anonymous && supabaseUser.app_metadata?.provider === 'google' &&
    birthDateState(supabaseUser) === 'missing' && signupWindow(supabaseUser.created_at)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (pending.current) return
    setError('')
    if (computeAge(dob) === null) {
      setStatus('error')
      setError('Please enter your date of birth.')
      return
    }
    if (computeAge(dob)! < MIN_SIGNUP_AGE) {
      setStatus('under_age')
      return
    }
    // Guest mode: skip saving to Supabase and go straight to the app.
    if (process.env.NEXT_PUBLIC_SKIP_AUTH === 'true' && !user) {
      window.location.assign('/path')
      return
    }
    if (!owner || user?.id !== owner) {
      setStatus('error')
      setError('Account changed. Reload before continuing.')
      return
    }
    const controller = new AbortController()
    pending.current = controller
    setStatus('saving')
    try {
      const res = await fetch('/api/auth/complete-profile', {
        method: 'POST', signal: controller.signal, cache: 'no-store', redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dateOfBirth: dob, owner }),
      })
      const body = await res.json().catch(() => null)
      if (controller.signal.aborted) return
      if (res.status === 403 && body?.error === 'under_age') {
        setStatus('under_age')
        setPrice(null)
        return
      }
      const saved = res.ok && body?.ok === true && body.owner === owner
      const alreadySaved = res.status === 409 && body?.code === 'already_saved' && body.owner === owner
      if (!saved && !alreadySaved) {
        setStatus('error')
        setError(res.status === 409 ? 'Your account changed or a date is already saved. Check your profile before retrying.' : 'Could not save. Please try again.')
        return
      }
      if (saved && newGoogle) {
        void sendSignupPrice(owner, price)
        track('signup_complete')
      }
      setPrice(null)
      setDob('')
      // Pick up the saved date of birth in this browser's session, then
      // start setup with a fresh load.
      await createClient().auth.refreshSession().catch(() => {})
      if (!controller.signal.aborted) window.location.assign('/onboarding')
    } catch {
      if (controller.signal.aborted) return
      setStatus('error')
      setError('Could not reach the server. Please try again.')
    } finally {
      pending.current = null
    }
  }

  const skipAuth = process.env.NEXT_PUBLIC_SKIP_AUTH === 'true'

  if (isLoading || (!user && !skipAuth)) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin" aria-label="Loading" />
      </div>
    )
  }

  return (
    <div className="flex min-h-screen p-4">
      <div className="m-auto w-full min-w-0 max-w-md">
        <p className="mb-6 text-center text-3xl font-bold text-slate-900">Autinerary</p>
        <PublicLanguage />
        <form onSubmit={onSubmit} className="surface rounded-2xl p-4 sm:p-8">
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 mb-2">Confirm your age</h1>
          <p className="mb-6 text-sm text-slate-700">
            {user?.name && <bdi translate="no" className="block break-words">{user.name}</bdi>}
            You need to be at least 18 to create your own account. We use your date of birth to check your age.{' '}
            <Link href="/privacy" className="font-medium text-indigo-800 underline underline-offset-2">Privacy</Link>
          </p>

          <label htmlFor="dob" className="mb-2 block text-sm font-medium text-slate-800">
            Date of birth
          </label>
          <input
            id="dob"
            type="date"
            disabled={status === 'saving'}
            autoComplete="off"
            value={dob}
            max={dateKey()}
            onChange={(e) => {
              setDob(e.target.value)
              setPrice(null)
              if (status !== 'saving') setStatus('idle')
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-slate-900 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-purple-500"
            required
          />

          {underAge && (
            <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="alert">
              <p className="mb-0.5 font-semibold">Under 18?</p>
              <p>
                You can’t create your own account yet. A parent or guardian with an account can add you and set things up
                for you from their <strong>Family</strong> page.
              </p>
            </div>
          )}
          {PRICE_RESEARCH_ON && newGoogle && dobAge !== null && !underAge && (
            <SignupPrice draft={price} change={setPrice} disabled={status === 'saving'} />
          )}
          {status === 'error' && error && (
            <p className="mt-3 text-sm text-red-700" role="alert">{error}</p>
          )}

          <button
            type="submit"
            disabled={status === 'saving' || underAge || !dob}
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-700 py-3 font-semibold text-white hover:bg-indigo-800 disabled:bg-slate-200 disabled:text-slate-700"
          >
            {status === 'saving' ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                Saving…
              </>
            ) : (
              'Continue to setup'
            )}
          </button>
          <p className="mt-3 text-center text-xs text-slate-700">
            By continuing you agree to the{' '}
            <Link href="/terms" className="font-medium text-indigo-800 underline underline-offset-2">Terms and Conditions</Link>.
          </p>
          <button
            type="button"
            onClick={() => { pending.current?.abort(); setPrice(null); setDob(''); logout() }}
            className="mt-4 w-full text-sm font-medium text-slate-700 underline underline-offset-2 hover:text-slate-900"
          >
            Sign out
          </button>
        </form>
      </div>
    </div>
  )
}
