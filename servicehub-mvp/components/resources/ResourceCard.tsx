'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import { ChevronRight, Globe, MapPin, Star } from 'lucide-react'
import type { Resource } from '@/types/database'
import { tagLabel } from '@/lib/filters/tags'
import { listingTagLabel, priceLabel, type CostEvidence } from '@/lib/listingCost.js'
import { SPECIAL_TAGS, TRENDING_TIERS } from '@/lib/filters/taxonomy'
import CommunityChoiceBadge from '@/components/communityChoice/CommunityChoiceBadge'
import BarrierBadge from './BarrierBadge'
import { iconForCategory } from './CategoryIcon'
import ListingImage from './ListingImage'
import type { PlaceLocation } from '@/lib/maps/google-links'
import type { ListingPhotos } from '@/lib/images/listing'

/** Search and the shop can supply additional details beyond the base row. */
type Listing = Resource & ListingPhotos & CostEvidence & {
  delivery?: string | null
  tags?: string[] | null
  is_first_party?: boolean
}

interface ResourceCardProps {
  resource: Listing
  averageRating?: number
  ratingCount?: number
  distance?: number
  barriers?: string[]
  showBadges?: boolean
  variant?: 'grid' | 'list'
  /** Team and save actions belong outside the link, inside the same frame. */
  footer?: ReactNode
  mine?: string[]
  locationShared?: boolean
  trendingTier?: string | null
  /** One line about this search, such as what the listing doesn't mention. */
  note?: string
}

export function formatDistance(km: number): string {
  if (km < 1) return 'Under 1 km'
  if (km < 10) return `${km.toFixed(1)} km`
  return `${Math.round(km).toLocaleString('en-CA')} km`
}

/** “15 km away”. */
export const howFar = (km: number) => (km < 1 ? 'Under 1 km away' : `${formatDistance(km)} away`)

/** Shared by full and shorthand cards. */
export function costLabel(row: CostEvidence): string {
  return priceLabel(row, true)
}

const CARD_TAGS = ['in_a_school', 'free_first_visit', 'requires_diagnosis', 'provides_diagnosis', 'funding', 'new_to_country', 'new_to_city', 'respite_care', 'siblings', 'charity', 'community_group', 'job_opportunities']
const MINE_LABELS: Record<string, string> = { team: 'In your support team', owned: 'Already owned', read: 'Already read' }

function Details({ listing, mine, tier }: { listing: Listing; mine: string[]; tier?: string | null }) {
  const tags = Array.isArray(listing.tags) ? listing.tags : []
  const year = tags.includes('community_choice_year')
  const choice = year || tags.includes('community_choice')
  const labels = [
    ...SPECIAL_TAGS.filter(t => (t.id === 'first_party' && listing.is_first_party === true)
      || (t.id === 'surprising_find' && tags.includes(t.id))).map(t => t.label),
    TRENDING_TIERS.find(t => t.id === tier)?.label,
    ...CARD_TAGS.filter(t => tags.includes(t)).slice(0, 3).map(t => listingTagLabel(t, tagLabel)),
  ].filter(Boolean)
  if (!choice && !mine.length && !labels.length) return null
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm leading-snug text-slate-700">
      {choice && <CommunityChoiceBadge month={year ? 'of the year' : undefined} />}
      {mine.map(m => <span key={m} className="rounded-md bg-indigo-50 px-2 py-0.5 font-bold text-indigo-900">{MINE_LABELS[m] || m}</span>)}
      {labels.length > 0 && <span>{labels.join(' · ')}</span>}
    </div>
  )
}

export default function ResourceCard({
  resource, averageRating, ratingCount, distance, barriers = [], showBadges = false,
  variant = 'grid', footer, mine = [], locationShared, trendingTier, note,
}: ResourceCardProps) {
  const listing: Listing = resource
  const product = listing.kind === 'product'
  const online = listing.delivery === 'online'
  const Icon = iconForCategory(listing.category, online)
  const LocationIcon = online ? Globe : MapPin
  const list = variant === 'list'
  const badgeLimit = list ? 5 : 3
  const location = listing.location as { city?: string; province?: string; lat?: number } | null
  const measured = typeof distance === 'number' && Number.isFinite(distance) && distance >= 0
  // The town is a name; the rest is in the page's language.
  const town = online ? '' : location?.city || (!measured && location?.province) || ''
  const where = online ? 'Online' : measured ? howFar(distance) : locationShared === false && location?.lat != null ? 'location not shared' : town ? '' : 'Location not specified'
  const cost = costLabel(listing)
  const hasRating = typeof ratingCount === 'number' && Number.isSafeInteger(ratingCount) && ratingCount > 0 &&
    typeof averageRating === 'number' && averageRating > 0 && averageRating <= 5

  return (
    <article className="hub-sheet listing-card flex min-w-0 flex-col hover:border-indigo-400 focus-within:border-indigo-600 [overflow-wrap:anywhere]">
      <Link href={product ? `/shop/${listing.id}` : `/resources/${listing.id}`}
        className={`group flex min-w-0 flex-1 flex-col rounded-2xl ${list ? 'listing-row' : ''}`}>
        <ListingImage category={listing.category} tags={listing.tags} product={product} image_url={listing.image_url} image_urls={listing.image_urls}
          image_is_generic={listing.image_is_generic} image_attribution={listing.image_attribution}
          place={product ? null : (listing.location as PlaceLocation | null)} />
        <div className="min-w-0 flex-1 p-4">
          <div className="flex items-center gap-2 text-sm font-bold text-indigo-800">
            <Icon size={19} className="shrink-0" aria-hidden="true" />
            <span className="capitalize">{product && 'Shop · '}{listing.category}</span>
            <ChevronRight className="ml-auto shrink-0" size={17} aria-hidden="true" />
          </div>
          <h3 className="mt-2 text-xl font-bold leading-tight tracking-tight text-slate-900 group-hover:underline" data-no-i18n="true">{listing.name}</h3>
          {!product && (
            <p className="mt-2 flex items-start gap-1.5 text-sm text-slate-700">
              <LocationIcon size={16} className="mt-0.5 shrink-0" aria-hidden="true" /><span>{town && <span data-no-i18n="true">{town}{where && ' · '}</span>}{where}</span>
            </p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-700">
            <strong className="text-indigo-900">{cost}</strong>
            {hasRating && (
              <>
                <span className="inline-flex items-center gap-1 font-bold text-slate-900">
                  <Star size={16} className="fill-amber-300 text-amber-800" aria-hidden="true" />
                  {averageRating.toFixed(1)}<span className="sr-only"> stars on average</span>
                </span>
                <span>{ratingCount} {ratingCount === 1 ? 'review' : 'reviews'}</span>
              </>
            )}
          </div>
          {note && <p className="mt-2 rounded-md bg-amber-50 px-2 py-1 text-sm font-bold text-amber-950">{note}</p>}
          {listing.description && <p className="mt-2 line-clamp-2 max-w-prose text-slate-600" data-no-i18n="true">{listing.description}</p>}
          <Details listing={listing} mine={mine} tier={trendingTier} />
          {showBadges && barriers.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2" role="list" aria-label="Norms this resource helps with">
              {barriers.slice(0, badgeLimit).map((barrier, index) => <BarrierBadge key={index} barrier={barrier} variant="small" />)}
              {barriers.length > badgeLimit && <span className="text-sm text-slate-600">+{barriers.length - badgeLimit} more</span>}
            </div>
          )}
        </div>
      </Link>
      {footer}
    </article>
  )
}