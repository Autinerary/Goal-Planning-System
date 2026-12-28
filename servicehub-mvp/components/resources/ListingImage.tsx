'use client'

import { useEffect, useRef, useState } from 'react'
import { categoryPicture, isLogo, photoChoices, photoSource, type ListingPhotos } from '@/lib/images/listing'
import { isPrivatePlace, streetViewHref, streetViewImageSrc, streetViewLocation, type PlaceLocation } from '@/lib/maps/google-links'
import { groupOfCategory } from '@/lib/shop/categories'
import FieldGuide, { paper } from '@/components/ui/FieldGuide'

interface ImageProps extends ListingPhotos {
  category?: string | null
  /** The listing's tags: a place people stay in gets no Street View. */
  tags?: string[] | null
  product?: boolean
  /** Omit on a card whose link already names the listing. */
  alt?: string
  className?: string
  detail?: boolean
  /** Where the place is. With no picture of its own, a place shows Google's Street View of it (December 2026). */
  place?: PlaceLocation | null
  /** False while a non-Google map is on the same screen: Google's Street View may not sit beside one
   * (Google Maps Platform Terms, 3.2.3(e)). */
  streetView?: boolean
}

/** How long a photo may show nothing at all once it is on screen before the drawing takes its place. Photos
 * come from other people's servers (Wikimedia Commons, Open Food Facts, Open Library, Google); one that never
 * answers would leave an empty box. A photo that has started arriving (its size is known) is a slow photo, not a
 * missing one, so it is left to finish. */
const PHOTO_PATIENCE_MS = 8000

/** Only presentation fields cross the server/client boundary. A failed or
 * missing photo gets an explicitly labelled drawing, not a different venue. */
export default function ListingImage({ category, tags, product, alt = '', className = '', detail, place, streetView = true, ...photos }: ImageProps) {
  const [failed, setFailed] = useState<string[]>([])
  const [selected, setSelected] = useState<string>()
  const [box, setBox] = useState<{ width: number; height: number } | null>(null)
  const [arrived, setArrived] = useState<string>()
  const cover = useRef<HTMLDivElement>(null)
  const watched = useRef(new WeakSet<HTMLImageElement>())

  // Street View, for a place with nowhere better to get a picture: Google's own photo of the street, loaded from
  // Google each time (never stored), in the box's own shape so Google's marks in its corners are never cropped.
  const googleKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_API_KEY
  const wantsStreet = !product && streetView && Boolean(googleKey) && !isPrivatePlace(category, tags) && streetViewLocation(place) !== null
  useEffect(() => {
    if (!wantsStreet || box || !cover.current) return
    const { width, height } = cover.current.getBoundingClientRect()
    if (width > 0 && height > 0) setBox({ width, height })
  }, [wantsStreet, box])
  const street = wantsStreet && box ? streetViewImageSrc(googleKey, place, box) : null

  const own = photoChoices(photos)
  const supplied = street ? [...own, street] : own
  const choices = supplied.filter(url => !failed.includes(url))
  const photo = selected && choices.includes(selected) ? selected : choices[0]
  const isStreet = Boolean(photo) && photo === street
  // Before its box is measured, a place waiting for Street View already takes a photo's shape (a listing page's
  // drawing box is shorter), so the size Google is asked for is the size it fills.
  const awaitingStreet = wantsStreet && !box && choices.length === 0
  const streetShown = isStreet && arrived === photo
  const primary = Boolean(photo) && photo === own[0]
  const generic = primary && photos.image_is_generic === true
  const logo = primary && !generic && isLogo(photos.image_attribution)
  const source = photo && !isStreet ? photoSource(photo) : null
  // The listing's own credit for its first photo; otherwise what the photo's source asks for.
  const credit = isStreet ? 'Google Street View' : (primary && photos.image_attribution?.trim()) || source?.credit || ''
  const creditHref = isStreet ? streetViewHref(place?.lat, place?.lng) : source?.href
  const picture = categoryPicture(category, product ? groupOfCategory(category || '') : undefined)

  function watchPhoto(url: string) {
    const unavailable = () => setFailed(previous => previous.includes(url) ? previous : [...previous, url])
    return {
      onError: unavailable,
      ref(image: HTMLImageElement | null) {
        if (!image || watched.current.has(image)) return
        watched.current.add(image)
        // A server-rendered image can fail before React attaches onError.
        if (image.complete) {
          if (image.naturalWidth === 0) unavailable()
          return
        }
        // Lazy photos start loading when they come on screen, so the wait starts then, not at render.
        if (typeof IntersectionObserver === 'undefined') return
        let timer: ReturnType<typeof setTimeout> | undefined
        const observer = new IntersectionObserver(entries => {
          if (timer || !entries.some(entry => entry.isIntersecting)) return
          timer = setTimeout(() => {
            observer.disconnect()
            if (image.naturalWidth === 0) unavailable()
          }, PHOTO_PATIENCE_MS)
        })
        const settled = () => { clearTimeout(timer); observer.disconnect() }
        image.addEventListener('load', settled, { once: true })
        image.addEventListener('error', settled, { once: true })
        observer.observe(image)
      },
    }
  }

  const fit = logo ? 'object-contain p-[8%]' : product || detail ? 'object-contain' : 'object-cover'
  const creditText = logo ? credit : `Image: ${credit}`
  const drawing = (
    <div aria-hidden="true" className="listing-drawing keep-colors" style={{ backgroundColor: paper[picture] }}>
      <svg className="absolute inset-0 h-full w-full" viewBox="0 0 400 180" fill="none" preserveAspectRatio="none">
        <path d="M0 52q50 37 44 72t94 56H0ZM400 66q-33-32-69 18t-40-84h109Z" fill="#fff" opacity=".46" />
        <path d="M0 134Q50 88 99 144t164-5q80-62 137 19v22H0Z" fill="#385661" opacity=".09" />
        <path d="M39 0Q29 52 83 53t32 58M297 107q-6 29 39 24t50 49" stroke="#53625c" opacity=".4" strokeWidth="2" strokeDasharray="3 8" strokeLinecap="round" />
        <ellipse cx="200" cy="149" rx="77" ry="8" fill="#234944" opacity=".14" />
      </svg>
      <FieldGuide picture={picture} className="relative h-[80%] w-[68%]" />
    </div>
  )

  return (
    <figure className={`listing-visual ${className}`} data-media={isStreet || awaitingStreet ? 'streetview' : photo ? logo ? 'logo' : generic ? 'generic' : 'photo' : 'illustration'}>
      {/* A logo keeps its own colours on white, in dark mode too. */}
      <div ref={cover} className={`listing-cover ${detail ? 'listing-cover-detail' : ''} ${logo ? 'keep-colors bg-white' : ''}`}>
        {photo && !isStreet ? (
          // External hosts vary with the listing. Never substitute a stock photo.
          // eslint-disable-next-line @next/next/no-img-element
          <img key={photo} src={photo} alt={generic ? '' : alt} loading={detail ? 'eager' : 'lazy'}
            className={`h-full w-full ${fit}`} {...watchPhoto(photo)} />
        ) : (
          <>
            {/* The drawing stays until Street View has arrived, and comes back if it doesn't. */}
            {!streetShown && drawing}
            {isStreet && photo && (
              // Shaped like its box, so it is never cropped: Google's logo and copyright sit in its bottom corners
              // and stay whole, with nothing laid over them. The key only works from the hub's own addresses, so
              // the page's address is sent with the request.
              // eslint-disable-next-line @next/next/no-img-element
              <img key={photo} src={photo} alt={alt ? `Google Street View near ${alt}` : ''} loading={detail ? 'eager' : 'lazy'}
                referrerPolicy="strict-origin-when-cross-origin" onLoad={() => setArrived(photo)}
                className={`absolute inset-0 h-full w-full bg-slate-200 object-contain ${streetShown ? '' : 'opacity-0'}`} {...watchPhoto(photo)} />
            )}
          </>
        )}
        {!photo && <span className="listing-label">Illustration</span>}
        {generic && <span className="listing-label">Category image</span>}
        {logo && <span className="listing-label border border-slate-200">Logo</span>}
        {/* At the top: Google's own logo and copyright are in the photo's bottom corners. */}
        {streetShown && <span className="listing-label" style={{ top: '.375rem', bottom: 'auto' }}>Street View</span>}
      </div>
      {detail && product && choices.length > 1 && (
        <div className="flex flex-wrap gap-2 p-3" role="group" aria-label="Product photos">
          {choices.map((url, i) => (
            <button key={url} type="button" aria-label={`Show photo ${i + 1}`} aria-pressed={photo === url}
              className="h-16 w-16 rounded-lg border-2 border-gray-200 p-1 aria-pressed:border-indigo-700" onClick={() => setSelected(url)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt="" className="h-full w-full object-contain" {...watchPhoto(url)} />
            </button>
          ))}
        </div>
      )}
      {/* A card's Street View says so in its label instead: a caption would change a list card's picture height
          after the photo was sized for it. */}
      {photo && credit && (!isStreet || detail) && (
        <figcaption className="px-3 py-1 text-xs text-slate-700 [overflow-wrap:anywhere]">
          {/* On a card the whole card is a link, so the source is linked on the listing's own page. */}
          {detail && creditHref
            ? <a href={creditHref} target="_blank" rel="noopener noreferrer" className="underline hover:text-slate-900">{creditText}<span className="sr-only"> (opens the photo’s source in a new tab)</span></a>
            : creditText}
        </figcaption>
      )}
    </figure>
  )
}
