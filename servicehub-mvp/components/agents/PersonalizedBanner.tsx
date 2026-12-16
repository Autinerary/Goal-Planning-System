'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Compass, X } from 'lucide-react'

interface BarrierItem {
  id: string
  category: string
  categoryLabel: string
}

interface Profile {
  barriers: BarrierItem[]
  goals: string[]
  lifeStage?: string
  role?: string
}

export default function PersonalizedBanner() {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    const raw = localStorage.getItem('autinerary_profile')
    if (raw) {
      try {
        setProfile(JSON.parse(raw))
      } catch {
        // ignore
      }
    }
  }, [])

  if (!profile || dismissed || !profile.barriers?.length) return null

  // Build a human-readable list of barrier categories
  const categories = [...new Set(profile.barriers.map((b) => b.categoryLabel))].slice(0, 3)
  const searchQuery = profile.barriers.map((b) => b.id).join(',')

  return (
    <div className="hub-sheet mb-6 flex items-start gap-3 p-4">
      <Compass size={22} className="shrink-0 text-indigo-700" aria-hidden="true" />
      <div className="flex-1 min-w-0">
        <p className="font-bold text-slate-900">
          Based on your profile
        </p>
        <p className="mt-1 text-slate-700">
          Showing resources relevant to{' '}
          <span className="font-medium">{categories.join(', ')}</span>
          {profile.goals?.length > 0 && (
            <> · Goal: <span className="font-medium">{profile.goals[0]}</span></>
          )}
        </p>
        <Link
          href={`/search?barriers=${searchQuery}`}
          className="mt-2 inline-flex items-center text-sm font-bold text-indigo-800 underline"
        >
          Search all matching resources
        </Link>
      </div>
      <button
        onClick={() => setDismissed(true)}
        className="grid shrink-0 place-items-center rounded-lg text-slate-600 hover:bg-slate-100"
        aria-label="Dismiss"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  )
}
