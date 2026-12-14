import { afterSignInPath } from './afterSignIn'

/**
 * Build a Goal Planning → ServiceHub link that carries the user's session.
 *
 * Returns a SAME-ORIGIN GP url (`/go/servicehub?next=…`) so plain <a> tags work.
 * The /go/servicehub page gets a one-time sign-in code for ResourceHub's
 * /auth/handoff (app/api/hub-handoff), so the user lands signed in. Never link
 * straight to NEXT_PUBLIC_SERVICE_HUB_URL — that arrives signed out.
 *
 * @param path ServiceHub path to land on, e.g. '/community?from=hare-world'.
 */
export function goHubHref(path: string = '/'): string {
  const p = path.startsWith('/') ? path : `/${path}`
  return `/go/servicehub?next=${encodeURIComponent(p)}`
}

/**
 * Where to send someone ResourceHub sent to sign in (`/login?returnTo=<hub
 * URL>`), as a hand-off link, or null when `returnTo` is not a ResourceHub
 * page. A person who was already signed in here used to be sent to their
 * Path instead, and after signing in they went to the bare ResourceHub URL,
 * which arrives signed out. Only ResourceHub's own address is accepted (no
 * open redirect), and any session tokens in it are dropped.
 */
export function hubReturnHref(returnTo: string | null | undefined): string | null {
  if (!returnTo) return null
  try {
    const hub = new URL(process.env.NEXT_PUBLIC_SERVICE_HUB_URL || 'http://localhost:3001')
    const target = new URL(returnTo)
    if (target.origin !== hub.origin) return null
    target.searchParams.delete('access_token')
    target.searchParams.delete('refresh_token')
    return goHubHref(`${target.pathname}${target.search}${target.hash}`)
  } catch {
    return null
  }
}

/**
 * Where to go once signed in, from the sign-in page's address: back to ResourceHub through the hand-off when it
 * sent the person here (?returnTo=), else the app page they opened signed out (?next=, lib/afterSignIn.ts), else
 * null, for the Path. `kept` is a ResourceHub address the sign-in page remembered for this tab, for a trip to
 * "Forgot password?" and back.
 *
 * The email sign-in and Google's both use it (app/login, components/GoogleSignIn). Google's read only ?next=, so
 * signing in with Google from ResourceHub landed everyone on the Path (found 13 December 2026).
 */
export function signInReturn(search: string, kept?: string | null): string | null {
  const params = new URLSearchParams(search)
  return hubReturnHref(params.get('returnTo')) || afterSignInPath(params.get('next')) || hubReturnHref(kept)
}

/**
 * Where signing in leads when nothing else was asked for (the team, December 2026: ResourceHub first, with the
 * plan one click away). An account that is set up (or chose "Skip setup for now") goes to ResourceHub's home,
 * signed in through the hand-off; one that isn't goes to setup, which starts in ResourceHub too (lib/hubFirst.ts).
 * NEXT_PUBLIC_SIGN_IN_HOME=app puts it back to the Path.
 *
 * Only after signing in: opening the app while already signed in still goes to the Path, so the installed app and
 * bookmarks to it open the plan (app/context/AuthContext.tsx).
 */
export function homeAfterSignIn(user: { hasCompletedOnboarding?: boolean; skippedSetup?: boolean } | null | undefined): string {
  if (!user?.hasCompletedOnboarding && !user?.skippedSetup) return '/onboarding'
  return process.env.NEXT_PUBLIC_SIGN_IN_HOME === 'app' ? '/path' : goHubHref('/')
}

/** The same, from Supabase's user (the account's metadata), for code that has no profile of it: Google's callback. */
export function homeAfterSignInFor(metadata: Record<string, unknown> | null | undefined): string {
  const done = metadata?.has_completed_onboarding === true
  return homeAfterSignIn({ hasCompletedOnboarding: done, skippedSetup: !done && metadata?.setup_skipped === true })
}
