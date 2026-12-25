import type { AgentOutputs, RankedResult, UserContext } from './types'
import type { RecommendationAgentOutput } from '@/lib/agents/recommendation-agent/types'
import type { DiscoveredPattern } from '@/lib/agents/pattern-agent/types'
import { showsMatchPercent } from '@/lib/agents/recommendation-agent/match'
import { completeText, isLLMEnabled, USER_TEXT_RULE, userList, userText } from '@/lib/llm'

/**
 * Generates a human-readable top-line synthesis explanation.
 * Uses our cloud model when configured, falls back to rule-based concatenation.
 */
export async function generateExplanation(
  results: RankedResult[],
  agentOutputs: AgentOutputs,
  userContext: UserContext
): Promise<string> {
  const ruleBased = ruleBasedExplanation(results, agentOutputs, userContext)
  if (!isLLMEnabled() || !results || results.length === 0) return ruleBased

  const top = results.slice(0, 3).map((r) => ({
    name: (r.resource as any).name,
    category: (r.resource as any).category,
    // The card's own match percentage, and only when it is one
    // (lib/agents/recommendation-agent/match.ts). The blended ranking score
    // went here for every result, so a summary could call any of them a match.
    matchPercent: showsMatchPercent(r.resource) ? r.resource.score : undefined,
    similarUsers: (r.resource as any).similarUsersCount || 0,
  }))
  const patterns = Array.isArray(agentOutputs.PatternAgent)
    ? agentOutputs.PatternAgent.slice(0, 3).map((p: any) => p.insight).filter(Boolean)
    : []
  const barriers = (userContext.barriers || []).map((b: any) => b.type)

  const llm = await completeText(
    'You are a warm, plain-language assistant that summarises why a set of community resources were surfaced for a neurodivergent user. Two short sentences, max 45 words total. No markdown, no lists. ' +
      'Give a match percentage only where matchPercent is given. ' +
      USER_TEXT_RULE,
    `User barriers: ${userList(barriers)}\n` +
      `Top resources: ${JSON.stringify(top)}\n` +
      // Built from other people's typed conditions.
      `Community patterns: ${userList(patterns, 300, 3)}\n` +
      `Fallback wording: ${userText(ruleBased, 400)}`,
    { temperature: 0.5, maxTokens: 160 }
  )
  return llm || ruleBased
}

function ruleBasedExplanation(
  results: RankedResult[],
  agentOutputs: AgentOutputs,
  userContext: UserContext
): string {
  if (!results || results.length === 0) return 'No results found'

  const topResult = results[0]
  if (!topResult || !topResult.resource) return 'Unable to generate explanation'

  const resource = topResult.resource
  const parts: string[] = []

  // From Recommendation Agent
  const recommendations = agentOutputs.RecommendationAgent
  if (recommendations && resource.similarUsersCount) {
    parts.push(
      `Recommended based on ${resource.similarUsersCount} ${resource.similarUsersCount === 1 ? 'user' : 'users'} with similar norms`
    )
  } else if (recommendations && recommendations.confidence) {
    parts.push(`Recommended with ${recommendations.confidence}% confidence`)
  }

  // From Pattern Agent
  const patterns = agentOutputs.PatternAgent
  if (patterns && Array.isArray(patterns) && patterns.length > 0) {
    const relevantPattern = patterns.find((p) => {
      const patternCategories = p.pattern.resource_categories || []
      return patternCategories.includes(resource.category)
    })

    if (relevantPattern) {
      parts.push(`Pattern discovered: ${relevantPattern.insight}`)
    }
  }

  // From community ratings
  const rating = resource.averageRatingFromSimilarUsers || 0
  const ratingCount = resource.similarUsersCount || resource.ratingCount || 0

  if (rating > 0 && ratingCount > 0) {
    parts.push(`Rated ${rating.toFixed(1)}/5 by ${ratingCount} ${ratingCount === 1 ? 'community member' : 'community members'}`)
  }

  // Barrier-specific scores
  if (userContext.barriers && userContext.barriers.length > 0 && resource.barrierScores) {
    const barrierMatches = userContext.barriers
      .map((barrier) => {
        const barrierKey = `${barrier.category}:${barrier.type}`
        const score = resource.barrierScores?.[barrierKey] || resource.barrierScores?.[barrier.type]

        if (score && score >= 4) {
          return `${barrier.type}: ${score.toFixed(1)}/5`
        }
        return null
      })
      .filter(Boolean)

    if (barrierMatches.length > 0) {
      parts.push(`High scores for your norms: ${barrierMatches.join(', ')}`)
    }
  }

  // Pattern boost explanation
  if (topResult.patternBoost > 0.3) {
    parts.push(`Strong match for discovered community patterns`)
  }

  // Validation boost explanation
  if (topResult.validationBoost > 0) {
    parts.push(`Quality verified by validation agent`)
  }

  return parts.length > 0 ? parts.join(' • ') : 'Recommended based on community data'
}

/**
 * Generate explanation for a specific result
 */
export function generateResultExplanation(
  rankedResult: RankedResult,
  agentOutputs: AgentOutputs,
  userContext: UserContext
): string {
  const resource = rankedResult.resource
  const parts: string[] = []

  // Score breakdown
  if (rankedResult.finalScore > 0.8) {
    parts.push('High match score')
  } else if (rankedResult.finalScore > 0.6) {
    parts.push('Good match score')
  }

  // Pattern boost
  if (rankedResult.patternBoost > 0.3) {
    parts.push('Matches discovered patterns')
  }

  // Community rating
  if (rankedResult.communityRating > 0.8) {
    parts.push('Highly rated by community')
  } else if (rankedResult.communityRating > 0.6) {
    parts.push('Well-rated by community')
  }

  // Similar users
  if (resource.similarUsersCount && resource.similarUsersCount > 10) {
    parts.push(`Liked by ${resource.similarUsersCount} similar users`)
  }

  return parts.length > 0 ? parts.join(' • ') : 'Recommended resource'
}

/**
 * Generate agent contribution summaries
 */
export function generateAgentContributions(agentOutputs: AgentOutputs): Array<{
  agentName: string
  contribution: string
  confidence: number
  outputCount: number
}> {
  const contributions: Array<{
    agentName: string
    contribution: string
    confidence: number
    outputCount: number
  }> = []

  // Recommendation Agent contribution
  const recommendations = agentOutputs.RecommendationAgent
  if (recommendations) {
    const count = recommendations.resources?.length || 0
    contributions.push({
      agentName: 'Recommendation Agent',
      // The cold start (no similar people's ratings) matches nothing to
      // norms, so it does not say it did.
      contribution:
        recommendations.basis === 'ratings'
          ? `Found ${count} places. None are matched to your norms yet.`
          : `Matched ${count} resources to your norms using vector similarity`,
      confidence: recommendations.confidence || 0,
      outputCount: recommendations.resources?.length || 0,
    })
  }

  // Pattern Agent contribution
  const patterns = agentOutputs.PatternAgent
  if (patterns && Array.isArray(patterns)) {
    contributions.push({
      agentName: 'Pattern Recognition Agent',
      contribution: `Discovered ${patterns.length} relevant patterns from community data`,
      confidence: patterns.length > 0 ? patterns[0].confidence || 0 : 0,
      outputCount: patterns.length,
    })
  }

  // Validation Agent contribution
  const validation = agentOutputs.ValidationAgent
  if (validation) {
    contributions.push({
      agentName: 'Validation Agent',
      contribution: `Verified quality and authenticity (${validation.decision})`,
      confidence: validation.confidence || 0,
      outputCount: 1,
    })
  }

  // Search Service contribution
  const searchResults = agentOutputs.SearchService
  if (searchResults && Array.isArray(searchResults)) {
    contributions.push({
      agentName: 'Search Service',
      contribution: `Found ${searchResults.length} results using semantic and keyword search`,
      confidence: 85, // Search confidence
      outputCount: searchResults.length,
    })
  }

  return contributions
}