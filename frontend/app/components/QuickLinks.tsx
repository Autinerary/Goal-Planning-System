'use client'

import Link from 'next/link'
import { useState } from 'react'
import { ChevronDown, ExternalLink } from 'lucide-react'
import { goHubHref } from '@/lib/serviceHub'
import { placesFor } from '@/lib/places'
import { audienceById } from '@/lib/audiences'
import AllPlaces from './PathMenus'
import PathArt, { pathPaper } from './brand/PathArt'

/**
 * Quick Links: the one way to the app's places from the Path, near the top
 * (Riipen Labs, Group 34: "move the quick links from the bottom of the page
 * to the top"). Each themed name says plainly what it is (Group 3:
 * "unfamiliar terms such as Pit Stop"), in an order that suits who the
 * person is planning for (Group 32; lib/places.ts). The simple view shows
 * four. "All places" lists everything, grouped, one level deep: it replaces
 * the six dropdown menus that sat above the Path's title (Groups 31 and 32:
 * "too many dropdowns", "competing pathways").
 *
 * Under the heading, whose order this is, with a link to change it (Group
 * 32: "assurance that their selected role will tailor the content visible to
 * them"). ResourceHub's places say they open ResourceHub in a new tab (Group
 * 32 noticed Find Resources "directs the user to another app").
 */
export default function QuickLinks({ audience, startPath, simple }: { audience?: string | null; startPath?: boolean; simple?: boolean }) {
  const [all, setAll] = useState(false)
  const places = placesFor(audience, { startPath })
  const shown = simple ? places.slice(0, 4) : places
  const who = audienceById(audience) || audienceById('self')
  return (
    <section aria-labelledby="quick-links-heading" className="path-links mb-6" data-simple={simple || undefined}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="quick-links-heading" className="text-xl font-bold">Quick links</h2>
        {who && (
          <p className="text-sm text-slate-700">
            Planning for: {who.label} ·{' '}
            <Link href="/profile/settings#here-for" className="font-medium text-indigo-800 underline underline-offset-2 hover:text-indigo-950">
              Change<span className="sr-only"> who you’re here for</span>
            </Link>
          </p>
        )}
      </div>
      <div className="path-tiles grid gap-2 sm:gap-3">
        {shown.map((place) => {
          const body = (
            <>
              <PathArt place={place.key} className="path-icon" />
              <span className="min-w-0">
                <span className="block font-bold text-slate-900 group-hover:underline">
                  {place.name}
                  {place.hub && <ExternalLink className="ml-1 inline h-3.5 w-3.5 text-slate-700" aria-hidden="true" />}
                </span>
                <span className="mt-1 block text-sm text-slate-700">{place.what}</span>
                {place.hub && <span className="sr-only"> (opens ResourceHub in a new tab)</span>}
              </span>
            </>
          )
          const tile = {
            className: 'path-tile group flex min-w-0 items-center gap-2 rounded-2xl border border-slate-900/10 p-3 leading-tight hover:border-indigo-600',
            style: { backgroundColor: pathPaper[place.key] },
            'data-info': place.info,
          }
          return place.hub ? (
            <a key={place.key} href={goHubHref(place.href)} target="_blank" rel="noopener noreferrer" {...tile}>{body}</a>
          ) : (
            <Link key={place.key} href={place.href} {...tile}>{body}</Link>
          )
        })}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          aria-expanded={all}
          aria-controls="all-places"
          onClick={() => setAll(!all)}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 shadow-sm hover:bg-slate-50"
        >
          <ChevronDown className={`h-4 w-4 transition-transform ${all ? 'rotate-180' : ''}`} aria-hidden="true" />
          {all ? 'Fewer places' : 'All places'}
        </button>
        <p className="text-sm text-slate-700">
          <Link href="/help" className="font-medium text-indigo-800 underline underline-offset-2">What the names mean</Link>
        </p>
      </div>
      {all && <AllPlaces id="all-places" />}
    </section>
  )
}
