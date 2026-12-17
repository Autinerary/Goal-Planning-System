'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Compass, History, Users } from 'lucide-react'
import ResourceCard from '@/components/resources/ResourceCard'
import PreviewGrid from '@/components/ui/PreviewGrid'
import ConfidenceIndicator from './ConfidenceIndicator'
import SynthesisExplanation from './SynthesisExplanation'
import AgentContributionBreakdown from './AgentContributionBreakdown'
import ShorthandView from './ShorthandView'
import { showsMatchPercent } from '@/lib/agents/recommendation-agent/match'
import type { ScoredResource } from '@/lib/agents/recommendation-agent/types'
import type { AgentContribution } from '@/lib/agents/synthesis-engine/types'

/**
 * What a card from the agent says where a "% match" that is not one used to
 * be: a plain fact from its own data (Riipen Labs, Groups 22 and 24: "three
 * matches at 40%"). Other lists have no basis, and keep their own notes.
 */
function plainReason(resource: ScoredResource): string | null {
  if (!resource.basis) return null
  const similar = resource.basis === 'similar_people'
  const count = Number(similar ? resource.similarUsersCount : resource.ratingCount) || 0
  const average = Number(resource.averageRatingFromSimilarUsers) || 0
  if (count > 0 && average > 0) {
    return `Rated ${average.toFixed(1)} by ${count} ${count === 1 ? 'person' : 'people'}${similar ? ' with similar norms' : ''}`
  }
  return 'Not rated yet'
}

type ListView = 'full' | 'shorthand'
/** Full View (the cards) or Shorthand View, kept on this device. */
const LIST_VIEW_KEY = 'resourcehub_recommended_view'

interface RecommendationResultProps {
  /** The general-list fallback returns a community average instead of an agent average. */
  resources: (ScoredResource & { averageRating?: number })[]
  /** The heading. Plain words when the list is not matched to the person. */
  title?: string
  /** The line under the heading; says what the list is based on. */
  subtitle?: string
  explanations?: string[]
  confidence?: number
  loading?: boolean
  showConfidence?: boolean
  showExplanations?: boolean
  synthesisExplanation?: string
  agentContributions?: AgentContribution[]
  showSynthesis?: boolean
  memory?: {
    runCount: number
    lastTopResources: string[]
  } | null
}

export default function RecommendationResult({
  resources,
  title,
  subtitle = 'Matched to your norms, and to people who share them',
  explanations,
  confidence,
  loading = false,
  showConfidence = true,
  showExplanations = true,
  synthesisExplanation,
  agentContributions,
  showSynthesis = true,
  memory = null,
}: RecommendationResultProps) {
  // Full View first; the saved choice is read after mount so the server's
  // HTML and the first client render agree.
  const [view, setView] = useState<ListView>('full')
  const measuredConfidence = showConfidence && confidence !== undefined && Number.isFinite(confidence) && confidence >= 0 && confidence <= 100
    ? confidence : undefined
  useEffect(() => {
    try {
      if (localStorage.getItem(LIST_VIEW_KEY) === 'shorthand') setView('shorthand')
    } catch {
      /* storage blocked — stay on Full View */
    }
  }, [])
  const chooseView = (next: ListView) => {
    setView(next)
    try {
      localStorage.setItem(LIST_VIEW_KEY, next)
    } catch {
      /* storage blocked — the choice lasts for this visit */
    }
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-3">
          <Compass className="w-6 h-6 text-blue-600" aria-hidden="true" />
          <h2 id="recommended-heading" className="text-2xl font-bold text-gray-900">{title || 'Places for you'}</h2>
        </div>
        <div className="text-sm text-gray-600">Loading recommendations...</div>
      </div>
    )
  }

  if (resources.length === 0) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-3">
          <Compass className="w-6 h-6 text-blue-600" aria-hidden="true" />
          <h2 id="recommended-heading" className="text-2xl font-bold text-gray-900">{title || 'Places for you'}</h2>
        </div>
        <div className="text-center py-12 bg-gray-50 rounded-lg border border-gray-200">
          <Compass className="w-12 h-12 text-gray-400 mx-auto mb-4" aria-hidden="true" />
          <h3 className="text-lg font-semibold text-gray-900 mb-2">Nothing matched yet</h3>
          {/* Somewhere to go, not a dead end. */}
          <p className="text-sm text-gray-700">
            <Link href="/profile" className="font-medium text-blue-800 underline underline-offset-2">Add a topic or your location</Link>
            {' '}to see places for you, or{' '}
            <Link href="/search" className="font-medium text-blue-800 underline underline-offset-2">search all of ResourceHub</Link>.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Compass className="w-6 h-6 text-blue-600" aria-hidden="true" />
          <div>
            <h2 id="recommended-heading" className="text-2xl font-bold text-gray-900">{title || 'Places for you'}</h2>
            <p className="text-sm text-gray-600 mt-1">{subtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Full View: the cards. Shorthand View: the Pit Stop's grouped
              lists, each item opening its page here (Odosa). */}
          <div role="group" aria-label="How to show these" className="inline-flex rounded-lg border border-gray-300 overflow-hidden text-sm font-medium">
            {([
              { id: 'full' as const, label: 'Full View' },
              { id: 'shorthand' as const, label: 'Shorthand View' },
            ]).map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => chooseView(v.id)}
                aria-pressed={view === v.id}
                className={`px-3 py-1.5 transition-colors ${
                  view === v.id ? 'bg-indigo-50 font-bold text-indigo-900 ring-1 ring-inset ring-indigo-600' : 'bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>
          {measuredConfidence !== undefined && (
            <ConfidenceIndicator confidence={measuredConfidence} size="md" />
          )}
        </div>
      </div>

      {/* Cross-session memory banner — shown when the agent has seen this user before */}
      {memory && memory.runCount > 0 && (
        <div className="hub-sheet flex items-start gap-3 p-4">
          <History size={20} className="shrink-0 text-indigo-700" aria-hidden="true" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-indigo-900">
              Building on your previous {memory.runCount} recommendation
              {memory.runCount === 1 ? ' session' : ' sessions'}
            </p>
            {memory.lastTopResources && memory.lastTopResources.length > 0 && (
              <p className="text-sm text-indigo-700 mt-0.5">
                Last time we suggested{' '}
                <span className="font-medium">
                  {memory.lastTopResources.slice(0, 3).join(', ')}
                </span>
                . These build on what you&apos;ve already seen.
              </p>
            )}
          </div>
        </div>
      )}

      {showSynthesis && (synthesisExplanation || Boolean(agentContributions?.length)) && (
        <details className="space-y-3">
          <summary className="cursor-pointer py-3 font-bold text-indigo-800">How these were chosen</summary>
          {synthesisExplanation && <SynthesisExplanation explanation={synthesisExplanation} variant="detailed" showDetails={false} />}
          {agentContributions && agentContributions.length > 0 && (
            <AgentContributionBreakdown contributions={agentContributions} overallConfidence={measuredConfidence}
              showOverallConfidence={measuredConfidence !== undefined} />
          )}
        </details>
      )}

      {view === 'shorthand' && <ShorthandView resources={resources} />}

      {/* Resources Grid (Full View) */}
      {view === 'full' && (
      <PreviewGrid more="More suggestions">
        {resources.map((resource, index) => (
          <div key={resource.id} className="min-w-0 space-y-2">
            {/* With a distance, the card shows it beside the city. */}
            <ResourceCard
              resource={resource}
              averageRating={resource.averageRatingFromSimilarUsers ?? resource.averageRating}
              ratingCount={resource.ratingCount}
              distance={Number.isFinite(resource.distance) ? resource.distance : undefined}
              showBadges={true}
            />

            {/* Match Score Badge: only for a score that is a match
                (lib/agents/recommendation-agent/match.ts). Otherwise how the
                place is rated, said plainly. */}
            {(() => {
              if (showsMatchPercent(resource)) {
                return (
                  <div className="flex items-center justify-between">
                    <div className="inline-flex items-center gap-1 px-2 py-1 text-sm font-bold text-indigo-800">
                      <Users className="w-3 h-3" aria-hidden="true" />
                      {resource.score}% match
                    </div>
                  </div>
                )
              }
              const reason = plainReason(resource)
              if (!reason) return null
              return (
                <div className="flex items-center justify-between">
                  <div className="inline-flex items-center px-2 py-1 text-sm text-slate-700">
                    {reason}
                  </div>
                </div>
              )
            })()}

            {/* Why this was recommended (Odosa). Reasons are derived from real
                signals on the resource — nothing is shown unless we have it. */}
            {(() => {
              const reasons: string[] = []
              const similar = Number(resource.similarUsersCount) || 0
              const similarAvg = Number(resource.averageRatingFromSimilarUsers) || 0
              if (similar > 0) {
                reasons.push(
                  `Based on ${similar} ${similar === 1 ? 'person' : 'people'} who matched your Diagnostics profile` +
                    (similarAvg > 0 ? ` — they rated it ${similarAvg.toFixed(1)}★` : '')
                )
              }
              // The agent's own stated reason, when it produced one.
              const agentReason =
                typeof resource.matchReason === 'string' ? resource.matchReason.trim() : ''
              if (agentReason) reasons.push(agentReason)
              const extra = showExplanations && explanations?.[index]?.trim()
              if (extra && !reasons.includes(extra)) reasons.push(extra)
              if (reasons.length === 0) return null
              return (
                <details className="px-2">
                  <summary className="cursor-pointer py-3 text-sm font-bold text-indigo-800">Why this suggestion?</summary>
                  <ul className="space-y-0.5">
                    {reasons.map((r, i) => (
                      <li key={i} className="text-sm text-slate-700">{r}</li>
                    ))}
                  </ul>
                </details>
              )
            })()}
          </div>
        ))}
      </PreviewGrid>
      )}
    </div>
  )
}