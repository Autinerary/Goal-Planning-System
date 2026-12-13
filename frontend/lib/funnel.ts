/**
 * Onboarding funnel events (see backend/database/migrations/2026_onboarding_funnel.sql).
 *
 * Riipen Labs' review asked for "analytics to track where users enter and
 * leave the onboarding process" and three success measures: the share of
 * visitors who complete account creation, users who return within 7 days,
 * and users who leave during onboarding. These events are what
 * backend/scripts/onboarding_funnel.py turns into those numbers.
 *
 * What is sent: the event name, an onboarding step id, the first visit's
 * utm_source / utm_campaign and referring site's host name, and a random
 * visitor id kept in this browser. Nothing a person types, no full URLs.
 * Nothing is sent, and no visitor id is made, until this browser says yes to
 * counting (lib/consent.ts, the cookie banner); browsers that send Do Not
 * Track or Global Privacy Control send nothing.
 * Every call is fire-and-forget: a failed or blocked request never affects
 * the page.
 */

import { gaEvent } from '@/lib/analytics'
import { countingAllowed } from '@/lib/consent'

// Bump when onboarding changes enough that its numbers should be compared
// separately (Riipen: "create a revised onboarding group"). riipen-2026-10 was
// the first revision (readability, info before sign-up); goalfirst-2026-10 the
// goal-first start of three steps; twostep-2026-10 the two-question start (who
// for, one goal) with norms optional and asked again later (Group 5);
// express-2026-10 the same two questions with no optional extras after them,
// those being on the Path's "Complete your profile" card, and the tour's tasks
// (Groups 25 to 30). paced-2026-10 added an optional energy check-in that sets
// how much setup asks, one life area first, "Skip to resources" and the
// starter kits (Groups 20 to 24). clear-2026-10: plain words for path,
// milestone and norms where they first appear, AI named where it works and
// not on every label, a calmer page after setup with the reminder and
// notification questions after a first step, and a greeting that does what
// each channel's visitors look for (Groups 15 to 19). guided-2026-10: a look
// inside the app chosen one screen at a time, the age of the person someone
// supports in Start here, a first action for neurodivergent adults after
// setup, and a day-3 question in the app (Groups 8 to 14). The funnel report
// compares them by this (before and after, which Groups 26, 28 and 29 asked
// for). hubfirst-2026-12: setup starts in ResourceHub (who you are, one topic,
// a first place) and then comes to the plan, with those answers filled in
// (lib/hubFirst.ts; the team, December 2026). In the report, the step from
// "account created" to "About you" now includes ResourceHub's three steps.
export const ONBOARDING_VERSION = 'hubfirst-2026-12'

export type FunnelEvent =
  | 'landing_view'
  | 'signup_view'
  | 'signup_complete'
  | 'onboarding_step_view'
  | 'onboarding_complete'
  | 'app_open'
  // "Start here" (Riipen Labs, Group 4's measures): chose who for, reached a
  // pathway (completion), opened a resource, said whether it was useful
  // (relevance), saved the path (a next action). Steps carry the answers,
  // e.g. "child.services", never anything typed.
  | 'start_role'
  | 'start_pathway'
  | 'start_open'
  | 'start_useful'
  | 'start_save'
  // Which parts of the app people open (Riipen Labs, Group 5: track "which
  // features different user groups actually use"). Step: the area, below.
  // At most once a day per area per browser, signed in only.
  | 'feature_use'
  // Optional setup questions asked later on the Path (Riipen Labs, Group 7:
  // "assumption to test, not assume: users will actually engage ... later if
  // not asked upfront"). Step: "shown.<group>", "done.<question>" or
  // "closed.<group>" (lib/askLater.ts); the "Complete your profile" card's
  // "shown.profile" and "done.profile.<item>" (lib/profileItems.ts).
  | 'ask_later'
  // The tour's tasks (Riipen Labs, Group 27: "prompts that have users
  // complete a task before moving to the next feature"). Step: "start",
  // "task.<id>" when done, "skip.<id>", "finish" or "close" (TOUR_STEP; STEP 70).
  | 'tour'
  // Setup's optional energy check-in (Riipen Labs, Group 23: "an initial
  // question asking users to select their current energy level ... so the
  // setup length dynamically adapts"). Step: low, some or plenty (STEP 71).
  | 'setup_energy'
  // Start here's three optional questions after the starter resources (Group
  // 21: "5 targeted simple multiple choice questions"). Step:
  // "<question>.<answer>" (START_REFINE_STEP; STEP 71).
  | 'start_refine'

// Parts of the app, by address. ResourceHub is opened through /go/servicehub,
// so its destination decides between Tidbits and the rest of ResourceHub.
const AREAS: [RegExp, string][] = [
  [/^\/path(\/|$)/, 'path'],
  [/^\/races(\/|$)/, 'races'],
  [/^\/milestones(\/|$)/, 'milestones'],
  [/^\/calendar(\/|$)/, 'calendar'],
  [/^\/tasks(\/|$)/, 'tasks'],
  [/^\/pit-stop(\/|$)/, 'pit_stop'],
  // Hare World was a tab of Pit Stop, counted as pit_stop, until it got its
  // own page (Riipen Labs, Group 34).
  [/^\/hare-world(\/|$)/, 'hare_world'],
  [/^\/tools(\/|$)/, 'tools'],
  [/^\/reflection(\/|$)/, 'journal'],
  [/^\/assistant(\/|$)/, 'assistant'],
  [/^\/agents(\/|$)/, 'agents'],
  [/^\/family(\/|$)/, 'family'],
  [/^\/ideal-self(\/|$)/, 'dream_self'],
  [/^\/profile\/?$/, 'profile'],
  [/^\/(profile|settings)(\/|$)/, 'settings'],
  [/^\/stats(\/|$)/, 'stats'],
  [/^\/help(\/|$)/, 'help'],
  [/^\/start(\/|$)/, 'start'],
  // The starter kits for parents (Riipen Labs, Group 24).
  [/^\/kits(\/|$)/, 'kits'],
  [/^\/path-market(\/|$)/, 'path_market'],
  [/^\/paths\/compare(\/|$)/, 'compare'],
]
// Things done rather than places opened, sent the same way: the AI goal
// helper answered, and one of its suggestions was added (Riipen Labs, Group
// 11 suggested testing "the AI guide vs the standard Goals step"), and setup
// answered as a chat (components/ChatSetup).
// Since Groups 20 to 24: "Show all areas now" on a plan (lib/lifeAreas.ts), and
// the page guide opened from the top bar (components/PageGuide.tsx).
// Since Groups 15 to 19: a display choice turned on (lib/displayChoices.ts;
// Group 16: "see which colour options are most popularly being chosen"), and
// a page that was not there (app/not-found.tsx; Group 19: "fewer navigation
// errors").
export const DISPLAY_CHOICE_IDS = [
  'display_dark', 'display_contrast', 'display_soft', 'display_calm', 'display_text_larger', 'display_text_largest',
  'display_look_plain', 'display_look_pretty', 'display_look_exciting', 'display_look_fun',
  'display_view_simple', 'display_view_full',
  'display_accent_cyan', 'display_accent_purple', 'display_accent_emerald', 'display_accent_amber', 'display_accent_rose',
  // The colour theme and colour strength (components/ColourSettings.tsx; the
  // team's planning note, October 2026). Softer keeps display_soft.
  'display_theme_earthy', 'display_theme_ocean', 'display_theme_sand', 'display_theme_classic',
  'display_softest', 'display_bright', 'display_brightest',
] as const
// And "Share this list" in Start here (Group 15: someone who "recommends or
// shares Autinerary" by day 14).
// A look inside on the home page, each screen opened (components/LookInside.tsx;
// Riipen Labs, Group 12: "how many users went through the demo, where it drops off").
export const INSIDE_IDS = ['inside_path', 'inside_step', 'inside_calendar', 'inside_resourcehub']
export const ACTION_IDS = ['goal_helper', 'goal_helper_pick', 'setup_chat', 'life_areas', 'page_guide', 'not_found', 'share_list', ...DISPLAY_CHOICE_IDS, ...INSIDE_IDS]

// The tour's tasks (app/components/InteractiveDemo.tsx), and what its events'
// steps may be. Listed in backend/scripts/onboarding_funnel.py (TOUR_TASKS).
export const TOUR_TASK_IDS = ['next_step', 'calendar', 'energy', 'display', 'resourcehub'] as const
export const TOUR_STEP = new RegExp(`^(start|finish|close|(task|skip)\\.(${TOUR_TASK_IDS.join('|')}))$`)
export const AREA_IDS = [...AREAS.map(([, id]) => id), 'tidbits', 'resourcehub', ...ACTION_IDS]

// Setup's energy check-in, and Start here's optional questions (STEP 71).
export const SETUP_ENERGY_IDS = ['low', 'some', 'plenty'] as const
export const SETUP_ENERGY_STEP = new RegExp(`^(${SETUP_ENERGY_IDS.join('|')})$`)
export const START_REFINE_STEP = /^(age\.(under6|6to12|13to17|adult)|where\.(ontario|canada|outside)|soon\.(today|week|exploring)|how\.(read|talk|place|plan))$/

export function areaFor(pathname: string, search = ''): string | null {
  if (pathname === '/go/servicehub') {
    const next = new URLSearchParams(search).get('next') || '/'
    return next.startsWith('/community') ? 'tidbits' : 'resourcehub'
  }
  return AREAS.find(([pattern]) => pattern.test(pathname))?.[1] ?? null
}

const VISITOR_KEY = 'autinerary_visitor_id'
const AREA_DAYS_KEY = 'autinerary_area_days'
const FIRST_TOUCH_KEY = 'autinerary_first_touch'
const DAILY_OPEN_KEY = 'autinerary_last_open_day'

// Nothing is counted, and no visitor ID is made, until this browser says yes (lib/consent.ts, the cookie banner);
// never when it sends Global Privacy Control or Do Not Track.
function optedOut(): boolean {
  return !countingAllowed()
}

function visitorId(): string | null {
  try {
    let id = localStorage.getItem(VISITOR_KEY)
    if (!id) {
      id = crypto.randomUUID()
      localStorage.setItem(VISITOR_KEY, id)
    }
    return id
  } catch {
    return null
  }
}

interface FirstTouch {
  channel: string | null
  campaign: string | null
  referrerHost: string | null
}

/** Where this browser first arrived from, captured once and kept. */
function firstTouch(): FirstTouch {
  try {
    const saved = localStorage.getItem(FIRST_TOUCH_KEY)
    if (saved) return JSON.parse(saved)
    const params = new URLSearchParams(window.location.search)
    let referrerHost: string | null = null
    try {
      const host = document.referrer ? new URL(document.referrer).hostname : ''
      referrerHost = host && host !== window.location.hostname ? host : null
    } catch {}
    const touch: FirstTouch = {
      channel: (params.get('utm_source') || '').trim().toLowerCase().slice(0, 40) || null,
      campaign: (params.get('utm_campaign') || '').trim().slice(0, 80) || null,
      referrerHost: referrerHost ? referrerHost.slice(0, 120) : null,
    }
    localStorage.setItem(FIRST_TOUCH_KEY, JSON.stringify(touch))
    return touch
  } catch {
    return { channel: null, campaign: null, referrerHost: null }
  }
}

/**
 * Phone, tablet or computer, from the screen and whether it is a touch
 * screen (Riipen Labs, Group 33: "mobile metrics", so the funnel report can
 * compare setup on a phone and a computer; STEP 69). The screen, not the
 * window, so a narrow window on a computer still counts as a computer.
 */
export function deviceClass(): 'phone' | 'tablet' | 'computer' {
  try {
    if (!window.matchMedia('(pointer: coarse)').matches) return 'computer'
    return Math.min(window.screen.width, window.screen.height) < 600 ? 'phone' : 'tablet'
  } catch {
    return 'computer'
  }
}

export function track(event: FunnelEvent, step?: string): void {
  if (typeof window === 'undefined' || optedOut()) return
  // The same event to Google Analytics, only if it is on and allowed (lib/analytics.ts).
  gaEvent(event, step)
  const id = visitorId()
  if (!id) return
  const touch = firstTouch()
  try {
    void fetch('/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // keepalive lets the request finish if the page navigates straight
      // after (e.g. "signup_complete" followed by a redirect).
      keepalive: true,
      body: JSON.stringify({ visitorId: id, event, step: step ?? null, ...touch, device: deviceClass(), version: ONBOARDING_VERSION }),
    }).catch(() => {})
  } catch {}
}

/** One "feature_use" per area per calendar day per browser. */
export function trackArea(pathname: string, search = ''): void {
  if (optedOut()) return
  const area = areaFor(pathname, search)
  if (!area) return
  try {
    const today = new Date().toISOString().slice(0, 10)
    const days = JSON.parse(localStorage.getItem(AREA_DAYS_KEY) || '{}')
    if (days[area] === today) return
    days[area] = today
    localStorage.setItem(AREA_DAYS_KEY, JSON.stringify(days))
  } catch {
    return
  }
  track('feature_use', area)
}

/** One "app_open" per calendar day per browser, for the 7-day return measure. */
export function trackDailyOpen(): void {
  if (optedOut()) return
  try {
    const today = new Date().toISOString().slice(0, 10)
    if (localStorage.getItem(DAILY_OPEN_KEY) === today) return
    localStorage.setItem(DAILY_OPEN_KEY, today)
  } catch {
    return
  }
  track('app_open')
}
