import { AsyncLocalStorage } from 'node:async_hooks'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { childsAccount } from '@/lib/childAccount'
import { usesGoogle } from '@/lib/cloudAi'
import { noAiOn } from '@/lib/noAi'

/**
 * No-AI mode on the server (lib/noAi.ts). Server code only: it reads the
 * sign-in cookie and uses the service key.
 *
 * Two questions:
 *   viewerNoAi()      is the person this request is from in No-AI mode?
 *   noAiFor(userId)   is this account? For text that belongs to someone other
 *                     than the viewer (an author whose listing is being
 *                     checked), and for jobs that run with nobody present.
 *
 * If the switch can't be read, it counts as on.
 */

// An answer is kept for two seconds, so the dozen places one request passes through ask the database once.
// Turning the mode on therefore takes hold within two seconds.
const KEEP_MS = 2000
const recent = new Map<string, { at: number; on: boolean }>()

export async function noAiFor(userId: string | null | undefined): Promise<boolean> {
  if (!userId || userId === 'anonymous') return false
  const known = recent.get(userId)
  if (known && Date.now() - known.at < KEEP_MS) return known.on
  let on = true
  try {
    const { data, error } = await createAdminClient().from('profiles').select('preferences').eq('id', userId).maybeSingle()
    if (!error) on = noAiOn(data?.preferences)
  } catch {
    on = true
  }
  if (recent.size > 500) recent.clear()
  recent.set(userId, { at: Date.now(), on })
  return on
}

// Set for a request the app forwards without a sign-in (app/api/onboarding/complete: the app says its person is in
// No-AI mode), so everything that request does counts as theirs.
const forced = new AsyncLocalStorage<boolean>()
export const withNoAi = <T>(on: boolean, work: () => Promise<T>): Promise<T> => (on ? forced.run(true, work) : work())

/**
 * Whether the person this request is from is in No-AI mode. Their id is read from the sign-in cookie without a
 * round trip: the answer can only take AI away, so a made-up cookie gains nothing. Outside a request (a job), there
 * is no viewer.
 */
export async function viewerNoAi(): Promise<boolean> {
  if (forced.getStore()) return true
  let userId: string | null = null
  try {
    const { data } = await createClient().auth.getSession()
    userId = data.session?.user?.id ?? null
  } catch {
    return false
  }
  return noAiFor(userId)
}

/** Whether this is a child's account while Google's model is the one that answers: then nothing it writes goes to it. */
export const childWithoutAi = (user: Parameters<typeof childsAccount>[0]): boolean => usesGoogle() && childsAccount(user)

/** The same for the person this request is from, read from the sign-in cookie as viewerNoAi does. */
export async function viewerIsChild(): Promise<boolean> {
  try {
    const { data } = await createClient().auth.getSession()
    return childWithoutAi(data.session?.user)
  } catch {
    return false
  }
}

/**
 * A job about one account (their norms as a vector) or one listing (its author's words as a vector), which runs
 * with nobody present: true when that account is in No-AI mode, after taking their own vector out, so they are no
 * longer matched with similar people.
 */
export async function skipVectorFor(userId: string | null | undefined, opts: { forget?: boolean } = {}): Promise<boolean> {
  if (!(await noAiFor(userId))) return false
  if (opts.forget && userId) {
    try {
      await createAdminClient().from('user_embeddings').delete().eq('user_id', userId)
    } catch (e) {
      console.error('[noAi] a vector was not removed:', (e as Error).message)
    }
  }
  return true
}
