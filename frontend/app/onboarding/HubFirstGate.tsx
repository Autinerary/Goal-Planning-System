'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { useAuth } from '../context/AuthContext'
import { createClient } from '@/lib/supabase/client'
import { goHubHref } from '@/lib/serviceHub'
import { HUB_FIRST_ON, HUB_FIRST_SENT_KEY, answersFromHub, hasPlanIntent, hubSetupPath, startsInHub } from '@/lib/hubFirst'
import { START_FOR_KEY, START_NEED_KEY, isStartGoal, isStartRole } from '@/lib/startHere'
import { AUDIENCES } from '@/lib/audiences'

/** The draft the setup page keeps in this browser (its AUTOSAVE_KEY), and the path chosen in the Path Market. */
const DRAFT_KEY = 'autinerary_onboarding_draft'
const SEED_KEY = 'autinerary_path_seed'
/** Kept until the setup page has shown it: who the answers ResourceHub passed back were for. */
export const FROM_HUB_NOTE_KEY = 'autinerary_from_hub'

const read = (key: string): string | null => {
  try { return localStorage.getItem(key) } catch { return null }
}
const write = (key: string, value: string) => {
  try { localStorage.setItem(key, value) } catch {}
}

/** A draft of this account's with at least one answer in it: every visit saves an empty one. */
function draftStarted(userId: string): boolean {
  try {
    const draft = JSON.parse(read(DRAFT_KEY) || 'null')
    if (!draft || (typeof draft.userId === 'string' && draft.userId !== userId)) return false
    return Boolean(draft.data?.audience) || Number(draft.step) > 0
  } catch {
    return false
  }
}

function sentBefore(userId: string): boolean {
  try {
    return JSON.parse(read(HUB_FIRST_SENT_KEY) || 'null')?.userId === userId
  } catch {
    return false
  }
}

/**
 * Setup begins in ResourceHub, then comes here for the plan (lib/hubFirst.ts;
 * the team, December 2026: "the onboarding must go to ResourceHub and then
 * Hurtle"). Every way into setup passes through this page, so the choice is
 * made once, here, before the first question is shown.
 *
 * Sent at most once per account from a browser: if ResourceHub can't be
 * reached, coming back shows the plan's setup, never a loop.
 */
export default function HubFirstGate({ children }: { children: ReactNode }) {
  const { supabaseUser, isLoading } = useAuth()
  const [state, setState] = useState<'checking' | 'here' | 'hub'>('checking')

  useEffect(() => {
    if (isLoading || state !== 'checking') return
    if (!supabaseUser) { setState('here'); return }
    let cancelled = false
    const search = window.location.search
    const back = answersFromHub(search)

    if (back.fromHub) {
      // Back from ResourceHub: its answers start this setup, unless "Start here" already gave its own.
      write(HUB_FIRST_SENT_KEY, JSON.stringify({ userId: supabaseUser.id, at: new Date().toISOString() }))
      const audience = AUDIENCES.find((a) => a.id === back.for)
      if (audience && isStartRole(audience.id) && !read(START_FOR_KEY)) {
        write(START_FOR_KEY, audience.id)
        write(FROM_HUB_NOTE_KEY, audience.id)
      }
      if (isStartGoal(back.need) && !read(START_NEED_KEY)) write(START_NEED_KEY, back.need)
      setState('here')
      return
    }

    ;(async () => {
      // The newest copy of the account, so a setup done in ResourceHub on another device counts. Bounded: a slow
      // answer falls back to what this browser already has.
      let metadata: Record<string, unknown> = supabaseUser.user_metadata || {}
      try {
        const fresh = await Promise.race([
          createClient().auth.getUser(),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
        ])
        if (fresh?.data?.user?.user_metadata) metadata = fresh.data.user.user_metadata
      } catch {}
      if (cancelled) return
      const go = startsInHub({
        on: HUB_FIRST_ON,
        metadata,
        managed: Boolean(supabaseUser.app_metadata?.managed_by_guardian || metadata.managed_by_guardian),
        fromHub: false,
        alreadySent: sentBefore(supabaseUser.id),
        hasDraft: draftStarted(supabaseUser.id),
        hasIntent: hasPlanIntent(search) || Boolean(read(SEED_KEY)),
      })
      if (!go) { setState('here'); return }
      write(HUB_FIRST_SENT_KEY, JSON.stringify({ userId: supabaseUser.id, at: new Date().toISOString() }))
      setState('hub')
      window.location.replace(`${goHubHref(hubSetupPath({ for: read(START_FOR_KEY), need: read(START_NEED_KEY) }))}&first=1`)
    })()
    return () => { cancelled = true }
  }, [isLoading, supabaseUser, state])

  if (state === 'here') return <>{children}</>
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-2 px-4 text-center text-slate-700" role="status">
      {state === 'hub' ? (
        <>
          <p className="text-lg font-semibold text-slate-900">First, a place to start</p>
          <p>Opening ResourceHub, where you find services and places. Your plan comes next.</p>
        </>
      ) : (
        <p>One moment…</p>
      )}
    </div>
  )
}
