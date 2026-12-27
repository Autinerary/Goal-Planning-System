'use client'

import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { MapPin } from 'lucide-react'
import LocationField from './LocationField'
import { placeText, savedLocation, type SavedPlace } from '@/lib/savedLocation'

/**
 * On a step's services when no town is saved: the plan could only choose ones that work online or across the
 * country. Shown only then, and it says what changes once there is one.
 */
export default function AddCity({ then, onAdded }: { then: string; onAdded?: (town: string) => void }) {
  const who = useAuth().supabaseUser?.id
  const [place, setPlace] = useState<SavedPlace | null>()
  const [added, setAdded] = useState(false)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!who) return
    let live = true
    savedLocation(who).then(p => { if (live) setPlace(p) })
    return () => { live = false }
  }, [who])
  if (added && place) return <p role="status" className="mt-3 text-sm font-semibold text-emerald-800">Saved as {placeText(place)}. {then}</p>
  if (place !== null) return null
  return (
    <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50 p-3" data-add-city>
      <p className="flex items-start gap-2 text-sm text-slate-900">
        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-sky-800" aria-hidden="true" />
        <span>
          We don’t know your town, so these services work online or across the country.{' '}
          {!open && (
            <button type="button" onClick={() => setOpen(true)} className="font-semibold text-sky-900 underline underline-offset-2">
              Add your city
            </button>
          )}
        </span>
      </p>
      {open && <div className="mt-3"><LocationField idPrefix="step-city" onSaved={p => { setPlace(p); setAdded(true); onAdded?.(placeText(p)) }} /></div>}
    </div>
  )
}
