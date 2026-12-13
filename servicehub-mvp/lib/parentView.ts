/**
 * ResourceHub's parent view: a shorter top bar and a home page made of the
 * things parents come for (the team, December 2026: a "Simplified View
 * (mainly for Parents)" for ResourceHub as for the app, with Neurture as the
 * guide). The app's own is frontend/lib/parentView.ts.
 *
 * Who gets it is one answer for both apps: the app's Settings switch
 * (profiles.preferences.parentView) when it is set; otherwise "My child" in
 * the app's "Who are you here for?"; and before the app has asked, since
 * setup now starts here, the "Parent or family" role chosen in this setup.
 *
 * Which view is showing is kept in a cookie, so the server can lay the home
 * page out and the page is right before the first paint (VIEW_SCRIPT, as
 * lib/a11y.ts does): "parent", or "all" for a parent who chose "Show all of
 * ResourceHub". No cookie: not a parent, the usual ResourceHub. The cookie is
 * only a layout choice; it gives access to nothing.
 *
 * No imports, so it can be tested (lib/parentView.test.mjs).
 */

export const VIEW_COOKIE = 'rh_view'
export type HubView = 'parent' | 'all'

export const cleanView = (value: unknown): HubView | null => (value === 'parent' || value === 'all' ? value : null)

/** Whether this account gets the parent view (see above). */
export function parentViewWanted(role: unknown, preferences: unknown): boolean {
  const prefs = preferences && typeof preferences === 'object' ? (preferences as Record<string, unknown>) : {}
  if (prefs.parentView === true) return true
  if (prefs.parentView === false) return false
  if (typeof prefs.audience === 'string' && prefs.audience) return prefs.audience === 'child'
  return role === 'parent'
}

/** The cookie for an account: a parent keeps "all" if they chose it; anyone else has none (null). */
export function viewFor(wanted: boolean, current: unknown): HubView | null {
  if (!wanted) return null
  return cleanView(current) === 'all' ? 'all' : 'parent'
}

/**
 * Runs before the first paint: <html data-view="parent|all"> from the cookie,
 * only while signed in (a sign-in cookie is there), so a signed-out visitor
 * never gets a view left over from someone else.
 */
export const VIEW_SCRIPT = `try{var c=document.cookie,m=c.match(/(?:^|; )${VIEW_COOKIE}=(parent|all)(?:;|$)/);if(m&&c.indexOf('-auth-token')>=0)document.documentElement.dataset.view=m[1]}catch(e){}`

/** Sets or clears the view on this page and in the cookie (the browser's side of the same choice). */
export function applyView(view: HubView | null): void {
  if (typeof document === 'undefined') return
  if (view) {
    document.documentElement.dataset.view = view
    document.cookie = `${VIEW_COOKIE}=${view}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`
  } else {
    delete document.documentElement.dataset.view
    document.cookie = `${VIEW_COOKIE}=; path=/; max-age=0; samesite=lax`
  }
}

/**
 * Whether a page must fetch itself again after the view changes. Only the
 * home page is laid out by the server from the view; everywhere else the
 * stylesheet does it at once. Reloading a page's data anywhere else threw
 * setup back to its first step with the answers gone (found 13 December 2026).
 */
export const viewNeedsReload = (pathname: string): boolean => pathname === '/'

/** Asks every open copy of the view to check again (after setup saves a role, say). */
export const VIEW_CHANGED = 'rh:view'

/**
 * What the parent home page offers first, each a search that already exists
 * (the tags are lib/filters/tags.ts; the categories are setup's own).
 */
export const PARENT_NEEDS: { id: string; label: string; hint: string; href: string }[] = [
  { id: 'assessment', label: 'Assessment and diagnosis', hint: 'Places that can assess or diagnose', href: '/search?tags=provides_diagnosis' },
  { id: 'school', label: 'School support', hint: 'Schools and help at school', href: '/search?categories=School' },
  { id: 'therapy', label: 'Therapists and doctors', hint: 'People who can help, near you', href: '/search?categories=Therapist%2CDoctor' },
  { id: 'funding', label: 'Help paying for services', hint: 'Funding, and help applying for it', href: '/search?tags=funding' },
  { id: 'parents', label: 'Support for parents', hint: 'Groups, coaching and advice for you', href: '/search?tags=parent_support' },
  { id: 'respite', label: 'Respite care', hint: 'A break, with someone you can trust', href: '/search?tags=respite_care' },
]

/** Shorter ways in, shown as a row under them. */
export const PARENT_MORE: { label: string; href: string }[] = [
  { label: 'Activities', href: '/search?tags=recreation' },
  { label: 'For siblings', href: '/search?tags=siblings' },
  { label: 'Free services', href: '/search?cost=free' },
]
