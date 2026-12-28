'use client'

import { useCallback, useState } from 'react'
import dynamic from 'next/dynamic'
import LocationMap from './LocationMap'
import GoogleMapsEmbed, { hasGoogleMapsEmbedKey } from './GoogleMapsEmbed'
import { isPrivatePlace } from '@/lib/maps/google-links'

const Map3D = dynamic(() => import('./Map3D'), { ssr: false, loading: () => <div className="h-full w-full animate-pulse bg-gray-100" aria-hidden="true" /> })

export type View = '2d' | 'street' | '3d'

/**
 * A service's map, with a 2D/3D switch (the planning note, October 2026,
 * Goal 6). 2D is the map it always had (Google's embed when its key is set,
 * otherwise OpenStreetMap); 3D loads only when chosen (Map3D). If a browser
 * can't draw 3D, it says so and stays on 2D.
 *
 * With Google's key there is also Street View (December 2026), loaded only when chosen. Not for
 * shelters, supported housing or child care, whose front doors we don't show. Only one view is
 * on screen at a time, so Google's Street View never sits beside a non-Google map (Google Maps
 * Platform Terms, 3.2.3(e)).
 */
export default function ServiceMap({ lat, lng, name, category, tags, onViewChange }: { lat: number; lng: number; name: string; category?: string | null; tags?: string[] | null; onViewChange?: (view: View) => void }) {
  const [view, setViewState] = useState<View>('2d')
  const [failed, setFailed] = useState(false)
  // The page hears which view is showing: its Street View picture steps aside while a non-Google 3D map shows.
  const setView = useCallback((next: View) => {
    setViewState(next)
    onViewChange?.(next)
  }, [onViewChange])
  const fail = useCallback(() => {
    setFailed(true)
    setView('2d')
  }, [setView])
  const google = hasGoogleMapsEmbedKey()
  const streetView = google && !isPrivatePlace(category, tags)

  const button = (v: View, label: string) => (
    <button
      type="button"
      aria-pressed={view === v}
      onClick={() => setView(v)}
      disabled={v === '3d' && failed}
      className={`px-3 py-1.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 ${view === v ? 'bg-blue-700 text-white' : 'bg-white text-gray-800 hover:bg-gray-50'}`}
    >
      {label}
    </button>
  )

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="Map view" className="inline-flex overflow-hidden rounded-lg border border-gray-300">
          {button('2d', '2D map')}
          {streetView && button('street', 'Street View')}
          {button('3d', '3D view')}
        </div>
        {view === '3d' && <p className="text-xs text-gray-700">Drag to move. Right-drag, or Ctrl and drag, to turn and tilt. Use two fingers on a phone.</p>}
        {view === 'street' && <p className="text-xs text-gray-700">Drag to look around. Click the arrows on the street to move along it.</p>}
      </div>
      {failed && <p className="mb-2 text-sm text-gray-800">This browser can&apos;t show the 3D view, so here is the map.</p>}
      {view === '3d' ? (
        <div className="h-72 w-full overflow-hidden rounded-lg border border-gray-200 sm:h-96">
          <Map3D lat={lat} lng={lng} name={name} onFail={fail} />
        </div>
      ) : view === 'street' && streetView ? (
        <GoogleMapsEmbed lat={lat} lng={lng} name={name} mode="streetview" />
      ) : google ? (
        <GoogleMapsEmbed lat={lat} lng={lng} name={name} />
      ) : (
        <LocationMap lat={lat} lng={lng} name={name} />
      )}
    </div>
  )
}
