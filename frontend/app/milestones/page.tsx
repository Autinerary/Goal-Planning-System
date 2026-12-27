'use client'

import NoPlanYet from '../components/NoPlanYet'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useState, useEffect, Suspense } from 'react'
import { X, BookOpen, Calendar, Wrench, ChevronDown, Loader2, Users, MessageCircle, Flag } from 'lucide-react'
import { useAgentPath } from '../context/AgentPathContext'
import { goHubHref } from '@/lib/serviceHub'
import { computeRaceProgress, fetchCompletedMilestoneIds } from '@/lib/raceProgress'
import AgentInsightsBanner from '../components/AgentInsightsBanner'
import { CrewButton, useProgressRevision } from '../crew/Crew'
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
  const progressRevision = useProgressRevision()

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
  }, [progressRevision])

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
  const baseTools: PlanTool[] = currentMilestone ? toolsFromRecs((toolRecommendation?.recommendations || {})[currentMilestone.id], currentMilestone) : []
  const { guidance, loading: guidanceLoading, failed: guidanceFailed, why: guidanceWhy } = useMilestoneGuidance(
    payload as any,
    currentMilestone ? [{ id: currentMilestone.id, name: currentName }] : [],
  )

  // Only show a goal's progress when it belongs to this milestone. A missing
  // race ID must not turn into a match with the first race in the list.
  const races: { id?: string; name: string }[] = payload?.races?.length
    ? payload.races.map((r: any, idx: number) => ({
        id: r.id,
        name: r.name || r.goal || `Goal ${idx + 1}`,
      }))
    : (payload?.userProfile?.goals || []).map((name: string) => ({ name }))
  const byId = races.findIndex(r => r.id && r.id === currentMilestone?.raceId)
  const goal = currentMilestone?.goal?.trim().toLowerCase()
  const raceIndex = byId >= 0 ? byId : races.findIndex(r => goal && r.name.trim().toLowerCase() === goal)
  const race = races[raceIndex]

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
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3" role="status">
        <Loader2 className="h-7 w-7 animate-spin text-indigo-700" aria-hidden="true" />
        <p className="text-sm text-slate-500">Loading your milestone…</p>
      </div>
    )
  }
  if (!currentMilestone && races.length === 0) {
    return <NoPlanYet what="Every small step of your plan is listed here" />
  }

  const progressPct = race && completedLoaded
    ? computeRaceProgress(race, payload?.milestones?.length ? payload.milestones : planMilestoneList, completedMilestoneIds)
    : null

  return (
    <div className="relative min-h-screen">
      <style>{`@keyframes unlockPop{0%{transform:scale(1)}30%{transform:scale(1.3)}60%{transform:scale(0.9)}100%{transform:scale(1)}}`}</style>
      <div className="plan-shell relative z-10 space-y-4 pb-10 pt-5 sm:pt-7">

        {/* Header card */}
        <div>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="plan-title">Milestones</h1>
              {(race || currentMilestone?.goal) && (
                <p className="mt-2 flex items-start gap-2 text-slate-700">
                  <Flag className="mt-1 h-4 w-4 shrink-0 text-indigo-700" aria-hidden="true" />
                  <span>{race ? <>Race {raceIndex + 1} · <span data-no-i18n="true">{race.name}</span></> : <span data-no-i18n="true">{currentMilestone.goal}</span>}</span>
                </p>
              )}
            </div>
            <button onClick={() => router.back()} aria-label="Back" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:border-indigo-500">
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Progress bar */}
          {typeof progressPct === 'number' && Number.isFinite(progressPct) && (
            <div className="mt-3 flex items-center gap-3 text-sm font-bold text-slate-700">
              <progress aria-label="Race progress" max={100} value={progressPct} className="h-2 min-w-0 flex-1 overflow-hidden rounded-full" />
              {progressPct}% complete
            </div>
          )}
        </div>

        {/* Current milestone + selector */}
        <div className="trail-heading grid items-center gap-5 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-indigo-800">
                {currentMilestone && !completedMilestoneIds.has(currentMilestone.id) ? 'Current milestone' : 'Milestone'}
              </p>
              <h2 className="mt-1 text-xl font-bold leading-snug text-slate-900 sm:text-2xl">{currentName || 'Your current milestone'}</h2>
              {currentMilestone && <div className="crew-choices mt-3">
                <CrewButton id="tool_recommendation" stepId={currentMilestone.id} />
                <CrewButton id="adaptation" action="change" stepId={currentMilestone.id}>Make it smaller</CrewButton>
              </div>}
            </div>
          </div>
          {planMilestoneList.length > 1 && (
            <label className="grid min-w-0 gap-2 text-sm text-slate-700">
              <span className="font-medium">Switch milestone:</span>
              <select
                value={currentMilestone?.id || ''}
                onChange={(e) => router.replace(`/milestones?m=${encodeURIComponent(e.target.value)}`)}
                className="min-h-[44px] w-full min-w-0 max-w-full truncate rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-800"
              >
                {planMilestoneList.map((m: any, i: number) => (
                  <option key={m.id} value={m.id} data-phrases="">{`${i + 1}. ${m.name || m.title}${completedMilestoneIds.has(m.id) ? ' (done)' : ''}`}</option>
                ))}
              </select>
            </label>
          )}
        </div>

        <div className="crew-notes">
          <AgentInsightsBanner agent="path_planning" />
          <AgentInsightsBanner agent="pattern_recognition" />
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
              <MessageCircle className="h-4 w-4 shrink-0 text-indigo-700" aria-hidden="true" />
              Ask a question in Tidbits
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
            <BookOpen className="h-4 w-4 text-indigo-700" aria-hidden="true" /> Journal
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
