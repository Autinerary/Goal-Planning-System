'use client'

import { useEffect, useState } from 'react'

interface Group {
  slug: string
  name: string
  description: string | null
  member_count: number
  joined: boolean
}

/** Keep the whole catalogue for the writer. Only browsing hides empty groups. */
export function useCommunityGroups() {
  const [groups, setGroups] = useState<Group[] | null>(null)
  const [signedIn, setSignedIn] = useState(false)
  const [open, setOpen] = useState(true)
  const [failed, setFailed] = useState(false)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setFailed(false)
    fetch('/api/community/groups', { cache: 'no-store', credentials: 'include', signal })
      .then(r => r.ok ? r.json() : Promise.reject())
      .then(data => {
        if (signal.aborted) return
        if (!Array.isArray(data?.groups) || data.groups.some((g: Group) =>
          typeof g?.slug !== 'string' || !g.slug.trim() || typeof g.name !== 'string' || !g.name.trim() ||
          typeof g.joined !== 'boolean' || !Number.isSafeInteger(g.member_count) || g.member_count < 0)) {
          throw new Error('Incomplete group directory')
        }
        setGroups(data.groups)
        setSignedIn(data.signedIn === true)
        setOpen(data.open !== false)
      })
      .catch(() => { if (!signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [revision])

  return { groups, setGroups, signedIn, open, failed, retry: () => setRevision(v => v + 1) }
}

export function GroupReadError({ retry }: { retry: () => void }) {
  return (
    <p role="alert" className="text-sm text-rose-800">
      Groups could not be loaded.{' '}
      <button type="button" onClick={retry} className="min-h-[44px] font-bold underline">Retry groups</button>
    </p>
  )
}