'use client'

import { useEffect, useId, useState } from 'react'
import { PRICE_ENDPOINT, SIGNUP_PRICES, validPrice, type MonthlyUsd, type PriceDraft } from '@/lib/signupPrice'

/** Deliberately not named form fields. No answer or permission goes with credentials. */
export function SignupPrice({ draft, change, disabled }: {
  draft: PriceDraft; change: (next: PriceDraft) => void; disabled: boolean
}) {
  const id = useId()
  return (
    <div className="my-3 rounded-xl border border-slate-300 bg-slate-50 p-3 text-sm text-slate-900">
      <label htmlFor={id} className="block font-semibold">What’s the most you’d consider paying for Hurtle each month (USD)?</label>
      <p id={`${id}-note`} className="mt-1 text-slate-700">Optional research only. No charge, subscription or change to your access.</p>
      <select id={id} aria-describedby={`${id}-note`} disabled={disabled} autoComplete="off"
        className="mt-2 min-h-[44px] w-full min-w-0 rounded-lg border border-slate-400 bg-white px-2 text-slate-900"
        value={draft?.monthlyUsd ?? ''}
        onChange={event => {
          const value = event.currentTarget.value
          const price = value === '0' ? 0 : SIGNUP_PRICES.find(item => String(item) === value)
          change(price === undefined ? null : { monthlyUsd: price, consent: false })
        }}>
        <option value="">Prefer not to answer</option>
        {SIGNUP_PRICES.map(price => <option key={price} value={price}>{`$${price} USD`}</option>)}
        <option value="0">I wouldn’t pay</option>
      </select>
      {draft && <label className="mt-2 flex min-h-[44px] items-start gap-2">
        <input className="mt-0.5 h-5 w-5 shrink-0" type="checkbox" autoComplete="off" disabled={disabled}
          checked={draft.consent} onChange={e => change({ ...draft, consent: e.currentTarget.checked })} />
        <span>I agree to save this answer with my account for pricing research. I can delete it in Settings.</span>
      </label>}
    </div>
  )
}

/** Owner-keyed by Settings. Read on demand only. No new answers here. */
export function SignupPriceRecord({ owner }: { owner: string }) {
  const [open, setOpen] = useState(false)
  const [state, setState] = useState<'read' | 'deleting' | 'error' | 'deleted' | 'empty' | MonthlyUsd>('read')
  useEffect(() => {
    if (!open || (state !== 'read' && state !== 'deleting')) return
    const controller = new AbortController()
    const removing = state === 'deleting'
    async function check() {
      try {
        const response = await fetch(PRICE_ENDPOINT, {
          method: removing ? 'DELETE' : 'GET', credentials: 'same-origin', mode: 'same-origin', cache: 'no-store',
          redirect: 'error', referrerPolicy: 'origin', signal: controller.signal,
          headers: { 'x-hurtle-owner': owner, ...(removing && { 'x-withdraw': 'signup-price' }) },
        })
        const data = response.ok ? await response.json() : null
        if (controller.signal.aborted) return
        if (data?.owner !== owner) { setState('error'); return }
        if (data.monthlyUsd === null) setState(removing ? 'deleted' : 'empty')
        else setState(!removing && validPrice(data.monthlyUsd) ? data.monthlyUsd : 'error')
      } catch { if (!controller.signal.aborted) setState('error') }
    }
    void check()
    return () => controller.abort()
  }, [owner, open, state])

  return <details id="signup-price" className="my-4 rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-900"
    onToggle={e => { setOpen(e.currentTarget.open); if (!e.currentTarget.open) setState('read') }}>
    <summary className="cursor-pointer py-4 font-semibold">Your pricing research answer</summary>
    {open && <div className="space-y-2 pb-4">
      <p>Optional research only. No charge, subscription or change to your access.</p>
      <div role="status">
        {state === 'read' && 'Checking…'}
        {state === 'deleting' && 'Deleting…'}
        {state === 'error' && 'Could not confirm this change. Check your connection and try again.'}
        {state === 'empty' && 'No answer on file.'}
        {state === 'deleted' && 'Answer deleted.'}
        {typeof state === 'number' && <><p>What’s the most you’d consider paying for Hurtle each month (USD)?</p>
          <strong>{state === 0 ? 'I wouldn’t pay' : `$${state} USD`}</strong></>}
      </div>
      {state === 'error' && <button type="button" onClick={() => setState('read')} className="min-h-[44px] underline">Try again</button>}
      {typeof state === 'number' && <button type="button" onClick={() => setState('deleting')} className="min-h-[44px] rounded-lg border border-red-700 px-3 font-semibold text-red-800">Delete my answer</button>}
    </div>}
  </details>
}