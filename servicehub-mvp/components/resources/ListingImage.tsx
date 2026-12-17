'use client'

import { useRef, useState } from 'react'
import { categoryPicture, isLogo, photoChoices, photoSource, type ListingPhotos } from '@/lib/images/listing'
import { groupOfCategory } from '@/lib/shop/categories'
import FieldGuide, { paper } from '@/components/ui/FieldGuide'

interface ImageProps extends ListingPhotos {
  category?: string | null
  product?: boolean
  /** Omit on a card whose link already names the listing. */
  alt?: string
  className?: string
  detail?: boolean
}

/** How long a photo may show nothing at all once it is on screen before the drawing takes its place. Photos
 * come from other people's servers (Wikimedia Commons, Open Food Facts, Open Library); one that never answers
 * would leave an empty box. A photo that has started arriving (its size is known) is a slow photo, not a
 * missing one, so it is left to finish. */
const PHOTO_PATIENCE_MS = 8000

/** Only presentation fields cross the server/client boundary. A failed or
 * missing photo gets an explicitly labelled drawing, not a different venue. */
export default function ListingImage({ category, product, alt = '', className = '', detail, ...photos }: ImageProps) {
  const [failed, setFailed] = useState<string[]>([])
  const [selected, setSelected] = useState<string>()
  const watched = useRef(new WeakSet<HTMLImageElement>())
  const supplied = photoChoices(photos)
  const choices = supplied.filter(url => !failed.includes(url))
  const photo = selected && choices.includes(selected) ? selected : choices[0]
  const primary = photo && photo === supplied[0]
  const generic = primary && photos.image_is_generic === true
  const logo = primary && !generic && isLogo(photos.image_attribution)
  const source = photo ? photoSource(photo) : null
  // The listing's own credit for its first photo; otherwise what the photo's source asks for.
  const credit = (primary && photos.image_attribution?.trim()) || source?.credit || ''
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

  return (
    <figure className={`listing-visual ${className}`} data-media={photo ? logo ? 'logo' : generic ? 'generic' : 'photo' : 'illustration'}>
      {/* A logo keeps its own colours on white, in dark mode too. */}
      <div className={`listing-cover ${detail ? 'listing-cover-detail' : ''} ${logo ? 'keep-colors bg-white' : ''}`}>
        {photo ? (
          // External hosts vary with the listing. Never substitute a stock photo.
          // eslint-disable-next-line @next/next/no-img-element
          <img key={photo} src={photo} alt={generic ? '' : alt} loading={detail ? 'eager' : 'lazy'}
            className={`h-full w-full ${fit}`} {...watchPhoto(photo)} />
        ) : (
          <div aria-hidden="true" className="listing-drawing keep-colors" style={{ backgroundColor: paper[picture] }}>
            <svg className="absolute inset-0 h-full w-full" viewBox="0 0 400 180" fill="none" preserveAspectRatio="none">
              <path d="M0 52q50 37 44 72t94 56H0ZM400 66q-33-32-69 18t-40-84h109Z" fill="#fff" opacity=".46" />
              <path d="M0 134Q50 88 99 144t164-5q80-62 137 19v22H0Z" fill="#385661" opacity=".09" />
              <path d="M39 0Q29 52 83 53t32 58M297 107q-6 29 39 24t50 49" stroke="#53625c" opacity=".4" strokeWidth="2" strokeDasharray="3 8" strokeLinecap="round" />
              <ellipse cx="200" cy="149" rx="77" ry="8" fill="#234944" opacity=".14" />
            </svg>
            <FieldGuide picture={picture} className="relative h-[80%] w-[68%]" />
          </div>
        )}
        {!photo && <span className="listing-label">Illustration</span>}
        {generic && <span className="listing-label">Category image</span>}
        {logo && <span className="listing-label border border-slate-200">Logo</span>}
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
      {photo && credit && (
        <figcaption className="px-3 py-1 text-xs text-slate-700 [overflow-wrap:anywhere]">
          {/* On a card the whole card is a link, so the source is linked on the listing's own page. */}
          {detail && source?.href
            ? <a href={source.href} target="_blank" rel="noopener noreferrer" className="underline hover:text-slate-900">{creditText}<span className="sr-only"> (opens the photo’s source in a new tab)</span></a>
            : creditText}
        </figcaption>
      )}
    </figure>
  )
}
