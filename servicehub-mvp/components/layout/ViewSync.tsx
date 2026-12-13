'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/lib/auth/AuthContext'
import { VIEW_CHANGED, applyView, cleanView, viewNeedsReload } from '@/lib/parentView'

/**
 * Keeps the parent view (lib/parentView.ts) in step with the account: once
 * per visit it asks which view this person has, and when the answer differs
 * from what the page shows, applies it (and, on the home page only, fetches
 * the page again: lib/parentView.ts, viewNeedsReload). Signing
 * in from the app already sets it (app/auth/handoff), so this mostly finds
 * nothing to change. Signed out, the view is cleared.
 */
export default function ViewSync() {
  const { user, loading } = useAuth()
  const router = useRouter()

  useEffect(() => {
    if (loading) return
    if (!user) {
      if (document.documentElement.dataset.view) applyView(null)
      return
    }
    let cancelled = false
    const key = `rh_view_checked:${user.id}`

    async function check(force: boolean) {
      try {
        if (!force && sessionStorage.getItem(key)) return
        const res = await fetch('/api/me/view', { cache: 'no-store', credentials: 'include' })
        if (!res.ok || cancelled) return
        const view = cleanView((await res.json())?.view)
        sessionStorage.setItem(key, '1')
        if ((document.documentElement.dataset.view || null) === view) return
        applyView(view)
        if (viewNeedsReload(window.location.pathname)) router.refresh()
      } catch {
        // The page works without it; the next visit asks again.
      }
    }

    check(false)
    const again = () => check(true)
    window.addEventListener(VIEW_CHANGED, again)
    return () => {
      cancelled = true
      window.removeEventListener(VIEW_CHANGED, again)
    }
  }, [user, loading, router])

  return null
}
