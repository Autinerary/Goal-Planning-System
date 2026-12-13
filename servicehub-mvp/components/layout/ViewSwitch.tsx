'use client'

import { useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { applyView, cleanView, viewNeedsReload, type HubView } from '@/lib/parentView'

/**
 * "Show all of ResourceHub" and "Parent view": a parent's way between the two
 * (lib/parentView.ts). It changes what this browser shows; the app's Settings
 * has the switch that turns the parent view off for the account.
 */
export default function ViewSwitch({
  to,
  className,
  children,
  info,
  onDone,
}: {
  to: HubView
  className?: string
  children: ReactNode
  /** Help's explanation (Info Mode). */
  info?: string
  onDone?: () => void
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)

  async function choose() {
    setBusy(true)
    try {
      const res = await fetch('/api/me/view', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ view: to }),
      })
      const view = res.ok ? cleanView((await res.json())?.view) : null
      if (res.ok) {
        applyView(view)
        if (viewNeedsReload(window.location.pathname)) router.refresh()
        onDone?.()
      }
    } catch {
      // Nothing changed; the button is there to try again.
    } finally {
      setBusy(false)
    }
  }

  return (
    <button type="button" onClick={choose} disabled={busy} className={className} data-info={info} data-view-switch={to}>
      {children}
    </button>
  )
}
