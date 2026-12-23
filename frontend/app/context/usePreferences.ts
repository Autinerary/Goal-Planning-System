'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  loadPreferences,
  DEFAULT_PREFERENCES,
  savePreferences,
  saveLayout,
  type UserPreferences,
  type LayoutPositions,
} from '@/lib/preferences'
import { PERSONAL_CLEARED_EVENT } from '@/lib/personalData'

let pendingWrites = 0
let preferenceRevision = 0
let accountRevision = 0
let writeQueue: Promise<boolean> = Promise.resolve(true)
export const AI_SETTING_SAVED = 'autinerary:ai-setting-saved'

// Someone signed out, or another account signed in (lib/personalData.ts): an account copy still being read is for
// the last person, so it is not written here when it arrives (the hydration below checks the revision).
if (typeof window !== 'undefined') window.addEventListener(PERSONAL_CLEARED_EVENT, () => { preferenceRevision++; accountRevision++ })

function persistPreferences(patch: Partial<UserPreferences>) {
  const account = accountRevision
  pendingWrites++
  preferenceRevision++
  const request = writeQueue.then(async () => {
    try {
      if (account !== accountRevision) return false
      const response = await fetch('/api/me/preferences', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify(patch) })
      if (!response.ok || account !== accountRevision) return false
      // The local setting and task checklist are optimistic. Only the
      // account's matching receipt confirms an opt-in or a weekly tick.
      const privacyChange = typeof patch.noAi === 'boolean'
      const saved = privacyChange || patch.planTaskDone ? (await response.json())?.preferences : null
      if (account !== accountRevision || (privacyChange && saved?.noAi !== patch.noAi)) return false
      if (patch.planTaskDone) {
        const stored = saved?.planTaskDone
        const expected = Object.entries(patch.planTaskDone)
        if (!stored || typeof stored !== 'object' || Array.isArray(stored) || Object.keys(stored).length !== expected.length ||
        expected.some(([id, week]) => stored[id] !== week)) return false
      }
      if (privacyChange) window.dispatchEvent(new Event(AI_SETTING_SAVED))
      return true
    } catch { return false }
    finally { pendingWrites-- }
  })
  writeQueue = request
  return request
}

/**
 * Live access to the user's view/interaction preferences. Updates in the same
 * tab (via the custom `autinerary:prefs` event) and across tabs (storage
 * event), so customization controls reflect instantly everywhere.
 */
export function usePreferences(readFor?: string) {
  const [prefs, setPrefs] = useState<UserPreferences>(DEFAULT_PREFERENCES)
  const [saveError, setSaveError] = useState('')
  // True once the server's copy has been read (or could not be): until then
  // prefs may be only this device's, e.g. on a new device.
  // A finished read isn't permission to chat. A missing account copy (also
  // returned on read errors) is different from a verified empty preferences object.
  const [read, setRead] = useState<{ key?: string; chatAllowed: boolean | null }>()

  useEffect(() => {
    const sync = () => setPrefs(loadPreferences())
    sync()
    const onCustom = (e: Event) => {
      const detail = (e as CustomEvent).detail as UserPreferences | undefined
      setPrefs(detail || loadPreferences())
    }
    window.addEventListener('storage', sync)
    window.addEventListener('autinerary:prefs', onCustom as EventListener)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener('autinerary:prefs', onCustom as EventListener)
    }
  }, [])

  // Hydrate from the server once on mount so customizations follow the user
  // across devices. Server values seed anything not already set locally; the
  // merged result is written back to localStorage and broadcast.
  useEffect(() => {
    let cancelled = false
    let chatAllowed: boolean | null = null
    const account = accountRevision
    const revision = preferenceRevision
    const localVersion = loadPreferences().updatedAt
    ;(async () => {
      try {
        const res = await fetch('/api/me/preferences', { cache: 'no-store', credentials: 'include' })
        if (!res.ok) return
        const json = await res.json()
        if (!json?.preferences || typeof json.preferences !== 'object' || Array.isArray(json.preferences)) return
        const server = json.preferences as Partial<UserPreferences>
        if (server.noAi !== undefined && typeof server.noAi !== 'boolean') return
        chatAllowed = !server.noAi
        if (cancelled || pendingWrites > 0 || preferenceRevision !== revision || loadPreferences().updatedAt !== localVersion) return
        const local = loadPreferences()
        // Prefer server as the source of truth for layout/view (last saved wins),
        // but keep local accessibility which is intentionally device-scoped.
        const merged = savePreferences({
          ...server,
          accessibility: local.accessibility,
        })
        setPrefs(merged)
      } catch {
        /* offline — keep local */
      } finally {
        if (!cancelled) setRead({ key: readFor, chatAllowed: account === accountRevision ? chatAllowed : null })
      }
    })()
    return () => { cancelled = true }
  }, [readFor])

  // A delayed rollback from an old screen must not update the new account.
  const forAccount = accountRevision
  const update = useCallback(async (patch: Partial<UserPreferences>) => {
    if (forAccount !== accountRevision) return false
    setPrefs(savePreferences(patch))
    // Fire-and-forget server sync (skip device-only accessibility).
    const { accessibility, ...serverPatch } = patch
    if (Object.keys(serverPatch).length > 0) {
      const saved = await persistPreferences(serverPatch)
      if (forAccount !== accountRevision) return false
      setSaveError(saved ? '' : 'Saved on this device only. Account sync failed; try again when connected.')
      return saved
    }
    return true
  }, [forAccount])

  const updateLayout = useCallback(async (patch: Partial<LayoutPositions>) => {
    if (forAccount !== accountRevision) return false
    const next = saveLayout(patch)
    setPrefs(next)
    const saved = await persistPreferences({ layout: next.layout })
    if (forAccount !== accountRevision) return false
    setSaveError(saved ? '' : 'Saved on this device only. Account sync failed; try again when connected.')
    return saved
  }, [forAccount])

  const synced = !!read && read.key === readFor
  return { prefs, update, updateLayout, saveError, synced, chatAllowed: synced ? read.chatAllowed : null }
}

/**
 * For what is typed into a field (a theme, a name, a note): shown and kept on this device at once, and saved to the
 * account when typing pauses, not once per key. The theme fields and the Alternate Persona sent one request for
 * every letter (bug audit, 17 November 2026). What is still waiting is sent when the page closes or is hidden.
 * Give it usePreferences' `update`.
 */
export function useTypedPreferences(update: (patch: Partial<UserPreferences>) => Promise<boolean>, delay = 800) {
  const waiting = useRef<Partial<UserPreferences> | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latestUpdate = useRef(update)
  latestUpdate.current = update

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const patch = waiting.current
    waiting.current = null
    if (patch) void latestUpdate.current(patch)
  }, [])

  const type = useCallback((patch: Partial<UserPreferences>) => {
    // At once on this device, and on every open page (the autinerary:prefs event).
    savePreferences(patch)
    waiting.current = { ...(waiting.current || {}), ...patch }
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(flush, delay)
  }, [flush, delay])

  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') flush() }
    // Signed out, or another account in: what the last person typed is not saved afterwards, here or to an account.
    const drop = () => {
      if (timer.current) clearTimeout(timer.current)
      timer.current = null
      waiting.current = null
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', flush)
    window.addEventListener(PERSONAL_CLEARED_EVENT, drop)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', flush)
      window.removeEventListener(PERSONAL_CLEARED_EVENT, drop)
      flush()
    }
  }, [flush])

  return { type, flush }
}
