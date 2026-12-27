'use client'

import Link from 'next/link'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { birthDateState, computeAge, MIN_SIGNUP_AGE } from '@/lib/age'
import { fetchWithTimeout } from '@/lib/backendTimeout'
import { dateKey } from '@/lib/dayTheme'
import { createClient } from '@/lib/supabase/client'
import { useAuth } from '../context/AuthContext'

/** Stay on the page: never put the draft goal or date of birth in a redirect or browser storage. */
export default function BirthDateRecovery({ onSaved }: { onSaved?: () => void }) {
  const { supabaseUser: user } = useAuth()
  if (!user || user.is_anonymous || user.app_metadata?.provider === 'anonymous') return onSaved ? <p role="alert">Sign in with your own adult account first.</p> : null
  const state = birthDateState(user)
  if (state !== 'missing') {
    if (!onSaved) return null
    return <p role="alert">{state === 'managed' ? 'Ask your legal guardian to add their own date of birth in Settings.' : 'A date is already on file. If it needs correcting, see your account options.'} <Link href="/privacy#choices" target="_blank" className="underline">Privacy</Link></p>
  }
  return <AddBirthDate key={user.id} owner={user.id} onSaved={onSaved} />
}

function AddBirthDate({ owner, onSaved }: { owner: string; onSaved?: () => void }) {
  const [date, setDate] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [needsReload, setNeedsReload] = useState(false)
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
  const age = computeAge(date)
  const minor = age !== null && age < MIN_SIGNUP_AGE
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pending.current || minor || age === null) return
    const controller = new AbortController()
    pending.current = controller
    setSaving(true)
    setError('')
    try {
      const response = await fetchWithTimeout('/api/auth/complete-profile', {
        method: 'POST', signal: controller.signal, credentials: 'same-origin', redirect: 'error',
        headers: { 'Content-Type': 'application/json' }, cache: 'no-store', referrerPolicy: 'origin',
        body: JSON.stringify({ dateOfBirth: date, owner }),
      })
      const receipt = await response.json().catch(() => null)
      if (controller.signal.aborted) return
      // A lost first reply can leave a valid adult date on this same account.
      const confirmed = response.ok ? receipt?.ok === true : response.status === 409 && receipt?.code === 'already_saved'
      if (!confirmed || receipt.owner !== owner) {
        setError(response.status === 409 ? 'Your account changed or a date is already saved. Check your profile before retrying.'
          : response.status === 403 ? 'Only independent adult accounts can add a date here.' : 'Could not confirm your date. Please try again.')
        return
      }
      setDate('')
      setSaved(true)
      onSaved?.()
      const refreshed = await createClient().auth.refreshSession().catch(() => null)
      const account = refreshed?.data?.session?.user
      if (!controller.signal.aborted && (account?.id !== owner || birthDateState(account) !== 'adult')) setNeedsReload(true)
    } catch {
      if (!controller.signal.aborted) setError('Could not reach the account service. Please try again.')
    } finally {
      pending.current = null
      if (!controller.signal.aborted) setSaving(false)
    }
  }
  if (saved) return <p role="status">Date of birth saved. {needsReload && (
    <button type="button" className="underline" onClick={() => window.location.reload()}>Reload to refresh your account</button>
  )}</p>
  return (
    <form onSubmit={submit} className="my-4 rounded-2xl border border-indigo-200 bg-white p-4 text-sm text-slate-900">
      <h2 className="font-bold">Confirm your age to plan goals</h2>
      <p className="mt-1">Your account is missing a date of birth. It checks the 18+ requirement and isn’t shown on your public profile. You can only add it once.</p>
      <label className="mt-3 block font-semibold">Date of birth
        <input required type="date" autoComplete="off" disabled={saving} value={date} max={dateKey()}
          onChange={e => { setDate(e.target.value); setError('') }} className="mt-1 block min-h-[44px] max-w-full rounded-lg border border-slate-400 bg-white px-3" />
      </label>
      {minor && <p role="alert">Under 18? Ask a parent or legal guardian to use Family on their account.</p>}
      {error && <p className="text-red-800" role="alert">{error}</p>}
      <p className="my-2">By saving you agree to the terms. <Link href="/terms" target="_blank" className="underline">Read the terms</Link> · <Link href="/privacy" target="_blank" className="underline">Read the Privacy Policy</Link></p>
      <button type="submit" disabled={saving || minor || age === null} className="min-h-[44px] rounded-lg bg-indigo-700 px-4 font-semibold text-white disabled:bg-slate-500">{saving ? 'Saving…' : 'Save date of birth'}</button>
    </form>
  )
}