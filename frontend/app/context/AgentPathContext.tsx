'use client'

/**
 * AgentPathContext
 * Single source of truth for the multi-agent path payload on the frontend.
 *
 * Loads the active plan from /api/me/path. Only a failed request or a server
 * error warrants a fallback to the onboarding service. When there is no
 * plan, the slices are undefined and pages can show their empty states.
 */

import { createContext, useContext, useEffect, useMemo, useRef, useState, ReactNode } from 'react'
import { useAuth } from './AuthContext'
import { backendAuthHeaders } from '@/lib/backendAuth'
import { withoutHiddenGoals } from '@/lib/hiddenGoals'
import { TAKING_LONGER, fetchWithTimeout, isTimeout } from '@/lib/backendTimeout'
import { writeStepLines } from '@/lib/stepLines'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000'

export interface AgentResponse {
  agentId: string
  agentName: string
  result: any
  // null for Calendar Optimization since 13 October 2026: its 0.75 measured nothing.
  confidence?: number | null
}

export interface AgentPathPayload {
  id?: string
  userId?: string
  userProfile?: any
  generatedAt?: string
  updatedAt?: string
  path?: any
  races?: any[]
  recommendations?: any
  schedule?: any[]
  explanations?: string[]
  agentResponses?: AgentResponse[]
  milestones?: any[]
  tasks?: any[]
  milestoneGuidance?: Record<string, unknown>
  lastAdaptation?: any
}

interface AgentPathContextValue {
  payload: AgentPathPayload | null
  loading: boolean
  error: string | null
  refresh: () => Promise<void>
  /** What to avoid and what helps, once the backend has written it into the plan (lib/useMilestoneGuidance.ts). */
  addGuidance: (pathId: string | undefined, guidance: Record<string, unknown>) => void
  // Per-agent slices (result objects, not the wrapper)
  patternRecognition: any
  pathPlanning: any
  toolRecommendation: any
  calendarOptimization: any
  reflectionAnalysis: any
  adaptation: any
}

const Ctx = createContext<AgentPathContextValue | undefined>(undefined)

function pickAgent(payload: AgentPathPayload | null, id: string): any {
  if (!payload?.agentResponses) return undefined
  return payload.agentResponses.find((r) => r.agentId === id)?.result
}

export function AgentPathProvider({ children }: { children: ReactNode }) {
  const { supabaseUser } = useAuth()
  const [payload, setPayload] = useState<AgentPathPayload | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // The load whose answer counts: an answer to an earlier one (another account's, or a plan since replaced) is
  // dropped, and whose plan is on screen, so another account's is never left showing while this one's loads.
  const generation = useRef(0)
  const owner = supabaseUser?.id || null
  const activeOwner = useRef<string | null>(null)
  // This must be state: a fast response with no plan may batch both loading
  // updates and leave payload null. A ref alone won't publish that result.
  const [shownFor, setShownFor] = useState<string | null>(null)

  const load = async (quiet = false) => {
    if (activeOwner.current !== owner) return
    const run = ++generation.current
    setShownFor(owner)
    if (!supabaseUser) {
      setPayload(null)
      setLoading(false)
      setError(null)
      return
    }
    const pathId = supabaseUser.user_metadata?.path_id
    const userId = supabaseUser.id
    if (shownFor !== userId) setPayload(null)
    if (!quiet) setLoading(true)
    setError(null)
    const show = (next: AgentPathPayload | null) => {
      // Goals taken out in "Your Goals, Dreams & Obstacles" stay in the
      // plan but no page shows them (lib/hiddenGoals.ts).
      if (generation.current === run) setPayload(next ? withoutHiddenGoals(next) : null)
    }
    try {
      // These endpoints require a session — they used to return a user's full
      // profile to anyone holding their UUID. /api/me/path takes the token too.
      const authHeaders = await backendAuthHeaders()
      // 1. Prefer the Next.js /api/me/path route, which reads user_paths
      //    directly from Supabase and works on Vercel without FastAPI. An
      //    answer with no plan (payload: null) means there is none: the backend
      //    has nothing more, so it isn't asked as well (people with no plan
      //    waited for it to wake). Only a network error or a 5xx falls back.
      let fallBack = false
      try {
        const meRes = await fetch('/api/me/path', { cache: 'no-store', credentials: 'include', headers: authHeaders })
        if (meRes.ok) {
          const json = await meRes.json()
          const next = json?.payload as AgentPathPayload | null
          show(next && json.path_id ? { ...next, id: json.path_id } : next || null)
          return
        }
        fallBack = meRes.status >= 500
        if (!fallBack) {
          show(null)
          if (generation.current === run) setError(`Path fetch returned ${meRes.status}`)
          return
        }
      } catch {
        fallBack = true
      }

      // 2. Fallback: FastAPI, when the route couldn't be reached or failed.
      //    Bounded: the backend can take over a minute to wake
      //    (lib/backendTimeout.ts).
      let res: Response | null = null
      if (pathId) {
        res = await fetchWithTimeout(`${API_URL}/api/onboarding/path/${pathId}`, { headers: authHeaders })
      }
      if ((!res || !res.ok) && userId) {
        res = await fetchWithTimeout(`${API_URL}/api/onboarding/user/${userId}/path`, { headers: authHeaders })
      }
      if (res && res.ok) {
        show(await res.json())
      } else {
        show(null)
        if (res && generation.current === run) setError(`Path fetch returned ${res.status}`)
      }
    } catch (e: any) {
      if (generation.current === run) {
        setError(isTimeout(e) ? TAKING_LONGER : e?.message || 'Failed to load agent path')
        setPayload(null)
      }
    } finally {
      if (generation.current === run) setLoading(false)
    }
  }

  useEffect(() => {
    activeOwner.current = owner
    load()
    return () => {
      activeOwner.current = null
      generation.current += 1
    }
    // Re-run when the user changes OR when a new path_id is written to
    // supabase metadata (i.e. immediately after a fresh onboarding).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner, supabaseUser?.user_metadata?.path_id])

  // Lines the AI couldn't write when the plan was made are written now, in the background (lib/stepLines.ts).
  useEffect(() => {
    if (!payload || shownFor !== owner) return
    writeStepLines(payload).then((changed) => { if (changed) load(true) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload, shownFor, owner])

  // Do not expose the previous account's plan, even for the render before
  // the load effect above runs. This also scopes any open crew conversation.
  const current = shownFor === owner
  const active = current ? payload : null
  const value = useMemo<AgentPathContextValue>(
    () => ({
      payload: active,
      loading: !current || loading,
      error: current ? error : null,
      refresh: () => load(),
      addGuidance: (pathId, guidance) => setPayload((plan) => (plan && plan.id === pathId ? { ...plan, milestoneGuidance: { ...plan.milestoneGuidance, ...guidance } } : plan)),
      patternRecognition: pickAgent(active, 'pattern_recognition'),
      pathPlanning: pickAgent(active, 'path_planning'),
      toolRecommendation: pickAgent(active, 'tool_recommendation'),
      calendarOptimization: pickAgent(active, 'calendar_optimization'),
      reflectionAnalysis: pickAgent(active, 'reflection_analysis'),
      adaptation: pickAgent(active, 'adaptation'),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [active, current, loading, error, supabaseUser?.id, supabaseUser?.user_metadata?.path_id]
  )

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAgentPath() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useAgentPath must be used inside <AgentPathProvider>')
  return v
}
