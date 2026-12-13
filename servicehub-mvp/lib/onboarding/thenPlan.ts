/**
 * Setup starts here, in ResourceHub, and then goes on to the plan in the app
 * (the team, December 2026: "the onboarding must go to ResourceHub and then
 * Hurtle"). The app sends a new account to /onboarding?then=plan
 * (frontend/lib/hubFirst.ts). The last step then leads to the app's setup,
 * with who this is for and the first thing they hope to find, so the app does
 * not ask again.
 *
 * No imports, so it can be tested (thenPlan.test.mjs, which also checks these
 * ids against lib/onboarding/setup.ts).
 */

/** The ids of SETUP_ROLES and SETUP_NEEDS (lib/onboarding/setup.ts). */
export const ROLE_IDS = ['self_advocate', 'parent', 'caregiver', 'professional']
export const NEED_IDS = ['services', 'community', 'school_work', 'sensory']

/**
 * The app's "Who are you here for?" for a role here. A caregiver may be here
 * for family, a friend or their work, so the app asks them; a parent is most
 * often here for their child, and the app says where the answer came from so
 * it can be changed.
 */
const AUDIENCE_FOR_ROLE: Record<string, string> = { self_advocate: 'self', parent: 'child', professional: 'work' }

/** What the app's link asks for: ?then=plan, and answers "Start here" already has (?role=, ?need=). */
export function readThenPlan(search: string): { thenPlan: boolean; role: string | null; need: string | null } {
  const params = new URLSearchParams(search)
  const role = params.get('role')
  const need = params.get('need')
  return {
    thenPlan: params.get('then') === 'plan',
    role: role && ROLE_IDS.includes(role) ? role : null,
    need: need && NEED_IDS.includes(need) ? need : null,
  }
}

/** The app's setup, coming from here, with the answers it can use. `app` is the app's address. */
export function planSetupHref(app: string, role?: string | null, needs?: string[] | null): string {
  const params = new URLSearchParams({ from: 'hub' })
  const audience = role && Object.prototype.hasOwnProperty.call(AUDIENCE_FOR_ROLE, role) ? AUDIENCE_FOR_ROLE[role] : null
  if (audience) params.set('for', audience)
  const need = (needs || []).find((n) => NEED_IDS.includes(n))
  if (need) params.set('need', need)
  return `${app.replace(/\/$/, '')}/onboarding?${params.toString()}`
}
