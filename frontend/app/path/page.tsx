'use client'

import { useState, useEffect } from 'react'
import { backendAuthHeaders } from '@/lib/backendAuth'
import { withoutHiddenGoals } from '@/lib/hiddenGoals'
import { fetchWithTimeout, isTimeout } from '@/lib/backendTimeout'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { TrendingUp, Target, Zap, Heart, Brain, Users, UserCheck, UserPlus, Lock, Loader2, ChevronRight, Settings, Map, RotateCcw, Quote, GitCompare, Save, Compass, Lightbulb, MapPin, Store } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import LifeStatsCard from '../components/LifeStatsCard'
import StreakBadge from '../components/StreakBadge'
import FirstRunIntro from '../components/FirstRunIntro'
import { useDisclosure } from '@/lib/disclosure'
import { computeRaceProgress, fetchCompletedMilestoneIds, type ProgressMilestone } from '@/lib/raceProgress'
import { saveSnapshot } from '@/lib/pathSnapshots'
import { goHubHref } from '@/lib/serviceHub'
import { listServerPaths, activateServerPath, type ServerPathSummary } from '@/lib/serverPaths'
import { canManageMultiplePaths } from '@/lib/entitlements'
import { selectTodaysAnimal, SPIRIT_ANIMAL_EMOJI } from '@/lib/spiritAnimal'
import { loadChosenPathModel, type ChosenPathModel } from '@/lib/pathModel'
import PathResources, { pathResources } from '@/app/components/PathResources'
import ProfileCompletion from '../components/ProfileCompletion'
import { DisplayButton, DisplayPanel, useDisplayToggle } from '../components/DisplayToggle'
import { normalizeGamification } from '@/lib/gamification'
import StarterChecklist from '../components/StarterChecklist'
import MoreFeaturesOffer from '../components/MoreFeaturesOffer'
import CheckinPrompt from '../components/CheckinPrompt'
import { usePreferences } from '../context/usePreferences'
import { quoteOfTheDay } from '@/lib/quotes'
import QuickLinks from '../components/QuickLinks'
import NoPlanYet from '../components/NoPlanYet'
import PausedBanner from '../components/PausedBanner'
import SupportNotesCard from '../components/SupportNotesCard'
import Define from '../components/Define'
import PickUpWhereYouLeftOff from '../components/PickUpWhereYouLeftOff'
import SuggestedChanges from '../components/SuggestedChanges'
import ParentFamilyCard from '../components/ParentFamilyCard'
import SafePrivateCard from '../components/SafePrivateCard'
import { parentViewOn } from '@/lib/parentView'
import TodayFocus from '../components/TodayFocus'
import { todayViewOn } from '@/lib/todayView'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000'
const SERVICE_HUB_URL = process.env.NEXT_PUBLIC_SERVICE_HUB_URL || 'http://localhost:3001'

interface PathData {
  id: string
  userId: string
  path?: any
  races?: any[]
  milestones?: any[]
  recommendations?: any
  schedule?: any[]
  explanations?: string[]
  agentResponses?: any[]
  userProfile?: any
}

export default function PathView() {
  const router = useRouter()
  const { supabaseUser, fetchWithAuth } = useAuth()
  const { isSimple, level, setOverride } = useDisclosure()
  const { prefs } = usePreferences()
  // The parent view (lib/parentView.ts): in Simplified View, a parent's Path is the family's Home: the next step
  // together, their children, the parent Quick Links and "Safe and private", with nothing game-like in the header.
  const parentLayout = isSimple && parentViewOn(prefs)
  const parentFirstName = String(supabaseUser?.user_metadata?.full_name || supabaseUser?.user_metadata?.name || '').trim().split(/\s+/)[0]
  // Display (Riipen Labs, Group 26: "Personalize" as a toggle on the home page).
  const display = useDisplayToggle()
  // Reshuffle the motivational message on every visit (new mount = new seed),
  // so returning to the Path always surfaces a fresh line (Liam/pinwheel).

  const [pathData, setPathData] = useState<PathData | null>(null)
  // The Today view (lib/todayView.ts): in Simplified View, one thing at a time, for someone planning for themselves
  // whose norms include ADHD, or anyone who turned it on in Settings. The parent view comes first for a parent.
  const todayLayout = isSimple && !parentLayout && todayViewOn(prefs, (pathData as any)?.userProfile?.barrierTypes)
  const [isLoadingPath, setIsLoadingPath] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [completedMilestoneIds, setCompletedMilestoneIds] = useState<Set<string>>(new Set())
  const [showResetConfirm, setShowResetConfirm] = useState(false)
  const [savedSnapshotName, setSavedSnapshotName] = useState<string | null>(null)
  const [serverPaths, setServerPaths] = useState<ServerPathSummary[]>([])
  // Onboarding preferences kept locally, for paths generated before the server
  // started storing them.
  const [localProfilePrefs, setLocalProfilePrefs] = useState<any>(null)
  const [chosenModel, setChosenModel] = useState<ChosenPathModel | null>(null)

  useEffect(() => {
    setChosenModel(loadChosenPathModel())
  }, [])

  useEffect(() => {
    try {
      const raw = localStorage.getItem('autinerary_profile')
      if (raw) setLocalProfilePrefs(JSON.parse(raw)?.preferences ?? null)
    } catch {
      /* a blocked or corrupt profile just means no spirit animal */
    }
  }, [])
  const [switchingPath, setSwitchingPath] = useState(false)

  // Reset the current path: clears the locally cached onboarding draft / path
  // seeds and sends the user back through onboarding to build a fresh path.
  const handleResetPath = () => {
    try {
      ;['autinerary_onboarding_draft', 'autinerary_path_seed', 'autinerary_profile'].forEach((k) =>
        localStorage.removeItem(k)
      )
    } catch {
      /* ignore storage errors */
    }
    router.push('/onboarding')
  }
  // Real milestone completions (race_progress) — used to compute how much
  // progress the user has actually made on each race. Refetches when the tab
  // regains focus so returning from the Races page shows fresh numbers.
  useEffect(() => {
    if (!supabaseUser?.id) return
    let cancelled = false
    const load = async () => {
      const ids = await fetchCompletedMilestoneIds()
      if (!cancelled) setCompletedMilestoneIds(ids)
    }
    load()
    const onFocus = () => { load() }
    const onVisible = () => { if (document.visibilityState === 'visible') load() }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [supabaseUser?.id])

  // Fetch AI-generated path on mount.
  useEffect(() => {
    let cancelled = false
    const fetchPath = async () => {
      const pathId = supabaseUser?.user_metadata?.path_id
      const userId = supabaseUser?.id
      // Goals taken out in "Your Goals, Dreams & Obstacles" stay in the plan,
      // and no page shows them (lib/hiddenGoals.ts); the Path showed them.
      const show = (payload: any) => { if (!cancelled) setPathData(payload ? withoutHiddenGoals(payload) : null) }

      try {
        // 1. Same-origin Supabase route FIRST. This is always reachable (part
        //    of the Next.js app) and holds the path the backend already wrote,
        //    so the Path renders even when FastAPI is asleep/down (Render free
        //    tier sleeps) or not running locally — matching AgentPathContext.
        //    An answer with no plan (payload: null) means there is none: the
        //    backend isn't asked as well, so people with no plan don't wait for
        //    it to wake. Only a network error or a 5xx falls back.
        let fallBack = false
        try {
          // The session's token goes too, in case the cookie isn't read.
          const meRes = await fetchWithAuth('/api/me/path', { cache: 'no-store', headers: await backendAuthHeaders() })
          if (meRes.ok) {
            const json = await meRes.json()
            show(json?.payload || null)
            return
          }
          fallBack = meRes.status >= 500
        } catch {
          fallBack = true
        }
        if (!fallBack) return

        // 2. FastAPI fallback, bounded: it can take over a minute to wake
        //    (lib/backendTimeout.ts).
        let response: Response | null = null
        if (pathId) {
          response = await fetchWithTimeout(`${API_URL}/api/onboarding/path/${pathId}`, { headers: await backendAuthHeaders() })
        }
        if ((!response || !response.ok) && userId) {
          response = await fetchWithTimeout(`${API_URL}/api/onboarding/user/${userId}/path`, { headers: await backendAuthHeaders() })
        }

        if (response && response.ok) {
          show(await response.json())
        }
        // No path anywhere yet → leave pathData null; the view shows honest
        // empty states rather than a scary "backend down" banner.
      } catch (err) {
        // Only reached if BOTH Supabase and FastAPI are unreachable.
        if (!cancelled) setLoadError(isTimeout(err)
          ? 'Your path is taking longer than usual to load. Please try again in a minute.'
          : 'Could not load your path. Check your connection.')
      } finally {
        if (!cancelled) setIsLoadingPath(false)
      }
    }

    fetchPath()
    return () => { cancelled = true }
  }, [supabaseUser])

  // Load the user's saved paths for the multi-path switcher.
  useEffect(() => {
    if (!supabaseUser?.id) return
    let cancelled = false
    listServerPaths(supabaseUser.id).then((paths) => {
      if (!cancelled) setServerPaths(paths)
    })
    return () => { cancelled = true }
  }, [supabaseUser?.id, pathData?.id])

  // After an accepted suggested change (Adaptation, STEP 73), show the plan as it is now.
  const reloadPath = async () => {
    if (!pathData?.id) return
    try {
      const res = await fetchWithTimeout(`${API_URL}/api/onboarding/path/${pathData.id}`, { cache: 'no-store', headers: await backendAuthHeaders() })
      if (res.ok) setPathData(withoutHiddenGoals(await res.json()))
    } catch {
      /* the plan on screen stays; the next visit reads it again */
    }
  }

  // Switch the active path and reload it into the view.
  const handleSwitchPath = async (newPathId: string) => {
    const userId = supabaseUser?.id
    if (!userId || !newPathId) return
    setSwitchingPath(true)
    try {
      await activateServerPath(userId, newPathId)
      const res = await fetchWithTimeout(`${API_URL}/api/onboarding/path/${newPathId}`, { cache: 'no-store', headers: await backendAuthHeaders() })
      if (res.ok) {
        setPathData(withoutHiddenGoals(await res.json()))
        setServerPaths((prev) => prev.map((p) => ({ ...p, isActive: p.pathId === newPathId })))
      }
    } catch (e) {
      setLoadError(isTimeout(e) ? 'Switching plans is taking longer than usual. Please try again in a minute.' : 'That plan couldn’t be opened just now. Please try again.')
    } finally {
      setSwitchingPath(false)
    }
  }

  // ── Derive data from AI path or use defaults ──

  const userName = supabaseUser?.user_metadata?.name || supabaseUser?.email?.split('@')[0] || 'Explorer'

  // Spirit animals: the ones chosen in Settings (the "Complete your profile"
  // card links there), which setup no longer asks for (Riipen Labs, Groups 25
  // to 30). Before, the Path read only setup's answer, on the stored path or
  // the local profile, so a choice made in Settings never showed here; those
  // stay as the fallback for people who chose them in setup.
  // No default pair here: the old fallback showed everyone an owl and a fox,
  // so a user who picked a wolf saw someone else's animals as their own.
  const chosen = prefs.gamification ? normalizeGamification(prefs.gamification) : null
  const spiritPrefs = (chosen && chosen.animals.some((a) => a.type)
    ? { spiritAnimals: chosen.animals, spiritAnimalMode: chosen.mode }
    : pathData?.userProfile?.preferences || localProfilePrefs) as
    | { spiritAnimals?: any[]; spiritAnimalMode?: any }
    | undefined
  const todaysAnimal = selectTodaysAnimal(
    spiritPrefs?.spiritAnimals,
    spiritPrefs?.spiritAnimalMode,
    pathData?.schedule,
  )

  const races = pathData?.races?.length
    ? pathData.races.map((race: any, idx: number) => ({
        id: race.id || `race_${idx + 1}`,
        name: race.name || race.goal || `Goal ${idx + 1}`,
        progress: race.progress || 0,
        category: idx % 2 === 0 ? 'Career' : 'Education',
        color: 'from-indigo-600 to-violet-600',
      }))
    : pathData?.userProfile?.goals?.map((goal: string, idx: number) => ({
        id: `race_${idx + 1}`,
        name: goal,
        progress: 0,
        category: idx % 2 === 0 ? 'Career' : 'Education',
        color: 'from-indigo-600 to-violet-600',
      })) || []

  // ── Real progress ─────────────────────────────────────────────────
  // Replace each race's progress with the % of its milestones the user has
  // actually completed. Milestones come from the stored path payload; a race
  // with no attributable milestones keeps its payload value.
  const pathMilestones: ProgressMilestone[] =
    (pathData?.milestones || pathData?.path?.milestones || []) as ProgressMilestone[]
  races.forEach((r: any) => {
    const p = computeRaceProgress(r, pathMilestones, completedMilestoneIds)
    if (p !== null) r.progress = p
  })

  // A clear "step one" (Riipen Labs, Group 3): the first step of the plan not
  // done yet, shown first.
  const nextMilestone = pathMilestones.find((m) => !completedMilestoneIds.has(m.id)) as
    | (ProgressMilestone & { name?: string; title?: string })
    | undefined
  const doneSteps = pathMilestones.filter((m) => completedMilestoneIds.has(m.id)).length
  // Every step named from a template: no model wrote this plan (No-AI mode, or none answered).
  const planFromTemplates = pathMilestones.length > 0 && pathMilestones.every((m) => (m as { nameSource?: string }).nameSource === 'template')

  const ultimateDream = pathData?.userProfile?.ultimateDream || 'Become a successful professional who thrives with my unique strengths'
  const overallProgress = races.length > 0
    ? Math.round(races.reduce((sum: number, r: any) => sum + r.progress, 0) / races.length)
    : 0

  // ── Motivational quote (Madhu) ──────────────────────────────────────
  // Tuned to how far along the journey is, so the Path always opens with
  // encouragement; one a day, from ten per stage (lib/quotes.ts).
  const motivationalQuote = quoteOfTheDay(overallProgress)

  // Group races by category
  const careerRaces = races.filter((r: any) => r.category === 'Career')
  const educationRaces = races.filter((r: any) => r.category === 'Education')

  // Real connections from /api/connections (Supabase social_connections) —
  // the same source Pit Stop / Hare World manages. No sample people.
  const rm0 = { friends: [], mentors: [], rolemodels: [] } as Record<string, any[]>
  const [connections, setConnections] = useState<Record<string, any[]>>(rm0)
  // NEW CODE
useEffect(() => {
  let cancelled = false

  fetchWithAuth('/api/connections', { cache: 'no-store' })
    .then(r => (r.ok ? r.json() : null))
    .then(j => { if (!cancelled && j?.connections) setConnections(j.connections) })
    .catch(() => {})

  return () => { cancelled = true }
}, [fetchWithAuth])
  const roleModels = connections.rolemodels || []
  const mentors = connections.mentors || []
  const friendsFam = connections.friends || []
  const hasAnyPeople = roleModels.length + mentors.length + friendsFam.length > 0
  const initialsOf = (name: string) =>
    (name || '?').split(/\s+/).map(w => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase()

  // Loading state
  if (isLoadingPath) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4">
        <Loader2 className="w-12 h-12 animate-spin text-cyan-500" />
        <p className="text-slate-600 font-medium">Loading your path...</p>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-cyan-50/30 p-4 md:p-8">
      {/* First-run intro (mic + narration + scripted steps); self-gates to once */}
      <FirstRunIntro />
      <div className="max-w-6xl mx-auto">

        {/* Snapshot saved toast */}
        {savedSnapshotName && (
          <div className="fixed top-4 right-4 z-50 bg-slate-800 text-white text-sm px-4 py-3 rounded-xl shadow-lg flex items-center gap-2">
            <Save className="w-4 h-4 text-cyan-300" />
            Saved &ldquo;{savedSnapshotName}&rdquo;, {' '}
            <Link href="/paths/compare" className="underline font-medium">Compare</Link>
          </div>
        )}

        {/* Reset confirmation */}
        {showResetConfirm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 overlay-scroll">
            <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6">
              <div className="flex items-center gap-2 mb-2">
                <RotateCcw className="w-5 h-5 text-red-500" />
                <h3 className="text-lg font-bold text-slate-800">Reset your path?</h3>
              </div>
              <p className="text-sm text-slate-600 mb-6">
                This clears your saved onboarding answers on this device and restarts onboarding so
                you can build a fresh path. Your existing saved path stays until you complete a new one.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  onClick={() => setShowResetConfirm(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-600 border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  onClick={handleResetPath}
                  className="px-4 py-2 text-sm font-medium text-white bg-red-500 hover:bg-red-600 rounded-lg"
                >
                  Reset path
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Error banner */}
        {loadError && (
          <div className="mb-4 bg-slate-50 border border-slate-200 text-slate-500 text-sm px-4 py-2 rounded-lg flex items-center gap-2">
            <span className="text-slate-400">ℹ️</span> {loadError}
          </div>
        )}

        <PausedBanner />
        <SupportNotesCard />

        {/* ── Header ── */}
        <div className="flex flex-col items-start gap-4 mb-6 xl:flex-row xl:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            {/* Only today's spirit animal — the pair view showed a weekly user
                two unrelated days at once. */}
            {todaysAnimal && !parentLayout && !todayLayout && (
              <div
                className="w-12 h-12 rounded-full bg-gradient-to-br from-purple-100 to-pink-100 border-2 border-white shadow-md flex items-center justify-center text-2xl"
                title={`${todaysAnimal.label}: ${todaysAnimal.animal.type}`}
              >
                {SPIRIT_ANIMAL_EMOJI[todaysAnimal.animal.type] || '🐾'}
              </div>
            )}
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 break-words">
                {parentLayout ? 'Your family’s plan' : todayLayout ? 'Today' : <>{userName}&apos;s Path</>}
              </h1>
              <div className="flex flex-wrap items-center gap-2 mt-0.5">
                {/* The Today view says its one line in the card below, and keeps no streak. */}
                {!todayLayout && (
                  <p className="text-sm text-slate-600">
                    {parentLayout
                      ? `${parentFirstName ? `Hi ${parentFirstName}. ` : ''}One small step at a time, together.`
                      : 'Your journey snapshot'}
                  </p>
                )}
                {!parentLayout && !todayLayout && <StreakBadge />}
                {/* The "AI-Generated" badge that sat here went (Riipen Labs,
                    Group 18: front-facing AI labels read as impersonal);
                    the plan says once, under your next step, that AI wrote
                    it and how. */}
              </div>
            </div>
          </div>
          <div className="flex max-w-full flex-wrap items-center gap-2">
            {/* Simple / Full view toggle (progressive disclosure override) */}
            <button
              data-tour="simplify"
              onClick={() => setOverride(isSimple ? 'full' : 'simple')}
              className="flex items-center gap-2 px-4 py-2 text-sm text-slate-600 hover:text-purple-700 border border-slate-300 rounded-lg hover:bg-white hover:border-purple-300 transition-all"
              title={parentLayout
                ? 'You’re in the parent view. Show all of Autinerary’s features.'
                : todayLayout
                ? 'You’re in the Today view. Show all of Autinerary’s features.'
                : isSimple
                ? 'You’re in Simple view. Show all features.'
                : `You’re in ${level === 'full' ? 'Full' : 'Standard'} view. Switch to a simpler layout.`}
            >
              <Map className="w-4 h-4 pref-icon-anim" />
              {parentLayout ? 'Show all features' : todayLayout ? 'Full view' : isSimple ? 'Show more' : 'Simplify'}
            </button>
            {/* How the app looks, in both views (Riipen Labs, Group 26). */}
            <DisplayButton open={display.open} onToggle={display.toggle} />
            {/* Everything else waits for "Show more", so the first screen offers few
                choices (Riipen Labs, Group 3: fewer actions at once, and no Reset
                next to everything). */}
            {!isSimple && (
              <>
            <button
              onClick={() => {
                const snap = saveSnapshot(`${userName}'s Path, ${new Date().toLocaleDateString()}`, {
                  ultimateDream,
                  races: races.map((r: any) => ({ id: r.id, name: r.name, progress: r.progress, category: r.category })),
                  milestones: pathMilestones.map((m: any) => ({ id: m.id, name: m.name })),
                  goals: pathData?.userProfile?.goals || [],
                })
                setSavedSnapshotName(snap.name)
                setTimeout(() => setSavedSnapshotName(null), 3000)
              }}
              className="flex items-center gap-2 px-4 py-2 text-sm text-slate-600 hover:text-cyan-700 border border-slate-300 rounded-lg hover:bg-white hover:border-cyan-300 transition-all"
              title="Save this path as a snapshot to compare later"
            >
              <Save className="w-4 h-4 pref-icon-anim" />
              Save snapshot
            </button>
            <Link
              href="/paths/compare"
              className="flex items-center gap-2 px-4 py-2 text-sm text-slate-600 hover:text-purple-700 border border-slate-300 rounded-lg hover:bg-white hover:border-purple-300 transition-all"
            >
              <GitCompare className="w-4 h-4 pref-icon-anim" />
              Compare
            </Link>
            <button
              onClick={() => setShowResetConfirm(true)}
              className="flex items-center gap-2 px-4 py-2 text-sm text-slate-600 hover:text-red-600 border border-slate-300 rounded-lg hover:bg-white hover:border-red-300 transition-all"
            >
              <RotateCcw className="w-4 h-4 pref-icon-anim" />
              Reset
            </button>
            <button
              onClick={() => router.push('/onboarding')}
              className="flex items-center gap-2 px-4 py-2 text-sm text-slate-600 hover:text-slate-800 border border-slate-300 rounded-lg hover:bg-white transition-all"
              title="Edit your answers. Your progress and saved path are kept. Use Reset to start over."
            >
              <Settings className="w-4 h-4 pref-icon-anim" />
              Re-do Onboarding
            </button>
              </>
            )}
          </div>
        </div>

        {display.open && <DisplayPanel onClose={display.close} />}

        {/* ── Multi-path switcher — paid feature ── */}
        {serverPaths.length > 1 && (
          canManageMultiplePaths() ? (
            <div className="mb-6 flex flex-wrap items-center gap-2 bg-white border border-slate-200 rounded-xl px-4 py-3 shadow-sm">
              <span className="text-xs font-semibold text-slate-500 flex items-center gap-1">
                <GitCompare className="w-4 h-4 text-purple-500" /> Your paths
              </span>
              <select
                value={pathData?.id || ''}
                disabled={switchingPath}
                onChange={(e) => handleSwitchPath(e.target.value)}
                className="text-sm bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-slate-800 focus:outline-none focus:ring-2 focus:ring-purple-400 disabled:opacity-50"
              >
                {serverPaths.map((p) => (
                  <option key={p.pathId} value={p.pathId}>
                    {p.label}{p.isActive ? ' (active)' : ''}, {p.overallProgress}%
                  </option>
                ))}
              </select>
              {switchingPath && <Loader2 className="w-4 h-4 animate-spin text-slate-400" />}
              <Link href="/paths/compare" className="text-xs font-medium text-purple-600 hover:text-purple-700 ml-auto inline-flex items-center gap-1">
                Compare all <ChevronRight className="w-3 h-3" />
              </Link>
            </div>
          ) : (
            // Existing paths stay visible and the active one keeps working —
            // locking someone out of data they already created would be worse
            // than not shipping the gate.
            <div className="mb-6 flex flex-wrap items-center gap-3 bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 shadow-sm">
              <Lock className="w-4 h-4 text-amber-500 flex-shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-800">
                  You have {serverPaths.length} paths saved
                </p>
                <p className="text-xs text-slate-500">
                  Running more than one path at a time is part of Multi-Path Management.
                </p>
              </div>
              {/* This "Learn More" button did nothing (Riipen Labs, Group 31:
                  "fix the small technical issues"). The paths can be compared. */}
              <Link href="/paths/compare" className="ml-auto px-4 py-2 bg-gradient-to-r from-amber-400 to-amber-500 text-slate-900 font-semibold rounded-lg hover:shadow-md transition-all text-xs whitespace-nowrap">
                Compare your paths
              </Link>
            </div>
          )
        )}

        {/* ── No plan yet (setup skipped, Riipen Labs, Group 33): its step one ── */}
        {!isLoadingPath && !pathData && <NoPlanYet variant="card" />}

        {/* ── The Today view (lib/todayView.ts): one thing today, in place of the rest of this page ── */}
        {todayLayout && pathData && (
          <TodayFocus nextStep={nextMilestone} stepsDone={doneSteps} stepsTotal={pathMilestones.length} chosenInSettings={prefs.todayView === true} />
        )}

        {/* ── Your next step: the clear "step one" ── */}
        {pathMilestones.length > 0 && !todayLayout && (
          <section aria-labelledby="next-step-heading" className="mb-6 rounded-2xl border border-cyan-200 bg-white p-5 shadow-sm">
            <h2 id="next-step-heading" className="text-xs font-semibold uppercase tracking-wide text-cyan-800">
              {nextMilestone ? (parentLayout ? 'Your next step together' : 'Your next step') : 'Every step done'}
            </h2>
            {nextMilestone ? (
              <>
                <p className="mt-1 text-lg font-bold text-slate-900">{nextMilestone.name || nextMilestone.title || 'Your next milestone'}</p>
                <p className="mt-1 text-sm text-slate-700">
                  {doneSteps === 0
                    ? `${pathMilestones.length} small steps in your plan. This is the first.`
                    : `${doneSteps} of ${pathMilestones.length} steps done.`}{' '}
                  {/* Riipen Labs, Group 19: "milestone" was never explained where it appears. */}
                  <Define term="milestone" ask />
                </p>
                {/* What the one button leads to (Riipen Labs, Group 7: "one clear
                    first action" on the dashboard). */}
                <p className="mt-1 text-sm text-slate-700">Open it to see what to do, and the tools that can help.</p>
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                  <Link
                    href={`/milestones/${encodeURIComponent(nextMilestone.id)}`}
                    className="inline-flex items-center gap-1 rounded-lg bg-cyan-700 px-4 py-2 text-sm font-semibold text-white hover:bg-cyan-800"
                  >
                    Open this step <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                  {/* The AI's suggestions for each step, which setup used to
                      show as its "AI Recommendations" step (Riipen Labs, Group
                      26: "AI Recommendations should also be accessible within
                      the app, whether through a button or a specific
                      location"). */}
                  {/* Named for what people get (Riipen Labs, Group 18: "AI
                      recommendations" to "personalized guidance"); the
                      page itself says AI made them. */}
                  <Link
                    href="/recommend-choices"
                    data-tour="ai-suggestions"
                    className="inline-flex items-center gap-1 text-sm font-medium text-indigo-800 underline underline-offset-2 hover:text-indigo-950"
                  >
                    <Lightbulb className="h-4 w-4" aria-hidden="true" /> Suggestions for each step
                  </Link>
                </div>
                <PickUpWhereYouLeftOff milestones={pathMilestones} skipId={nextMilestone.id} />
                {/* The followed path's own resources, one line until opened, so
                    the simple Path stays simple (feedback, 31 August: "I didn't
                    see anything specific on my page"). */}
                {chosenModel && pathResources(chosenModel.key.split(':')[0]).length > 0 && (
                  <details className="mt-3">
                    <summary className="cursor-pointer text-sm font-medium text-cyan-800 underline underline-offset-2">
                      Resources for your path ({pathResources(chosenModel.key.split(':')[0]).length})
                    </summary>
                    <PathResources categoryKey={chosenModel.key.split(':')[0]} heading="Checked links for your path" />
                  </details>
                )}
                {/* AI named once, where it worked (Group 18: "introducing AI
                    transparently only at the specific step where it
                    functions"). */}
                {/* A plan made in No-AI mode, or when no model answered, comes from the templates (the backend
                    marks each step: nameSource). Say which it was. */}
                <p className="mt-3 border-t border-slate-100 pt-2 text-xs text-slate-600" data-plan-source>
                  {planFromTemplates
                    ? 'Your plan’s steps came from our templates for each life area, not from AI. '
                    : 'Your plan’s steps were written with AI from your answers. '}
                  <Link href="/help#ai" className="font-medium text-indigo-800 underline underline-offset-2">How Autinerary uses AI</Link>
                </p>
              </>
            ) : (
              <p className="mt-1 text-sm text-slate-700">You have done every step in this plan. Well done.</p>
            )}
          </section>
        )}

        {/* Suggested changes, each naming one step (Adaptation, STEP 73): off
            unless NEXT_PUBLIC_ADAPTATION_OFFERS_ENABLED. Only Accept changes the plan. */}
        {pathData?.id && !todayLayout && <SuggestedChanges pathId={pathData.id} onChanged={reloadPath} />}

        {/* ── The parent view: your children, from the Family page (in place of "Planning for someone else?") ── */}
        {parentLayout && <ParentFamilyCard />}

        {/* ── Quick Links, with All places under them (components/QuickLinks.tsx) ── */}
        {!todayLayout && <QuickLinks audience={prefs.audience} startPath={Boolean(prefs.startPath)} simple={isSimple} />}

        {/* ── Motivational message (mood-aware; reshuffles each visit). The
             simple view leaves it out, with the dashboard below: Simplify
             changed only the top of the page (Riipen Labs, Group 31). Now
             the simple Path is your next step, four Quick Links and one card. ── */}
        {!isSimple && (
        <div className="mb-6 bg-indigo-50 border border-indigo-200 rounded-2xl px-6 py-4 flex items-center gap-4 shadow-sm">
          <div className="flex-shrink-0 w-11 h-11 rounded-full bg-white/70 flex items-center justify-center">
            <Quote className="w-6 h-6 text-indigo-700" />
          </div>
          <p className="text-lg md:text-xl font-semibold text-indigo-950 leading-snug">{motivationalQuote}</p>
        </div>
        )}

        {/* ── A check-in question when one is due; otherwise, from the second
             day, an offer to show the rest of the Path; otherwise the
             getting-started checklist (Riipen Labs, Group 11); otherwise the
             optional questions setup no longer asks (Groups 25 to 30), one at
             a time. One card at a time: the profile card was drawn beside the
             slot, so a new person saw two (found going back over Groups 8 to
             11). ── */}
        {!todayLayout && <CheckinPrompt fallback={<MoreFeaturesOffer fallback={<StarterChecklist stepsDone={doneSteps} fallback={<ProfileCompletion />} />} />} />}

        {/* ── The parent view: how we look after your family's information (lib/familyPrivacy.ts) ── */}
        {parentLayout && <SafePrivateCard />}

        {/* ── 2x2 Dashboard Grid (full view; Races and ResourceHub are Quick Links) ── */}
        {!isSimple && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">

          {/* ── Card 1: Races ── */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
            <h2 className="font-bold text-lg text-slate-800 mb-1 flex items-center gap-2">
              <Target className="w-5 h-5 text-cyan-500" />
              Races
            </h2>
            <p className="text-sm text-slate-600 mb-4">Your goals, broken into small steps.</p>

            {/* Ultimate Dream & Overall */}
            <div className="bg-gradient-to-r from-cyan-50 to-purple-50 rounded-xl p-4 mb-4 border border-slate-100">
              <div className="flex justify-between items-start mb-2">
                <div>
                  <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Ultimate Dream</p>
                  <p className="text-sm text-slate-800 font-medium mt-0.5 line-clamp-2">{ultimateDream}</p>
                </div>
              </div>
              <div className="mt-3">
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-500">Overall Progress</span>
                  <span className="font-bold text-cyan-800">{overallProgress}%</span>
                </div>
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div className="h-full bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 rounded-full transition-all" style={{ width: `${overallProgress}%` }} />
                </div>
              </div>
            </div>

            {/* Empty state — no demo races */}
            {races.length === 0 && (
              <div className="text-center py-6">
                <p className="text-sm text-slate-500 mb-3">No races yet: your goals become races once your path is generated.</p>
                <Link href="/onboarding" className="text-sm font-semibold text-cyan-800 underline underline-offset-2">Complete onboarding →</Link>
              </div>
            )}

            {/* Career Races */}
            {careerRaces.length > 0 && (
              <div className="mb-3">
                <p className="text-xs font-semibold text-slate-600 uppercase tracking-wider mb-2">Career Race(s)</p>
                {careerRaces.map((race: any) => (
                  <Link key={race.id} href="/races" className="block mb-2">
                    <div className="flex justify-between items-center mb-1">
                      <span className="text-sm text-slate-700">{race.name}</span>
                      <span className="text-xs font-bold text-cyan-800">{race.progress}%</span>
                    </div>
                    <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div className={`h-full bg-gradient-to-r ${race.color} rounded-full`} style={{ width: `${race.progress}%` }} />
                    </div>
                  </Link>
                ))}
              </div>
            )}

            {/* Education Races */}
            {educationRaces.length > 0 && (
              <div className="mb-3">
                <p className="text-xs font-semibold text-slate-600 uppercase tracking-wider mb-2">Education Race(s)</p>
                {educationRaces.map((race: any) => (
                  <Link key={race.id} href="/races" className="block mb-2">
                    <div className="flex justify-between items-center mb-1">
                      <span className="text-sm text-slate-700">{race.name}</span>
                      <span className="text-xs font-bold text-purple-600">{race.progress}%</span>
                    </div>
                    <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div className={`h-full bg-gradient-to-r ${race.color} rounded-full`} style={{ width: `${race.progress}%` }} />
                    </div>
                  </Link>
                ))}
              </div>
            )}

            <Link href="/races" className="flex items-center justify-center gap-1 text-sm text-cyan-800 hover:text-cyan-900 font-medium mt-2 py-2 rounded-lg hover:bg-cyan-50 transition-colors">
              See all races&apos; progress <ChevronRight className="w-4 h-4" />
            </Link>
          </div>

          {!isSimple && (
          <>
          {/* ── Card 2: Life Stats ── */}
          <div>
            <LifeStatsCard />
            <Link
              href="/stats"
              className="mt-3 flex items-center justify-center gap-2 bg-white border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-all shadow-sm"
            >
              <TrendingUp className="w-4 h-4 text-emerald-500" />
              Stats Breakdown
            </Link>
          </div>

          {/* ── Card 3: Your People (Hare World) ── */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
            <h2 className="font-bold text-lg text-slate-800 mb-1 flex items-center gap-2">
              <Users className="w-5 h-5 text-purple-500" />
              Your People
            </h2>
            <p className="text-xs text-slate-500 mb-4">
              Role models, mentors &amp; friends you&apos;ve connected with. Manage them in Pit Stop.
            </p>

            {!hasAnyPeople && (
              <div className="text-center py-6">
                <p className="text-sm text-slate-500 mb-3">No connections yet. Find role models, mentors, and peers in Hare World.</p>
                <Link href="/hare-world" className="text-sm font-semibold text-purple-600 underline underline-offset-2">
                  Meet people →
                </Link>
              </div>
            )}

            {([
              { label: 'Role Models', list: roleModels, chip: 'bg-purple-50 border-purple-100', av: 'from-purple-400 to-pink-400' },
              { label: 'Mentors', list: mentors, chip: 'bg-cyan-50 border-cyan-100', av: 'from-cyan-400 to-blue-400' },
              { label: 'Friends / Family', list: friendsFam, chip: 'bg-pink-50 border-pink-100', av: 'from-pink-400 to-rose-400' },
            ] as const).map(group => group.list.length > 0 && (
              <div key={group.label} className="mb-4">
                <p className="text-xs font-semibold text-slate-600 uppercase tracking-wider mb-2">{group.label}</p>
                <div className="flex gap-3 flex-wrap">
                  {group.list.slice(0, 4).map((p: any) => {
                    const inner = (
                      <>
                        <div className={`w-8 h-8 rounded-full bg-gradient-to-br ${group.av} flex items-center justify-center text-xs font-bold text-white`}>
                          {p.icon && p.icon !== '👤' ? p.icon : initialsOf(p.name)}
                        </div>
                        <div>
                          <p className="text-sm font-medium text-slate-800 leading-tight">{p.name}</p>
                          <p className="text-xs text-slate-500">{p.role || (p.status === 'pending' ? 'Pending' : '')}</p>
                        </div>
                      </>
                    )
                    return p.target_user_id ? (
                      <Link key={p.id} href={`/friend/${p.target_user_id}`} className={`flex items-center gap-2 rounded-lg px-3 py-2 border ${group.chip} hover:shadow-sm transition-all`}>
                        {inner}
                      </Link>
                    ) : (
                      <div key={p.id} className={`flex items-center gap-2 rounded-lg px-3 py-2 border ${group.chip}`}>
                        {inner}
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}

            {hasAnyPeople && (
              <Link href="/hare-world" className="flex items-center justify-center gap-1 text-sm text-purple-600 hover:text-purple-700 font-medium mt-2 py-2 rounded-lg hover:bg-purple-50 transition-colors">
                See all people <ChevronRight className="w-4 h-4" />
              </Link>
            )}
          </div>

          </>
          )}

          {/* ── Card 4: Your Resources ── */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
            <h2 className="font-bold text-lg text-slate-800 mb-4 flex items-center gap-2">
              <MapPin className="w-5 h-5 text-cyan-700" aria-hidden="true" />
              Your Resources
            </h2>

            <div className="flex flex-col items-center justify-center py-8 text-center">
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-cyan-100 to-purple-100 flex items-center justify-center mb-4">
                <MapPin className="w-8 h-8 text-cyan-700" aria-hidden="true" />
              </div>
              <p className="text-sm text-slate-700 mb-1 font-medium">Services and places for your goals</p>
              <p className="text-xs text-slate-600 mb-4 max-w-[250px]">
                Search places near you, rated by people with similar norms, and find the ones you saved. They open in ResourceHub.
              </p>
            </div>

            <a
              href={goHubHref('/')}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-1 text-sm text-cyan-800 hover:text-cyan-900 font-medium py-2 rounded-lg hover:bg-cyan-50 transition-colors"
            >
              Open ResourceHub <ChevronRight className="w-4 h-4" />
            </a>
          </div>
        </div>
        )}

        {!isSimple && (
          <>
        {/* ── Life Path Models ── */}
        <div id="life-path-models" className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm mb-8 scroll-mt-6">
          <h2 className="font-bold text-lg text-slate-800 mb-4 flex items-center gap-2">
            <Compass className="w-5 h-5 text-cyan-500" /> Life Path Models
          </h2>

          {chosenModel ? (
            <div className="rounded-xl border border-cyan-200 bg-cyan-50/60 p-4">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wide text-cyan-700">
                    Currently following
                  </p>
                  <p className="text-lg font-bold text-slate-900">{chosenModel.title}</p>
                </div>
                <Link
                  href="/path-market"
                  className="text-xs font-semibold text-cyan-700 hover:text-cyan-800 inline-flex items-center gap-1"
                >
                  Change model <ChevronRight className="w-3 h-3" />
                </Link>
              </div>

              {chosenModel.description && (
                <p className="mt-2 text-sm text-slate-600">{chosenModel.description}</p>
              )}

              {chosenModel.norms.length > 0 && (
                <div className="mt-3">
                  <p className="text-xs font-semibold text-slate-500 mb-1.5">Norms this model considers</p>
                  <div className="flex flex-wrap gap-1.5">
                    {chosenModel.norms.map((n) => (
                      <span
                        key={n}
                        className="text-xs font-medium px-2.5 py-1 rounded-full bg-white border border-cyan-200 text-cyan-800"
                      >
                        {n}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* The model's key is "<category>:<model>" (path-market's startModel). */}
              <PathResources categoryKey={chosenModel.key.split(':')[0]} />
            </div>
          ) : (
            // Paths created before the model was recorded have nothing to name,
            // and guessing one after the fact would be fiction.
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-sm text-slate-600">
                This path wasn&apos;t started from a Life Path Model. Or was created before we
                started recording it. Browse the Path Market to follow one.
              </p>
            </div>
          )}

          <Link
            href="/path-market"
            className="mt-4 flex items-center justify-center gap-2 bg-white border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-all shadow-sm"
          >
            <Store className="w-4 h-4 text-purple-700" aria-hidden="true" />
            Path Market
          </Link>
        </div>
          </>

        )}

        {/* ── Planning for someone else? The Family page is where a parent or
             guardian adds a family member and manages their path. Shown to
             everyone in the fuller view, and in Simple view to people who said
             they are here for a child or family member. (This card's old
             "Learn More" button did nothing; Riipen Labs, Group 3.) The parent
             view shows the children themselves instead (ParentFamilyCard). ── */}
        {(!isSimple || prefs.audience === 'child' || prefs.audience === 'family') && !parentLayout && !todayLayout && (
          <div className="bg-gradient-to-r from-slate-800 to-slate-900 rounded-2xl p-6 text-white shadow-lg">
            <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 shrink-0 rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 flex items-center justify-center shadow-md">
                  <Users className="w-6 h-6 text-white" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="font-bold text-lg">Planning for someone else?</h2>
                  <p className="text-sm text-slate-300">
                    Parents and guardians can add a family member and manage their path, from the Family page.
                  </p>
                </div>
              </div>
              <Link
                href="/family"
                className="px-4 py-2.5 bg-gradient-to-r from-amber-400 to-amber-500 text-slate-900 font-semibold rounded-xl hover:shadow-lg transition-all text-sm whitespace-nowrap"
              >
                Open Family
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
