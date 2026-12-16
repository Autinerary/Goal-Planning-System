'use client'

import NoPlanYet from '../components/NoPlanYet'
import LifeAreasNote, { useLifeAreasRevealed } from '../components/LifeAreasNote'
import { lifeAreaView, visibleMilestones } from '@/lib/lifeAreas'
import { useState, useEffect, useRef, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { loadChosenPathModel, pathModelShortName } from '@/lib/pathModel'
import { ArrowLeft, BookOpen, Check, ChevronDown, ChevronUp, Compass, Eye, Flag, GitCompare, Heart, ListChecks, Loader2, Map, Moon, Route, SlidersHorizontal, Sun, Target, UserCheck, UserPlus, Users, X } from 'lucide-react'
import { useAgentPath } from '../context/AgentPathContext'
import { useAuth } from '../context/AuthContext'
import { computeRaceProgress } from '@/lib/raceProgress'
import { goHubHref } from '@/lib/serviceHub'
import { usePreferences } from '../context/usePreferences'
import MilestoneTrail from '../components/MilestoneTrail'
import DefaultAvatar from '../components/DefaultAvatar'
import UserAvatar from '../components/UserAvatar'
import AnyOrderPond from './AnyOrderPond'
import GoalsTogether, { SharedBadge, sharedFor, useSharedChallenges } from './GoalsTogether'
import GoalsEditor from './GoalsEditor'
import HelpOthersPrompt, { helpPromptOff } from './HelpOthersPrompt'
import MomentCapture from '../components/MomentCapture'
import { socialAvailable } from '@/lib/moments'
import { PeopleOnGoal } from '../hare-world/SameGoals'
import { raceRoads as buildRaceRoads } from '@/lib/raceRoads'
import CharacterCar from './CharacterCar'
import SteppingStones from './SteppingStones'
import { planMilestones } from '@/lib/activePath'
import { playCarBeep } from '@/lib/taskSound'
import { useMilestoneGuidance } from '@/lib/useMilestoneGuidance'
import { guidanceFor, guidanceSource } from '@/lib/guidanceData'
import { goalAreas, goalsForDimension } from '@/lib/goalCategories'
import { useDisclosure } from '@/lib/disclosure'
import { GameTabs, GameMeter } from '../components/GameUI'
import { toast } from '../components/Toaster'
import './races.css'

const STATS_SHOWN_KEY = 'autinerary_races_stats_shown'
// How many steps were done when Races last saw them, so a step finished on
// another page still gets its "beep beep" here.
const DONE_SEEN_KEY = 'autinerary_races_done_seen'
// The view Races opens in, remembered in this browser: the stepping stones unless someone chose another.
const RACES_VIEW_KEY = 'autinerary_races_view'
type RacesView = 'stones' | 'track' | 'list'
const VIEW_ORDER: RacesView[] = ['stones', 'track', 'list']
const isRacesView = (v: unknown): v is RacesView => VIEW_ORDER.includes(v as RacesView)

function RacesContent() {
  const { payload, pathPlanning, toolRecommendation, loading, refresh } = useAgentPath()
  const router = useRouter()
  const searchParams = useSearchParams()
  const { prefs, update: updatePrefs, updateLayout } = usePreferences()
  const { isSimple } = useDisclosure()
  const [characterAppearance, setCharacterAppearance] = useState<{ hairStyle?: string; hairColor?: string; skinColor?: string; accessory?: string; facialHair?: string; clothing?: string }>({})
  // The areas setup's goals were written under, in this browser (plans made
  // before they were saved with the plan; lib/goalCategories.ts).
  const [setupGoalsByArea, setSetupGoalsByArea] = useState<unknown>(null)
  useEffect(() => {
    try {
      const local = JSON.parse(localStorage.getItem('autinerary_profile') || '{}')
      setCharacterAppearance(local.avatar || {})
      setSetupGoalsByArea(local.goalsByCategory || null)
    } catch {}
  }, [])
  // The character from setup (saved with the account since Group 34; this
  // browser's copy for people who set up before), shown at "You are here".
  // It used to appear nowhere after setup.
  const myCharacter = prefs.character || (characterAppearance.hairStyle ? characterAppearance : null)
  // No character yet: a plain placeholder, not nobody (Riipen Labs, Group 29:
  // "default avatar settings ... if skipped"; components/DefaultAvatar.tsx).
  // On the track they drive a car, which beeps when a step is done (Liam,
  // October 2026); `honk` counts the steps done here.
  const [honk, setHonk] = useState(0)
  const driver = myCharacter ? <UserAvatar {...myCharacter} size={30} /> : <DefaultAvatar size={30} />
  const trailCharacter = <CharacterCar character={driver} honk={honk} />
  // After a milestone is done: two ways to help someone else (HelpOthersPrompt).
  const [helpFor, setHelpFor] = useState<{ id: string; name: string } | null>(null)
  // Before that, "Capture this moment" for the milestone (Hare World Social).
  const [captureFor, setCaptureFor] = useState<{ id: string; name: string; offered?: boolean } | null>(null)
  // Whether "Capture this moment" can be offered at all (signed in, and Hare World Social is there).
  const [canCapture, setCanCapture] = useState(false)
  // "Your Goals, Dreams & Obstacles", opened from "Add one" under an area.
  const [goalsOpen, setGoalsOpen] = useState(false)
  // Its last message, kept here: the plan reloads after a change, and the editor is taken away while it does.
  const [goalsNote, setGoalsNote] = useState('')
  const goalsPanelRef = useRef<HTMLDivElement>(null)
  const openGoalsPanel = () => {
    setGoalsOpen(true)
    requestAnimationFrame(() => goalsPanelRef.current?.scrollIntoView({ block: 'start' }))
  }
  // "Add another goal", here and from any page (/races?goals=add): the goals
  // editor opens with a new goal to fill in, and the rest of the plan stays.
  // It used to open setup (/onboarding?step=3), whose new plan replaced the
  // whole plan with just the new goal (bug audit, 17 November 2026).
  const [addGoalAsked, setAddGoalAsked] = useState(false)
  const addGoal = () => {
    setAddGoalAsked(true)
    openGoalsPanel()
  }

  const [isDayTheme, setIsDayTheme] = useState(true)
  const comparisonView = searchParams.get('compare') || null
  // Avoidance and Suggestions; "Compete" ("Learn from others") is gone (the
  // team's notes, October 2026), so an old link to it shows nothing.
  const newView = (['avoidance', 'suggestions'] as const).find((v) => v === searchParams.get('newview')) || null
  const [showPreviousSteps, setShowPreviousSteps] = useState(false)
  const [isWheelSpinning, setIsWheelSpinning] = useState(false)
  const [wheelRotation, setWheelRotation] = useState(0)
  const [todaysMotivation, setTodaysMotivation] = useState<string | null>(null)
  const [showCompareMenu, setShowCompareMenu] = useState(false)
  const [showNewViewsMenu, setShowNewViewsMenu] = useState(false)
  const [expandShop, setExpandShop] = useState(false)
  const [suggestionText, setSuggestionText] = useState('')
  const [sentSuggestions, setSentSuggestions] = useState<{ to: string; text: string }[]>([])
  // Hide/Show stats is remembered in this browser; it used to reset every visit.
  const [gamifiedMode, setGamifiedModeState] = useState(true)
  useEffect(() => {
    try { if (localStorage.getItem(STATS_SHOWN_KEY) === '0') setGamifiedModeState(false) } catch {}
  }, [])
  const setGamifiedMode = (shown: boolean) => {
    setGamifiedModeState(shown)
    try { localStorage.setItem(STATS_SHOWN_KEY, shown ? '1' : '0') } catch {}
  }
  const pinwheelRef = useRef<HTMLDialogElement>(null)
  const [activeDimension, setActiveDimension] = useState('education')
  const [activeDimRace, setActiveDimRace] = useState<string | null>(null)
  const [dimViewMode, setDimViewMode] = useState<'individual' | 'combined'>('individual')
  // Track View, Separate: which race is shown (one race at a time).
  const [separateRaceId, setSeparateRaceId] = useState<string | null>(null)
  // "Choose your next path" prompts the user has dismissed (by completed step id).
  const [dismissedBranches, setDismissedBranches] = useState<Set<string>>(new Set())
  // Stepping stones first (SteppingStones.tsx): the plan as one route, the view the
  // page opens in. Track View and List View are one tap away, and the one chosen is remembered in this browser
  // (?view= opens one without changing that, for a link).
  const [layoutMode, setLayoutModeState] = useState<RacesView>('stones')
  const viewAsked = searchParams.get('view')
  useEffect(() => {
    if (isRacesView(viewAsked)) { setLayoutModeState(viewAsked); return }
    try {
      const kept = localStorage.getItem(RACES_VIEW_KEY)
      if (isRacesView(kept)) setLayoutModeState(kept)
    } catch {}
  }, [viewAsked])
  // Which way the switch slides (Liam: "a transition animation to make it look more smooth").
  const [slideFrom, setSlideFrom] = useState<'left' | 'right'>('right')
  const setLayoutMode = (v: RacesView) => {
    if (v === layoutMode) return
    setSlideFrom(VIEW_ORDER.indexOf(v) > VIEW_ORDER.indexOf(layoutMode) ? 'right' : 'left')
    setLayoutModeState(v)
    try { localStorage.setItem(RACES_VIEW_KEY, v) } catch {}
  }
  // 'trail' is the level-map view — the whole path as a set of zones you
  // move through, rather than the five-stop road. Default, because seeing
  // progress spatially is the point of the race framing in the first place.
  const [trackShape, setTrackShape] = useState<'trail' | 'pads' | 'one' | 'separate'>('trail')
  // Your generated Dream Self portrait, if you have one. The header showed a
  // generic stick figure even after you had made a portrait of the person you
  // are growing into — which is the one place it most belongs.
  // Name only — the full model, its description and norms live on the Path view.
  const [modelName, setModelName] = useState<string | null>(null)
  useEffect(() => {
    setModelName(pathModelShortName(loadChosenPathModel()))
  }, [])

  const [completedMilestoneIds, setCompletedMilestoneIds] = useState<Set<string>>(() => {
    if (typeof window !== 'undefined') {
      try { const s = localStorage.getItem('completedMilestoneIds'); return s ? new Set(JSON.parse(s)) : new Set() } catch { return new Set() }
    }
    return new Set()
  })
  const [heartedGoals, setHeartedGoals] = useState<Set<string>>(() => {
    if (typeof window !== 'undefined') {
      try { const s = localStorage.getItem('heartedGoals'); return s ? new Set(JSON.parse(s)) : new Set() } catch { return new Set() }
    }
    return new Set()
  })
  // Extra barriers the user adds directly on the Race checklist view (Odosa's
  // "Add here" arrow). Persisted locally and merged with onboarding barriers.
  const [extraBarriers, setExtraBarriers] = useState<string[]>(() => {
    if (typeof window !== 'undefined') {
      try { const s = localStorage.getItem('raceExtraBarriers'); return s ? JSON.parse(s) : [] } catch { return [] }
    }
    return []
  })
  const [addingBarrier, setAddingBarrier] = useState(false)
  const [newBarrierText, setNewBarrierText] = useState('')

  // Auth-aware persistence: localStorage for guests, Supabase for signed-in users.
  const { supabaseUser } = useAuth()
  const isSignedIn = Boolean(supabaseUser)

  // Live life-stats from /api/me/life-stats (real backend loader — mentality,
  // happiness, focus, energy computed from reflections + milestones + calendar
  // + check-ins). Null until the first fetch resolves.
  // Each stat is individually nullable: the API returns null for any stat it
  // has no signal for. A new account with no check-ins gets nulls, not zeros
  // and not a computed-looking number it did nothing to earn.
  type LiveStat = { value: number; change: number | null }
  const [liveStats, setLiveStats] = useState<null | {
    mentality: LiveStat | null
    happiness: LiveStat | null
    focus: LiveStat | null
    energy: LiveStat | null
  }>(null)

  // On sign-in: replace local state with whatever Supabase has.
  useEffect(() => {
    if (!isSignedIn) return
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch('/api/me/progress', { cache: 'no-store', credentials: 'include' })
        if (!res.ok) return
        const json = await res.json()
        if (cancelled) return
        const completed = new Set<string>()
        const hearted = new Set<string>()
        for (const row of json.progress || []) {
          if (row.kind === 'completed') completed.add(row.milestone_id)
          else if (row.kind === 'hearted') hearted.add(row.milestone_id)
        }
        setCompletedMilestoneIds(completed)
        setHeartedGoals(hearted)
        try {
          const seen = Number(localStorage.getItem(DONE_SEEN_KEY) ?? -1)
          if (seen >= 0 && completed.size > seen) { setHonk((h) => h + 1); playCarBeep() }
          localStorage.setItem(DONE_SEEN_KEY, String(completed.size))
        } catch {}
      } catch {
        /* keep local state */
      }
    })()
    return () => { cancelled = true }
  }, [isSignedIn])

  // On sign-in: hydrate live life-stats from the real backend loader.
  useEffect(() => {
    if (!isSignedIn) { setLiveStats(null); return }
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch('/api/me/life-stats', { cache: 'no-store', credentials: 'include' })
        if (!res.ok) return
        const json = await res.json()
        if (cancelled || !json?.stats) return
        // A null stat stays null. Coercing it to 0 here was how a user with
        // no data ended up looking scored.
        const pick = (raw: any): LiveStat | null =>
          raw && typeof raw.value === 'number'
            ? { value: raw.value, change: raw.change ?? null }
            : null
        setLiveStats({
          mentality: pick(json.stats.mentality),
          happiness: pick(json.stats.happiness),
          focus:     pick(json.stats.focus),
          energy:    pick(json.stats.energy),
        })
      } catch {
        /* keep fallback */
      }
    })()
    return () => { cancelled = true }
  }, [isSignedIn])

  // Persist hearted goals + completed milestones to localStorage
  useEffect(() => { try { localStorage.setItem('heartedGoals', JSON.stringify([...heartedGoals])) } catch {} }, [heartedGoals])
  useEffect(() => {
    try {
      localStorage.setItem('completedMilestoneIds', JSON.stringify([...completedMilestoneIds]))
      if (isSignedIn) localStorage.setItem(DONE_SEEN_KEY, String(completedMilestoneIds.size))
    } catch {}
  }, [completedMilestoneIds, isSignedIn])
  useEffect(() => { try { localStorage.setItem('raceExtraBarriers', JSON.stringify(extraBarriers)) } catch {} }, [extraBarriers])

  const toggleHeart = (id: string) => {
    setHeartedGoals(prev => {
      const next = new Set(prev)
      const wasHearted = next.has(id)
      if (wasHearted) next.delete(id); else next.add(id)
      if (isSignedIn) {
        if (wasHearted) {
          fetch(`/api/me/progress?milestone_id=${encodeURIComponent(id)}&kind=hearted`, { method: 'DELETE', credentials: 'include' }).catch(() => {})
        } else {
          fetch('/api/me/progress', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ milestone_id: id, kind: 'hearted' }),
          }).catch(() => {})
        }
      }
      return next
    })
  }
  // A tick shows at once and is saved with the account. The request was made
  // inside the state update and its answer never looked at, so a tick that
  // didn't save looked saved and was gone on the next visit (bug audit, 17
  // November 2026). Now a failed save takes the tick back and says so.
  const setMilestoneDone = (id: string, done: boolean) =>
    setCompletedMilestoneIds(prev => {
      if (prev.has(id) === done) return prev
      const next = new Set(prev)
      if (done) next.add(id); else next.delete(id)
      return next
    })
  useEffect(() => {
    if (!isSignedIn) { setCanCapture(false); return }
    let live = true
    socialAvailable().then((on) => { if (live) setCanCapture(on) })
    return () => { live = false }
  }, [isSignedIn])
  // `prompts`: 'ask' opens them after the step, as List View and Track View always have. 'offer' leaves them to the
  // stepping stones, which put the same two there as buttons beside "Step 5 done": on a path where finishing a step
  // is the game, two windows after every step would stop it each time.
  const toggleMilestoneComplete = async (id: string, name?: string, prompts: 'ask' | 'offer' = 'ask') => {
    const wasCompleted = completedMilestoneIds.has(id)
    if (!wasCompleted) {
      // Beep beep, and the car bounces (CharacterCar).
      playCarBeep()
      setHonk((h) => h + 1)
      // Then "Capture this moment" (Hare World Social), and after it, unless
      // they asked not to: help someone at the same step.
      // (Capturing needs STEP 87; until then, straight to helping.)
      if (prompts === 'ask') {
        if (name && isSignedIn) socialAvailable().then((on) => (on ? setCaptureFor({ id, name }) : !helpPromptOff() && setHelpFor({ id, name })))
        else if (name && !helpPromptOff()) setHelpFor({ id, name })
      }
    }
    setMilestoneDone(id, !wasCompleted)
    if (!isSignedIn) return
    let saved = false
    try {
      const res = wasCompleted
        ? await fetch(`/api/me/progress?milestone_id=${encodeURIComponent(id)}&kind=completed`, { method: 'DELETE', credentials: 'include' })
        : await fetch('/api/me/progress', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ milestone_id: id, kind: 'completed' }),
          })
      saved = res.ok
    } catch {
      saved = false
    }
    if (saved) return
    setMilestoneDone(id, wasCompleted)
    if (!wasCompleted) {
      setCaptureFor((c) => (c?.id === id ? null : c))
      setHelpFor((h) => (h?.id === id ? null : h))
    }
    toast.error(wasCompleted
      ? 'That step couldn’t be unticked just now. Please try again.'
      : 'That tick didn’t save, so it’s been taken back. Please try again.')
  }

  /* ═══ REAL CONNECTIONS for the compare picker (no mock people) ═══ */
  const [realConnections, setRealConnections] = useState<Record<string, any[]>>({ friends: [], mentors: [], rolemodels: [] })
  useEffect(() => {
    let cancelled = false
    fetch('/api/connections', { credentials: 'include', cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(j => { if (!cancelled && j?.connections) setRealConnections(j.connections) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  // Only include stats that the life-stats loader could measure.
  const stats: { name: string; value: number; max: number; change: number | null }[] = liveStats
    ? ([
        ['Mentality', liveStats.mentality],
        ['Happiness', liveStats.happiness],
        ['Focus',     liveStats.focus],
        ['Activity',  liveStats.energy],
      ] as [string, LiveStat | null][])
        .filter((pair): pair is [string, LiveStat] => pair[1] !== null)
        .map(([name, st]) => ({ name, value: st.value, max: 10, change: st.change }))
    : []
  const motivations = ['Focus on progress, not perfection', 'One small step at a time', 'Your differences are your superpowers', 'Rest is part of the journey', 'Celebrate every win', 'You are enough']
  // The Norms checklist only needs actual suggestion names, not ratings.
  const _agentMs: any[] = (pathPlanning?.milestones || []) as any[]
  const _currentMsId: string | undefined = _agentMs[0]?.id
  const _currentRecs: any[] = _currentMsId ? ((toolRecommendation?.recommendations || {})[_currentMsId] || []) : []
  const recommendedChoices = _currentRecs.slice(0, 4).map((t, i) => ({
    id: `c${i + 1}`,
    name: t.name || 'Recommended resource',
  }))
  const userBarrierLabels: string[] = [
    ...((payload?.userProfile?.barrierTypes || []) as string[]),
    ...extraBarriers,
  ]
  const userGoalNames: string[] = (payload?.userProfile?.goals || []) as string[]
  // One life area first (Riipen Labs, Group 20; lib/lifeAreas.ts): until the
  // first milestone is done, the track and lists show the area the plan
  // starts in, and say which come next. Nothing is removed from the plan.
  const allAgentMilestones: any[] = (pathPlanning?.milestones || payload?.milestones || []) as any[]
  const [areasRevealed, revealAreas] = useLifeAreasRevealed()
  const areaView = lifeAreaView(allAgentMilestones, completedMilestoneIds, areasRevealed)
  const agentMilestoneList: any[] = visibleMilestones(allAgentMilestones, areaView)
  const savedRaces: { id?: string; name?: string; goal?: string; milestone?: string; currentMilestone?: string }[] = payload?.races || []
  const raceSources = userGoalNames.length
    ? userGoalNames.map(goal => {
        const matchingRace = savedRaces.find(race => [race.name, race.goal].some(name => typeof name === 'string' && name.trim().toLowerCase() === goal.trim().toLowerCase()))
        return { ...matchingRace, name: goal }
      })
    : savedRaces
  // A render key must never match another goal's saved race ID. Older goals
  // without an ID use the milestone's goal text for progress instead.
  const rawRaces = raceSources.map((r, idx) => ({
    key: r.id || `goal:${idx}`,
    id: r.id,
    name: r.name || r.goal || `Goal ${idx + 1}`,
    milestone: r.milestone || r.currentMilestone,
  }))
  // /races?goals=add, from another page's "Add another goal": once the plan is
  // here, the goals editor opens with a new goal (addGoal), and the address
  // loses it, so going back or reloading doesn't open it again. With no plan
  // yet, the page offers to make one (NoPlanYet), which replaces nothing.
  const wantsToAddGoal = searchParams.get('goals') === 'add'
  const hasRaces = rawRaces.length > 0
  useEffect(() => {
    if (!wantsToAddGoal || loading || !hasRaces) return
    addGoal()
    const params = new URLSearchParams(window.location.search)
    params.delete('goals')
    const rest = params.toString()
    router.replace(rest ? `/races?${rest}` : '/races', { scroll: false })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsToAddGoal, loading, hasRaces])
  // A suggestion's list position is not a price. Link to ResourceHub for details.
  const tools: Record<string, { name?: string }[]> = toolRecommendation?.pit_stop_tools || {}
  const shopItems = ['products', 'services', 'commentaries', 'other'].flatMap(bucket =>
    (tools[bucket] || []).slice(0, 3).flatMap(tool => tool.name ? [tool.name] : [])
  )

  // We intentionally render ALL milestones so every dimension's roadmap
  // (Education, Workplace, Relationships, Health) is visible on the track.
  const _dimLabel = (d?: string): string => {
    switch ((d || '').toLowerCase()) {
      case 'education':     return 'Education'
      case 'workplace':
      case 'career':        return 'Workplace'
      case 'relationships': return 'Relationships'
      case 'health':        return 'Health & Lifestyle'
      default:              return ''
    }
  }
  const milestones = agentMilestoneList.map((m, idx) => ({
    id: m.id || `m${idx}`,
    name: m.name || m.title || `Milestone ${idx + 1}`,
    dist: idx === 0 ? 'Current' : `${idx} of ${agentMilestoneList.length}`,
    status: (idx === 0 ? 'active' : idx < Math.ceil(agentMilestoneList.length / 2) ? 'upcoming' : 'far') as 'active' | 'upcoming' | 'far',
    dimension: m.dimension || m.category || '',
    dimensionLabel: m.dimensionLabel || _dimLabel(m.dimension || m.category),
    goal: m.goal || '',
    raceId: m.raceId || '',
  }))

  // The stepping stones' steps. Older plans keep their steps inside their races only (lib/activePath.ts,
  // planMilestones, reads both places): those are shown too, so the page's first view isn't empty for the accounts
  // that have been here longest. Only read those nested steps for a signed-in user.
  const stoneSteps = milestones.length || !isSignedIn || !payload
    ? milestones
    : planMilestones(payload as Record<string, any>).map((m) => ({ id: m.id, name: m.name, dimension: m.dimension || '', dimensionLabel: _dimLabel(m.dimension), goal: m.goal || '' }))

  // The biggest dream (the Dream Self page asks it; setup's answer is kept
  // with the plan too): at the top of the race, above every area's goal.
  const ultimateDream: string = (prefs.biggestDream || payload?.userProfile?.ultimateDream || '').trim()
  // Each goal under its own area only (the team's notes, October 2026:
  // "Graduate university for education ONLY, Get a job for workplace ONLY").
  const goalArea = goalAreas(userGoalNames, payload?.userProfile?.goalCategories, setupGoalsByArea)
  const goalsInDim = (dimKey: string): string[] => goalsForDimension(userGoalNames, goalArea, dimKey)
  const _goalKey = (g: unknown) => String(g ?? '').trim().toLowerCase()
  // Goals added in "Your Goals, Dreams & Obstacles" that have no steps yet.
  const goalsWithoutSteps = userGoalNames.filter((g) => !allAgentMilestones.some((m: any) => _goalKey(m.goal) === _goalKey(g)))
  // Shared challenges (goals with someone): their own colour, and a badge.
  const collabs = useSharedChallenges(isSignedIn)
  const sharedGoal = (goal: string) => sharedFor(goal, collabs)
  // The Avoidance (red) and Suggestions (green) views: at each step, what to
  // avoid or what helps (the team's notes), the same words as the Milestone
  // view's "What to watch for" (lib/guidanceData.ts).
  const notesOn = newView === 'avoidance' || newView === 'suggestions'
  const { guidance, loading: guidanceLoading, failed: guidanceFailed, why: guidanceWhy } = useMilestoneGuidance(
    payload as any,
    milestones.map((m: any) => ({ id: m.id, name: m.name })),
    notesOn,
  )
  const stepNotes: Record<string, { tone: 'avoid' | 'tip'; items: string[] }> | undefined = notesOn
    ? Object.fromEntries(
        milestones.flatMap((m: any) => {
          const g = guidanceFor(guidance, m.id, m.name)
          if (!g) return []
          const items = newView === 'avoidance' ? g.avoid : g.tips
          return items.length ? [[m.id, { tone: newView === 'avoidance' ? 'avoid' : 'tip', items }]] : []
        }),
      )
    : undefined
  const notesSource = notesOn ? guidanceFor(guidance, milestones[0]?.id || '', milestones[0]?.name) : null
  // Each list opens at the step you're on: centred in its box, or the finish
  // at the top when all are done. Only the boxes scroll, never the page.
  useEffect(() => {
    const t = setTimeout(() => {
      document.querySelectorAll<HTMLElement>('[data-steps-box]').forEach((box) => {
        const here = box.querySelector<HTMLElement>('[data-current-step]')
        box.scrollTop = here ? Math.max(0, here.offsetTop - box.clientHeight / 2 + here.clientHeight / 2) : 0
      })
    }, 60)
    return () => clearTimeout(t)
  }, [layoutMode, activeDimension, activeDimRace, dimViewMode, completedMilestoneIds.size, milestones.length, notesOn, guidanceLoading])

  const previousSteps = milestones.filter(m => completedMilestoneIds.has(m.id))

  // ── Real goal wiring ──────────────────────────────────────────────
  // Each agent milestone carries { dimension, goal }. A single goal is
  // supported across all four life dimensions, so the "Goal" shown under
  // a dimension = the distinct real goal(s) whose milestones live in that
  // dimension. Fall back to the user's onboarding goals, then to a
  // per-dimension placeholder.
  const _normDim = (d: string) => { const k = (d || '').toLowerCase(); return k === 'career' ? 'workplace' : k }
  // Shared dimension metadata — single source of truth for the checklist
  // tabs and the "Separate" parallel-tracks view.
  const dimMeta = [
    { key: 'education', label: 'Education' },
    { key: 'workplace', label: 'Workplace' },
    { key: 'relationships', label: 'Relationships' },
    { key: 'health', label: 'Health & Lifestyle' },
    // Odosa: the word "barrier" must never appear in the UI. The KEY stays
    // 'barrier' because agent output and stored rows are matched on it.
    { key: 'barrier', label: 'Norms' },
  ]

  const spinWheel = () => {
    if (isWheelSpinning) return
    setIsWheelSpinning(true)
    setWheelRotation(prev => prev + 1080 + Math.random() * 720)
    setTimeout(() => {
      const m = motivations[Math.floor(Math.random() * motivations.length)]
      setTodaysMotivation(m)
      try {
        localStorage.setItem('todaysMotivation', m)
        localStorage.setItem('todaysMotivationDate', new Date().toDateString())
      } catch {}
      setIsWheelSpinning(false)
    }, 2000)
  }

  // Motivation is picked ONCE at the start of each day and stays put (Eliyana:
  // the wheel generating a fresh quote every visit got repetitive). Spinning is
  // still available to change it on purpose.
  useEffect(() => {
    try {
      const today = new Date().toDateString()
      const savedDate = localStorage.getItem('todaysMotivationDate')
      const saved = localStorage.getItem('todaysMotivation')
      if (savedDate === today && saved) {
        setTodaysMotivation(saved)
      } else {
        const m = motivations[Math.floor(Math.random() * motivations.length)]
        setTodaysMotivation(m)
        localStorage.setItem('todaysMotivation', m)
        localStorage.setItem('todaysMotivationDate', today)
      }
    } catch { /* ignore */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const day = isDayTheme
  // Global dark mode inverts ordinary surfaces. The route paints its own night colours.
  const light = day !== Boolean(prefs.accessibility?.darkMode)
  const txt = day ? 'text-slate-800' : 'text-white'
  const sub = day ? 'text-slate-600' : 'text-indigo-200'
  const pill = day ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-600'

  // View gating: List shows the streamlined top + checklist. Track can be a
  // single continuous road ("one") or parallel dimension tracks ("separate").
  const showTrail = layoutMode === 'track' && trackShape === 'trail'
  // Any order (Riipen Labs, Group 34, slide 23): lily pads or clouds.
  const showPads = layoutMode === 'track' && trackShape === 'pads'
  const showContinuousTrack = layoutMode === 'track' && trackShape === 'one'
  const showSeparateTrack = layoutMode === 'track' && trackShape === 'separate'
  // Odosa: Checklist View lives in List View ONLY. Track View gets the race
  // track instead, so the two modes actually differ below the shared top.
  const showChecklist = layoutMode === 'list'

  // ── Race-track stops (Odosa) ────────────────────────────────────────
  // Five dots on the path. The "active" milestone is the one that carries
  // "You are here", and it also decides which grid row the Pit Stop and
  // Current Goals panels sit in, so they flank the path beside it.
  const firstUnfinishedIndex = milestones.findIndex((milestone: any) => !completedMilestoneIds.has(milestone.id))
  const trackStart = Math.max(0, Math.min((firstUnfinishedIndex < 0 ? milestones.length - 1 : firstUnfinishedIndex) - 2, milestones.length - 5))
  const trackStops = milestones.slice(trackStart, trackStart + 5)
  // Where you actually are: the first stop you have NOT finished. This used to
  // read the backend `status` flag, which is always index 0, and "done" was
  // derived from array position rather than from what you had ticked off — so
  // a completed stop further along still rendered as pending.
  const _firstUnfinishedStop = trackStops.findIndex((m: any) => !completedMilestoneIds.has(m.id))
  const currentStopIdx = _firstUnfinishedStop === -1 ? Math.max(trackStops.length - 1, 0) : _firstUnfinishedStop
  // The optional track shows a window of steps. The default route uses the full plan.
  const stepsAhead = Math.max(0, milestones.length - (trackStart + trackStops.length))

  // Track View, Separate: one race at a time (the team, 20 October 2026:
  // "separate shows combined", the parallel lanes showed every area at once).
  // A race is one of your goals; its road runs through each area it has steps
  // in. Areas not open yet (one life area first) count as steps to come.
  // Grouped by the goal each step was made for (lib/raceRoads.ts), so it
  // can't come up empty while there are steps.
  const raceRoads = buildRaceRoads<any>(allAgentMilestones.length ? allAgentMilestones : (milestones as any[]), milestones as any[], { goals: userGoalNames, races: (payload?.races || []) as any[] })
  const shownRace = raceRoads.find((r) => r.id === separateRaceId) || raceRoads.find((r) => r.steps.length > 0) || raceRoads[0] || null

  /* Storefront navigation row — Toolbox · ResourceHub · Hare World · Tidbits */
  const StorefrontRow = () => {
    const hub = goHubHref('/')
    const shops = [
      { name: 'Toolbox', href: '/tools', ext: false },
      { name: 'ResourceHub', href: hub, ext: true },
      { name: 'Hare World', href: '/hare-world', ext: false },
      { name: 'Tidbits', href: goHubHref('/community?from=hare-world&context=races'), ext: true },
    ]
    return (
      <nav className="flex flex-wrap justify-center gap-x-5 text-sm" aria-label="Tools and community">
        {shops.map(s => s.ext ? (
          <a key={s.name} href={s.href} target="_blank" rel="noopener noreferrer" className="race-link">{s.name}</a>
        ) : (
          <Link key={s.name} href={s.href} className="race-link">{s.name}</Link>
        ))}
      </nav>
    )
  }

  // No demo data: honest loading / empty states instead of fake races.
  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-cyan-500" />
        <p className="text-sm text-slate-500">Loading your races…</p>
      </div>
    )
  }
  if (rawRaces.length === 0) {
    return <NoPlanYet what="Each goal becomes a race here, made of small steps," />
  }

  return (
    <div className="race-page" data-night={!day}>
      <div className="race-wrap">
        <header className="race-header">
          <div className="flex min-w-0 items-center">
            <Link className="race-icon -ml-2" href={comparisonView || newView ? '/races' : '/path'} aria-label="Back"><ArrowLeft size={20} aria-hidden="true" /></Link>
            <div className="min-w-0">
              <h1 className="plan-title !text-inherit">Races</h1>
              {modelName && <Link className="race-muted block truncate text-sm underline" href="/path#life-path-models" title={modelName}>{modelName}</Link>}
            </div>
          </div>
          <div className="race-switch" data-tour="races-view">
            <GameTabs<RacesView> label="Race view" value={layoutMode} onChange={setLayoutMode} options={[
              { id: 'stones', label: 'Stepping Stones', icon: <Route size={17} /> },
              { id: 'track', label: 'Track View', icon: <Map size={17} /> },
              { id: 'list', label: 'List View', icon: <ListChecks size={17} /> },
            ]} />
          </div>
          <div className="race-tools" onBlur={e => {
            if (!e.currentTarget.contains(e.relatedTarget)) { setShowCompareMenu(false); setShowNewViewsMenu(false) }
          }} onKeyDown={e => {
            if (e.key === 'Escape') {
              e.currentTarget.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus()
              setShowCompareMenu(false); setShowNewViewsMenu(false)
            }
          }}>
            <button type="button" className="race-icon pref-widget pref-gamify" style={{ order: prefs.layout.pinwheelSide === 'right' ? 1 : -1 }}
              onClick={() => pinwheelRef.current?.showModal()} aria-haspopup="dialog" aria-label="Open the motivation pinwheel" title="Motivation pinwheel">
              <Compass size={19} aria-hidden="true" />
            </button>
            <button type="button" className="race-icon" onClick={() => setIsDayTheme(!day)} aria-pressed={!light} aria-label={light ? 'Night colours' : 'Day colours'} title={light ? 'Night colours' : 'Day colours'}>
              {light ? <Moon size={19} aria-hidden="true" /> : <Sun size={19} aria-hidden="true" />}
            </button>
            <button type="button" className="race-icon" title="Compare" aria-expanded={showCompareMenu} onClick={() => { setShowCompareMenu(!showCompareMenu); setShowNewViewsMenu(false) }}>
              <GitCompare size={18} aria-hidden="true" /><span className="max-sm:sr-only">Compare</span>
            </button>
            {showCompareMenu && (
              <div className="race-menu">
                {[{ k: 'rolemodel', l: 'With role models', I: Users }, { k: 'friend', l: 'With friends', I: UserPlus }, { k: 'mentor', l: 'With mentors', I: UserCheck }].map(x => (
                  <button type="button" key={x.k} onClick={() => { router.push(`/races?compare=${x.k}`); setShowCompareMenu(false) }}><x.I size={17} aria-hidden="true" />{x.l}</button>
                ))}
              </div>
            )}
            <button type="button" className="race-icon" title="Views" aria-expanded={showNewViewsMenu} onClick={() => { setShowNewViewsMenu(!showNewViewsMenu); setShowCompareMenu(false) }}>
              <SlidersHorizontal size={18} aria-hidden="true" /><span className="max-sm:sr-only">Views</span>
            </button>
            {showNewViewsMenu && (
              <div className="race-menu">
                {[{ k: 'avoidance', l: 'Avoidance' }, { k: 'suggestions', l: 'Suggestions' }].map(v => (
                  <button type="button" key={v.k} onClick={() => { router.push(`/races?newview=${v.k}`); setShowNewViewsMenu(false) }}>{v.l}</button>
                ))}
              </div>
            )}
          </div>
        </header>

        {layoutMode !== 'stones' && <LifeAreasNote view={areaView} onReveal={revealAreas} className="mb-4" />}
        {!myCharacter && layoutMode === 'track' && milestones.length > 0 && (
          <Link href="/ideal-self" className="race-link text-sm">Design your track character</Link>
        )}

        {/* ═══ COMPARISON — real connections only. Picking a person opens their
            real shared view (/friend/[id]); no fabricated races or stats. ═══ */}
        {comparisonView && (comparisonView === 'rolemodel' || comparisonView === 'friend' || comparisonView === 'mentor') && (() => {
          const catMap: Record<string, { key: string; label: string }> = {
            rolemodel: { key: 'rolemodels', label: 'Role Model' },
            mentor: { key: 'mentors', label: 'Mentor' },
            friend: { key: 'friends', label: 'Friend' },
          }
          const cat = catMap[comparisonView]
          const people = realConnections[cat.key] || []
          const linked = people.filter((p: any) => p.target_user_id)
          const unlinked = people.filter((p: any) => !p.target_user_id)
          return (
            <div className="relative z-30 max-w-3xl mx-auto px-3 pt-3 pb-6">
              <div className={`${day ? 'bg-white/90 border-slate-200' : 'bg-indigo-950/90 border-indigo-800'} border-2 rounded-2xl p-6 shadow-xl`}>
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <Eye className={`w-4 h-4 ${sub}`} />
                    <span className={`text-sm font-bold ${txt}`}>Compare with a {cat.label}</span>
                  </div>
                  <button onClick={() => router.push('/races')} aria-label="Close" className={`p-1.5 rounded-lg hover:bg-black/10 ${day ? 'bg-slate-100' : 'bg-indigo-900'} ${txt}`}><X className="w-5 h-5" aria-hidden="true" /></button>
                </div>

                {people.length === 0 && (
                  <div className="text-center py-8">
                    <Users className="mx-auto mb-3" aria-hidden="true" />
                    <p className={`text-sm mb-4 ${sub}`}>You haven&apos;t connected with a {cat.label.toLowerCase()} yet. Comparisons use your real connections&apos; shared paths.</p>
                    <Link href="/hare-world" className="inline-block px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white text-sm font-semibold hover:shadow-lg transition-all">
                      Find a {cat.label.toLowerCase()} in Hare World →
                    </Link>
                  </div>
                )}

                {linked.length > 0 && (
                  <div className="space-y-2 mb-3">
                    {linked.map((p: any) => (
                      <Link key={p.id} href={`/friend/${p.target_user_id}`} className={`flex items-center justify-between gap-3 p-3 rounded-xl border-2 transition-all hover:shadow-md ${day ? 'bg-slate-50 border-slate-200 hover:border-purple-300' : 'bg-indigo-900/40 border-indigo-800 hover:border-purple-500'}`}>
                        <div className="flex items-center gap-3">
                          {p.icon && p.icon !== '👤' ? <span className="text-2xl" aria-hidden="true">{p.icon}</span> : <Users aria-hidden="true" />}
                          <div>
                            <div className={`text-sm font-bold ${txt}`}>{p.name}</div>
                            {p.role && <div className={`text-xs ${sub}`}>{p.role}</div>}
                          </div>
                        </div>
                        <span className="text-xs font-semibold text-purple-500">View their journey →</span>
                      </Link>
                    ))}
                  </div>
                )}

                {unlinked.length > 0 && (
                  <p className={`text-xs ${sub}`}>
                    {unlinked.map((p: any) => p.name).join(', ')} {unlinked.length === 1 ? 'is' : 'are'} saved as {unlinked.length === 1 ? 'a contact' : 'contacts'} without a linked account, comparisons need a connected app user.
                  </p>
                )}
              </div>
            </div>
          )
        })()}

        {/* ═══ AVOIDANCE / SUGGESTIONS ═══ At each step, in red what to avoid
            or in green what helps (the team's notes, October 2026), rather
            than one general list at the top. This says where to look. */}
        {newView && (
          <section className="race-sheet mb-4 flex items-start justify-between gap-2 py-2 pl-4 pr-2 sm:items-center" data-notes-view={newView}>
            <div className="py-1" aria-live="polite">
              <h2 className="font-bold">{newView === 'avoidance' ? 'What to avoid at each step' : 'Suggestions for each step'}</h2>
              {guidanceLoading ? <p className="text-sm">Loading guidance…</p> : guidanceFailed ? (
                <p className="text-sm">{guidanceWhy || 'Guidance couldn’t load. Try again later.'}</p>
              ) : showPads && <p className="text-sm">Switch to Trail Map or List View to read the notes.</p>}
              {notesSource && <p className="race-muted text-sm">{guidanceSource(notesSource)}</p>}
            </div>
            <button type="button" onClick={() => router.push('/races')} aria-label="Close step guidance" className="race-icon"><X size={19} aria-hidden="true" /></button>
          </section>
        )}

        <div className="flex min-w-0 flex-col items-center">
          {layoutMode === 'stones' && (
            <div className="w-full" data-race-view="stones">
              <SteppingStones
                steps={stoneSteps}
                completedIds={completedMilestoneIds}
                clouded={areaView.all ? [] : areaView.hidden}
                onReveal={revealAreas}
                day={light}
                character={myCharacter ? <UserAvatar {...myCharacter} size={36} /> : undefined}
                dreamSelf={prefs.dreamAppearance ? <UserAvatar {...prefs.dreamAppearance} size={42} /> : undefined}
                dreamText={ultimateDream}
                notes={stepNotes}
                onOpen={(id) => router.push(`/milestones/${id}`)}
                onToggle={(id, name) => { void toggleMilestoneComplete(id, name, 'offer') }}
                onCapture={canCapture ? (id, name) => setCaptureFor({ id, name, offered: true }) : undefined}
                onHelp={helpPromptOff() ? undefined : (id, name) => setHelpFor({ id, name })}
                onAddGoal={addGoal}
                races={rawRaces.map(r => ({
                  name: r.name,
                  progress: computeRaceProgress(r, allAgentMilestones.length ? allAgentMilestones : stoneSteps, completedMilestoneIds),
                }))}
              />
            </div>
          )}

          {/* ═══ YOUR GOALS, DREAMS & OBSTACLES ═══
              Surfaced at the top so users can see their choices ARE being
              considered (Odosa), and changed right here without setting up
              again (the team's notes, October 2026; GoalsEditor). */}
          {(userGoalNames.length > 0 || ((payload?.userProfile?.dreams || []) as string[]).length > 0 || goalsOpen) && (
            <div className={`w-full scroll-mt-[calc(var(--nav-h,0px)+1rem)] ${layoutMode === 'stones' ? 'mt-4' : 'mb-3'}`} ref={goalsPanelRef}>
              {/* Folded: what the races were made from is background, and
                  Races was crowded with it (Riipen Labs, Group 32). */}
              <details className="race-sheet group px-4 py-1 open:pb-4" open={goalsOpen} onToggle={(e) => setGoalsOpen(e.currentTarget.open)}>
                <summary className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm font-bold">
                  <Target size={18} className="shrink-0" aria-hidden="true" />
                  Edit goals, dreams &amp; obstacles
                  <ChevronDown className="ml-auto shrink-0 group-open:rotate-180" size={18} aria-hidden="true" />
                </summary>
                <GoalsEditor
                  day={day}
                  goals={userGoalNames}
                  areas={goalArea}
                  dreams={(payload?.userProfile?.dreams || []) as string[]}
                  obstacles={(payload?.userProfile?.currentChallenges || []) as string[]}
                  ultimateDream={ultimateDream}
                  progressFor={(goal) => computeRaceProgress(rawRaces.find(r => r.name === goal) || { name: goal }, milestones, completedMilestoneIds)}
                  goalsWithoutSteps={goalsWithoutSteps}
                  sharedFor={sharedGoal}
                  onSaved={refresh}
                  onUltimateDream={(text) => { updatePrefs({ biggestDream: text }) }}
                  note={goalsNote}
                  setNote={setGoalsNote}
                  startAdding={addGoalAsked}
                  onStartedAdding={() => setAddGoalAsked(false)}
                />
              </details>
            </div>
          )}

          {isSignedIn && <GoalsTogether day={day} collabs={collabs} />}

          {/* Everything below changes with the view: it slides in from the
              side of the tab chosen (Liam: "a transition animation to make
              it look more smooth"). Still for anyone who asked for less motion. */}
          <div key={layoutMode} className={`w-full flex flex-col items-center race-slide-${slideFrom}`} data-race-view={layoutMode === 'stones' ? undefined : layoutMode}>

          {/* Track shape sub-toggle, all four for everyone. As One (every race
              on one road) and Separate were kept for after "Show more", which
              is saved per browser, so the combined view was hard to find
              (20 October 2026). */}
          {layoutMode === 'track' && (
            <div className="w-full sm:w-auto">
              <GameTabs
                label="Track shape"
                value={trackShape}
                onChange={(v) => setTrackShape(v)}
                options={[
                  { id: 'trail' as const, label: 'Trail Map' },
                  { id: 'pads' as const, label: 'Any order' },
                  { id: 'one' as const, label: 'As One' },
                  { id: 'separate' as const, label: 'Separate' },
                ]}
              />
            </div>
          )}
          {/* What the chosen shape shows, so As One and Separate can't be mistaken. */}
          {layoutMode === 'track' && (
            <p className={`mt-2 text-center text-sm ${sub}`} aria-live="polite" data-track-shape-caption>
              {trackShape === 'trail'
                ? 'Your next steps, area by area.'
                : trackShape === 'pads'
                ? 'Every step, to do in any order.'
                : trackShape === 'one'
                ? 'All your races together, on one road.'
                : 'One race at a time: choose a race.'}
            </p>
          )}

          {layoutMode === 'track' && milestones.length > 0 && (() => {
            const done = milestones.filter((m: any) => completedMilestoneIds.has(m.id)).length
            const pct = Math.round((done / milestones.length) * 100)
            return (
              <div className="w-full pt-4" data-track-progress>
                <div className="race-sheet p-4">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-x-2 text-sm font-bold">
                    <span>All visible steps</span>
                    <span>{done}/{milestones.length} · {pct}%</span>
                  </div>
                  <progress className="race-progress" aria-label="Visible steps done" value={pct} max={100} />
                  {rawRaces.length > 1 && (
                    <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {rawRaces.map(r => {
                        const progress = computeRaceProgress(r, milestones, completedMilestoneIds)
                        return (
                        <li key={r.key}>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                            <span className="flex flex-wrap items-center gap-1.5">{r.name}{sharedGoal(r.name) && <SharedBadge collab={sharedGoal(r.name)!} small />}{isSignedIn && <PeopleOnGoal goal={r.name} />}</span>
                            {progress !== null && <span>{progress}%</span>}
                          </div>
                          {progress !== null && <progress className="race-progress mt-1" aria-label={r.name} value={progress} max={100} />}
                        </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              </div>
            )
          })()}

          {/* ═══════════════════════════════════════════════════
              CHECKLIST VIEW — One dimension at a time
              Each dimension can contain multiple races (sub-races).
              Individual vs Combined view toggle.
              Next milestone selection after completing milestones.
             ═══════════════════════════════════════════════════ */}
          {showChecklist && (() => {
            const dimOrder = dimMeta
            // Sub-races per dimension, built from the user's REAL milestones.
            //
            // This block used to be ~57 hardcoded steps ("Set up a structured
            // study schedule", "Use noise-canceling headphones for focus", …) with
            // the agent milestones PUSHED ONTO the end of them. That meant a
            // signed-in user saw the mock plan first and their own plan beneath
            // it — the mock never got displaced, so testers were reading and
            // reporting on invented steps. The mock is gone. Lanes are grouped
            // from real milestones by dimension, and a dimension with nothing in
            // it now says so rather than inventing content.
            type SubStep = { id: string; name: string; status: 'active' | 'upcoming' | 'far'; isGeneric?: boolean }
            type SubRace = { id: string; name: string; steps: SubStep[] }
            const dimSubRaces: Record<string, SubRace[]> = {}

            milestones.forEach((m: any) => {
              const k = String(m.dimension || '').toLowerCase()
              const norm = k === 'career' ? 'workplace' : k
              if (!norm) return
              // Lanes come from the agent's own grouping (the milestone's goal).
              // Milestones with no goal share a single lane for the dimension.
              const laneName = m.goal || 'Your plan'
              const laneId = `${norm}-${laneName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}`
              if (!dimSubRaces[norm]) dimSubRaces[norm] = []
              let lane = dimSubRaces[norm].find(l => l.id === laneId)
              if (!lane) {
                lane = { id: laneId, name: laneName, steps: [] }
                dimSubRaces[norm].push(lane)
              }
              if (!lane.steps.find(s => s.id === m.id)) {
                lane.steps.push({ id: m.id, name: m.name, status: m.status })
              }
            })

            // Barrier lane is generated from the live recommendations, not a list.
            const barrierSteps: SubStep[] = recommendedChoices
              .map((ch, idx) => ({
                id: ch.id,
                name: ch.name,
                status: (idx === 0 ? 'active' : idx < 3 ? 'upcoming' : 'far') as 'active' | 'upcoming' | 'far',
              }))
            if (barrierSteps.length > 0) {
              dimSubRaces.barrier = [{ id: 'barrier-main', name: 'Norms Support', steps: barrierSteps }]
            }

            const activeDim = dimOrder.find(d => d.key === activeDimension) || dimOrder[0]
            const subRaces = dimSubRaces[activeDim.key] || []
            const activeSubRace = activeDimRace ? subRaces.find(r => r.id === activeDimRace) : subRaces[0]
            const displaySteps = activeSubRace?.steps ?? subRaces.flatMap(r => r.steps)

            return (
              <div className="race-checklist w-full py-3">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-xl font-bold">Checklist</h2>
                  <GameTabs<'individual' | 'combined'> label="Checklist grouping" value={dimViewMode} onChange={setDimViewMode} options={[
                    { id: 'individual', label: 'Individual' }, { id: 'combined', label: 'Combined' },
                  ]} />
                </div>

                {dimViewMode === 'combined' ? (
                  /* Show every goal in each area, not just its first lane. */
                  <div className="w-full">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                      {dimOrder.filter(d => d.key !== 'barrier').map(dim => {
                        const laneSteps = (dimSubRaces[dim.key] || []).flatMap(lane => lane.steps)
                        return (
                          <div key={dim.key} className="race-sheet p-4">
                            <h3 className="mb-2 text-lg font-bold">{dim.label}</h3>
                            {userBarrierLabels.length > 0 && (
                              <div className="flex flex-wrap gap-1 mb-2">
                                {userBarrierLabels.slice(0, 3).map(b => <span key={b} className="race-muted rounded-md border px-2 py-1 text-sm">{b}</span>)}
                              </div>
                            )}
                            <div className="mb-3 text-sm font-bold">
                              {goalsInDim(dim.key).length ? goalsInDim(dim.key).join(' · ') : <span className="font-medium">No {dim.label} goal yet</span>}
                              {goalsInDim(dim.key).map((g) => sharedGoal(g)).filter(Boolean).slice(0, 1).map((c) => <span key={c!.id} className="ml-1"><SharedBadge collab={c!} small /></span>)}
                            </div>
                            {/* Step 1 at the bottom, the last at the top, opened at the step you're on. */}
                            <div className="max-h-72 overflow-y-auto pr-1" data-steps-box>
                            <div className="relative pl-4">
                              <div className={`absolute left-1.5 top-1 bottom-1 w-[2px] ${day ? 'bg-slate-300' : 'bg-indigo-700'}`} />
                              {(() => {
                                const here = laneSteps.findIndex((st) => !completedMilestoneIds.has(st.id))
                                return laneSteps.map((step, i) => ({ step, i })).reverse().map(({ step, i }) => {
                                const isCompleted = completedMilestoneIds.has(step.id)
                                const isHere = i === here
                                const note = stepNotes?.[step.id]
                                return (
                                  <div key={step.id} data-current-step={isHere || undefined} className="race-entry">
                                    <div className="mb-1 flex flex-wrap items-center gap-x-2 text-sm">
                                      {isCompleted && <Check className="h-4 w-4" aria-label="Done" />}
                                      <span className="race-muted">Step {i + 1}</span>
                                      {isHere && <strong>Next step</strong>}
                                    </div>
                                    <Link href={`/milestones/${step.id}`} prefetch={false} className={`block font-bold leading-snug underline-offset-2 hover:underline ${isCompleted ? 'race-muted line-through' : ''}`}>{step.name}</Link>
                                    {note && (
                                      <ul className="mt-1 space-y-0.5 text-sm" data-step-notes={note.tone}>
                                        {note.items.slice(0, 3).map((item) => <li key={item}>{note.tone === 'avoid' ? '✕' : '✓'} {item}</li>)}
                                      </ul>
                                    )}
                                  </div>
                                )
                              })
                              })()}
                            </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                ) : (<>
                {/* ── Dimension tab bar ── */}
                <div className="mb-4">
                  <GameTabs label="Life area" value={activeDimension} options={dimOrder.map(dim => ({ id: dim.key, label: dim.label }))}
                    onChange={key => { setActiveDimension(key); setActiveDimRace(null) }} />
                </div>

                {/* ── Active dimension card ── */}
                <div className="race-sheet p-4 sm:p-6">
                  {/* Dimension header */}
                  <h3 className="mb-2 text-lg font-bold">{activeDim.label}</h3>

                  {/* Barriers chips */}
                  <div className="flex flex-wrap items-center gap-1 mb-3">
                    {userBarrierLabels.slice(0, 6).map(b => (
                      <span key={b} className="race-muted inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-sm">
                        {b}
                        {extraBarriers.includes(b) && (
                          <button
                            onClick={() => setExtraBarriers(prev => prev.filter(x => x !== b))}
                            className="race-icon"
                            aria-label={`Remove ${b}`}
                          >
                            <X size={16} aria-hidden="true" />
                          </button>
                        )}
                      </span>
                    ))}
                    {addingBarrier ? (
                      <span className="inline-flex items-center gap-1">
                        <input
                          autoFocus
                          value={newBarrierText}
                          onChange={(e) => setNewBarrierText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              const v = newBarrierText.trim()
                              if (v && !userBarrierLabels.includes(v)) setExtraBarriers(prev => [...prev, v])
                              setNewBarrierText(''); setAddingBarrier(false)
                            } else if (e.key === 'Escape') {
                              setNewBarrierText(''); setAddingBarrier(false)
                            }
                          }}
                          placeholder="Add norm…"
                          aria-label="New norm"
                          className="race-select w-36 min-w-0 text-sm"
                        />
                        <button
                          onClick={() => {
                            const v = newBarrierText.trim()
                            if (v && !userBarrierLabels.includes(v)) setExtraBarriers(prev => [...prev, v])
                            setNewBarrierText(''); setAddingBarrier(false)
                          }}
                          className="race-icon"
                        >
                          Add
                        </button>
                      </span>
                    ) : (
                      <button
                        onClick={() => setAddingBarrier(true)}
                        className="race-icon border border-dashed px-3"
                        title="Add a norm or condition to consider here"
                      >
                        Add a norm
                      </button>
                    )}
                  </div>

                  {/* This area's own goals, and only them (the team's notes:
                      "Graduate university for education ONLY"). */}
                  <div className={`mb-3 px-2.5 py-2 rounded-lg border ${day ? 'bg-white/70 border-slate-200' : 'bg-indigo-950/40 border-indigo-700'}`} data-area-goals={activeDim.key}>
                    <div className={`text-sm font-bold ${sub}`}>{goalsInDim(activeDim.key).length > 1 ? 'Goals' : 'Goal'}</div>
                    {goalsInDim(activeDim.key).length ? goalsInDim(activeDim.key).map((g) => (
                      <div key={g} className="flex flex-wrap items-center gap-1.5 font-bold leading-snug">
                        <span>{g}</span>
                        {sharedGoal(g) && <SharedBadge collab={sharedGoal(g)!} small />}
                        {/* Your people on a goal like this one ("Person's Icon @ Goal"). */}
                        {isSignedIn && <PeopleOnGoal goal={g} />}
                      </div>
                    )) : (
                      <div className="text-sm">
                        No {activeDim.label} goal yet.{' '}
                        <button type="button" onClick={openGoalsPanel} className={`font-semibold underline underline-offset-2 ${day ? 'text-sky-800' : 'text-sky-200'}`}>Add one</button>
                      </div>
                    )}
                  </div>

                  {/* Sub-race tabs (only in individual mode, only if > 1 race) */}
                  {dimViewMode === 'individual' && subRaces.length > 1 && (
                    <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {subRaces.map(sr => (
                        <button
                          key={sr.id}
                          onClick={() => setActiveDimRace(sr.id)}
                          aria-pressed={activeSubRace?.id === sr.id}
                          className="rounded-lg border p-3 text-left text-sm font-bold aria-pressed:border-[var(--race-active)] aria-pressed:bg-[var(--race-fill)]"
                        >
                          {sr.name}
                          {sharedGoal(sr.name) && <span className="mt-0.5 block"><SharedBadge collab={sharedGoal(sr.name)!} small /></span>}
                          <span className="race-muted ml-1 font-normal">{sr.steps.length} {sr.steps.length === 1 ? 'step' : 'steps'}</span>
                          {sr.steps.length > 0 && <progress className="race-progress mt-2" aria-label={sr.name} value={sr.steps.filter(st => completedMilestoneIds.has(st.id)).length} max={sr.steps.length} />}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Nothing to show for this dimension. Says so, rather than
                      falling back to invented steps the way this page used to. */}
                  {displaySteps.length === 0 && (
                    <div className={`rounded-xl border-2 border-dashed p-6 text-center ${day ? 'border-slate-300 bg-white/50' : 'border-indigo-700 bg-indigo-950/30'}`}>
                      <Map className="mx-auto mb-2" aria-hidden="true" />
                      <div className={`font-bold ${txt}`}>No steps here yet</div>
                      <p className="race-muted mt-1 text-sm">
                        Add a goal for {activeDim.label} to start planning steps in this area.
                      </p>
                      <button
                        onClick={addGoal}
                        className="race-action mt-3 bg-indigo-700 text-white hover:bg-indigo-800"
                      >
                        Add a goal
                      </button>
                    </div>
                  )}

                  {/* Progress for the path on screen (Liam). Check marks alone
                      made it hard to see how far along a path you actually are. */}
                  {(() => {
                    const shown = displaySteps
                    if (shown.length === 0) return null
                    const doneCount = shown.filter(st => completedMilestoneIds.has(st.id)).length
                    const pct = Math.round((doneCount / shown.length) * 100)
                    return (
                      <div className="mb-3">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-x-2 text-sm font-bold">
                          <span>Steps done</span>
                          <span className="shrink-0 whitespace-nowrap tabular-nums">{doneCount}/{shown.length} · {pct}%</span>
                        </div>
                        <progress className="race-progress" aria-label="Steps done" value={doneCount} max={shown.length} />
                      </div>
                    )
                  })()}

                  {/* Steps list: step 1 at the bottom and the last at the top,
                      opened at the step you're on (the team's notes, October
                      2026: "Flip the order ... Then, center it at the current
                      step for each race"). */}
                  <div className="max-h-[30rem] overflow-y-auto pr-1" data-steps-box>
                  <div className="relative pl-4">
                    {/* Lane road line */}
                    <div className={`absolute left-2 top-2 bottom-2 w-[2px] ${day ? 'bg-slate-300' : 'bg-indigo-700'}`} />

                    {(() => {
                      const arr = displaySteps
                      // Where you are: the first step not done (not the plan's own flag, always step 1).
                      const here = arr.findIndex((st) => !completedMilestoneIds.has(st.id))
                      return arr.map((step, i) => ({ step, i })).reverse().map(({ step, i }) => {
                      const isCompleted = completedMilestoneIds.has(step.id)
                      const isHearted = heartedGoals.has(step.id)
                      const isHere = i === here
                      const note = stepNotes?.[step.id]
                      // After a completed milestone, check if we should show branching
                      const justCompletedMilestone = isCompleted && i < arr.length - 1 && !completedMilestoneIds.has(arr[i + 1].id)

                      return (
                        <div key={step.id}>
                          {/* ── Branching: 3 options after a completed milestone,
                              between it and the next step (above it now) ── */}
                          {justCompletedMilestone && !dismissedBranches.has(step.id) && (
                            <div className="mb-3 rounded-xl bg-[var(--race-fill)] p-3">
                              <div className="mb-2 text-sm font-bold">What’s next?</div>
                              <div className="space-y-1.5">
                                {[
                                  { id: 'opt-a', label: 'Continue on current path', desc: arr[i + 1]?.name || 'Next step' },
                                  { id: 'opt-b', label: 'Explore alternative approach', desc: 'Try a different strategy' },
                                  { id: 'opt-c', label: 'Mark next milestone done', desc: 'Only if you have already finished it' },
                                ].map(opt => (
                                  <button
                                    key={opt.id}
                                    onClick={() => {
                                      const nextId = arr[i + 1]?.id
                                      if (opt.id === 'opt-c' && nextId) {
                                        // Only offer this as an explicit completion, never as a skip.
                                        toggleMilestoneComplete(nextId)
                                      } else if (opt.id === 'opt-b') {
                                        // Explore alternatives: open the Milestone view,
                                        // where the tools / strategies live.
                                        router.push(arr[i + 1]?.id ? `/milestones?m=${encodeURIComponent(arr[i + 1].id)}` : '/milestones')
                                      } else {
                                        // Continue on current path: acknowledge & dismiss.
                                        setDismissedBranches(prev => new Set(prev).add(step.id))
                                      }
                                    }}
                                    className="w-full rounded-lg border border-[var(--race-rule)] bg-[var(--race-paper)] p-2 text-left text-sm hover:border-[var(--race-active)]"
                                  >
                                    <strong className="block">{opt.label}</strong>
                                    <span className="race-muted">{opt.desc}</span>
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          <div data-current-step={isHere || undefined} className="race-entry">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="mb-1 flex flex-wrap items-center gap-x-2 text-sm">
                                  <span className={sub}>Step {i + 1}{i === arr.length - 1 ? ' · finish' : ''}</span>
                                  {isHere && <strong>Next step</strong>}
                                </div>
                                <div className={`font-bold leading-snug ${isCompleted ? 'race-muted line-through' : ''}`}>
                                  {/* The whole card opens the step, as a step does in the other
                                      views; it did nothing here ("why can't I click on it", 19
                                      November 2026). The heart and the tick sit above the link.
                                      Norms Support lists suggested resources, not steps of the
                                      plan, so those don't open a step. */}
                                  {activeDim.key === 'barrier' ? step.name : (
                                    <Link
                                      href={`/milestones/${step.id}`}
                                      prefetch={false}
                                      className="underline-offset-2 hover:underline focus:outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-sky-500"
                                    >
                                      {step.name}
                                    </Link>
                                  )}
                                </div>
                                {(step as any).isGeneric && !isCompleted && (
                                  <div className="race-muted mt-1 text-sm">This step may change as you make progress.</div>
                                )}
                                {/* Avoidance (red) or Suggestions (green), for this step. */}
                                {note && (
                                  <div className="mt-2 text-sm" data-step-notes={note.tone}>
                                    <strong>{note.tone === 'avoid' ? 'Avoid at this step' : 'Try at this step'}</strong>
                                    <ul className="mt-0.5 space-y-0.5">
                                      {note.items.map((item) => <li key={item}>{note.tone === 'avoid' ? '✕' : '✓'} {item}</li>)}
                                    </ul>
                                  </div>
                                )}
                              </div>
                              {/* Heart + Complete buttons */}
                              <div className="relative z-10 flex shrink-0 flex-col items-center sm:flex-row">
                                <button onClick={(e) => { e.stopPropagation(); toggleHeart(step.id) }} aria-pressed={isHearted} aria-label={`Favourite: ${step.name}`} className="race-icon">
                                  <Heart size={18} fill={isHearted ? 'currentColor' : 'none'} aria-hidden="true" />
                                </button>
                                <button onClick={(e) => { e.stopPropagation(); toggleMilestoneComplete(step.id, step.name) }} role="checkbox" aria-checked={isCompleted} aria-label={`Done: ${step.name}`} className="race-icon">
                                  <span className={`grid h-5 w-5 place-items-center rounded border ${isCompleted ? 'bg-indigo-700 text-white' : 'border-current'}`}>{isCompleted && <Check size={16} aria-hidden="true" />}</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      )
                    })
                    })()}
                  </div>
                  </div>

                  {/* Nav arrows to switch dimensions */}
                  <div className="flex items-center justify-between mt-4 pt-3 border-t border-dashed" style={{ borderColor: day ? '#e2e8f0' : '#312e81' }}>
                    <button
                      onClick={() => {
                        const idx = dimOrder.findIndex(d => d.key === activeDimension)
                        const prev = dimOrder[(idx - 1 + dimOrder.length) % dimOrder.length]
                        setActiveDimension(prev.key); setActiveDimRace(null)
                      }}
                      className="race-icon text-left"
                    >
                      ← {dimOrder[(dimOrder.findIndex(d => d.key === activeDimension) - 1 + dimOrder.length) % dimOrder.length].label}
                    </button>
                    <span className="race-muted shrink-0 text-sm">{dimOrder.findIndex(d => d.key === activeDimension) + 1} / {dimOrder.length}</span>
                    <button
                      onClick={() => {
                        const idx = dimOrder.findIndex(d => d.key === activeDimension)
                        const next = dimOrder[(idx + 1) % dimOrder.length]
                        setActiveDimension(next.key); setActiveDimRace(null)
                      }}
                      className="race-icon text-right"
                    >
                      {dimOrder[(dimOrder.findIndex(d => d.key === activeDimension) + 1) % dimOrder.length].label} →
                    </button>
                  </div>
                </div>
                </>)}
              </div>
            )
          })()}

          {/* Trail Map keeps all visible stops open for preview. */}
          {showTrail && (
            <div className="w-full pt-4">
              {milestones.length === 0 ? (
                <div className={`max-w-md mx-auto text-center rounded-2xl border-2 border-dashed p-6 ${day ? 'border-slate-300 bg-white/60' : 'border-indigo-700 bg-indigo-950/40'}`}>
                  <Map className="mx-auto mb-2" aria-hidden="true" />
                  <div className={`text-sm font-bold ${txt}`}>No trail yet</div>
                  <p className={`text-xs mt-1 ${sub}`}>Finish onboarding and your milestones become the map.</p>
                </div>
              ) : (
                <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                <MilestoneTrail
                  milestones={trackStops as any}
                  completedIds={completedMilestoneIds}
                  startIndex={trackStart}
                  previewAll
                  bottomUp
                  notes={stepNotes}
                  ahead={stepsAhead}
                  character={trailCharacter}
                  // Open THAT milestone, not the list. Every node used to
                  // push to /milestones, so all 144 of them led to the same
                  // screen — which is why they looked identical.
                  onSelect={m => router.push(`/milestones/${m.id}`)}
                />
                <aside className="race-sheet p-5">
                  <h3 className="mb-2 text-lg font-bold">Current milestone</h3>
                  <p>{_firstUnfinishedStop === -1 ? 'All milestones on this track completed' : trackStops[currentStopIdx]?.name}</p>
                  <Link href="/calendar" className="race-link text-sm">Calendar</Link>
                  <h3 className="mt-3 font-bold">Pit Stop</h3>
                  <div className="flex flex-wrap gap-x-4 text-sm"><Link className="race-link" href={goHubHref('/')}>ResourceHub</Link><Link className="race-link" href="/hare-world">Hare World</Link><Link className="race-link" href={goHubHref('/community')}>Tidbits</Link></div>
                </aside>
                </div>
              )}
            </div>
          )}

          {showPads && (
            milestones.length === 0 ? (
              <p className={`py-8 text-center text-sm ${sub}`}>Finish setup and your milestones appear here.</p>
            ) : (
              <AnyOrderPond
                milestones={milestones as any}
                completedIds={completedMilestoneIds}
                onToggle={(id: string) => toggleMilestoneComplete(id, milestones.find((m: any) => m.id === id)?.name)}
                character={myCharacter ? <UserAvatar {...myCharacter} size={32} /> : <DefaultAvatar size={32} />}
              />
            )
          )}

          {showSeparateTrack && (
            <div className="w-full px-2 pt-4 pb-2" data-separate-races>
              {!shownRace ? (
                <div className={`max-w-md mx-auto text-center rounded-2xl border-2 border-dashed p-6 ${day ? 'border-slate-300 bg-white/60' : 'border-indigo-700 bg-indigo-950/40'}`}>
                  <Flag className="mx-auto mb-2" aria-hidden="true" />
                  <div className={`text-sm font-bold ${txt}`}>No races yet</div>
                  <p className={`text-xs mt-1 ${sub}`}>Finish onboarding and each of your goals becomes a race.</p>
                </div>
              ) : (
                <>
                  {/* One button per race; the road below is that race only. */}
                  <div role="group" aria-label="Your races" className="mb-3 flex flex-wrap justify-center gap-2">
                    {raceRoads.map((r) => {
                      const done = r.steps.filter((m: any) => completedMilestoneIds.has(m.id)).length
                      const chosen = r.id === shownRace.id
                      return (
                        <button
                          key={r.id}
                          type="button"
                          aria-pressed={chosen}
                          onClick={() => setSeparateRaceId(r.id)}
                          className={`max-w-full rounded-full border-2 px-4 py-2 text-sm font-bold transition-all ${
                            chosen
                              ? 'border-amber-600 bg-amber-100 text-amber-950 shadow'
                              : day ? 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50' : 'border-indigo-600 bg-indigo-950 text-indigo-100 hover:bg-indigo-900'
                          }`}
                        >
                          <span className="break-words">{r.name}</span>{' '}
                          <span className="font-medium tabular-nums">{done}/{r.steps.length + r.later}</span>
                        </button>
                      )
                    })}
                  </div>
                  {raceRoads.length === 1 && (
                    <p className={`mb-3 text-center text-xs ${sub}`}>
                      You have one race. Add another goal in “Your Goals, Dreams &amp; Obstacles” above, and each will have its own road here.
                    </p>
                  )}
                  {shownRace.steps.length === 0 ? (
                    <div className={`max-w-md mx-auto text-center rounded-2xl border-2 border-dashed p-6 ${day ? 'border-slate-300 bg-white/70' : 'border-indigo-700 bg-indigo-950/40'}`} data-race-later>
                      <p className={`text-sm font-bold ${txt}`}>“{shownRace.name}” starts in an area that opens after your first step.</p>
                      <button type="button" onClick={revealAreas} className="mt-3 rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-800">
                        Show all areas now
                      </button>
                    </div>
                  ) : (
                  <div className="w-full">
                    <MilestoneTrail
                      milestones={shownRace.steps.map((m: any) => ({
                        id: m.id,
                        name: m.name,
                        status: m.status,
                        dimension: m.dimension,
                        dimensionLabel: m.dimensionLabel,
                      }))}
                      completedIds={completedMilestoneIds}
                      bottomUp
                      notes={stepNotes}
                      ahead={shownRace.later}
                      character={trailCharacter}
                      onSelect={(m: any) => router.push(`/milestones/${m.id}`)}
                    />
                  </div>
                  )}
                </>
              )}

              <StorefrontRow />
            </div>
          )}

          {/* ═══════════════════════════════
              CURRENT PLACE — character on road (Track View · "As One")
             ═══════════════════════════════ */}
          {showContinuousTrack && (<>
          <StorefrontRow />
          <div className="w-full">

            {/* No generated path yet. This space used to be filled with mock
                milestones, which hid the fact that onboarding hadn't produced
                anything. Say it plainly and point at the fix instead. */}
            {trackStops.length === 0 && (
              <div className="flex justify-center px-2">
                <div className={`max-w-sm w-full text-center rounded-2xl border-2 border-dashed p-6 ${day ? 'border-slate-300 bg-white/60' : 'border-indigo-700 bg-indigo-950/40'}`}>
                  <Flag className="mx-auto mb-2" aria-hidden="true" />
                  <div className={`text-sm font-bold ${txt}`}>Your track hasn&apos;t been built yet</div>
                  <p className={`text-xs mt-1 ${sub}`}>
                    Finish setup to see your milestones here.
                  </p>
                  <button
                    onClick={() => router.push('/onboarding')}
                    className="race-action mt-4 bg-indigo-700 text-white hover:bg-indigo-800"
                  >
                    Build my path →
                  </button>
                </div>
              </div>
            )}

            {trackStops.length > 0 && (
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <div className="min-w-0 lg:row-span-2">
                <MilestoneTrail
                  milestones={trackStops.map((m: any) => ({
                    id: m.id,
                    name: m.name,
                    status: m.status,
                    dimension: m.dimension,
                    dimensionLabel: m.dimensionLabel,
                  }))}
                  completedIds={completedMilestoneIds}
                  startIndex={trackStart}
                  bottomUp
                  notes={stepNotes}
                  ahead={stepsAhead}
                  character={trailCharacter}
                  onSelect={(m: any) => router.push(`/milestones/${m.id}`)}
                />
              </div>

              <aside className="race-sheet space-y-3 p-5 text-sm">
                <h3 className="text-lg font-bold">Current goals</h3>
                {rawRaces.slice(0, 3).map(r => {
                  const progress = computeRaceProgress(r, milestones, completedMilestoneIds)
                  return <div key={r.key}>
                    <strong>{r.name}</strong>
                    {progress !== null && <progress className="race-progress my-1" aria-label={r.name} value={progress} max={100} />}
                    <p className="race-muted">{[progress !== null && `${progress}%`, r.milestone].filter(Boolean).join(' · ')}</p>
                  </div>
                })}
                <button type="button" onClick={addGoal} className="race-link">Add another goal</button>
                {userBarrierLabels.length > 0 && <p className="race-muted">{userBarrierLabels.slice(0, 5).join(' · ')}</p>}
              </aside>
              <aside className="race-sheet p-5 text-sm">
                <h3 className="mb-2 text-lg font-bold">Suggested tools</h3>
                {shopItems.length === 0 && <p className="race-muted">No suggested tools yet.</p>}
                <ul className="space-y-2">
                  {shopItems.slice(0, expandShop ? shopItems.length : 3).map((name, i) => <li key={i}>{name}</li>)}
                </ul>
                {shopItems.length > 3 && <button type="button" className="race-link mr-3" aria-expanded={expandShop} onClick={() => setExpandShop(!expandShop)}>Show {expandShop ? 'fewer' : 'more'}</button>}
                <a href={goHubHref('/')} target="_blank" rel="noopener noreferrer" className="race-link">Browse ResourceHub</a>
              </aside>

            </div>
            )}
          </div>



          {/* Previous steps */}
          {previousSteps.length > 0 && <button type="button" aria-expanded={showPreviousSteps} onClick={() => setShowPreviousSteps(!showPreviousSteps)} className="race-link mt-3 text-sm">
            {showPreviousSteps ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            Previous steps
          </button>}
          {showPreviousSteps && previousSteps.length > 0 && (
            <div className="my-2 space-y-2">
              {previousSteps.map(s => (
                <div key={s.id} className="flex items-center gap-2 text-sm">
                  <Check className="shrink-0" size={16} aria-hidden="true" />
                  <span className={sub}>{s.name}</span>
                </div>
              ))}
            </div>
          )}
          </>)}
          </div>
        </div>

        <section className="race-sheet mt-4 px-4 py-1" aria-label="Your stats">
          <div className="flex flex-wrap items-center justify-between gap-x-3 text-sm">
            <h2 className="font-bold">Your stats</h2>
            <div className="flex flex-wrap gap-x-4">
              {gamifiedMode && <Link href="/stats" className="race-link">Full breakdown</Link>}
              <button type="button" className="race-link" aria-expanded={gamifiedMode} onClick={() => setGamifiedMode(!gamifiedMode)}>{gamifiedMode ? 'Hide' : 'Show stats'}</button>
            </div>
          </div>
          {gamifiedMode && (
            <div className="pb-4 text-sm">
              {!liveStats ? <p className="race-muted">Live stats are not available yet.</p> : stats.length === 0 ? (
                <p className="race-muted">Check in with your mood or finish a milestone to see your stats here.</p>
              ) : (
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                  {stats.map(st => <GameMeter key={st.name} label={st.name} value={st.value} max={st.max} />)}
                </div>
              )}
            </div>
          )}
        </section>
        <div className="mt-3 flex flex-wrap items-center gap-x-6 text-sm">
          {layoutMode !== 'stones' && (
            <Link href="/ideal-self" className="race-link" data-dream-self>
              {prefs.dreamAppearance && <UserAvatar {...prefs.dreamAppearance} size={36} />}
              Dream Self{ultimateDream && ` · ${ultimateDream}`}
            </Link>
          )}
          <Link className="race-link" href="/reflection?contextType=race"><BookOpen size={17} aria-hidden="true" /> Journal / Reflection</Link>
          <Link className="race-link" href="/paths/compare"><GitCompare size={17} aria-hidden="true" /> Compare / switch paths</Link>
          {!isSimple && !showSeparateTrack && !showContinuousTrack && (<>
            <a href={goHubHref('/')} className="race-link">ResourceHub</a>
            <Link href="/hare-world" className="race-link">Hare World</Link>
          </>)}
        </div>

        <HelpOthersPrompt milestone={helpFor} onClose={() => setHelpFor(null)} />
        {captureFor && (
          <MomentCapture
            open
            kind="milestone"
            refId={captureFor.id}
            title={captureFor.name}
            onClose={() => {
              const done = captureFor
              setCaptureFor(null)
              if (done && !done.offered && !helpPromptOff()) setHelpFor(done)
            }}
          />
        )}

        <dialog
          ref={pinwheelRef}
          aria-labelledby="pinwheel-title"
          className="race-sheet m-auto max-h-[90dvh] w-[min(23rem,92vw)] overflow-y-auto overscroll-contain p-0 text-inherit backdrop:bg-slate-950/40"
          onClick={e => { if (e.target === e.currentTarget) e.currentTarget.close() }}
        >
          <div className="p-4 text-center sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <h2 id="pinwheel-title" className="text-left text-lg font-bold">Motivation pinwheel</h2>
              <button type="button" aria-label="Close motivation pinwheel" onClick={() => pinwheelRef.current?.close()} className="race-icon">
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            <p className="mt-3" aria-live="polite">{todaysMotivation}</p>
            <button type="button" onClick={spinWheel} disabled={isWheelSpinning} className="my-3 inline-flex flex-col items-center rounded-xl text-sm font-bold">
              <svg aria-hidden="true" viewBox="0 0 50 50" className="h-32 w-32 motion-safe:transition-transform motion-safe:duration-[2000ms] motion-safe:ease-out" style={{ transform: `rotate(${wheelRotation}deg)` }}>
                {[0, 60, 120, 180, 240, 300].map((angle, i) => (
                  <path key={angle} d="M25 25V5A20 20 0 0 1 42.32 15Z" transform={`rotate(${angle} 25 25)`}
                    fill="var(--race-active)" fillOpacity={i % 2 ? 0.45 : 1} stroke="var(--race-paper)" />
                ))}
                <circle cx="25" cy="25" r="4" fill="var(--race-paper)" />
              </svg>
              {isWheelSpinning ? 'Spinning…' : 'Spin for another message'}
            </button>
            <p className="race-muted mb-2 mt-3 text-sm">Pinwheel placement</p>
            <GameTabs<'left' | 'right'> label="Pinwheel placement" value={prefs.layout.pinwheelSide}
              options={[{ id: 'left', label: 'Left' }, { id: 'right', label: 'Right' }]}
              onChange={side => updateLayout({ pinwheelSide: side })} />
          </div>
        </dialog>
      </div>
    </div>
  )
}

export default function RacesView() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-lg">Loading your Races…</div>}>
      <RacesContent />
    </Suspense>
  )
}
