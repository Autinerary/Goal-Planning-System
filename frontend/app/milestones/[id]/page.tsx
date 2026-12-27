'use client'

import { CrewButton, useProgressRevision } from '../../crew/Crew'

import { useState, useEffect, useMemo } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { BookOpen, CalendarDays, ChevronRight, Wrench } from 'lucide-react'
import { useAgentPath } from '../../context/AgentPathContext'
import { useAuth } from '../../context/AuthContext'
import { readCompletedMilestoneIds } from '@/lib/raceProgress'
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
  const milestoneId = params.id as string
  const { payload, pathPlanning, toolRecommendation, refresh, loading, error } = useAgentPath()
  const [edit, setEdit] = useState<{ source: object; name: string; description?: string }>()
  // An old bookmark can outlive a plan. Match an actual row before showing
  // any rating, resource, guidance, scheduling or editing controls.
  const list = (value: unknown): any[] => Array.isArray(value) ? value : []
  const match = (m: any) => m?.id === milestoneId && String(m.name || m.title || '').trim()
  const planningStep = list(pathPlanning?.milestones).find(match)
  const raceStep = list(payload?.races).flatMap(r => list(r?.milestones)).find(match)
  const saved = planningStep || raceStep || list(payload?.milestones).find(match) || list(payload?.path?.milestones).find(match)
  const tools = useMemo(() => saved ? toolsFromRecs(toolRecommendation?.recommendations?.[milestoneId], saved) : [],
    [toolRecommendation, milestoneId, saved])
  // What to avoid here: the same five the Race view's Avoidance shows (lib/guidanceData.ts).
  const planName = planningStep?.name || planningStep?.title || ''
  const { guidance, loading: guidanceLoading, failed: guidanceFailed, why: guidanceWhy } = useMilestoneGuidance(
    payload as any,
    planName ? [{ id: milestoneId, name: planName }] : [],
  )

  const { supabaseUser, isLoading } = useAuth()
  const owner = supabaseUser?.id
  const [progress, setProgress] = useState<{ owner: string; ids: Set<string> }>()
  const isComplete = progress && progress.owner === owner ? progress.ids.has(milestoneId) : undefined
  const progressRevision = useProgressRevision()
  useEffect(() => {
    if (!owner) return
    let current = true
    readCompletedMilestoneIds(owner).then(ids => { if (current) setProgress({ owner, ids }) }).catch(() => {})
    return () => { current = false }
  }, [owner, progressRevision])

  if (isLoading || (loading && !saved)) {
    return (
      <div className="flex items-center justify-center min-h-screen surface-veil">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-cyan-600 mx-auto mb-4"></div>
          <p className="text-slate-600">Loading milestone...</p>
        </div>
      </div>
    )
  }

  if (!saved) {
    return (
      <div className="flex items-center justify-center min-h-screen surface-veil">
        <div className="text-center">
          <p role="status" className="text-slate-600 mb-4">{error ? 'Couldn’t load your plan.' : 'This step isn’t in your current plan.'}</p>
          {error && <button type="button" className="mr-4 underline" onClick={() => void refresh()}>Try again</button>}
          <Link href="/races" className="text-cyan-600 underline underline-offset-2">Back to Races</Link>
        </div>
      </div>
    )
  }

  const nested = list(raceStep?.tasks).length ? raceStep.tasks : list(saved.tasks)
  const ownTasks = nested.length ? nested : list(pathPlanning?.tasks ?? payload?.tasks).filter(t => t?.milestoneId === milestoneId)
  const taskNames = ownTasks.map((t: any) => typeof t === 'string' ? t : t?.name || t?.title).filter(Boolean).slice(0, 6)
  const milestone = {
    id: milestoneId, race: saved.race, goal: saved.goal,
    name: edit && edit.source === saved ? edit.name : saved.name || saved.title,
    description: edit && edit.source === saved ? edit.description : saved.description,
    nextSteps: taskNames.length ? taskNames : list(saved.nextSteps).filter(s => typeof s === 'string'),
  }
  const showSaved = (step: { name: string; description?: string }) => {
    setEdit({ source: saved, name: step.name, description: step.description })
    void refresh()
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
                  <span data-no-i18n="true" className="text-sm font-bold text-indigo-800">
                    {milestone.race}
                  </span>
                )}
              </div>
              <h1 data-no-i18n="true" className="plan-title mb-3">{milestone.name}</h1>
              {milestone.description && <p data-no-i18n="true" className="max-w-prose leading-relaxed text-slate-700">{milestone.description}</p>}
              <div className="crew-choices mt-3">
                <CrewButton id="tool_recommendation" stepId={milestone.id} />
                <CrewButton id="calendar_optimization" action="schedule" stepId={milestone.id}>Set a time</CrewButton>
              </div>
              {planningStep && (
                <StepInYourWords
                  milestoneId={milestone.id}
                  name={milestone.name}
                  description={milestone.description}
                  edited={!!(payload as any)?.stepEdits?.[milestone.id]}
                  onSaved={showSaved}
                />
              )}
              {planningStep && (
                <AskMyAgents
                  step={{ id: milestone.id, name: milestone.name, description: milestone.description || '', goal: milestone.goal }}
                  data={personData(payload, pathPlanning)}
                  onUsed={showSaved}
                />
              )}
            </div>

            {isComplete && <p className="rounded-xl bg-emerald-50 p-3 font-semibold text-emerald-800">Step complete</p>}
          </div>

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
            baseTools={tools}
            initialEdits={(payload as any)?.toolEdits?.[milestone.id]}
            third={<SponsoredService text={[milestone.name, milestone.race, milestone.description].filter(Boolean).join(' ')} />}
          />

          {/* Actions */}
          <div className="mt-8 pt-6 border-t border-slate-200 flex flex-wrap gap-4">
            <Link
              href={`/reflection?contextType=milestone&contextId=${encodeURIComponent(milestoneId)}`}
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
