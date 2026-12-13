'use client'

/**
 * The preference block on the main Settings page (Odosa's settings feedback).
 *
 * Language lives here rather than under Accessibility: needing a different
 * language is not a disability, and burying it there made it hard to find for
 * the people most likely to need it.
 */

import { useEffect, useState } from 'react'
import { Languages, Layers, Palette, Maximize, MoveHorizontal, Check, Mail, Square, Flower2, Zap, PartyPopper, type LucideIcon } from 'lucide-react'
import { usePreferences } from '../context/usePreferences'
import { useTranslation } from '../context/LanguageContext'
import { LANGUAGES, type LanguageCode } from '@/lib/i18n'
import { VIEW_PREFERENCES, WIDGET_SIZES, ACCENTS, WEEKLY_PICKS_CONSENT, loadPreferences, type ViewPreference } from '@/lib/preferences'
import { trackDisplayChoice } from '@/lib/displayChoices'
import { useDisclosure, type DisclosureLevel } from '@/lib/disclosure'
import { parentViewOn } from '@/lib/parentView'
import { todayViewOn } from '@/lib/todayView'
import { useAgentPath } from '../context/AgentPathContext'
import PushOptIn from './PushOptIn'
import ReminderFields from './ReminderFields'
import ColourSettings from './ColourSettings'
import { useAuth } from '../context/AuthContext'
import { FIRST_WEEKS_CONSENT, firstWeeksStillAhead } from '@/lib/firstWeeks'
import { LANGUAGE_STYLES } from '@/lib/languageStyle'
import { browserTimeZone } from '@/lib/reminderSchedule'
import { gaConsent, gaEnabled, setGaConsent } from '@/lib/analytics'
import { browserSaysNo } from '@/lib/consent'

/** Odosa's wording for the four artistic levels, in her order. */
// A plain icon for each look, in place of emoji (Riipen Labs, Group 9).
const LOOK_ICONS: Record<ViewPreference, LucideIcon> = { plain: Square, pretty: Flower2, exciting: Zap, fun: PartyPopper }

const VIEW_LEVEL_COPY: Record<ViewPreference, string> = {
  plain: 'Plain',
  pretty: 'Pretty, but not distracting',
  exciting: 'Exciting, but not too distracting',
  fun: 'Fun',
}

export default function SettingsPreferences() {
  const { prefs, update } = usePreferences()
  const { user, supabaseUser } = useAuth()
  // The plan's norms, for whether the Today view is on by itself (lib/todayView.ts).
  const norms = (useAgentPath().payload as any)?.userProfile?.barrierTypes
  // The whole reminder, fresh from this device: the server replaces it, not
  // merges, and several fields can change in one go.
  const loadReminders = () => loadPreferences().reminders
  const { lang, setLang } = useTranslation()
  const { level, setOverride } = useDisclosure()
  const [showAllLanguages, setShowAllLanguages] = useState(false)

  const translated = LANGUAGES.filter((l) => l.translated)
  const untranslated = LANGUAGES.filter((l) => !l.translated)
  const visible = showAllLanguages ? LANGUAGES : translated

  // "Simplified" vs "Full" is the coarse control Odosa asked for; the
  // three-level machinery underneath stays, with 'standard' reading as Full.
  const isSimplified = level === 'simple'
  const setView = (v: 'simple' | 'full') => setOverride(v as DisclosureLevel)

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 mb-6">
      <h2 className="text-xl font-bold mb-1">Display &amp; Language</h2>
      <p className="text-slate-600 mb-6 text-sm">
        How the app looks, how much it shows you at once, and what language it speaks.
      </p>

      {/* ── Language ───────────────────────────────────────────── */}
      <section className="mb-8" data-info="Changes the language the app is written in.">
        <label className="flex items-center gap-2 font-semibold text-slate-800 mb-2">
          <Languages className="w-4 h-4 text-cyan-600" /> Language
        </label>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {visible.map((l) => (
            <button
              key={l.code}
              disabled={!l.translated}
              onClick={() => setLang(l.code as LanguageCode)}
              aria-pressed={lang === l.code}
              data-info={
                l.translated
                  ? `Switches the app to ${l.english}.`
                  : `${l.english} is on the list but not translated yet, so the app will stay in English.`
              }
              className={`px-3 py-2.5 rounded-xl border-2 text-left transition-all ${
                lang === l.code ? 'border-cyan-500 bg-cyan-50' : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center gap-2">
                <span className="text-lg">{l.flag}</span>
                <span className={`text-sm font-medium ${lang === l.code ? 'text-cyan-700' : 'text-slate-700'}`}>
                  {l.label}
                </span>
              </div>
              <div className="text-[0.6875rem] text-slate-600 mt-0.5">
                {l.english}
                {!l.translated && ' · not translated yet'}
              </div>
            </button>
          ))}
        </div>

        {!showAllLanguages && untranslated.length > 0 && (
          <button
            onClick={() => setShowAllLanguages(true)}
            className="mt-3 text-sm font-medium text-cyan-700 hover:underline"
          >
            Show {untranslated.length} more languages
          </button>
        )}

        <p className="text-xs text-slate-600 mt-2">
          Core navigation is available in {translated.length} languages. Some pages still use English.
          Languages marked "not translated yet" are not available to select.
        </p>
      </section>

      {/* ── Words we use (Riipen Labs, Group 15: "offer the choice rather
           than picking one house style"; lib/languageStyle.ts) ── */}
      <section id="words" aria-labelledby="words-heading" className="mb-8 scroll-mt-24">
        <h3 id="words-heading" className="flex items-center gap-2 font-semibold text-slate-800 mb-1">
          <Languages className="w-4 h-4 text-cyan-600" aria-hidden="true" /> Words we use
        </h3>
        <p className="text-xs text-slate-600 mb-2">
          How should Autinerary write about autism, ADHD and other differences? Used when your plan and the
          assistant&apos;s answers are written. The app&apos;s own pages say &ldquo;neurodivergent&rdquo; where they can.
        </p>
        <div role="radiogroup" aria-labelledby="words-heading" className="grid gap-2 sm:grid-cols-3">
          {LANGUAGE_STYLES.map((style) => {
            const on = (prefs.languageStyle || '') === style.id
            return (
              <button
                key={style.id || 'none'}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => update({ languageStyle: style.id })}
                className={`rounded-xl border-2 px-3 py-2 text-left text-sm transition-colors ${on ? 'border-cyan-600 bg-cyan-50 text-cyan-900' : 'border-slate-200 text-slate-800 hover:border-slate-300'}`}
              >
                <span className="flex items-center gap-1 font-semibold">{on && <Check className="h-4 w-4" aria-hidden="true" />}{style.label}</span>
                <span className="block text-xs text-slate-700">{style.example}</span>
              </button>
            )
          })}
        </div>
      </section>

      {/* ── Views ──────────────────────────────────────────────── */}
      <section className="mb-8">
        <label className="flex items-center gap-2 font-semibold text-slate-800 mb-1">
          <Layers className="w-4 h-4 text-cyan-600" /> Views
        </label>
        <p className="text-xs text-slate-500 mb-2">How many features you see at a time.</p>
        <div className="grid grid-cols-2 gap-3">
          {([
            { id: 'simple' as const, label: 'Simplified View', hint: 'Just the essentials.' },
            { id: 'full' as const, label: 'Full View', hint: 'Everything the app can do.' },
          ]).map((v) => {
            const active = v.id === 'simple' ? isSimplified : !isSimplified
            return (
              <button
                key={v.id}
                onClick={() => setView(v.id)}
                aria-pressed={active}
                data-info={`${v.label}: ${v.hint}`}
                className={`px-4 py-3 rounded-xl border-2 text-left transition-all ${
                  active ? 'border-cyan-500 bg-cyan-50' : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  {active && <Check className="w-3.5 h-3.5 text-cyan-700" />}
                  <span className={`text-sm font-semibold ${active ? 'text-cyan-700' : 'text-slate-700'}`}>
                    {v.label}
                  </span>
                </div>
                <div className="text-xs text-slate-500 mt-0.5">{v.hint}</div>
              </button>
            )
          })}
        </div>
        <p className="text-xs text-slate-600 mt-2">New accounts start in Simplified View.</p>

        {/* The parent view (lib/parentView.ts): on by itself for "My child"; anyone can switch it on or off. */}
        <label className="mt-4 flex items-start gap-3 rounded-xl border border-slate-200 p-4 text-sm text-slate-700 cursor-pointer" data-parent-view-switch>
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4"
            checked={parentViewOn(prefs)}
            onChange={(e) => update({ parentView: e.target.checked })}
          />
          <span>
            <span className="block font-semibold text-slate-800">Parent view</span>
            <span className="block text-xs text-slate-600 mt-0.5">
              In Simplified View, a calmer Home for parents: your next step together, your children, places for families, and
              how we keep your family’s information safe, with four tabs (Home, Calendar, Family, Resources). On for people who
              chose “My child” when asked who they are here for.
            </span>
          </span>
        </label>

        {/* The Today view (lib/todayView.ts): on by itself for someone planning for themselves with ADHD. */}
        <label className="mt-3 flex items-start gap-3 rounded-xl border border-slate-200 p-4 text-sm text-slate-700 cursor-pointer" data-today-view-switch>
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4"
            checked={todayViewOn(prefs, norms)}
            onChange={(e) => update({ todayView: e.target.checked })}
          />
          <span>
            <span className="block font-semibold text-slate-800">Today view</span>
            <span className="block text-xs text-slate-600 mt-0.5">
              In Simplified View, one thing at a time: how much energy you have today, one next step, your week with no
              streak to lose, and one thing from ResourceHub, with four tabs (Today, My Path, Calendar, Resources). Made
              with ADHD in mind, and on for people who told us ADHD is one of their norms. The parent view comes first
              when both are on.
            </span>
          </span>
        </label>
      </section>

      {/* ── Colours: the theme and how strong ─────────────────────
          The team's planning note, October 2026: "add a general option in
          Settings to customize the colors, and dull or brighten the colors". */}
      <section className="mb-8" aria-labelledby="settings-colours-heading">
        <h3 id="settings-colours-heading" className="flex items-center gap-2 font-semibold text-slate-800 mb-1">
          <Palette className="w-4 h-4 text-cyan-600" aria-hidden="true" /> Colours
        </h3>
        <p className="text-xs text-slate-500 mb-3">The app&apos;s colours, here and on ResourceHub. The theme follows your account; the strength stays on this device.</p>
        <ColourSettings idPrefix="settings-colours" />
      </section>

      {/* ── How lively it looks ────────────────────────────────────
          It was "Colours & artistic design", but it changes motion and
          decoration, not colours; the colours are above. */}
      <section className="mb-8">
        <label className="flex items-center gap-2 font-semibold text-slate-800 mb-1">
          <Flower2 className="w-4 h-4 text-cyan-600" aria-hidden="true" /> How lively it looks
        </label>
        <p className="text-xs text-slate-500 mb-2">How much the app moves and decorates itself.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {VIEW_PREFERENCES.map((v, i) => {
            const LookIcon = LOOK_ICONS[v.id]
            return (
            <button
              key={v.id}
              onClick={() => update({ viewPreference: v.id })}
              aria-pressed={prefs.viewPreference === v.id}
              data-info={`Level ${i + 1}: ${VIEW_LEVEL_COPY[v.id]}.`}
              className={`px-4 py-3 rounded-xl border-2 text-left transition-all ${
                prefs.viewPreference === v.id ? 'border-cyan-500 bg-cyan-50' : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center gap-2">
                <LookIcon className="h-5 w-5 text-slate-700" aria-hidden="true" />
                <span
                  className={`text-sm font-semibold ${
                    prefs.viewPreference === v.id ? 'text-cyan-700' : 'text-slate-700'
                  }`}
                >
                  Lvl {i + 1}: {VIEW_LEVEL_COPY[v.id]}
                </span>
              </div>
            </button>
            )
          })}
        </div>
      </section>

      {/* ── Placement & size ───────────────────────────────────── */}
      <section className="mb-8">
        <label className="flex items-center gap-2 font-semibold text-slate-800 mb-1">
          <MoveHorizontal className="w-4 h-4 text-cyan-600" /> Where things sit
        </label>
        <p className="text-xs text-slate-500 mb-2">Move the Races pinwheel to whichever side suits you.</p>
        <div className="grid grid-cols-2 gap-3">
          {(['left', 'right'] as const).map((side) => (
            <button
              key={side}
              onClick={() => update({ layout: { ...prefs.layout, pinwheelSide: side } })}
              aria-pressed={prefs.layout.pinwheelSide === side}
              data-info={`Puts the Races pinwheel on the ${side} of the screen.`}
              className={`px-4 py-3 rounded-xl border-2 text-sm font-semibold capitalize transition-all ${
                prefs.layout.pinwheelSide === side
                  ? 'border-cyan-500 bg-cyan-50 text-cyan-700'
                  : 'border-slate-200 text-slate-700 hover:border-slate-300'
              }`}
            >
              Pinwheel on the {side}
            </button>
          ))}
        </div>
      </section>

      <section className="mb-8">
        <label className="flex items-center gap-2 font-semibold text-slate-800 mb-2">
          <Maximize className="w-4 h-4 text-cyan-600" /> Widget size
        </label>
        <div className="grid grid-cols-3 gap-3">
          {WIDGET_SIZES.map((w) => (
            <button
              key={w.id}
              onClick={() => update({ layout: { ...prefs.layout, widgetSize: w.id } })}
              aria-pressed={prefs.layout.widgetSize === w.id}
              data-info={`Makes the main buttons and cards ${w.label.toLowerCase()}.`}
              className={`px-4 py-3 rounded-xl border-2 text-center transition-all ${
                prefs.layout.widgetSize === w.id ? 'border-cyan-500 bg-cyan-50' : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div
                className={`font-bold ${
                  w.id === 'small' ? 'text-sm' : w.id === 'medium' ? 'text-base' : 'text-lg'
                } ${prefs.layout.widgetSize === w.id ? 'text-cyan-700' : 'text-slate-700'}`}
              >
                Aa
              </div>
              <div className="text-xs text-slate-500 mt-0.5">{w.label}</div>
            </button>
          ))}
        </div>
      </section>

      <section>
        <label className="flex items-center gap-2 font-semibold text-slate-800 mb-2">
          <Palette className="w-4 h-4 text-cyan-600" /> Accent colour
        </label>
        <p className="mb-2 text-xs text-slate-600">Colours checkboxes, sliders, progress bars and the highlight on text you select.</p>
        <div className="flex flex-wrap gap-3">
          {ACCENTS.map((a) => (
            <button
              key={a.id}
              onClick={() => { update({ layout: { ...prefs.layout, accent: a.id } }); trackDisplayChoice(`display_accent_${a.id}`) }}
              aria-label={a.label}
              aria-pressed={prefs.layout.accent === a.id}
              data-info={`Uses ${a.label.toLowerCase()} for checkboxes, sliders, progress bars and selected text.`}
              className={`w-11 h-11 rounded-full border-2 transition-all ${
                prefs.layout.accent === a.id ? 'border-slate-800 scale-110' : 'border-white shadow'
              }`}
              style={{ backgroundColor: a.swatch }}
              title={a.label}
            />
          ))}
        </div>
      </section>

      {/* Every email Autinerary can send on its own, with its switch. The
          reminder email and the post-setup page both say these can be turned
          off in Settings; this is where. (The beta session's task 7, "stop the
          app sending you emails", had no answer for daily reminders.) */}
      <section id="emails" aria-labelledby="emails-heading" className="scroll-mt-24">
        <h3 id="emails-heading" className="flex items-center gap-2 font-semibold text-slate-800 mb-2">
          <Mail className="w-4 h-4 text-cyan-700" aria-hidden="true" /> Emails
        </h3>
        <label className="mb-3 flex items-start gap-3 text-sm text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(prefs.reminders?.enabled)}
            onChange={(e) => {
              // Turned on here, it has no end date: an old "first two weeks"
              // end would otherwise stop it before it started.
              const { until, ...rest } = prefs.reminders || ({} as typeof prefs.reminders)
              // Turned on, an emailed reminder goes to this account's own
              // email, which can be changed just below. An address kept on this
              // device could be the last person's on a shared browser (bug
              // audit, 17 November 2026), so it is never the default.
              const byEmail = (rest.channel || 'email') === 'email'
              update({
                reminders: {
                  ...rest,
                  ...(e.target.checked ? {} : until ? { until } : {}),
                  enabled: e.target.checked,
                  contact: e.target.checked && byEmail ? user?.email || rest.contact || '' : rest.contact || user?.email || '',
                },
              })
            }}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-cyan-700 focus:ring-cyan-500"
          />
          <span>Daily reminder to check my Path, at a time I choose.</span>
        </label>
        {prefs.reminders?.enabled && (
          <div className="mb-4 ml-7">
            <ReminderFields
              value={prefs.reminders}
              onChange={(patch) => update({ reminders: { ...loadReminders(), ...patch } })}
            />
            {/* Turned on for the first two weeks only (the "Complete your
                profile" card): say when it stops, and let it go on. */}
            {prefs.reminders.until && (
              <p className="mt-2 text-sm text-slate-700">
                Stops after {new Date(`${prefs.reminders.until}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}, the end of your first two weeks.{' '}
                <button
                  type="button"
                  onClick={() => { const { until, ...rest } = loadReminders(); void until; update({ reminders: rest }) }}
                  className="font-medium text-indigo-800 underline underline-offset-2"
                >
                  Keep sending after that
                </button>
              </p>
            )}
          </div>
        )}
        {/* The first two weeks' emails (lib/firstWeeks.ts; Riipen Labs, Group
            15: "Day 1, Day 7, and Day 14 emails tied to what the user
            actually did"). Offered while one is still to come; shown while
            on, so they can be stopped. */}
        {(prefs.firstWeeks?.enabled || firstWeeksStillAhead(supabaseUser?.created_at || null, prefs.firstWeeks?.timeZone, new Date())) && (
          <label className="mb-3 flex items-start gap-3 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(prefs.firstWeeks?.enabled)}
              onChange={(e) => update({
                firstWeeks: e.target.checked
                  ? { ...(prefs.firstWeeks || {}), enabled: true, consent: FIRST_WEEKS_CONSENT, startedAt: prefs.firstWeeks?.startedAt || new Date().toISOString(), timeZone: prefs.firstWeeks?.timeZone || browserTimeZone(), stoppedAt: null }
                  : { ...(prefs.firstWeeks || { enabled: false }), enabled: false, stoppedAt: new Date().toISOString() },
              })}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-cyan-700 focus:ring-cyan-500"
            />
            <span>Three emails about my first two weeks: the day after I joined, after a week and after two weeks, each about what I have done and one next thing.</span>
          </label>
        )}
        <label className="flex items-start gap-3 text-sm text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(prefs.checkin?.optIn)}
            onChange={(e) => update({ checkin: { optIn: e.target.checked, updatedAt: new Date().toISOString() } })}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-cyan-700 focus:ring-cyan-500"
          />
          <span>If I haven&apos;t opened Autinerary for two weeks, email me one short question about why.</span>
        </label>
        <WeeklyPicksSetting
          enabled={Boolean(prefs.weeklyPicks?.enabled)}
          onChange={(on) => update({ weeklyPicks: { enabled: on, consent: WEEKLY_PICKS_CONSENT, updatedAt: new Date().toISOString() } })}
        />
        <div className="mt-4">
          <PushOptIn />
        </div>
        <AnalyticsSetting />
      </section>
    </div>
  )
}

/**
 * The weekly email with what they saved and new picks (Riipen Labs, Group 11,
 * for people who finished setup; lib/weeklyPicks.ts). Offered once it can be
 * sent, and always shown while it is on, so it can be turned off.
 */
function WeeklyPicksSetting({ enabled, onChange }: { enabled: boolean; onChange: (on: boolean) => void }) {
  const [available, setAvailable] = useState(false)
  useEffect(() => {
    let cancelled = false
    fetch('/api/me/weekly-picks', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!cancelled) setAvailable(Boolean(json?.available))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])
  if (!available && !enabled) return null
  return (
    <label className="mt-3 flex items-start gap-3 text-sm text-slate-700 cursor-pointer">
      <input
        type="checkbox"
        checked={enabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-cyan-700 focus:ring-cyan-500"
      />
      <span>{WEEKLY_PICKS_CONSENT}</span>
    </label>
  )
}

/** Counting how the app is used (lib/consent.ts), and Google Analytics with it when it is set up: this browser's yes
 * or no, as in the cookie banner. */
function AnalyticsSetting() {
  const [on, setOn] = useState(false)
  const [browserNo, setBrowserNo] = useState(false)
  useEffect(() => {
    setOn(gaConsent() === 'yes')
    setBrowserNo(browserSaysNo())
  }, [])
  return (
    <label className="mt-4 flex items-start gap-3 text-sm text-slate-700 cursor-pointer">
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => {
          setOn(e.target.checked)
          setGaConsent(e.target.checked ? 'yes' : 'no')
        }}
        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-cyan-700 focus:ring-cyan-500"
      />
      <span>
        Count which pages I open and how far setup goes, in this browser{gaEnabled() ? ', with Google Analytics' : ''} (never what I
        type, not for ads).{browserNo ? ' Your browser asks sites not to track you, so nothing is counted.' : ''}{' '}
        <a href="/cookies" className="underline">Cookie policy</a>
      </span>
    </label>
  )
}
