// Count distinct days of activity on this device, not consecutive days.
// Old freeze balances and bridged dates are neither spent nor counted as visits.
// They remain covered by the account-change cleanup in personalData.ts.
'use client'

import { useEffect, useState } from 'react'

const ACTIVE_KEY = 'autinerary_active_days'
const MAX_DAYS = 400
/** Broadcast on the same tab when activity changes (storage only fires cross-tab). */
export const STREAK_EVENT = 'autinerary:streak'

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function parseDay(key: string): Date {
  return new Date(key + 'T12:00:00')
}

function readDays(): Set<string> {
  if (typeof window === 'undefined') return new Set()
  try {
    const raw = localStorage.getItem(ACTIVE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    const today = dayKey(new Date())
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed.filter((x): x is string => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) && x <= today && dayKey(parseDay(x)) === x))
  } catch {
    return new Set()
  }
}

/** A login and a completion on the same local date still count only once. */
export function recordActiveDay(): void {
  if (typeof window === 'undefined') return
  try {
    const today = dayKey(new Date())
    const active = readDays()
    if (active.has(today)) return
    active.add(today)
    localStorage.setItem(ACTIVE_KEY, JSON.stringify([...active].sort().slice(-MAX_DAYS)))
    window.dispatchEvent(new CustomEvent(STREAK_EVENT))
  } catch {
    /* quota — ignore */
  }
}

/** Signed-in app visits count even if no tasks are completed. */
export function recordLoginDay(): void {
  recordActiveDay()
}

/**
 * Per-weekday activity from recorded active days — powers the "typical pattern
 * & best day" insight (Odosa's memory feature). counts[0]=Sunday…counts[6]=Sat.
 */
export function getWeekdayStats(): { counts: number[]; bestDayIndex: number | null; totalActive: number } {
  const active = readDays()
  const counts = [0, 0, 0, 0, 0, 0, 0]
  active.forEach((key) => {
    counts[parseDay(key).getDay()]++
  })
  let bestDayIndex: number | null = null
  let max = 0
  counts.forEach((c, i) => {
    if (c > max) {
      max = c
      bestDayIndex = i
    }
  })
  return { counts, bestDayIndex: active.size > 0 ? bestDayIndex : null, totalActive: active.size }
}

export function useActiveDays(): number {
  const [total, setTotal] = useState(0)
  useEffect(() => {
    const sync = () => setTotal(readDays().size)
    sync()
    window.addEventListener(STREAK_EVENT, sync)
    window.addEventListener('autinerary:personal-cleared', sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(STREAK_EVENT, sync)
      window.removeEventListener('autinerary:personal-cleared', sync)
      window.removeEventListener('storage', sync)
    }
  }, [])

  return total
}
