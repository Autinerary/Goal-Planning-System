'use client'

import { Compass, TrendingUp, Calendar } from 'lucide-react'
import Link from 'next/link'
import type { DiscoveredPattern } from '@/lib/agents/pattern-agent/types'

interface DiscoveryCardProps {
  pattern: DiscoveredPattern
  highlight?: boolean
  showDetails?: boolean
}

export default function DiscoveryCard({
  pattern,
  highlight = false,
  showDetails = false,
}: DiscoveryCardProps) {
  const isRecent =
    pattern.discovered_at &&
    new Date(pattern.discovered_at).getTime() > Date.now() - 7 * 24 * 60 * 60 * 1000 // Last 7 days

  return (
    <div
      className={`hub-sheet p-4 ${highlight || isRecent ? 'border-indigo-300' : ''}`}
    >
      {/* Header */}
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <Compass size={20} className="shrink-0 text-indigo-700" aria-hidden="true" />
          <div>
            <div className="font-bold text-slate-800">
              {getTypeLabel(pattern.type)}
            </div>
            {isRecent && <span className="text-sm text-indigo-800">New this week</span>}
          </div>
        </div>

        {/* Confidence Badge */}
        {Number.isFinite(pattern.confidence) && <span className="text-sm text-slate-600">Estimated confidence: {pattern.confidence}%</span>}
      </div>

      {/* Insight */}
      <p className="text-sm text-gray-900 mb-3 leading-relaxed">{pattern.insight}</p>

      {/* Metadata */}
      {showDetails && (
        <div className="mt-4 pt-3 border-t border-gray-200 space-y-2">
          {pattern.metadata && (
            <>
              {pattern.metadata.novelty_score && (
                <div className="flex items-center justify-between text-xs text-gray-600">
                  <span>Novelty Score</span>
                  <span className="font-medium">{pattern.metadata.novelty_score}%</span>
                </div>
              )}
              {pattern.metadata.actionability_score && (
                <div className="flex items-center justify-between text-xs text-gray-600">
                  <span>Actionability</span>
                  <span className="font-medium">{pattern.metadata.actionability_score}%</span>
                </div>
              )}
              {pattern.metadata.support_count && (
                <div className="flex items-center justify-between text-xs text-gray-600">
                  <span>Supporting Data Points</span>
                  <span className="font-medium">{pattern.metadata.support_count}</span>
                </div>
              )}
            </>
          )}

          {pattern.discovered_at && (
            <div className="flex items-center gap-2 text-xs text-gray-500 mt-3">
              <Calendar className="w-3 h-3" aria-hidden="true" />
              <span>Discovered {new Date(pattern.discovered_at).toLocaleDateString()}</span>
            </div>
          )}

          {/* Action Links */}
          {pattern.category && (
            <Link
              href={`/search?categories=${pattern.category}`}
              className="inline-block mt-3 text-xs text-blue-600 hover:text-blue-700 font-medium"
            >
              View resources in {pattern.category} →
            </Link>
          )}
        </div>
      )}

      {/* Frequency Indicator */}
      {pattern.frequency > 0 && (
        <div className="flex items-center gap-2 mt-3 text-xs text-gray-600">
          <TrendingUp className="w-3 h-3" aria-hidden="true" />
          <span>
            Based on {pattern.frequency} {pattern.frequency === 1 ? 'user' : 'users'} data point
            {pattern.frequency === 1 ? '' : 's'}
          </span>
        </div>
      )}
    </div>
  )
}

function getTypeLabel(type: string): string {
  const labels: { [key: string]: string } = {
    barrier_combination: 'Norms Pattern',
    resource_affinity: 'Resource Affinity',
    intersectionality: 'Intersectionality',
    non_obvious: 'Surprising Discovery',
  }
  return labels[type] || 'Pattern'
}