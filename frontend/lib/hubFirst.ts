/**
 * Setup starts in ResourceHub and then goes on to the plan (the team, December
 * 2026: "the onboarding must go to ResourceHub and then Hurtle"). A new
 * account's first stop is ResourceHub's three steps (who you are, one topic
 * and what you hope to find, then a first place to start). Its last step
 * leads back here, to the plan's setup, with those answers already filled in,
 * so nothing is asked twice.
 *
 * The rules are here, with no imports, so they can be tested
 * (lib/hubFirst.test.mjs). app/onboarding/HubFirstGate.tsx applies them, and
 * ResourceHub's side is servicehub-mvp/lib/onboarding/thenPlan.ts.
 *
 * Nobody is sent twice, and nobody is taken away from something they started:
 * an account that has a plan, skipped setup, is part-way through this setup,
 * came to plan one particular goal, or is managed by a parent stays here.
 */

/** NEXT_PUBLIC_HUB_FIRST=off puts setup back to the plan first. */
export const HUB_FIRST_ON = process.env.NEXT_PUBLIC_HUB_FIRST !== 'off'

/** Kept in this browser once someone has been sent to ResourceHub's setup, with whose account it was. */
export const HUB_FIRST_SENT_KEY = 'autinerary_hub_first_sent'

type Metadata = Record<string, unknown> | null | undefined

/**
 * ResourceHub's setup saves "what you hope to find" to the account's metadata
 * every time, as a list, even an empty one (its api/onboarding/save). So a
 * list there means its setup was done, on any device.
 */
export const hubSetupDone = (metadata: Metadata): boolean => Array.isArray(metadata?.resourcehub_needs)

export interface StartState {
  /** HUB_FIRST_ON. */
  on: boolean
  /** The account's metadata, as fresh as it can be had. */
  metadata: Metadata
  /** Managed by a parent or guardian (a child's account). */
  managed: boolean
  /** Arrived from ResourceHub's last step (?from=hub). */
  fromHub: boolean
  /** Already sent there from this browser, for this account. */
  alreadySent: boolean
  /** A setup draft with an answer in it is saved in this browser. */
  hasDraft: boolean
  /** Came to plan something in particular: a goal from a link, or a path chosen in the Path Market. */
  hasIntent: boolean
}

/** Whether this account's setup should begin in ResourceHub. */
export function startsInHub(s: StartState): boolean {
  if (!s.on || s.fromHub || s.alreadySent || s.hasDraft || s.hasIntent || s.managed) return false
  const m = s.metadata || {}
  if (m.has_completed_onboarding === true || m.setup_skipped === true) return false
  return !hubSetupDone(m)
}

/** ResourceHub's role for the app's "Who are you here for?" (the same pairs as its roleFromAudience). */
const HUB_ROLE: Record<string, string> = { self: 'self_advocate', child: 'parent', family: 'parent', friend: 'caregiver', work: 'professional' }

/**
 * ResourceHub's setup, to be followed by the plan's (then=plan). "Start here"
 * may already have asked who this is for and what they need: those answers go
 * along, so ResourceHub starts from them.
 */
export function hubSetupPath(start?: { for?: string | null; need?: string | null }): string {
  const params = new URLSearchParams({ then: 'plan' })
  // Own keys only: a made-up value such as "__proto__" must not find anything.
  const role = start?.for && Object.prototype.hasOwnProperty.call(HUB_ROLE, start.for) ? HUB_ROLE[start.for] : undefined
  if (role) params.set('role', role)
  if (start?.need && /^[a-z_]{2,30}$/.test(start.need)) params.set('need', start.need)
  return `/onboarding?${params.toString()}`
}

/**
 * What ResourceHub passes back with ?from=hub: who this is for and the first
 * thing they hope to find, as the ids "Start here" uses. Anything else is
 * dropped by the caller's own checks (isStartRole, isStartGoal).
 */
export function answersFromHub(search: string): { fromHub: boolean; for: string | null; need: string | null } {
  const params = new URLSearchParams(search)
  const clean = (v: string | null) => (v && /^[a-z_]{2,30}$/.test(v) ? v : null)
  return { fromHub: params.get('from') === 'hub', for: clean(params.get('for')), need: clean(params.get('need')) }
}

/**
 * A link that means "I came to plan this": a goal from the Dream Self page or
 * My agents (?goal=, ?area=), a step (?step=), or the reminder email someone
 * asked for to finish setup (?from=setup-reminder). Setup stays here for them.
 */
export const hasPlanIntent = (search: string): boolean => {
  const params = new URLSearchParams(search)
  if (['goal', 'area', 'step'].some((k) => params.has(k))) return true
  const from = params.get('from')
  return Boolean(from) && from !== 'hub'
}
