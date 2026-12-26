'use client'

import { useEffect, useState } from 'react'
import { readGroups } from '@/lib/groups'
import { useAuth } from '../context/AuthContext'
import type { GroupLines } from './CrisisLines'

let loaded: { owner: string; lines: Promise<GroupLines[]> } | null = null

/** The crisis lines of the groups someone belongs to (STEP 102; app/api/me/groups), for their crisis card. Read once
 *  per page load; nothing for someone signed out or in no group. */
export function useGroupLines(): GroupLines[] {
  const owner = useAuth().supabaseUser?.id
  const [groups, setGroups] = useState<{ owner: string; lines: GroupLines[] }>()
  useEffect(() => {
    if (!owner) { loaded = null; setGroups(undefined); return }
    if (loaded?.owner !== owner) {
      const lines = fetch('/api/me/groups', { credentials: 'include', cache: 'no-store', headers: { 'x-hurtle-owner': owner } })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => readGroups(d).filter((g) => g.lines.length).map((g) => ({ name: g.name, lines: g.lines })))
        .catch(() => [])
      loaded = { owner, lines }
    }
    let live = true
    loaded.lines.then((lines) => { if (live) setGroups({ owner, lines }) })
    return () => { live = false }
  }, [owner])
  return groups && groups.owner === owner ? groups.lines : []
}

/** After joining or leaving a group (app/groups): read them again next time. */
export function forgetGroupLines() {
  loaded = null
}
