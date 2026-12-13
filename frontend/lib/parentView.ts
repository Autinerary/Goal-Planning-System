/**
 * The parent view: a calmer app for parents.
 *
 * The team, December 2026: "Make Hurtle UI simplified for parents; refer to
 * Neurture for guidance". Neurture's parent app is one calm screen with few
 * choices, plain words and a "Safe & Private" promise. Ours is for people
 * whose answer to setup's "Who are you here for?" is "My child"
 * (lib/audiences.ts):
 *
 *   - four tabs: Home, Calendar, Family and Resources (components/ViewTabs);
 *   - the Path as the family's home: the next step you are taking together,
 *     your children from the Family page, the parent Quick Links, and how we
 *     keep your family's information (components/SafePrivateCard).
 *
 * Only in Simplified View: "Show all features" opens the whole app, as for
 * everyone, and nothing is taken away, only left for later. Settings turns it
 * off, or on for anyone (`parentView` in preferences; unset, it follows the
 * answer).
 *
 * ResourceHub has its own parent view (servicehub-mvp/lib/parentView.ts), for
 * the same people; its test checks that the two rules agree.
 *
 * Plain data, no imports. Run the test from frontend/:
 *   node --experimental-strip-types lib/parentView.test.mjs
 */

export interface ParentViewPrefs {
  audience?: string | null
  /** Settings' switch, once someone uses it; unset follows setup's answer. */
  parentView?: boolean | null
}

/** Does this person get the parent view (in Simplified View)? */
export function parentViewOn(prefs: ParentViewPrefs | null | undefined): boolean {
  if (prefs?.parentView === true) return true
  if (prefs?.parentView === false) return false
  return prefs?.audience === 'child'
}

export type ParentTabKey = 'home' | 'calendar' | 'family' | 'resources'

export interface ParentTab {
  key: ParentTabKey
  label: string
  /** A page of this app; with `hub`, a ResourceHub page, opened through the sign-in hand-off. */
  href: string
  hub?: boolean
  /** For Help (data-info): finishes "Opens <label>: …". */
  info: string
}

export const PARENT_TABS: ParentTab[] = [
  { key: 'home', label: 'Home', href: '/path', info: 'your next step together, your children and the places you use most' },
  { key: 'calendar', label: 'Calendar', href: '/calendar', info: 'your week, with lighter or fuller days to choose from' },
  { key: 'family', label: 'Family', href: '/family', info: 'add a child under 18 and support their account' },
  { key: 'resources', label: 'Resources', href: '/search', hub: true, info: 'services and places in ResourceHub, rated by people with similar needs' },
]

/** The pages the parent view's tabs are shown on: the plan's pages, as for everyone, and Family. */
export const PARENT_TAB_PAGES = ['/path', '/races', '/milestones', '/calendar', '/tasks', '/paths', '/family']

const under = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`)

/** Is the tab bar shown on this page in the parent view? */
export function parentTabsShownOn(pathname: string): boolean {
  return PARENT_TAB_PAGES.some((p) => under(pathname, p))
}

/** The tab a page belongs to in the parent view: the plan's own pages (a step, the Task view, Races) are Home's. */
export function parentTabFor(pathname: string): ParentTabKey | null {
  if (under(pathname, '/calendar')) return 'calendar'
  if (under(pathname, '/family')) return 'family'
  if (['/path', '/paths', '/milestones', '/tasks', '/races'].some((p) => under(pathname, p))) return 'home'
  return null
}
