/** Public media already present on a listing. The photo metadata is optional
 * on older rows; rendering a card must not require a schema upgrade. */
export interface ListingPhotos {
  image_url?: string | null
  image_urls?: string[] | null
  image_is_generic?: boolean | null
  image_attribution?: string | null
}

/** Services have one URL. Shop results sometimes supply the same first photo
 * in both fields. Try each available photo once before using category art. */
export function photoChoices({ image_url, image_urls }: ListingPhotos): string[] {
  const urls = [image_url, ...(Array.isArray(image_urls) ? image_urls : [])]
  return Array.from(new Set(urls.flatMap(u => typeof u === 'string' && u.trim() ? [u.trim()] : [])))
}

export type Picture = 'books' | 'school' | 'work' | 'family' | 'park' | 'care' | 'talk' | 'home' | 'food'
  | 'wallet' | 'rest' | 'notes' | 'sound' | 'device' | 'shop' | 'map'

/** Illustrations describe the category, never an individual venue or item. */
export function categoryPicture(category?: string | null, productGroup?: string): Picture {
  if (productGroup) {
    switch (productGroup) {
      case 'books': case 'play-school': return 'books'
      case 'food': case 'allergies': return 'food'
      case 'apps': case 'movies': return 'device'
      case 'sensory': return 'sound'
      case 'self-care': case 'sensitive-skin': return 'rest'
      case 'home-safety': return 'home'
      default: return 'shop'
    }
  }
  switch (category?.trim().toLowerCase()) {
    case 'education': case 'school': case 'university': return 'school'
    case 'tutoring': case 'library': return 'books'
    case 'park': case 'recreation': return 'park'
    case 'doctor': case 'therapist': case 'health': case 'healthcare': return 'care'
    case 'workplace': case 'employment': case 'career': return 'work'
    case 'child care': case 'senior care': case 'family': return 'family'
    case 'shelter': case 'supported housing': case 'housing': return 'home'
    case 'social services': case 'community center': case 'community centre':
    case 'support group': case 'organization': return 'talk'
    case 'food support': return 'food'
    case 'funding': return 'wallet'
    default: return 'map'
  }
}