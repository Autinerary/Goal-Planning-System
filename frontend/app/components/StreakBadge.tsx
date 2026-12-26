'use client'

import { Sprout } from 'lucide-react'
import { useActiveDays } from '@/lib/streak'

export default function StreakBadge({ className = '' }: { className?: string }) {
  const days = useActiveDays()
  if (days < 2) return null

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs font-bold text-emerald-900 ${className}`}
      title="Days recorded on this device. Breaks don’t take any away."
    >
      <Sprout className="h-4 w-4" aria-hidden="true" />
      {days} active days
    </span>
  )
}
