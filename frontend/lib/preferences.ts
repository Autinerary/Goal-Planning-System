// User View & Interaction Preferences
//
// Captures how each user wants the app to look and behave, plus where they've
// placed customizable features. Recording these lets us learn from intersecting
// profiles (e.g. "seniors with ADHD prefer plain + large" vs "young adults with
// OCD prefer exciting"). Stored in localStorage for instant UX and mirrored to
// the profile on onboarding submit so it survives across devices.
//
// Every "view mode" is still gamified (a checklist of tasks made fun) — these
// preferences only tune HOW MUCH visual energy we apply, not whether the
// journey is a game.

// '18-40' used to be one bucket spanning 22 years next to two much narrower
// ones ('40-65' is 25, but '65+' is open — the real gap was the young-adult
// end, where an 18-year-old and a 39-year-old got identical treatment).
// Split at 25: distinguishes the student/early-career stage from the rest of
// working-age adulthood, which is the age boundary most onboarding copy and
// tone decisions already implicitly assume.
//
// The ids are stored, so they never change; they are worked out from the date
// of birth (lib/age.ts, ageBandFromDob), where 40 is '40-65' and 65 is '65+'.
// Their names said "25–40" and "40–65", so 40 seemed to fit two (Riipen Labs,
// Group 22: "Age 40 fits two buckets, so the two datasets cannot be joined").
// The names now say what the bands hold. The funnel report also counts ages
// in the waitlist form's bands (18-24, 25-35, 36-45, 46-55, 55+), from the
// date of birth, so the two can be compared.
export type AgeRange = '18-24' | '25-40' | '40-65' | '65+'
export type TechSavvy = 'not_at_all' | 'somewhat' | 'always'
export type ViewPreference = 'plain' | 'pretty' | 'exciting' | 'fun'
export type ReminderChannel = 'email' | 'sms'

/**
 * Daily goal-reminder opt-in, sent by lib/reminderRun.ts at the chosen time in
 * the person's time zone, by email, or by text once their number is verified
 * (lib/sms.ts; texts are offered only when Twilio is set up).
 * Persisted to profiles.preferences.reminders (cross-device) via onboarding submit
 * and mirrored to localStorage for instant UX.
 */
export interface ReminderPreferences {
  /** Whether the user opted in to daily goal reminders. */
  enabled: boolean
  /** Delivery channel. */
  channel: ReminderChannel
  /** Email address or phone number, depending on channel. */
  contact: string
  /** Preferred local send time as "HH:MM" (24h). */
  time: string
  /** Explicit consent to be contacted at `contact`. Required to enable. */
  consent: boolean
  /** IANA time zone the time is in (the device's, when it was chosen). */
  timeZone?: string
  /** Texts only: the number was confirmed with a texted code. The number itself is kept server-side. */
  smsVerified?: boolean
  /**
   * The last day (YYYY-MM-DD, where they live) to send it; none means no end.
   * "For my first two weeks" sets it (Riipen Labs, Group 29: "gentle in-app
   * and email reminders during the first 7 to 14 days").
   */
  until?: string
}

export interface LayoutPositions {
  /** Which side the Races pinwheel/spinner sits on. */
  pinwheelSide: 'left' | 'right'
  /** Relative scale for key interactive widgets. */
  widgetSize: 'small' | 'medium' | 'large'
  /** Accent color theme key. */
  accent: 'cyan' | 'purple' | 'emerald' | 'amber' | 'rose'
  /**
   * The colour theme (app/themes.css; the team's planning note, October 2026:
   * "Earthy Green & Watery Blue", and an option in Settings to change the
   * colours). Saved to the account, like the accent; sent to ResourceHub.
   */
  theme?: ColourTheme
  /** The sky behind the app (lib/sky.ts): night to bright, clouds, cloud colour, stars. */
  sky?: import('./sky').SkyPrefs
}

export type ColourTheme = 'earthy' | 'ocean' | 'sand' | 'warm' | 'cool' | 'bakery' | 'classic'
/** How strong the colours are; 'soft' is what Soft colours was. */
export type ColourStrength = 'softest' | 'soft' | 'usual' | 'bright' | 'brightest'

export interface UserPreferences {
  gamification?: import('./gamification').GamificationPreferences
  dreamAppearance?: { hairStyle: string; hairColor: string; skinColor: string }
  /** Private notes about people in Hare World, by connection id (only you can read preferences). */
  peopleNotes?: Record<string, string>
  /** Your profile → Take a break (app/api/me/pause): set while the account is paused, null after. */
  paused?: { since: string; wasDiscoverable: boolean } | null
  /** About me (app/about-me): in your own words, shared with the assistant only if you say so. */
  aboutMe?: import('./aboutMe').AboutMe
  /** Your Dream Self's goals by area (app/ideal-self), as you write them; not your plan's goals. */
  dreamGoals?: Record<string, string[]>
  /** The character from setup's Character step, shown on the race track at the current step. */
  character?: { hairStyle: string; hairColor: string; skinColor: string; accessory?: string; facialHair?: string; clothing?: string }
  alternatePersona?: { name: string; note: string; appearance: { hairStyle: string; hairColor: string; skinColor: string } }
  /** The 3D character (app/character, lib/avatar3d/character.ts). Checked with sanitize() when read. */
  character3d?: import('./avatar3d/character').Character3D
  ageRange: AgeRange | ''
  techSavvy: TechSavvy | ''
  viewPreference: ViewPreference | ''
  layout: LayoutPositions
  /** Accessibility settings applied globally to the document. */
  accessibility: AccessibilitySettings
  /** UI language code (BCP-47-ish, e.g. "en", "es", "fr"). */
  language: string
  /** Daily goal-reminder opt-in (sent by lib/reminderRun.ts). */
  reminders: ReminderPreferences
  /** Onboarding's first question: who this person is here for. */
  audience?: string | null
  /** Settings' Parent view switch (lib/parentView.ts); unset, parents ("My child") get it. */
  parentView?: boolean | null
  /** Settings' Today view switch (lib/todayView.ts); unset, someone planning for themselves with ADHD gets it. */
  todayView?: boolean | null
  /** No-AI mode (lib/noAi.ts): nothing they type or have saved is sent to an AI model. The servers enforce it. */
  noAi?: boolean
  /** Onboarding: what they came for (plan, services, community, tools, learning). */
  lookingFor?: string[]
  /** Where they heard about Autinerary, from the post-setup questions (optional). */
  heardFrom?: string
  /** The "Start here" pathway they saved: who for and what they need (lib/startHere.ts). */
  startPath?: { for: string; need: string; savedAt?: string }
  /** Consent to one short email check-in after two weeks away (default off). */
  checkin?: { optIn: boolean; updatedAt: string }
  /** Plan tasks ticked off, as task id -> the Monday of the week (lib/planTaskDone.ts). */
  planTaskDone?: Record<string, string>
  /** When plan tasks were ticked: date -> hour -> how many, for the Calendar's Analysis (lib/planTaskDone.ts). */
  doneHours?: Record<string, Record<string, number>>
  /** Each ticked plan task's date and hour, so unticking takes back the right one. */
  planTaskAt?: Record<string, string>
  /** The energy level chosen each day in the Calendar, for Analysis (lib/dayTheme.ts). */
  energyByDay?: Record<string, 'worst' | 'average' | 'best'>
  /** Only the person's explicit choice; never why they chose it or Journal text. */
  planTiming?: import('./calendarModel').PlanTiming
  /** Sunny Day or Grey Day, chosen for a date in the Calendar (lib/dayTheme.ts). */
  dayThemes?: Record<string, 'sunny' | 'grey'>
  /** The weekly email: what they saved, plus new picks (lib/weeklyPicks.ts; default off). */
  weeklyPicks?: { enabled: boolean; consent?: string; updatedAt: string }
  /** What motivates them and their life stage, from the "Complete your profile" card (lib/motivationChoices.ts). */
  motivation?: import('./motivationChoices').MotivationAnswer
  /** An explicit choice always wins over the full-view companion default. */
  taskCompanion?: boolean
  /**
   * How the app and its AI write about autism and other differences:
   * identity-first ("autistic person") or person-first ("person with
   * autism"); '' is no preference (lib/languageStyle.ts; Riipen Labs, Group
   * 15: "offer the choice rather than picking one house style").
   */
  languageStyle?: 'identity' | 'person' | ''
  /**
   * Their biggest dream, beyond any one goal, on the Ideal Self page. Setup
   * asked it on its goal step until Riipen Labs, Group 17 found it "front
   * loads personal questions ... before trust is established"; a new plan
   * still uses it.
   */
  biggestDream?: string
  /**
   * Who invited them, in their own words, from the questions after setup
   * (Riipen Labs, Group 15: "Let them name who invited them"). Only theirs to
   * see; never counted or sent anywhere.
   */
  invitedBy?: string
  /** The emails for their first two weeks, on days 1, 7 and 14 (lib/firstWeeks.ts; Group 15). */
  firstWeeks?: import('./firstWeeks').FirstWeeksChoice
  /** Personality, optional (app/profile/personality; lib/personality.ts): their answers, the bands, a type label, or "not for me". */
  personality?: import('./personality').PersonalityChoice
  /**
   * For someone here for another person (a parent, sibling, friend): that
   * person's dream, how things could be between them, and the look of that
   * person's Dream Self, on the Ideal Self page (Odosa and Eli, October 2026).
   */
  supported?: { dream?: string; relationship?: string; appearance?: { hairStyle: string; hairColor: string; skinColor: string } }
  /** ISO timestamp of last update — useful for analytics. */
  updatedAt?: string
}

export type FontScale = 'default' | 'large' | 'xlarge'

export interface AccessibilitySettings {
  fontScale: FontScale
  highContrast: boolean
  reduceMotion: boolean
  dyslexiaFont: boolean
  underlineLinks: boolean
  /** Play a short "pop" when a task is completed (Liam). Default on. */
  soundEffects: boolean
  spokenDescriptions: boolean
  voiceNavigation: boolean
  /** The voice used when the app speaks (a browser voice name); '' is the browser's default. */
  voiceName: string
  /** Speaking speed: 0.8 slower, 1 normal, 1.2 faster (lib/speech.ts). */
  speechRate: number
  /** Speaking volume, 0 to 1. */
  speechVolume: number
  /** Dark mode, experimental (Riipen Labs, Group 34, slide 25). On this device only, like the rest. */
  darkMode?: boolean
  /**
   * Soft colours: every colour on the page made less bright (Riipen Labs,
   * Group 16: "bright, vibrant icons which may not be friendly for certain
   * individuals", "neurodivergent friendly colour schemes"). On this device.
   * Kept for settings saved before colorStrength, which replaced it.
   */
  softColors?: boolean
  /**
   * Colour strength, from softest to brightest (the team's planning note,
   * October 2026: "dull or brighten the colors"). On this device. Read it
   * with colourStrengthOf, which also understands softColors.
   */
  colorStrength?: ColourStrength
  /**
   * "Listen to this page" at the foot of every page, read with the voice and
   * speed above (the planning note, October 2026, Goal 10: "make the site
   * audible"). On unless turned off. ResourceHub follows it.
   */
  readAloud?: boolean
  /** A note for today at the foot of each page (Goal 11, the Positivity Quota). On unless turned off. */
  dailyNotes?: boolean
  /**
   * How they see the screen (Odosa, October 2026: "give anyone who selects
   * 'blind' or something similar [a way] to 'hear' what a certain part is,
   * and to 'voice command' & 'talk' with the app"). Choosing low vision or
   * blind turns on voice commands, and spoken descriptions unless they use a
   * screen reader (which already speaks). '' is no answer.
   */
  vision?: '' | 'low' | 'blind'
  /** They use a screen reader (VoiceOver, NVDA, JAWS, TalkBack). */
  screenReader?: boolean
}

/**
 * What choosing how you see the screen turns on: voice commands and "Listen
 * to this page" for low vision or blind, and spoken descriptions too unless
 * a screen reader already speaks. Never turns anything off.
 */
export function visionSettings(vision: AccessibilitySettings['vision'], screenReader: boolean): Partial<AccessibilitySettings> {
  if (vision !== 'low' && vision !== 'blind') return { vision: vision || '', screenReader }
  return { vision, screenReader, voiceNavigation: true, readAloud: true, ...(screenReader ? {} : { spokenDescriptions: true }) }
}

export const DEFAULT_ACCESSIBILITY: AccessibilitySettings = {
  fontScale: 'default',
  highContrast: false,
  reduceMotion: false,
  dyslexiaFont: false,
  underlineLinks: false,
  soundEffects: true,
  spokenDescriptions: false,
  voiceNavigation: false,
  voiceName: '',
  speechRate: 1,
  speechVolume: 1,
  readAloud: true,
  dailyNotes: true,
}

export const DEFAULT_LAYOUT: LayoutPositions = {
  pinwheelSide: 'left',
  widgetSize: 'medium',
  accent: 'cyan',
  theme: 'earthy',
}

/** The weekly email's switch in Settings, kept with the choice as its consent record (lib/weeklyPicks.ts sends it). */
export const WEEKLY_PICKS_CONSENT = 'A weekly email on Mondays: what I saved in ResourceHub, plus new picks for me.'

export const DEFAULT_REMINDERS: ReminderPreferences = {
  enabled: false,
  channel: 'email',
  contact: '',
  time: '09:00',
  consent: false,
}


// ── Layout option metadata (single source of truth for UI + CSS) ──

export const WIDGET_SIZES: { id: LayoutPositions['widgetSize']; label: string }[] = [
  { id: 'small', label: 'Small' },
  { id: 'medium', label: 'Medium' },
  { id: 'large', label: 'Large' },
]

/** Accent theme keys with a representative swatch color (for the picker UI). */
export const ACCENTS: { id: LayoutPositions['accent']; label: string; swatch: string }[] = [
  { id: 'cyan', label: 'Cyan', swatch: '#06b6d4' },
  { id: 'purple', label: 'Purple', swatch: '#8b5cf6' },
  { id: 'emerald', label: 'Emerald', swatch: '#10b981' },
  { id: 'amber', label: 'Amber', swatch: '#f59e0b' },
  { id: 'rose', label: 'Rose', swatch: '#f43f5e' },
]

/** The colour themes, Earthy first (the default); Classic is the original colours. */
export const COLOUR_THEMES: { id: ColourTheme; label: string; hint: string }[] = [
  { id: 'earthy', label: 'Earthy', hint: 'Green and watery blue' },
  { id: 'ocean', label: 'Ocean', hint: 'Sea blues and aqua' },
  { id: 'sand', label: 'Sand', hint: 'Warm browns and dusty blue' },
  // The products round's planning note: "Warm orange (warm mode) / soft lilac (cool mode)".
  { id: 'warm', label: 'Warm', hint: 'Warm orange' },
  { id: 'cool', label: 'Cool', hint: 'Soft lilac' },
  // The Tidbits round's planning note: "Bakery - Golden, Light & Dark Brown".
  { id: 'bakery', label: 'Bakery', hint: 'Golden, light and dark brown' },
  { id: 'classic', label: 'Classic', hint: 'The original purple and blue' },
]

export const COLOUR_STRENGTHS: { id: ColourStrength; label: string }[] = [
  { id: 'softest', label: 'Softest' },
  { id: 'soft', label: 'Softer' },
  { id: 'usual', label: 'Usual' },
  { id: 'bright', label: 'Brighter' },
  { id: 'brightest', label: 'Brightest' },
]

export function themeOf(layout?: Partial<LayoutPositions>): ColourTheme {
  const t = layout?.theme
  return COLOUR_THEMES.some((x) => x.id === t) ? (t as ColourTheme) : 'earthy'
}

/** The colour strength, Soft colours included (saved before colorStrength). */
export function colourStrengthOf(a?: Partial<AccessibilitySettings>): ColourStrength {
  const c = a?.colorStrength
  if (c && COLOUR_STRENGTHS.some((x) => x.id === c)) return c
  return a?.softColors ? 'soft' : 'usual'
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  ageRange: '',
  techSavvy: '',
  viewPreference: '',
  layout: { ...DEFAULT_LAYOUT },
  accessibility: { ...DEFAULT_ACCESSIBILITY },
  language: 'en',
  reminders: { ...DEFAULT_REMINDERS },
}

const LS_KEY = 'autinerary_preferences'

// ── Option metadata (single source of truth for UI + analytics) ──

export const AGE_RANGES: { id: AgeRange; label: string }[] = [
  { id: '18-24', label: '18–24' },
  { id: '25-40', label: '25–39' },
  { id: '40-65', label: '40–64' },
  { id: '65+', label: '65+' },
]

export const TECH_SAVVY: { id: TechSavvy; label: string; hint: string }[] = [
  { id: 'not_at_all', label: 'Not at all', hint: 'I rarely use apps' },
  { id: 'somewhat', label: 'Somewhat', hint: 'I use apps sometimes' },
  { id: 'always', label: 'Always', hint: 'I use apps all the time' },
]

// No emoji (Riipen Labs, Group 9: "the frequent use of emojis, bright
// colours, and game-like visual elements"; docs/design-guide.md). Settings
// draws a plain icon for each (components/SettingsPreferences.tsx).
export const VIEW_PREFERENCES: {
  id: ViewPreference
  label: string
  hint: string
}[] = [
  { id: 'plain', label: 'Plain', hint: 'Clean and simple' },
  { id: 'pretty', label: 'Pretty', hint: 'Nice, but not distracting' },
  { id: 'exciting', label: 'Exciting', hint: 'Lively, but not too much' },
  { id: 'fun', label: 'Fun', hint: 'Full of energy and play' },
]

/**
 * How "much" visual energy a view preference implies (0–3). Everything stays a
 * gamified checklist; this only scales animation/decoration intensity.
 */
export const VIEW_ENERGY: Record<ViewPreference, number> = {
  plain: 0,
  pretty: 1,
  exciting: 2,
  fun: 3,
}

/**
 * Compute the *effective* gamification energy (0–3) for a user, adapting the
 * chosen view preference to the audience. The journey is always a gamified
 * checklist — this only tunes HOW MUCH visual energy we render so the UI feels
 * right for who's using it (a calmer experience for seniors / less tech-savvy
 * users, the full playful treatment for younger, app-fluent users).
 *
 * Rules (only ever *cap* the user's own choice — never force more energy than
 * they asked for):
 *  - 65+ audience → cap at 1 (pretty). Big celebratory motion can be jarring.
 *  - 40–65 audience → cap at 2 (exciting).
 *  - "Not at all" tech-savvy → cap at 1 (keep it simple and legible).
 *  - "Somewhat" tech-savvy → cap at 2.
 * The lowest applicable cap wins. If the user picked "plain", it stays plain.
 */
export function computeEnergy(prefs: UserPreferences): number {
  const base = prefs.viewPreference ? VIEW_ENERGY[prefs.viewPreference] : 1
  let cap = 3
  if (prefs.ageRange === '65+') cap = Math.min(cap, 1)
  else if (prefs.ageRange === '40-65') cap = Math.min(cap, 2)
  if (prefs.techSavvy === 'not_at_all') cap = Math.min(cap, 1)
  else if (prefs.techSavvy === 'somewhat') cap = Math.min(cap, 2)
  return Math.min(base, cap)
}

export function taskPresentation(prefs: UserPreferences, ready: boolean, simple: boolean, systemReduced: boolean) {
  const plain = simple || computeEnergy(prefs) === 0
  const quiet = !ready || plain || systemReduced || prefs.accessibility.reduceMotion
  return { plain, quiet, companionOn: ready && (prefs.taskCompanion ?? !quiet) }
}

// ── Persistence ──

export function loadPreferences(): UserPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_PREFERENCES }
  try {
    const raw = localStorage.getItem(LS_KEY)
    if (!raw) return { ...DEFAULT_PREFERENCES }
    const parsed = JSON.parse(raw)
    return {
      ...DEFAULT_PREFERENCES,
      ...parsed,
      layout: { ...DEFAULT_LAYOUT, ...(parsed.layout || {}) },
      accessibility: { ...DEFAULT_ACCESSIBILITY, ...(parsed.accessibility || {}) },
      reminders: { ...DEFAULT_REMINDERS, ...(parsed.reminders || {}) },
    }
  } catch {
    return { ...DEFAULT_PREFERENCES }
  }
}

export function savePreferences(prefs: Partial<UserPreferences>): UserPreferences {
  const current = loadPreferences()
  const next: UserPreferences = {
    ...current,
    ...prefs,
    layout: { ...current.layout, ...(prefs.layout || {}) },
    accessibility: { ...current.accessibility, ...(prefs.accessibility || {}) },
    // A reminders patch is the whole of them, as the account stores it (app/api/me/preferences replaces
    // `reminders`). Merged into this device's copy, an end date taken away ("Keep sending after that") came back
    // here, and was sent again with the next change.
    reminders: prefs.reminders ? { ...DEFAULT_REMINDERS, ...prefs.reminders } : current.reminders,
    updatedAt: new Date().toISOString(),
  }
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(next))
    // Let same-tab listeners know (storage event only fires cross-tab).
    window.dispatchEvent(new CustomEvent('autinerary:prefs', { detail: next }))
  } catch {
    /* quota — ignore */
  }
  return next
}

/** Update just the layout positions (used by in-app customization controls). */
export function saveLayout(layout: Partial<LayoutPositions>): UserPreferences {
  return savePreferences({ layout: layout as LayoutPositions })
}

/** Update just the accessibility settings. */
export function saveAccessibility(a11y: Partial<AccessibilitySettings>): UserPreferences {
  return savePreferences({ accessibility: a11y as AccessibilitySettings })
}

/**
 * Apply accessibility settings to the document root as data-attributes and a
 * font-scale class. Global CSS keys off these. Safe to call repeatedly.
 */
export function applyAccessibility(a11y: AccessibilitySettings): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.dataset.fontScale = a11y.fontScale
  root.dataset.highContrast = a11y.highContrast ? 'on' : 'off'
  root.dataset.reduceMotion = a11y.reduceMotion ? 'on' : 'off'
  root.dataset.dyslexiaFont = a11y.dyslexiaFont ? 'on' : 'off'
  root.dataset.underlineLinks = a11y.underlineLinks ? 'on' : 'off'
  root.dataset.darkMode = a11y.darkMode ? 'on' : 'off'
  root.dataset.colorStrength = colourStrengthOf(a11y)
}

/**
 * Apply view/layout preferences to the document root as data-attributes.
 * Global CSS keys off these to scale widgets, tune visual energy, and set the
 * accent color. Everything stays a gamified checklist — this only changes HOW
 * MUCH visual energy and which accent we render.
 */
export function applyLayout(prefs: UserPreferences): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.dataset.widgetSize = prefs.layout.widgetSize
  root.dataset.accent = prefs.layout.accent
  root.dataset.pinwheelSide = prefs.layout.pinwheelSide
  root.dataset.theme = themeOf(prefs.layout)
  // Visual energy 0–3, adapted to the audience (age + tech comfort).
  root.dataset.viewEnergy = String(computeEnergy(prefs))
}
