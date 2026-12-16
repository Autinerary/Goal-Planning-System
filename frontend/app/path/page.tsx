'use client'

import { useState, useEffect } from 'react'
import { backendAuthHeaders } from '@/lib/backendAuth'
import { withoutHiddenGoals } from '@/lib/hiddenGoals'
import { fetchWithTimeout, isTimeout } from '@/lib/backendTimeout'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { TrendingUp, Target, Users, Lock, Loader2, ChevronDown, ChevronRight, Settings, Map, RotateCcw, Quote, GitCompare, Save, Compass, Lightbulb, MapPin, Store } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import LifeStatsCard from '../components/LifeStatsCard'
import StreakBadge from '../components/StreakBadge'
import FirstRunIntro from '../components/FirstRunIntro'
import { useDisclosure } from '@/lib/disclosure'
import { computeOverallProgress, computeRaceProgress, fetchCompletedMilestoneIds, type ProgressMilestone } from '@/lib/raceProgress'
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
  const firstName = String(supabaseUser?.user_metadata?.full_name || supabaseUser?.user_metadata?.name || '').trim().split(/\s+/)[0]
  // Display (Riipen Labs, Group 26: "Personalize" as a toggle on the home page).
  const display = useDisplayToggle()
  const [showPathOptions, setShowPathOptions] = useState(false)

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

  const pathMilestones: (ProgressMilestone & { name?: string; title?: string; nameSource?: string })[] =
    pathData?.milestones || pathData?.path?.milestones || []
  // A generated list position is neither a life area nor a milestone's race ID.
  const goals: { id?: string; name?: string; goal?: string; category?: string; progress?: number }[] = pathData?.races?.length
    ? pathData.races
    : (pathData?.userProfile?.goals || []).map((name: string) => ({ name }))
  const races = goals.map((goal, i) => {
    const name = goal.name || goal.goal || `Goal ${i + 1}`
    return {
      id: goal.id || `race_${i + 1}`,
      name,
      category: goal.category,
      savedProgress: goal.progress,
      progress: computeRaceProgress({ id: goal.id, name }, pathMilestones, completedMilestoneIds),
    }
  })

  // A clear "step one" (Riipen Labs, Group 3): the first step of the plan not
  // done yet, shown first.
  const nextMilestone = pathMilestones.find((m) => !completedMilestoneIds.has(m.id))
  const doneSteps = pathMilestones.filter((m) => completedMilestoneIds.has(m.id)).length
  const planFromTemplates = pathMilestones.length > 0 && pathMilestones.every(m => m.nameSource === 'template')
  const hasGeneratedSteps = pathMilestones.some(m => m.nameSource === 'generated')
  const ultimateDream = pathData?.userProfile?.ultimateDream
  const motivationalQuote = quoteOfTheDay(computeOverallProgress(pathMilestones, completedMilestoneIds) ?? 0)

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
    <div className="min-h-screen py-5 sm:py-7">
      {/* First-run intro (mic + narration + scripted steps); self-gates to once */}
      <FirstRunIntro />
      <div className="plan-shell">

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
            {loadError}
          </div>
        )}

        <PausedBanner />
        <SupportNotesCard />

        {/* ── Header ── */}
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 max-w-full items-center gap-3">
            {/* Only today's spirit animal — the pair view showed a weekly user
                two unrelated days at once. */}
            {todaysAnimal && !parentLayout && !todayLayout && (
              <div
                className="pref-gamify flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-xl"
                title={`${todaysAnimal.label}: ${todaysAnimal.animal.type}`}
              >
                {SPIRIT_ANIMAL_EMOJI[todaysAnimal.animal.type] || '🐾'}
              </div>
            )}
            <div>
              <h1 className="plan-title">
                {parentLayout ? 'Your family’s plan' : todayLayout ? 'Today' : firstName ? `${firstName}’s path` : 'Your path'}
              </h1>
              <div className="flex flex-wrap items-center gap-2 mt-0.5">
                {/* The Today view says its one line in the card below, and keeps no streak. */}
                {!todayLayout && (
                  <p className="text-sm text-slate-600">
                    {parentLayout
                      ? `${firstName ? `Hi ${firstName}. ` : ''}One small step at a time, together.`
                      : 'Your goals and next steps'}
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
          <div className="flex max-w-full flex-wrap items-center gap-1.5 [&>button]:min-h-[44px] [&>button]:bg-white max-sm:[&>button]:px-2 max-sm:[&>button>svg]:hidden">
            {/* Simple / Full view toggle (progressive disclosure override) */}
            <button
              data-tour="simplify"
              onClick={() => setOverride(isSimple ? 'full' : 'simple')}
              className="flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:border-indigo-500"
              title={parentLayout
                ? 'You’re in the parent view. Show all of Autinerary’s features.'
                : todayLayout
                ? 'You’re in the Today view. Show all of Autinerary’s features.'
                : isSimple
                ? 'You’re in Simple view. Show all features.'
                : `You’re in ${level === 'full' ? 'Full' : 'Standard'} view. Switch to a simpler layout.`}
            >
              <Map size={16} aria-hidden="true" />
              {parentLayout ? 'Show all features' : todayLayout ? 'Full view' : isSimple ? 'Show more' : 'Simplify'}
            </button>
            {/* How the app looks, in both views (Riipen Labs, Group 26). */}
            <DisplayButton open={display.open} onToggle={display.toggle} />
            {!isSimple && (
              <button
                type="button"
                aria-expanded={showPathOptions}
                aria-controls="path-options"
                onClick={() => setShowPathOptions(open => !open)}
                className="flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:border-indigo-500 aria-expanded:border-indigo-700"
              >
                <span>More<span className="max-sm:sr-only"> options</span></span>
                <ChevronDown size={16} className={showPathOptions ? 'rotate-180' : ''} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {!isSimple && (
          <div id="path-options" hidden={!showPathOptions}>
            <div className="surface mb-5 grid gap-1 rounded-xl p-2 text-sm text-slate-700 sm:grid-cols-2 lg:grid-cols-4 [&>*]:flex [&>*]:min-h-[44px] [&>*]:items-center [&>*]:gap-2 [&>*]:rounded-lg [&>*]:px-3 [&>*]:text-left">
              <button
                type="button"
                onClick={() => {
                  const snap = saveSnapshot(`${userName}'s Path, ${new Date().toLocaleDateString()}`, {
                    ultimateDream,
                    // The existing snapshot format uses zero for unknown progress too.
                    races: races.map(r => ({ id: r.id, name: r.name, progress: r.progress ?? r.savedProgress ?? 0, category: r.category })),
                    milestones: pathMilestones.map(m => ({ id: m.id, name: m.name })),
                    goals: pathData?.userProfile?.goals || [],
                  })
                  setSavedSnapshotName(snap.name)
                  setTimeout(() => setSavedSnapshotName(null), 3000)
                }}
                className="hover:bg-indigo-50"
                title="Save this path on this device to compare later"
              >
                <Save size={16} aria-hidden="true" /> Save snapshot
              </button>
              <Link href="/paths/compare" className="hover:bg-indigo-50">
                <GitCompare size={16} aria-hidden="true" /> Compare paths
              </Link>
              <button type="button" onClick={() => router.push('/onboarding')} className="hover:bg-indigo-50" title="Your progress and saved path are kept.">
                <Settings size={16} aria-hidden="true" /> Edit setup answers
              </button>
              <button type="button" onClick={() => setShowResetConfirm(true)} className="text-red-800 hover:bg-red-50">
                <RotateCcw size={16} aria-hidden="true" /> Reset path
              </button>
            </div>
          </div>
        )}

        {display.open && <DisplayPanel onClose={display.close} />}

        {/* ── No plan yet (setup skipped, Riipen Labs, Group 33): its step one ── */}
        {!isLoadingPath && !pathData && <NoPlanYet variant="card" />}

        {/* ── The Today view (lib/todayView.ts): one thing today, in place of the rest of this page ── */}
        {todayLayout && pathData && (
          <TodayFocus nextStep={nextMilestone} stepsDone={doneSteps} stepsTotal={pathMilestones.length} chosenInSettings={prefs.todayView === true} />
        )}

        {/* ── Your next step: the clear "step one" ── */}
        {pathMilestones.length > 0 && !todayLayout && (
          <section aria-labelledby="next-step-heading" className="surface mb-5 grid items-start gap-x-8 rounded-2xl p-5 sm:p-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <div className="min-w-0">
            <h2 id="next-step-heading" className="text-sm font-bold text-indigo-800">
              {nextMilestone ? (parentLayout ? 'Your next step together' : 'Your next step') : 'Every step done'}
            </h2>
            {nextMilestone ? (
              <>
                <p className="mt-1 text-xl font-bold leading-tight text-slate-900 sm:text-2xl">{nextMilestone.name || nextMilestone.title || 'Your next milestone'}</p>
                <p className="mt-1 text-sm text-slate-700">
                  Open this step for instructions and tools.{' '}
                  {/* Riipen Labs, Group 19: "milestone" was never explained where it appears. */}
                  <Define term="milestone" ask />
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
                  <Link
                    href={`/milestones/${encodeURIComponent(nextMilestone.id)}`}
                    className="plan-action"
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
                {(planFromTemplates || hasGeneratedSteps) && (
                  <p className="mt-4 border-t border-slate-200 pt-3 text-sm text-slate-600" data-plan-source>
                    {planFromTemplates ? 'These steps came from templates, not AI. ' : 'AI helped write steps using your answers. '}
                    <Link href="/help#ai" className="font-medium text-indigo-800 underline underline-offset-2">How Autinerary uses AI</Link>
                  </p>
                )}
              </>
            ) : (
              <p className="mt-1 text-sm text-slate-700">You have done every step in this plan. Well done.</p>
            )}
            </div>
            <div className="mt-4 min-w-0 rounded-xl bg-indigo-50 px-4 py-3 lg:mt-0 lg:p-6">
              <p className="font-bold text-indigo-950">{doneSteps} of {pathMilestones.length} steps done</p>
              <progress className="my-3 block h-2 w-full overflow-hidden rounded-full" aria-label="Plan progress" value={doneSteps} max={pathMilestones.length} />
              <Link href="/races" className="inline-flex min-h-[44px] items-center gap-1 text-sm font-bold text-indigo-800 hover:underline">View my route in Races <ChevronRight size={16} aria-hidden="true" /></Link>
            </div>
          </section>
        )}

        {/* Saved paths remain accessible without displacing the next step on a phone. */}
        {serverPaths.length > 1 && (
          <div className="surface mb-5 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl px-4 py-3 text-sm text-slate-700">
            {canManageMultiplePaths() ? (
              <>
                <label className="font-bold" htmlFor="active-path">Your paths</label>
                <select
                  id="active-path"
                  value={pathData?.id || ''}
                  disabled={switchingPath}
                  onChange={(e) => handleSwitchPath(e.target.value)}
                  className="min-h-[44px] min-w-0 max-w-full truncate rounded-lg border border-slate-300 bg-white px-3 py-2 text-base disabled:opacity-50"
                >
                  {serverPaths.map(p => (
                    <option key={p.pathId} value={p.pathId}>
                      {p.label}{p.isActive ? ' (active)' : ''}{p.overallProgress > 0 && p.overallProgress <= 100 ? ` · ${p.overallProgress}%` : ''}
                    </option>
                  ))}
                </select>
                {switchingPath && <Loader2 className="animate-spin" size={16} aria-label="Opening path" />}
              </>
            ) : (
              <div className="flex min-w-0 items-start gap-2">
                <Lock size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                <p><strong>{serverPaths.length} saved paths.</strong> Multi-Path Management lets you use more than one at a time.</p>
              </div>
            )}
            <Link href="/paths/compare" className="inline-flex min-h-[44px] items-center gap-1 font-bold text-indigo-800 hover:underline sm:ml-auto">
              Compare your paths <ChevronRight size={16} aria-hidden="true" />
            </Link>
          </div>
        )}

        {/* Suggested changes, each naming one step (Adaptation, STEP 73): off
            unless NEXT_PUBLIC_ADAPTATION_OFFERS_ENABLED. Only Accept changes the plan. */}
        {pathData?.id && !todayLayout && <SuggestedChanges pathId={pathData.id} onChanged={reloadPath} />}

        {/* ── The parent view: your children, from the Family page (in place of "Planning for someone else?") ── */}
        {parentLayout && <ParentFamilyCard />}

        {/* ── Quick Links, with All places under them (components/QuickLinks.tsx) ── */}
        {!todayLayout && <QuickLinks audience={prefs.audience} startPath={Boolean(prefs.startPath)} simple={isSimple} />}

        {/* ── Optional daily message. The
             simple view leaves it out, with the dashboard below: Simplify
             changed only the top of the page (Riipen Labs, Group 31). Now
             the simple Path is your next step, four Quick Links and one card. ── */}
        {!isSimple && (
        <div className="pref-gamify mb-5 flex items-start gap-3 border-l-2 border-indigo-400 px-4 py-1">
          <Quote className="mt-0.5 h-4 w-4 shrink-0 text-indigo-700" aria-hidden="true" />
          <p className="max-w-3xl leading-snug text-slate-700">{motivationalQuote}</p>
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
        <div className="mb-5 grid grid-cols-1 gap-5 md:grid-cols-2">
          <section className="surface min-w-0 rounded-2xl p-5 sm:p-6" aria-labelledby="path-goals">
            <h2 id="path-goals" className="mb-3 flex items-center gap-2 text-lg font-bold">
              <Target size={20} className="text-indigo-700" aria-hidden="true" /> Your goals
            </h2>
            {ultimateDream && <p className="mb-3 rounded-lg bg-indigo-50 p-3 text-indigo-950">{ultimateDream}</p>}
            {races.length === 0 ? (
              <Link href="/onboarding" className="inline-flex min-h-[44px] items-center font-bold text-indigo-800 hover:underline">Set up your first goal</Link>
            ) : (
              <>
                <ul className="divide-y divide-slate-200">
                  {races.map(race => (
                    <li key={race.id}>
                      <Link href="/races" className="block min-h-[44px] py-3 text-slate-800 hover:text-indigo-800">
                        <span className="flex items-baseline justify-between gap-3">
                          <span>{race.name}</span>
                          {race.progress !== null && <strong className="shrink-0 text-sm tabular-nums">{race.progress}%</strong>}
                        </span>
                        {race.progress !== null && <progress className="mt-2 block h-2 w-full" aria-label={race.name} max={100} value={race.progress} />}
                      </Link>
                    </li>
                  ))}
                </ul>
                <Link href="/races" className="inline-flex min-h-[44px] items-center gap-1 text-sm font-bold text-indigo-800 hover:underline">
                  See all steps in Races <ChevronRight size={16} aria-hidden="true" />
                </Link>
              </>
            )}
          </section>

          {/* ── Card 2: Life Stats ── */}
          <div>
            <LifeStatsCard />
            <Link
              href="/stats"
              className="mt-3 flex items-center justify-center gap-2 bg-white border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-all shadow-sm"
            >
              <TrendingUp className="h-4 w-4 text-indigo-700" aria-hidden="true" />
              View your stats
            </Link>
          </div>

          {/* ── Card 3: Your People (Hare World) ── */}
          <div className="surface min-w-0 rounded-2xl p-5 sm:p-6">
            <h2 className="mb-2 flex items-center gap-2 text-lg font-bold">
              <Users size={20} className="text-indigo-700" aria-hidden="true" />
              Your people
            </h2>
            <p className="mb-3 text-slate-700">{hasAnyPeople ? 'Manage your connections in Pit Stop.' : 'Find role models, mentors and peers in Hare World.'}</p>

            {([
              { label: 'Role models', list: roleModels },
              { label: 'Mentors', list: mentors },
              { label: 'Friends and family', list: friendsFam },
            ] as const).map(group => group.list.length > 0 && (
              <div key={group.label} className="mb-4">
                <p className="mb-2 text-sm font-bold text-slate-700">{group.label}</p>
                <div className="flex gap-3 flex-wrap">
                  {group.list.slice(0, 4).map((p: any) => {
                    const inner = (
                      <>
                        <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-indigo-50 text-sm font-bold text-indigo-900">
                          {p.icon && p.icon !== '👤' ? p.icon : initialsOf(p.name)}
                        </div>
                        <div>
                          <p className="text-sm font-medium text-slate-800 leading-tight">{p.name}</p>
                          <p className="text-xs text-slate-500">{p.role || (p.status === 'pending' ? 'Pending' : '')}</p>
                        </div>
                      </>
                    )
                    return p.target_user_id ? (
                      <Link key={p.id} href={`/friend/${p.target_user_id}`} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 hover:border-indigo-500">
                        {inner}
                      </Link>
                    ) : (
                      <div key={p.id} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2">
                        {inner}
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}

            <Link href="/hare-world" className="inline-flex min-h-[44px] items-center gap-1 text-sm font-bold text-indigo-800 hover:underline">
              {hasAnyPeople ? 'See all people' : 'Meet people'} <ChevronRight size={16} aria-hidden="true" />
            </Link>
          </div>

          {/* ── Card 4: Your Resources ── */}
          <div className="surface rounded-2xl p-5 sm:p-6">
            <h2 className="mb-2 flex items-center gap-2 text-lg font-bold">
              <MapPin size={20} className="text-indigo-700" aria-hidden="true" />
              Your resources
            </h2>
            <p className="mb-3 text-slate-700">Find services for school, work or daily life, read reviews and revisit places you saved.</p>
            <a
              href={goHubHref('/')}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center gap-1 text-sm font-bold text-indigo-800 hover:underline"
            >
              Open ResourceHub <span className="sr-only">in a new tab</span><ChevronRight size={16} aria-hidden="true" />
            </a>
          </div>
        </div>
        )}

        {!isSimple && (
          <>
        {/* ── Life Path Models ── */}
        <div id="life-path-models" className="surface mb-5 rounded-2xl p-5 sm:p-6">
          <h2 className="font-bold text-lg text-slate-800 mb-4 flex items-center gap-2">
            <Compass size={20} className="text-indigo-700" aria-hidden="true" /> Life Path Models
          </h2>

          {chosenModel ? (
            <div className="rounded-xl bg-indigo-50 p-4">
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
            <p className="text-slate-700">Browse example paths and choose one to follow in the Path Market.</p>
          )}

          <Link
            href="/path-market"
            className="mt-2 inline-flex min-h-[44px] items-center gap-2 text-sm font-bold text-indigo-800 hover:underline"
          >
            <Store size={16} aria-hidden="true" />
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
          <div className="surface rounded-2xl p-5 sm:p-6">
            <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-4">
                <Users size={20} className="shrink-0 text-indigo-700" aria-hidden="true" />
                <div>
                  <h2 className="font-bold text-lg">Planning for someone else?</h2>
                  <p className="text-slate-700">
                    Parents and guardians can add a family member and manage their path.
                  </p>
                </div>
              </div>
              <Link
                href="/family"
                className="inline-flex min-h-[44px] shrink-0 items-center text-sm font-bold text-indigo-800 hover:underline"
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
