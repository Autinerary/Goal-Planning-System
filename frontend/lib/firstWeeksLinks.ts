import { createHmac, timingSafeEqual } from 'crypto'
import { signingSecret, verifyingSecrets } from './linkSecret'
import type { SupabaseClient } from '@supabase/supabase-js'
import { safeNextPath } from './safeNext'

/**
 * The links in the first two weeks' emails (lib/firstWeeks.ts). Server-only.
 *
 * Like the reminders to finish setup (lib/setupReminders.ts), they work
 * without signing in: each carries the account id and a signature made with a
 * server-only secret, so a link cannot be made for someone else's account. A
 * link only stops these emails, or notes that one was opened on the way to a
 * page of the app; it never shows anything.
 */

// Signed with the current secret; a link signed with the previous one still works while it is accepted (lib/linkSecret.ts).
function key(secret: string = signingSecret()): Buffer {
  return createHmac('sha256', 'autinerary-first-weeks-v1').update(secret).digest()
}

const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(String(b || '')); return x.length === y.length && timingSafeEqual(x, y) }

export function firstWeeksSignature(userId: string, secret?: string): string {
  return createHmac('sha256', key(secret)).update(userId).digest('base64url')
}

export function firstWeeksSignatureMatches(userId: string, signature: string): boolean {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(String(userId || ''))) return false
    return verifyingSecrets().some((secret) => same(firstWeeksSignature(userId, secret), signature))
  } catch {
    return false
  }
}

/** A page of this app to go to after a link: a path on this site, never another site. */
export function safeAppPath(to: unknown): string {
  return safeNextPath(to, 300) ?? '/path'
}

export function firstWeeksLinks(appUrl: string, userId: string, day: number): { open: (to: string) => string; stop: string; oneClick: string } {
  const base = appUrl.replace(/\/$/, '')
  const q = `u=${encodeURIComponent(userId)}&t=${encodeURIComponent(firstWeeksSignature(userId))}`
  return {
    open: (to: string) => `${base}/api/emails/first-weeks?${q}&a=open&d=${day}&to=${encodeURIComponent(safeAppPath(to))}`,
    stop: `${base}/emails/first-weeks?${q}`,
    // Mail apps' one-click unsubscribe (List-Unsubscribe-Post).
    oneClick: `${base}/api/emails/first-weeks?${q}&a=stop`,
  }
}

/** Write to the person's firstWeeks choice, reading the saved preferences first so nothing else is lost. */
export async function updateFirstWeeks(admin: SupabaseClient, userId: string, patch: Record<string, unknown>, onlyIfUnset?: string): Promise<void> {
  const { data: row } = await admin.from('profiles').select('preferences').eq('id', userId).maybeSingle()
  const prefs = (row?.preferences as Record<string, any>) || {}
  const current = (prefs.firstWeeks as Record<string, unknown>) || {}
  if (onlyIfUnset && current[onlyIfUnset]) return
  const { error } = await admin.from('profiles').update({ preferences: { ...prefs, firstWeeks: { ...current, ...patch } } }).eq('id', userId)
  if (error) throw new Error(error.message)
}
