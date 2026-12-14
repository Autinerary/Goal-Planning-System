/**
 * The secret Autinerary signs its email links with: the check-in, "Stop these
 * emails" and its one-click version, Community's Choice votes, Sign me up's
 * stop links, the first weeks' emails, the reminders to finish setup, and a
 * Resource Account's claim codes and survey links. Server-only.
 *
 * CHECKIN_SECRET, or the service-role key when that isn't set (as every link
 * was until December 2026).
 *
 * Changing it without breaking the links already sent, for example when the
 * service-role key is retired: put the old secret in LINK_SECRET_PREVIOUS and
 * the last day to accept it in LINK_SECRET_PREVIOUS_UNTIL (YYYY-MM-DD). New
 * links are always signed with the current secret; until that day, a link
 * signed with the old one still works. Canada's anti-spam law asks that a way
 * to stop emails keeps working for at least 60 days after an email is sent.
 * Without a valid date the old secret isn't accepted at all, so a forgotten
 * setting can't keep it alive.
 *
 * No imports, so it can be tested by itself (lib/linkSecret.test.mjs).
 */

type Env = Record<string, string | undefined>

/** The secret new links are signed with. */
export function signingSecret(env: Env = process.env): string {
  const secret = env.CHECKIN_SECRET || env.SUPABASE_SERVICE_ROLE_KEY
  if (!secret) throw new Error('No signing secret configured')
  return secret
}

/** The last day the previous secret is accepted, or null when it isn't (no secret, or no valid date). */
export function previousUntil(env: Env = process.env): Date | null {
  const day = (env.LINK_SECRET_PREVIOUS_UNTIL || '').trim()
  if (!env.LINK_SECRET_PREVIOUS || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null
  // Through the end of that day, everywhere: until midnight at the last time zone to reach it.
  const end = new Date(`${day}T23:59:59.999-12:00`)
  return isNaN(end.getTime()) ? null : end
}

/** Every secret a link may have been signed with: the current one first, then the previous one while it lasts. */
export function verifyingSecrets(now: Date = new Date(), env: Env = process.env): string[] {
  const current = signingSecret(env)
  const until = previousUntil(env)
  const previous = env.LINK_SECRET_PREVIOUS
  return until && previous && previous !== current && now.getTime() <= until.getTime() ? [current, previous] : [current]
}
