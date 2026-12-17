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

/** Where a photo came from, read from its address. Open Food Facts and its sister databases license every photo
 * the same way (CC BY-SA, credited to the project), and Open Library asks for a courtesy link, so their credit is
 * worked out here: products have no credit column. A Wikimedia Commons photo's author and licence differ by file,
 * so its credit is stored with the listing (image_attribution); only its page is worked out here. */
export interface PhotoSource {
  /** The credit to print when the listing stores none. */
  credit?: string
  /** The page that carries the photo's licence. */
  href?: string
}

const OPEN_FACTS: Record<string, string> = { food: 'Open Food Facts', beauty: 'Open Beauty Facts', products: 'Open Products Facts' }

export function photoSource(url?: string | null): PhotoSource | null {
  let address: URL
  try {
    address = new URL((url || '').trim())
  } catch {
    return null
  }
  const facts = /^images\.open(food|beauty|products)facts\.org$/.exec(address.hostname)
  if (facts) {
    // /images/products/006/810/005/8611/front_en.36.400.jpg is barcode 0068100058611; short codes are one folder.
    const folders = /^\/images\/products\/((?:\d+\/)+)[^/]+$/.exec(address.pathname)
    const site = `https://world.open${facts[1]}facts.org`
    return { credit: `${OPEN_FACTS[facts[1]]}, CC BY-SA`, href: folders ? `${site}/product/${folders[1].replace(/\//g, '')}` : site }
  }
  if (address.hostname === 'covers.openlibrary.org') return { credit: 'Cover from Open Library', href: 'https://openlibrary.org' }
  if (address.hostname === 'upload.wikimedia.org' || address.hostname === 'thumb.wikimedia.org') {
    // /wikipedia/commons/thumb/c/c4/Name.jpg/960px-Name.jpg, or the original at /wikipedia/commons/c/c4/Name.jpg
    const file = /^\/wikipedia\/commons\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/]+)/.exec(address.pathname)
    return file ? { href: `https://commons.wikimedia.org/wiki/File:${file[1]}` } : null
  }
  return null
}

/** A brand's or an organisation's logo is stored with a credit that starts "Logo:". It names who the listing is,
 * not what the place looks like, so it is shown whole and labelled. */
export const isLogo = (attribution?: string | null) => /^logo:/i.test((attribution || '').trim())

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