'use client'

import NoPlanYet from '../components/NoPlanYet'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useState, useEffect, Suspense } from 'react'
import { X, Sparkles, Calendar, Wrench, ChevronDown, Loader2, Users, MessageCircle, ClipboardList, Flag } from 'lucide-react'
import { useAgentPath } from '../context/AgentPathContext'
import { goHubHref } from '@/lib/serviceHub'
import { computeRaceProgress, fetchCompletedMilestoneIds, type ProgressMilestone } from '@/lib/raceProgress'
import AgentInsightsBanner from '../components/AgentInsightsBanner'
import MilestoneTools, { HubButton } from '../components/MilestoneTools'
import TopMistakes from '../components/TopMistakes'
import { toolsFromRecs, type PlanTool } from '@/lib/milestoneTools'
import { guidanceFor } from '@/lib/guidanceData'
import { useMilestoneGuidance } from '@/lib/useMilestoneGuidance'

function MilestoneView() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { pathPlanning, toolRecommendation, payload, loading } = useAgentPath()
  // The norms a used tool helped with, from its "What this helps with".
  const [unlockedBarriers, setUnlockedBarriers] = useState<Set<string>>(new Set())
  // Collapsible Tools/Barriers table (Odosa: dropdown to slim the page).
  // Starts CLOSED so the page reads slim by default (Odosa follow-up).
  const [toolsOpen, setToolsOpen] = useState(false)
  const [showGif, setShowGif] = useState<string | null>(null)
  const [completedMilestoneIds, setCompletedMilestoneIds] = useState<Set<string>>(new Set())
  const [completedLoaded, setCompletedLoaded] = useState(false)

  // Real milestone completions (race_progress) for computing real progress.
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      const ids = await fetchCompletedMilestoneIds()
      if (!cancelled) { setCompletedMilestoneIds(ids); setCompletedLoaded(true) }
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
  }, [])

  const unlockBarrier = (barrierId: string) => {
    setShowGif(barrierId)
    setTimeout(() => {
      setUnlockedBarriers(prev => new Set(prev).add(barrierId))
      setTimeout(() => setShowGif(null), 1200)
    }, 600)
  }

  // Which milestone this page is about: the one asked for (?m=), else the
  // first one not finished yet. It used to show the plan's first milestone
  // whatever was done, and every tool from every milestone mixed together.
  const planMilestoneList: any[] = (pathPlanning?.milestones || []) as any[]
  const chosenId = searchParams.get('m')
  const currentMilestone: any =
    planMilestoneList.find((m) => m.id === chosenId) ||
    planMilestoneList.find((m) => !completedMilestoneIds.has(m.id)) ||
    planMilestoneList[planMilestoneList.length - 1] ||
    null
  const currentName: string = currentMilestone?.name || currentMilestone?.title || ''
  const baseTools: PlanTool[] = currentMilestone ? toolsFromRecs((toolRecommendation?.recommendations || {})[currentMilestone.id]) : []
  const { guidance, loading: guidanceLoading, failed: guidanceFailed, why: guidanceWhy } = useMilestoneGuidance(
    payload as any,
    currentMilestone ? [{ id: currentMilestone.id, name: currentName }] : [],
  )

  // Real races derived from agent payload (fallback to mock).
  const agentRaces = payload?.races?.length
    ? payload.races.map((r: any, idx: number) => ({
        id: r.id || `race_${idx + 1}`,
        name: r.name || r.goal || `Goal ${idx + 1}`,
        progress: typeof r.progress === 'number' ? r.progress : 0,
      }))
    : (payload?.userProfile?.goals as string[] | undefined)?.map((g: string, idx: number) => ({
        id: `race_${idx + 1}`,
        name: g,
        progress: 0,
      })) || []
  // Override with real progress: % of each race's milestones completed.
  const _pathMilestones: ProgressMilestone[] =
    (payload?.milestones || pathPlanning?.milestones || []) as ProgressMilestone[]
  agentRaces.forEach((r: any) => {
    const p = computeRaceProgress(r, _pathMilestones, completedMilestoneIds)
    if (p !== null) r.progress = p
  })
  const races = agentRaces
  const raceIndex = Math.max(0, races.findIndex((r: any) => r.id === currentMilestone?.raceId || r.name === currentMilestone?.goal))
  const race = races[raceIndex] || races[0]

  // Real barriers from the user profile (challenges and barrier types).
  const profileBarriers: string[] = [
    ...((payload?.userProfile?.currentChallenges || []) as string[]),
    ...((payload?.userProfile?.barrierTypes || []) as string[]),
  ].filter(Boolean)
  // Real barriers from the user's profile only — no demo fallback.
  const barriers = profileBarriers.slice(0, 6).map((name, idx) => ({ id: `b${idx + 1}`, name }))
  // Rating a used tool marks the norms it helped with (its "What this helps
  // with", from the agent) as addressed. Nothing is marked on no evidence.
  const onRated = (tool: PlanTool) => {
    const helped = new Set((tool.helpsWith || []).map((h) => String(h.category || '').trim().toLowerCase()))
    for (const b of barriers) if (helped.has(b.name.trim().toLowerCase()) && !unlockedBarriers.has(b.id)) unlockBarrier(b.id)
  }

  // No demo data: show honest loading / empty states instead.
  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-gradient-to-b from-amber-50 to-amber-100">
        <Loader2 className="w-8 h-8 animate-spin text-amber-500" />
        <p className="text-sm text-slate-500">Loading your milestone…</p>
      </div>
    )
  }
  if (races.length === 0) {
    return <NoPlanYet what="Every small step of your plan is listed here" />
  }

  const progressPct = race?.progress ?? 0

  return (
    <div className="min-h-screen animated-gradient relative overflow-hidden">
      <style>{`@keyframes unlockPop{0%{transform:scale(1)}30%{transform:scale(1.3)}60%{transform:scale(0.9)}100%{transform:scale(1)}}`}</style>
      {/* Blurred orb decorations — matches the journal page aesthetic */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none" aria-hidden="true">
        <div className="absolute top-10 left-10 w-72 h-72 bg-pink-300/20 rounded-full blur-3xl animate-pulse" style={{ animationDuration: '4s' }} />
        <div className="absolute bottom-10 right-10 w-96 h-96 bg-purple-300/20 rounded-full blur-3xl animate-pulse" style={{ animationDuration: '5s', animationDelay: '1s' }} />
        <div className="absolute top-1/2 right-1/4 w-72 h-72 bg-cyan-300/20 rounded-full blur-3xl animate-pulse" style={{ animationDuration: '6s', animationDelay: '2s' }} />
      </div>
      <div className="relative z-10 max-w-4xl mx-auto px-4 pt-4 pb-10 space-y-4">

        {/* Agent insights */}
        <AgentInsightsBanner agent="path_planning" />
        <AgentInsightsBanner agent="pattern_recognition" />

        {/* Header card */}
        <div className="rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
                <Flag className="w-5 h-5 text-indigo-600 shrink-0" aria-hidden="true" />
                Milestones
              </h1>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 border border-amber-200 px-3 py-0.5 text-xs font-semibold text-amber-800">
                  🏁 {race?.name || 'Your race'}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 border border-indigo-200 px-3 py-0.5 text-xs font-semibold text-indigo-800">
                  Race {raceIndex + 1}
                </span>
              </div>
            </div>
            <button onClick={() => router.back()} aria-label="Back" className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:bg-slate-50 hover:text-slate-800 transition-colors shrink-0">
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Progress bar */}
          <div className="mt-4">
            <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-slate-600">
              <span>{progressPct}% complete</span>
              <span className="text-slate-400">🏁 Finish</span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-indigo-500 transition-all duration-700"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        </div>

        {/* Current milestone + selector */}
        <div className="rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                {currentMilestone && !completedMilestoneIds.has(currentMilestone.id) ? 'Current milestone' : 'Milestone'}
              </p>
              <h2 className="mt-0.5 text-lg font-bold text-slate-900 leading-snug">{currentName || 'Your current milestone'}</h2>
              <p className="mt-1 text-sm text-slate-600">Use the tools below to move this milestone forward.</p>
            </div>
            <ClipboardList className="w-5 h-5 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
          </div>
          {planMilestoneList.length > 1 && (
            <label className="mt-3 flex flex-wrap items-center gap-2 text-sm text-slate-700">
              <span className="font-medium">Switch milestone:</span>
              <select
                value={currentMilestone?.id || ''}
                onChange={(e) => router.replace(`/milestones?m=${encodeURIComponent(e.target.value)}`)}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-400"
              >
                {planMilestoneList.map((m: any, i: number) => (
                  <option key={m.id} value={m.id}>{`${i + 1}. ${m.name || m.title}${completedMilestoneIds.has(m.id) ? ' (done)' : ''}`}</option>
                ))}
              </select>
            </label>
          )}
        </div>

        {/* Stuck? */}
        <div className="rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
          <p className="mb-3 text-sm font-semibold text-slate-800">Stuck on something?</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <a
              href={goHubHref('/community/new?from=milestones')}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium text-slate-800 hover:border-emerald-300 hover:bg-emerald-50 transition-colors"
            >
              <Sparkles className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
              Make a Tidbit
            </a>
            <Link
              href="/hare-world"
              className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium text-slate-800 hover:border-purple-300 hover:bg-purple-50 transition-colors"
            >
              <Users className="w-4 h-4 text-purple-600 shrink-0" aria-hidden="true" />
              Ask a mentor
            </Link>
            <Link
              href="/assistant"
              className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium text-slate-800 hover:border-sky-300 hover:bg-sky-50 transition-colors"
            >
              <MessageCircle className="w-4 h-4 text-sky-600 shrink-0" aria-hidden="true" />
              Ask the assistant
            </Link>
          </div>
        </div>

        {/* Top mistakes */}
        {currentMilestone && (
          <TopMistakes
            className=""
            milestoneId={currentMilestone.id}
            guidance={guidanceFor(guidance, currentMilestone.id, currentName)}
            loading={guidanceLoading}
            failed={guidanceFailed}
            why={guidanceWhy}
          />
        )}

        {/* Recommended tools */}
        <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          <button
            type="button"
            onClick={() => setToolsOpen(o => !o)}
            aria-expanded={toolsOpen}
            className="flex w-full items-center justify-between px-5 py-3.5 hover:bg-slate-50 transition-colors"
          >
            <span className="flex items-center gap-2 font-semibold text-slate-900">
              <Wrench className="w-4 h-4 text-indigo-500" aria-hidden="true" />
              Recommended tools
            </span>
            <ChevronDown className={`w-4 h-4 text-slate-500 transition-transform ${toolsOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>

          {toolsOpen && (
            <>
              <div className="border-t border-slate-100 p-5">
                {currentMilestone && completedLoaded ? (
                  <MilestoneTools
                    milestoneId={currentMilestone.id}
                    milestoneName={currentName}
                    baseTools={baseTools}
                    initialEdits={(payload as any)?.toolEdits?.[currentMilestone.id]}
                    onRated={onRated}
                    hubButton={false}
                  />
                ) : (
                  <p className="py-6 text-center text-sm text-slate-600">
                    {currentMilestone ? 'Loading tools…' : 'No milestones in your plan yet.'}
                  </p>
                )}
              </div>

              {barriers.length > 0 && (
                <div className="border-t border-slate-100 px-5 py-3">
                  <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-slate-600">
                    <span>Categories addressed</span>
                    <span>{unlockedBarriers.size}/{barriers.length}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all"
                      style={{ width: `${(unlockedBarriers.size / Math.max(barriers.length, 1)) * 100}%` }}
                    />
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* ResourceHub link */}
        <div className="flex justify-center">
          <HubButton milestoneName={currentName} />
        </div>

        {/* Footer navigation */}
        <div className="flex justify-center gap-3 pt-2">
          <Link
            href="/reflection?contextType=milestone"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 transition-colors"
          >
            <Sparkles className="w-4 h-4 text-indigo-500" /> Journal
          </Link>
          <Link
            href="/calendar"
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 transition-colors"
          >
            <Calendar className="w-4 h-4" /> Calendar
          </Link>
        </div>

        {/* Norm unlock animation */}
        {showGif && (
          <div className="fixed inset-0 flex items-center justify-center z-50 pointer-events-none">
            <div className="text-center" style={{ animation: 'unlockPop 1s ease-out' }}>
              <div className="text-7xl mb-2">🔓</div>
              <div className="text-xl font-bold text-slate-900 drop-shadow">Norm Unlocked!</div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default function MilestoneViewPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-lg">Loading your milestone…</div>}>
      <MilestoneView />
    </Suspense>
  )
}
