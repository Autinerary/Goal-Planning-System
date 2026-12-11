'use client'

import { useEffect, useState } from 'react'
import { loadPreferences } from './preferences'
import { parentViewOn } from './parentView'
import { useDisclosure } from './disclosure'

/**
 * Is the parent view showing (lib/parentView.ts)? Only in Simplified View, for
 * parents or anyone who turned it on in Settings. Reads this device's copy of
 * the preferences and follows changes to it (`autinerary:prefs`, and other
 * tabs), without asking the server again: whatever reads the account's copy
 * (context/usePreferences) saves it here, which updates this.
 */
export function useParentView(): { on: boolean; wanted: boolean } {
  const { isSimple } = useDisclosure()
  const [wanted, setWanted] = useState(false)

  useEffect(() => {
    const sync = () => setWanted(parentViewOn(loadPreferences()))
    sync()
    window.addEventListener('autinerary:prefs', sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener('autinerary:prefs', sync)
      window.removeEventListener('storage', sync)
    }
  }, [])

  return { on: wanted && isSimple, wanted }
}
