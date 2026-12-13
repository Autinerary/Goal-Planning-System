'use client'

import { useEffect, useState } from 'react'
import { loadPreferences } from './preferences'
import { noAiOn } from './noAi'

/**
 * Is No-AI mode on (lib/noAi.ts)? From this device's copy of the preferences,
 * following changes to it, as lib/useParentView.ts does. This only decides
 * what a page shows: the servers enforce the mode themselves.
 */
export function useNoAi(): boolean {
  const [on, setOn] = useState(false)
  useEffect(() => {
    const sync = () => setOn(noAiOn(loadPreferences()))
    sync()
    window.addEventListener('autinerary:prefs', sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener('autinerary:prefs', sync)
      window.removeEventListener('storage', sync)
    }
  }, [])
  return on
}
