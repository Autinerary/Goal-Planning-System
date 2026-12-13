'use client'

import { useEffect, useState } from 'react'
import { loadPreferences } from '@/lib/preferences'
import { parentViewOn } from '@/lib/parentView'
import { todayViewOn } from '@/lib/todayView'
import { useDisclosure } from '@/lib/disclosure'
import { useAgentPath } from './AgentPathContext'

/**
 * Is the Today view showing (lib/todayView.ts)? Only in Simplified View, and
 * never over the parent view, which comes first for a parent. The norms are
 * the plan's own (userProfile.barrierTypes): before there is a plan there is
 * no step to show either. Follows this device's copy of the preferences, as
 * lib/useParentView.ts does.
 */
export function useTodayView(): { on: boolean; wanted: boolean } {
  const { isSimple } = useDisclosure()
  const { payload } = useAgentPath()
  const norms = (payload as any)?.userProfile?.barrierTypes
  const [prefs, setPrefs] = useState<{ todayView?: boolean | null; audience?: string | null; parentView?: boolean | null }>({})

  useEffect(() => {
    const sync = () => setPrefs(loadPreferences())
    sync()
    window.addEventListener('autinerary:prefs', sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener('autinerary:prefs', sync)
      window.removeEventListener('storage', sync)
    }
  }, [])

  const wanted = !parentViewOn(prefs) && todayViewOn(prefs, norms)
  return { on: wanted && isSimple, wanted }
}
