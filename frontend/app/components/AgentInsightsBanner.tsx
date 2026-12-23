'use client'

/**
 * Small banner that surfaces an AI agent's output (explanation/insight)
 * on any page. Renders nothing when the agent has no data, so pages stay
 * clean in fallback / signed-out states.
 */

import { useState } from 'react'
import { CrewButton, member, useCrew } from '../crew/Crew'
import { useAgentPath } from '../context/AgentPathContext'
import SimilarGroupFeedback, { SIMILAR_GROUP_FEEDBACK_ENABLED } from './SimilarGroupFeedback'
import { insightMessage, type AgentKey } from '@/lib/agentInsights'

/**
 * What the reader is being told, in their words rather than ours.
 *
 * These used to read "CALENDAR OPTIMIZATION AGENT" and so on. A tester's
 * note was that the banner is "unnecessary to display to the user unless it
 * is done manually" — and they were looking at a paragraph beginning "I
 * thoughtfully structured your week...", which announces an automatic
 * action nobody asked about and names an internal component while doing it.
 * Which agent produced a sentence is our architecture, not their business.
 */
const LABELS: Record<AgentKey, string> = {
  pattern_recognition: 'Why we suggested this',
  path_planning: 'How your path was built',
  tool_recommendation: 'Why these tools',
  calendar_optimization: 'Why your week looks like this',
  reflection_analysis: 'What we noticed',
  adaptation: 'What changed and why',
}

export default function AgentInsightsBanner({
  agent,
  fallback,
  className = '',
}: {
  agent: AgentKey
  fallback?: string
  className?: string
}) {
  const ctx = useAgentPath()
  const crew = useCrew()
  // Pattern Recognition only: the group summary and its question load when
  // the banner is opened, and only with the feature flag on.
  const [open, setOpen] = useState(false)
  const sliceMap: Record<AgentKey, any> = {
    pattern_recognition: ctx.patternRecognition,
    path_planning: ctx.pathPlanning,
    tool_recommendation: ctx.toolRecommendation,
    calendar_optimization: ctx.calendarOptimization,
    reflection_analysis: ctx.reflectionAnalysis,
    adaptation: ctx.adaptation,
  }
  const slice = sliceMap[agent]
  const message = insightMessage(agent, slice) || fallback
  if (!message) return null

  // Collapsed by default. The explanation stays reachable, because an app
  // that rearranges someone's week owes them a reason it can show on
  // request, but it no longer occupies the top of the page uninvited.
  return (
    <details
      className={`crew-insight ${className}`}
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
    >
      <summary>{LABELS[agent]}</summary>
      <p className="text-sm text-slate-700" data-no-i18n="true">{message}</p>
      {crew?.available && !crew.manual && <CrewButton id={agent}>Talk with {member(agent).name}</CrewButton>}
      {agent === 'pattern_recognition' && SIMILAR_GROUP_FEEDBACK_ENABLED && open && <SimilarGroupFeedback />}
    </details>
  )
}
