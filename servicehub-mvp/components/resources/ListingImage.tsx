'use client'

import { useState } from 'react'
import { categoryPicture, photoChoices, type ListingPhotos } from '@/lib/images/listing'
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

/** Only presentation fields cross the server/client boundary. A failed or
 * missing photo gets an explicitly labelled drawing, not a different venue. */
export default function ListingImage({ category, product, alt = '', className = '', detail, ...photos }: ImageProps) {
  const [failed, setFailed] = useState<string[]>([])
  const [selected, setSelected] = useState<string>()
  const supplied = photoChoices(photos)
  const choices = supplied.filter(url => !failed.includes(url))
  const photo = selected && choices.includes(selected) ? selected : choices[0]
  const primary = photo && photo === supplied[0]
  const generic = primary && photos.image_is_generic === true
  const credit = primary && photos.image_attribution?.trim()
  const picture = categoryPicture(category, product ? groupOfCategory(category || '') : undefined)

  function watchPhoto(url: string) {
    const unavailable = () => setFailed(previous => previous.includes(url) ? previous : [...previous, url])
    return {
      onError: unavailable,
      // A server-rendered image can fail before React attaches onError.
      ref(image: HTMLImageElement | null) {
        if (image?.complete && image.naturalWidth === 0) unavailable()
      },
    }
  }

  return (
    <figure className={`listing-visual ${className}`} data-media={photo ? generic ? 'generic' : 'photo' : 'illustration'}>
      <div className={`listing-cover ${detail ? 'listing-cover-detail' : ''}`}>
        {photo ? (
          // External hosts vary with the listing. Never substitute a stock photo.
          // eslint-disable-next-line @next/next/no-img-element
          <img key={photo} src={photo} alt={generic ? '' : alt} loading={detail ? 'eager' : 'lazy'}
            className={`h-full w-full ${product || detail ? 'object-contain' : 'object-cover'}`} {...watchPhoto(photo)} />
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
      {credit && <figcaption className="px-3 py-1 text-xs text-slate-700 [overflow-wrap:anywhere]">Image: {credit}</figcaption>}
    </figure>
  )
}