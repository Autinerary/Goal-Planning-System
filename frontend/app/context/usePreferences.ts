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
import { taskReceipt, weeklyProgress, weekKey, type TaskChange, type WeeklyProgress } from '@/lib/planTaskDone'

let pendingWrites = 0
let preferenceRevision = 0
let accountRevision = 0
let taskRevision = 0
let writeQueue: Promise<unknown> = Promise.resolve()
const TASKS_SAVED = 'hurtle:tasks-saved'
type TaskSnapshot = { owner: string; account: number; progress: WeeklyProgress }
export const AI_SETTING_SAVED = 'autinerary:ai-setting-saved'

// Someone signed out, or another account signed in (lib/personalData.ts): an account copy still being read is for
// the last person, so it is not written here when it arrives (the hydration below checks the revision).
if (typeof window !== 'undefined') window.addEventListener(PERSONAL_CLEARED_EVENT, () => { preferenceRevision++; accountRevision++ })

// One queue for ordinary preferences, task changes and resets. In particular
// do not compute a replacement checklist in a click handler while a save runs.
function enqueue<T>(write: (current: () => boolean) => Promise<T>, failed: T) {
  const account = accountRevision
  pendingWrites++
  preferenceRevision++
  const request = writeQueue.then(async () => {
    const current = () => account === accountRevision
    try { return current() ? await write(current) : failed }
    catch { return failed }
    finally { pendingWrites-- }
  })
  writeQueue = request
  return request
}

function persistPreferences(patch: Partial<UserPreferences>, owner?: string) {
  return enqueue(async current => {
    const response = await fetch('/api/me/preferences', { method: 'POST', credentials: 'include', body: JSON.stringify(patch),
      headers: { 'Content-Type': 'application/json', ...(owner && { 'x-hurtle-owner': owner }) } })
    if (!response.ok || !current()) return false
    const privacyChange = typeof patch.noAi === 'boolean'
    const receipt = privacyChange || patch.planTiming ? await response.json() : null
    const saved = receipt?.preferences
    if (!current() || (privacyChange && saved?.noAi !== patch.noAi) || (patch.planTiming && receipt?.owner !== owner)) return false
    if (patch.planTiming && (saved?.planTiming?.start !== patch.planTiming.start || saved?.planTiming?.breaks !== patch.planTiming.breaks)) return false
    if (privacyChange) window.dispatchEvent(new Event(AI_SETTING_SAVED))
    return true
  }, false)
}

type TaskResult = 'saved' | 'unchanged' | 'failed'
export function saveTaskChange(owner: string, change: TaskChange): Promise<TaskResult> {
  return enqueue<TaskResult>(async current => {
    if (!owner || ('week' in change && change.week !== weekKey())) return 'failed'
    const response = await fetch('/api/me/preferences', {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', 'x-hurtle-owner': owner },
      body: JSON.stringify({ planTaskChange: change }),
    })
    if (!response.ok) return 'failed'
    const saved = taskReceipt(await response.json(), owner, change)
    if (!current() || !saved || ('week' in change && change.week !== weekKey())) return 'failed'
    taskRevision++
    savePreferences(saved.progress)
    window.dispatchEvent(new CustomEvent<TaskSnapshot>(TASKS_SAVED, { detail: { owner, account: accountRevision, progress: saved.progress } }))
    return saved.changed ? 'saved' : 'unchanged'
  }, 'failed')
}

/**
 * Live access to the user's view/interaction preferences. Updates in the same
 * tab (via the custom `autinerary:prefs` event) and across tabs (storage
 * event), so customization controls reflect instantly everywhere.
 */
export function usePreferences(readFor?: string, owner = readFor) {
  const [prefs, setPrefs] = useState<UserPreferences>(DEFAULT_PREFERENCES)
  const [saveError, setSaveError] = useState('')
  // Never count the device's possibly optimistic checklist from older releases.
  const [snapshot, setSnapshot] = useState<TaskSnapshot>()
  const [refresh, setRefresh] = useState(0)
  const [weeklyFailed, setWeeklyFailed] = useState(false)
  const retryWeekly = useCallback(() => setRefresh(n => n + 1), [])
  useEffect(() => {
    if (!owner) return
    const receive = (e: Event) => {
      const next = (e as CustomEvent<TaskSnapshot>).detail
      if (next?.owner === owner && next.account === accountRevision) { setSnapshot(next); setWeeklyFailed(false) }
    }
    const recheck = () => { if (!document.hidden) retryWeekly() }
    const storage = (e: StorageEvent) => {
      if (e.key !== 'autinerary_preferences') return
      try {
        if (JSON.stringify(JSON.parse(e.oldValue || '{}').planTaskDone) !== JSON.stringify(JSON.parse(e.newValue || '{}').planTaskDone)) recheck()
      } catch { /* local data is never proof of a tick */ }
    }
    const now = new Date()
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7 - (now.getDay() + 6) % 7)
    const rollover = window.setTimeout(retryWeekly, monday.getTime() - now.getTime() + 100)
    window.addEventListener(TASKS_SAVED, receive)
    window.addEventListener('storage', storage)
    window.addEventListener('focus', recheck)
    document.addEventListener('visibilitychange', recheck)
    return () => {
      window.clearTimeout(rollover)
      window.removeEventListener(TASKS_SAVED, receive)
      window.removeEventListener('storage', storage)
      window.removeEventListener('focus', recheck)
      document.removeEventListener('visibilitychange', recheck)
    }
  }, [owner, refresh, retryWeekly])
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
    let hasWeekly = false
    const account = accountRevision
    const revision = preferenceRevision
    const ticks = taskRevision
    const localVersion = loadPreferences().updatedAt
    ;(async () => {
      try {
        const res = await fetch('/api/me/preferences', { cache: 'no-store', credentials: 'include' })
        if (!res.ok) return
        const json = await res.json()
        if (cancelled || account !== accountRevision || (owner && json?.owner !== owner)) return
        // No stored row on an authenticated, successful read is an empty
        // checklist. It does not establish consent for AI or imply a save.
        const empty = json?.noSavedPreferences === true && json.preferences === null
        const server = (empty ? {} : json?.preferences) as Partial<UserPreferences>
        if (!server || typeof server !== 'object' || Array.isArray(server)) return
        const progress = weeklyProgress(server)
        if (owner && progress && ticks === taskRevision) { setSnapshot({ owner, account, progress }); hasWeekly = true }
        if (empty || (server.noAi !== undefined && typeof server.noAi !== 'boolean')) return
        chatAllowed = !server.noAi && !json.childAccount
        if (cancelled || pendingWrites > 0 || preferenceRevision !== revision || loadPreferences().updatedAt !== localVersion) return
        const local = loadPreferences()
        // Prefer server as the source of truth for layout/view (last saved wins),
        // but keep local accessibility which is intentionally device-scoped.
        const merged = savePreferences({
          ...server,
          ...(progress || {}),
          // Do not re-enable an explicitly dismissed companion after an offline save.
          ...(local.taskCompanion === false && { taskCompanion: false }),
          accessibility: local.accessibility,
        })
        setPrefs(merged)
      } catch {
        /* offline — keep local */
      } finally {
        if (!cancelled && owner && account === accountRevision && ticks === taskRevision) setWeeklyFailed(!hasWeekly)
        if (!cancelled) setRead({ key: readFor, chatAllowed: account === accountRevision ? chatAllowed : null })
      }
    })()
    return () => { cancelled = true }
  }, [readFor, owner, refresh])

  // A delayed rollback from an old screen must not update the new account.
  const forAccount = accountRevision
  const update = useCallback(async (patch: Partial<UserPreferences>) => {
    if (forAccount !== accountRevision || 'planTaskDone' in patch || 'planTaskAt' in patch || 'doneHours' in patch) return false
    setPrefs(savePreferences(patch))
    // Fire-and-forget server sync (skip device-only accessibility).
    const { accessibility, ...serverPatch } = patch
    if (Object.keys(serverPatch).length > 0) {
      const saved = await persistPreferences(serverPatch, owner)
      if (forAccount !== accountRevision) return false
      setSaveError(saved ? '' : 'Saved on this device only. Account sync failed; try again when connected.')
      return saved
    }
    return true
  }, [forAccount, owner])

  const confirmTask = useCallback(async (change: TaskChange): Promise<TaskResult> => {
    if (!owner || forAccount !== accountRevision) return 'failed'
    return saveTaskChange(owner, change)
  }, [owner, forAccount])

  const confirmTiming = useCallback(async (planTiming: NonNullable<UserPreferences['planTiming']>) => {
    if (!owner || forAccount !== accountRevision || !await persistPreferences({ planTiming }, owner) || forAccount !== accountRevision) return false
    setPrefs(savePreferences({ planTiming }))
    return true
  }, [forAccount, owner])

  const updateLayout = useCallback(async (patch: Partial<LayoutPositions>) => {
    if (forAccount !== accountRevision) return false
    const next = saveLayout(patch)
    setPrefs(next)
    const saved = await persistPreferences({ layout: next.layout }, owner)
    if (forAccount !== accountRevision) return false
    setSaveError(saved ? '' : 'Saved on this device only. Account sync failed; try again when connected.')
    return saved
  }, [forAccount, owner])

  const synced = !!read && read.key === readFor
  const weekly = snapshot && snapshot.owner === owner && snapshot.account === forAccount ? snapshot.progress : null
  return { prefs, update, confirmTiming, confirmTask, weekly, weeklyFailed: synced && weeklyFailed, retryWeekly,
    updateLayout, saveError, synced, chatAllowed: synced ? read.chatAllowed : null }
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
