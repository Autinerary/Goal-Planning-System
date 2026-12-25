/**
 * An account that belongs to someone under 18: a parent or guardian manages it, or its date of birth says so.
 *
 * Google's terms for its AI services don't allow them in what people under 18 use, so while Gemini answers for us,
 * nothing a child's account writes goes to it, and the account works as one with No-AI mode on does. The backend
 * decides the same way (backend/core/child_accounts.py) from the same two places. An adult planning for a child uses
 * their own account, so that isn't affected.
 *
 * No imports, and the same file in both apps (scripts/qa/check-sponsored.mjs). lib/noAiServer.ts asks this on the
 * server. Tested in lib/childAccount.test.mjs.
 */

const ADULT_AGE = 18

/** Said where an AI answer would be. The backend says the same. */
export const CHILD_NO_AI = 'AI answers aren’t available on accounts for people under 18. Everything else here works without them.'

/** Under 18 by a date of birth ('YYYY-MM-DD'); false for none, or one we can't read. */
function under18(born: unknown, now: Date): boolean {
  const day = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(born ?? ''))
  return !!day && new Date(Number(day[1]) + ADULT_AGE, Number(day[2]) - 1, Number(day[3])) > now
}

type Metadata = Record<string, unknown> | null | undefined

export function childsAccount(user: { app_metadata?: Metadata; user_metadata?: Metadata } | null | undefined, now = new Date()): boolean {
  const ours = user?.app_metadata ?? {}
  const theirs = user?.user_metadata ?? {}
  if (ours.managed_by_guardian || theirs.managed_by_guardian) return true
  // What our server wrote counts before what the person can change themselves.
  return under18(ours.date_of_birth || theirs.date_of_birth, now)
}
