/**
 * Signing in to ResourceHub is signing in to Autinerary: one account (both
 * apps share one Supabase project). Riipen Labs, Group 22: "a second sign in
 * at Resource Hub before anything can be saved"; Group 24: "Secondary login
 * wall for ResourceHub breaks task flow and raises skepticism". So ResourceHub
 * sends people to the app's sign-in, which comes straight back through its
 * hand-off (app/auth/handoff); someone already signed in to the app is back
 * at once, signed in here too.
 */
import { safeSameSitePath } from '@/lib/safeRedirect'

const APP = (process.env.NEXT_PUBLIC_GOAL_PLANNING_URL || 'http://localhost:3000').replace(/\/$/, '')

/** The app's sign-in, coming back to `back` (a ResourceHub path such as /resources/123?then=save), in the language chosen here. */
export function appSignInHref(back: string): string {
  // Kept to this site (lib/safeRedirect.ts): a starts-with check let '/\\evil' through.
  const path = safeSameSitePath(back) ?? '/'
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const lang = typeof document !== 'undefined' ? document.documentElement.lang : 'en'
  return `${APP}/login?returnTo=${encodeURIComponent(`${origin}${path}`)}${lang === 'en' ? '' : `&lang=${lang}`}`
}

/** The app's sign-up, for a new account (setup there, then back here from its menu). */
export const APP_SIGNUP = `${APP}/signup`

/** The app's calendar, where "Add to my team" puts the first meeting (lib/team.ts). */
export const APP_CALENDAR = `${APP}/calendar`

/** "How Autinerary uses AI", in the app's glossary. */
export const APP_AI_HELP = `${APP}/help#ai`

/** The app itself, for its own pages (Community's Choice, the newsletter, the terms). */
export const APP_URL = APP

/** The newsletter's sign-up, in the app (the vote for Community's Choice is in it). */
export const APP_NEWSLETTER = `${APP}/newsletter`

/** The Terms and Conditions, which cover both apps. */
export const APP_TERMS = `${APP}/terms`
