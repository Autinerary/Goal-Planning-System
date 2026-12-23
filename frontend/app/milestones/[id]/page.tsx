'use client'

import { CrewButton, useProgressRevision } from '../../crew/Crew'

import { useState, useEffect } from 'react'
import { useRouter, useParams } from 'next/navigation'
import Link from 'next/link'
import { BookOpen, CalendarDays, ChevronRight, Wrench } from 'lucide-react'
import { useAgentPath } from '../../context/AgentPathContext'
import BackButton from '../../components/BackButton'
import MilestoneRating from '@/app/components/MilestoneRating'
import StepInYourWords from '@/app/components/StepInYourWords'
import AskMyAgents from '@/app/components/AskMyAgents'
import { personData } from '@/lib/agents'
import NormsPrompt from '@/app/components/NormsPrompt'
import SponsoredService from '@/app/components/SponsoredService'
import MilestoneTools from '@/app/components/MilestoneTools'
import TopMistakes from '@/app/components/TopMistakes'
import { toolsFromRecs } from '@/lib/milestoneTools'
import { guidanceFor } from '@/lib/guidanceData'
import { useMilestoneGuidance } from '@/lib/useMilestoneGuidance'


export default function MilestoneDetailView() {
  const params = useParams()
  const router = useRouter()
  const milestoneId = params.id as string
  const { payload, pathPlanning, toolRecommendation, refresh } = useAgentPath()
  const [milestone, setMilestone] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  // What to avoid here: the same five the Race view's Avoidance shows (lib/guidanceData.ts).
  const planName = (pathPlanning?.milestones || []).find((m: any) => m.id === milestoneId)?.name || ''
  const { guidance, loading: guidanceLoading, failed: guidanceFailed, why: guidanceWhy } = useMilestoneGuidance(
    payload as any,
    planName ? [{ id: milestoneId, name: planName }] : [],
  )

  // Saved completion lives in race_progress (localStorage is only a cache).
  // Without this the page reported "in progress / 0%" for a milestone the user
  // had already ticked off on the trail.
  const [isComplete, setIsComplete] = useState(false)
  const progressRevision = useProgressRevision()
  useEffect(() => {
    let current = true
    try {
      const s = localStorage.getItem('completedMilestoneIds')
      if (s) setIsComplete(new Set(JSON.parse(s)).has(milestoneId))
    } catch {}
    fetch('/api/me/progress', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!current || !d) return
        const rows = d.progress || d.rows || d || []
        if (!Array.isArray(rows)) return
        setIsComplete(
          rows.some((r: any) => r.kind === 'completed' && r.milestone_id === milestoneId)
        )
      })
      .catch(() => {})
      return () => { current = false }
      }, [milestoneId, progressRevision])

  useEffect(() => {
    // Prefer the real milestone produced by the path-planning agent. Fall back
    // to the mock catalogue (legacy demo IDs like 'r1c1') and finally to a
    // generic stub so the page never crashes.
    const agentMilestone = (pathPlanning?.milestones || []).find(
      (m: any) => m.id === milestoneId
    )
    if (agentMilestone) {
      // Free first, then the cheapest (lib/milestoneTools.ts toolsFromRecs);
      // the same list, edits and limit of 5 as the Milestone view.
      const agentTools = toolsFromRecs((toolRecommendation?.recommendations || {})[milestoneId])
      // A milestone's own tasks (stored with it since this change); older
      // paths have them only in path planning's flat list.
      const raceMilestone = ((payload?.races || []) as any[])
        .flatMap((r) => (Array.isArray(r?.milestones) ? r.milestones : []))
        .find((m: any) => m?.id === milestoneId)
      const ownTasks: any[] = Array.isArray(raceMilestone?.tasks) && raceMilestone.tasks.length
        ? raceMilestone.tasks
        : ((pathPlanning?.tasks || []) as any[]).filter((t) => t.milestoneId === milestoneId)
      const agentTasks: string[] = ownTasks
        .slice(0, 6)
        .map((t) => t.name || t.title)
      setMilestone({
        id: agentMilestone.id,
        name: agentMilestone.name || agentMilestone.title,
        description: agentMilestone.description || '',
        status: isComplete ? 'completed' : (agentMilestone.status || 'in_progress'),
        progress: isComplete ? 100 : agentMilestone.progress,
        race: agentMilestone.race,
        nextSteps: agentTasks.length ? agentTasks : (agentMilestone.nextSteps || []),
        tools: agentTools,
      })
    } else {
      // No demo catalogue — an unresolved milestone shows a minimal real stub
      // (no fake tools) rather than mock content.
      setMilestone({
        id: milestoneId,
        name: `Milestone: ${milestoneId}`,
        description: 'This milestone is part of your personalized path.',
        status: 'pending',
        tools: [],
      })
    }
    setLoading(false)
  }, [milestoneId, payload, pathPlanning, toolRecommendation, isComplete])

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen surface-veil">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-cyan-600 mx-auto mb-4"></div>
          <p className="text-slate-600">Loading milestone...</p>
        </div>
      </div>
    )
  }

  if (!milestone) {
    return (
      <div className="flex items-center justify-center min-h-screen surface-veil">
        <div className="text-center">
          <p className="text-slate-600 mb-4">Milestone not found</p>
          <Link href="/races" className="text-cyan-600 underline underline-offset-2">Back to Races</Link>
        </div>
      </div>
    )
  }

  return (
    <div className="plan-shell relative min-h-screen pb-10 pt-5 sm:pt-7">
      <div className="relative z-10">
      <div className="mx-auto max-w-5xl">
        {/* Back to wherever this was opened from: the Path's "Open this step"
            leads here too, and this always said "Back to Races". */}
        <BackButton fallback="/races" className="mb-6" />

        {/* Milestone Header Card */}
        <div className="trail-heading mb-5">
          <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-3 mb-2">
                {milestone.race && (
                  <span className="text-sm font-bold text-indigo-800">
                    {milestone.race}
                  </span>
                )}
              </div>
              <h1 className="plan-title mb-3">{milestone.name}</h1>
              {milestone.description && <p className="max-w-prose leading-relaxed text-slate-700">{milestone.description}</p>}
              <div className="crew-choices mt-3">
                <CrewButton id="tool_recommendation" stepId={milestone.id} />
                <CrewButton id="calendar_optimization" action="schedule" stepId={milestone.id}>Set a time</CrewButton>
              </div>
              {pathPlanning?.milestones?.some((m: any) => m.id === milestone.id) && (
                <StepInYourWords
                  milestoneId={milestone.id}
                  name={milestone.name}
                  description={milestone.description}
                  edited={!!(payload as any)?.stepEdits?.[milestone.id]}
                  onSaved={(step) => {
                    setMilestone((current: any) => ({ ...current, name: step.name, description: step.description }))
                    refresh().catch(() => {})
                  }}
                />
              )}
              {pathPlanning?.milestones?.some((m: any) => m.id === milestone.id) && (
                <AskMyAgents
                  step={{ id: milestone.id, name: milestone.name, description: milestone.description || '', goal: milestone.goal }}
                  data={personData(payload, pathPlanning)}
                  onUsed={(step) => {
                    setMilestone((current: any) => ({ ...current, name: step.name, description: step.description }))
                    refresh().catch(() => {})
                  }}
                />
              )}
            </div>

            {/* Stats for recommended choices */}
            {milestone.successRate && (
              <div className="bg-emerald-50 rounded-xl p-4 text-center min-w-[140px]">
                <div className="text-3xl font-bold text-emerald-600">{milestone.successRate}%</div>
                <div className="text-sm text-emerald-700">Success Rate</div>
                <div className="text-xs text-slate-500 mt-1">{milestone.attempts?.toLocaleString()} attempts</div>
              </div>
            )}
          </div>

          {/* Progress bar for current milestone */}
          {Number.isFinite(milestone.progress) && (
            <div className="mt-6">
              <div className="flex justify-between text-sm mb-2">
                <span className="text-slate-600">Progress</span>
                <span className="font-bold text-slate-900">{milestone.progress}%</span>
              </div>
              <progress className="block h-2 w-full overflow-hidden rounded-full" aria-label="Milestone progress" max={100} value={milestone.progress} />
            </div>
          )}

          {/* Next Steps */}
          {milestone.nextSteps?.length > 0 && (
            <div className="mt-6 pt-6 border-t border-slate-200">
              <h2 className="mb-3 text-lg font-bold text-slate-900">Next steps</h2>
              <div className="space-y-2">
                {milestone.nextSteps.map((step: string, idx: number) => (
                  <div key={idx} className="flex items-center gap-3">
                    <div className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                      idx === 0 ? 'bg-indigo-700 text-white' : 'bg-slate-100 text-slate-700'
                    }`}>
                      {idx + 1}
                    </div>
                    <span className={idx === 0 ? 'font-medium' : 'text-slate-600'}>{step}</span>
                  </div>
                ))}
              </div>
              <Link href="/calendar" className="mt-3 inline-flex min-h-[44px] items-center gap-2 font-bold text-indigo-800 hover:underline">
                <CalendarDays size={18} aria-hidden="true" /> Check your calendar
              </Link>
            </div>
          )}

          <TopMistakes
            className="mt-6"
            milestoneId={milestone.id}
            guidance={guidanceFor(guidance, milestone.id, milestone.name)}
            loading={guidanceLoading}
            failed={guidanceFailed}
            why={guidanceWhy}
          />

          {/* A rating per milestone: the first real signal about plans (B6). */}
          <MilestoneRating pathId={payload?.id} milestoneId={milestone.id} />
        </div>

        {/* Tools Section (the tour points at it: data-tour) */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 md:p-8 shadow-sm" data-tour="milestone-tools">
          <NormsPrompt />
          <MilestoneTools
            milestoneId={milestone.id}
            milestoneName={milestone.name}
            baseTools={milestone.tools || []}
            initialEdits={(payload as any)?.toolEdits?.[milestone.id]}
            third={<SponsoredService text={[milestone.name, milestone.race, milestone.description].filter(Boolean).join(' ')} />}
          />

          {/* Actions */}
          <div className="mt-8 pt-6 border-t border-slate-200 flex flex-wrap gap-4">
            <Link
              href={`/reflection?contextType=milestone&contextId=${milestoneId}`}
              className="inline-flex items-center gap-2 bg-slate-900 text-white px-6 py-3 rounded-xl hover:bg-slate-800 transition-colors font-medium"
            >
              <BookOpen className="h-5 w-5" />
              Journal / Reflection
            </Link>
            <Link
              href="/calendar"
              className="inline-flex items-center gap-2 bg-slate-100 text-slate-700 px-6 py-3 rounded-xl hover:bg-slate-200 transition-colors font-medium"
            >
              Calendar View
              <ChevronRight className="h-5 w-5" />
            </Link>
            <Link
              href="/pit-stop"
              className="inline-flex items-center gap-2 bg-cyan-50 text-cyan-700 px-6 py-3 rounded-xl hover:bg-cyan-100 transition-colors font-medium"
            >
              <Wrench className="h-5 w-5" />
              Pit Stop
            </Link>
          </div>
        </div>
      </div>
      </div>
    </div>
  )
}
