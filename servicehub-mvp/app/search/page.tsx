'use client'

import { useState, useEffect, useCallback, useMemo, useRef, Suspense } from 'react'
import Link from 'next/link'
import { useSearchParams, useRouter, usePathname } from 'next/navigation'
import Navbar from '@/components/layout/Navbar'
import Footer from '@/components/layout/Footer'
import { useLanguage } from '@/components/layout/Language'
import { fill, type Phrase } from '@/lib/language'
import ResourceCard from '@/components/resources/ResourceCard'
import { ResourceCardSkeleton } from '@/components/ui/Skeleton'
import FilterSidebar from '@/components/search/FilterSidebar'
import SearchBar from '@/components/search/SearchBar'
import SortMultiSelect, { startsAt, type SortRule as UiSortRule, type SortKey } from '@/components/search/SortMultiSelect'
import ViewToggle from '@/components/search/ViewToggle'
import Pagination from '@/components/search/Pagination'
import EmptyState from '@/components/feedback/EmptyState'
import ErrorState from '@/components/feedback/ErrorState'
import { useDialogFocus } from '@/components/ui/useDialogFocus'
import { findCondition, decodeCondition } from '@/lib/search/conditions'
import { combinedFilter, completeSearchPage, hasListingLimits, placeScope, savedCountryScope, supportNeeds, type Scope } from '@/lib/search/support'
import { countryCode, placeTitle } from '@/lib/search/worldPlace.js'
import OutsideSearch from '@/components/search/OutsideSearch'
import NextSteps from '@/components/search/NextSteps'
import { SlidersHorizontal, X, MapPin } from 'lucide-react'
import type { SearchResult } from '@/lib/supabase/queries'
import AddTopicPrompt from '@/components/prompts/AddTopicPrompt'
import UnderstoodBanner from '@/components/search/UnderstoodBanner'
import TeamAction from '@/components/team/TeamAction'
import type { Understood } from '@/lib/search/understand'
import type { TeamState } from '@/lib/team'
import { useMyProfile } from '@/lib/useMyProfile'
import { findNorm, normForSearch } from '@/lib/onboarding/setup'
import { track } from '@/lib/track'
import CommunityChoiceBanner from '@/components/communityChoice/CommunityChoiceBanner'
import FoundSummary from '@/components/search/FoundSummary'
import SponsoredCard from '@/components/search/SponsoredCard'
import TidbitCommentaries from '@/components/search/TidbitCommentaries'
import type { TidbitCommentary } from '@/lib/search/tidbitCommentaries'
import { ACTIVITIES } from '@/lib/search/keywordFilters'
import { LIFE_AREAS } from '@/lib/search/lifeAreas'
import { isTag, tagLabel, SERVICE_AGES } from '@/lib/filters/tags'
import { AGE_RANGES, CONNECTION_TYPES, SPECIAL_TAGS, SOURCE_TYPES, THERAPY_SUBTYPES, THERAPY_TYPES, TRENDING_FILTERS } from '@/lib/filters/taxonomy'

/** Where "near" is, as the search API reports it (Riipen Labs, Group 8). */
interface NearInfo {
  nearFirst: boolean
  radiusKm?: number
  nearCount?: number
  savedCountry?: string
  place: string | null
  signedIn: boolean
}

const isNear = (r: { distance?: number; townKm?: number }, radiusKm: number) => {
  const km = r.distance ?? r.townKm
  return typeof km === 'number' && km >= 0 && km <= radiusKm
}

/** How the server ran the search: checked listing by listing against the needs
 *  and place, the words it didn't use, and the closest matches when few fit.
 *  `lost`: what looked like a place and is none we know. */
interface Checked {
  on: boolean
  scope?: Scope
  notPlace?: boolean
  lost?: string
  unused: string[]
  closest: SearchResult[]
}

/** Fewer near results than this, and the page says how few (Group 8:
 *  "a clear fallback message when local results are sparse"). */
const SPARSE = 3

const RESULT_COUNT_PER_PAGE = 20

const VALID_SORT_KEYS = new Set<SortKey>([
  'relevance',
  'rating',
  'reviews',
  'newest',
  'distance',
  'cost',
])

function encodeSortRules(rules: UiSortRule[]): string {
  if (rules.length === 0) return ''
  return rules.map((r) => `${r.key}:${r.direction}`).join(',')
}

function decodeSortRules(raw: string | null): UiSortRule[] {
  if (!raw) return []
  // Single-key legacy form: ?sort=rating
  if (!raw.includes(',') && !raw.includes(':')) {
    return VALID_SORT_KEYS.has(raw as SortKey)
      ? [{ key: raw as SortKey, direction: startsAt(raw) }]
      : []
  }
  const out: UiSortRule[] = []
  for (const piece of raw.split(',')) {
    const trimmed = piece.trim()
    if (!trimmed) continue
    const [keyRaw, dirRaw] = trimmed.split(':')
    const key = keyRaw?.trim() as SortKey
    if (!VALID_SORT_KEYS.has(key)) continue
    const direction = dirRaw?.trim() === 'asc' ? 'asc' : 'desc'
    out.push({ key, direction })
  }
  return out
}

function SearchResults() {
  const { t, lang } = useLanguage()
  const searchParams = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()

  const [results, setResults] = useState<SearchResult[]>([])
  const [total, setTotal] = useState(0)
  // The API already reports how many of the results are shop items; the UI
  // was discarding it. Without it, filtering to a Shop category shows a
  // count with no hint that every row is a product, not a service.
  const [productCount, setProductCount] = useState(0)
  const [settledSearch, setSettledSearch] = useState<string | null>(null)
  // Store only local UI keys. Changing language must not repeat a search.
  const [error, setError] = useState<{ message: Phrase; type: 'validation' | 'network' | 'server' } | null>(null)
  const [showFilters, setShowFilters] = useState(false)
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid')
  const [nearInfo, setNearInfo] = useState<NearInfo | null>(null)
  const [checked, setChecked] = useState<Checked>({ on: false, unused: [], closest: [] })
  // How the search was read (lib/search/understand.ts), and where each place
  // on the page is on the person's team (lib/team.ts).
  const [understood, setUnderstood] = useState<Understood | null>(null)
  // The English words it was searched for, when it was typed in another language (lib/search/otherWords.js).
  const [read, setRead] = useState<{ of: string; as: string } | null>(null)
  const [team, setTeam] = useState<Record<string, TeamState>>({})
  // The person's own tags on the page (in their support team, owned, read),
  // and their country, for Education's school system.
  const [mine, setMine] = useState<Record<string, string[]>>({})
  // Tidbits as commentaries (lib/search/tidbitCommentaries.ts), and each
  // listing's Trending tier, for the shining badge on its card.
  const [tidbits, setTidbits] = useState<TidbitCommentary[]>([])
  const [tiers, setTiers] = useState<Record<string, string>>({})
  const [country, setCountry] = useState<string | null>(null)
  const { profile, setProfile } = useMyProfile()
  // One rh_search event per search, not per render.
  const trackedSearch = useRef<string>('')

  // Keep each list stable while the URL is unchanged. Changing a filter
  // must start a new search, but rendering the response must not.
  const query = searchParams.get('q') || ''
  const { categories, barriers, conditions, lifeAreas, connectionTypes, ageRanges, specialTags, sourceTypes,
    activities, therapy, ratingStars, drop, tags } = useMemo(() => {
    const list = (key: string) => searchParams.get(key)?.split(',').filter(Boolean) ?? []
    return {
      categories: list('categories'), barriers: list('barriers'), conditions: list('conditions'), lifeAreas: list('lifeAreas'),
      connectionTypes: list('connectionTypes'), ageRanges: list('ageRanges'), specialTags: list('specialTags'),
      sourceTypes: list('sourceTypes'), activities: list('activities'), therapy: list('therapy'),
      ratingStars: list('ratingStars').map(Number).filter(Number.isFinite), drop: list('drop'), tags: list('tags'),
    }
  }, [searchParams])
  const inEnglish = read?.of === query ? read.as : undefined
  const asked = inEnglish ?? query
  const needs = useMemo(() => supportNeeds(asked, conditions), [asked, conditions])
  const typedPlace = useMemo(() => (checked.notPlace ? undefined : placeScope(asked)), [asked, checked.notPlace])
  const minRating = searchParams.get('minRating') ? Number(searchParams.get('minRating')) : undefined
  const minPrice = searchParams.get('minPrice') ? Number(searchParams.get('minPrice')) : undefined
  const maxPrice = searchParams.get('maxPrice') ? Number(searchParams.get('maxPrice')) : undefined
  const maxDistance = searchParams.get('maxDistance') ? Number(searchParams.get('maxDistance')) : undefined
  const sortRules = decodeSortRules(searchParams.get('sort'))
  const sortParam =
    sortRules.length === 0
      ? 'relevance'
      : sortRules.length === 1
      ? `${sortRules[0].key}:${sortRules[0].direction}`
      : encodeSortRules(sortRules)
  const requestedPage = Number(searchParams.get('page'))
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1
  // Enter on a sentence asks AI to read it (ai=1); exact=1 is "Search the
  // exact words instead"; drop= the parts taken away from what was understood.
  // A price or distance limit, including zero, also rules out unchecked extras.
  const limited = hasListingLimits(searchParams)
  const ai = !limited && searchParams.get('ai') === '1'
  const exact = searchParams.get('exact') === '1'
  // Tags, free or paid, online, and the age of a service (lib/filters/tags.ts).
  const costType = (['free', 'paid'] as const).find((c) => c === searchParams.get('cost'))
  const online = searchParams.get('online') === '1'
  const shortWait = searchParams.get('wait') === 'short'
  const serviceAge = searchParams.get('age') || undefined
  // Near a given point instead of the profile's place (the campus pages).
  const near = searchParams.get('near') || ''
  const nearName = searchParams.get('nearName') || ''
  // Back from signing in to add a service to the team.
  const then = searchParams.get('then') || ''
  const addAfterSignIn = then.startsWith('team:') ? then.slice(5) : ''

  // Update URL params
  const updateSearchParams = useCallback(
    (updates: Record<string, string | string[] | undefined>) => {
      const params = new URLSearchParams(searchParams.toString())
      
      Object.entries(updates).forEach(([key, value]) => {
        if (value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) {
          params.delete(key)
        } else if (Array.isArray(value)) {
          params.set(key, value.join(','))
        } else {
          params.set(key, value)
        }
      })

      // Reset to page 1 when filters change (unless page is explicitly set)
      if (!('page' in updates)) {
        params.delete('page')
      }

      router.push(`${pathname}?${params.toString()}`)
    },
    [searchParams, router, pathname]
  )

  // "Try Again" after an error: the same search, asked for again.
  const [retryKey, setRetryKey] = useState(0)
  // The URL changes one render before the fetch effect. Never show the old
  // cards, or send their IDs to a summary for the new search, in that render.
  const searchKey = `${retryKey}:${searchParams.toString()}`
  const loading = settledSearch !== searchKey

  // The filters drawer on small screens.
  const filtersPanel = useRef<HTMLElement>(null)
  const closeFilters = useCallback(() => setShowFilters(false), [])
  useDialogFocus(showFilters, filtersPanel, closeFilters)

  useEffect(() => {
    if (!showFilters) return
    const desktop = window.matchMedia('(min-width: 1024px)')
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    desktop.addEventListener('change', closeFilters)
    return () => {
      document.body.style.overflow = overflow
      desktop.removeEventListener('change', closeFilters)
    }
  }, [closeFilters, showFilters])

  // Fetch search results. Only the newest search may change the page: when
  // the filters changed quickly, a slower answer to an earlier search could
  // land last and replace the newer results (bug audit, 17 November 2026,
  // item 33). An answer that is no longer wanted is cancelled and ignored.
  useEffect(() => {
    let stale = false
    const controller = new AbortController()
    async function fetchResults() {
      setSettledSearch(null)
      setError(null)
      setNearInfo(null)
      try {
        const apiParams = new URLSearchParams({
          q: query,
          categories: categories.join(','),
          barriers: barriers.join(','),
          conditions: conditions.join(','),
          lifeAreas: lifeAreas.join(','),
          connectionTypes: connectionTypes.join(','),
          ageRanges: ageRanges.join(','),
          specialTags: specialTags.join(','),
          sourceTypes: sourceTypes.join(','),
          activities: activities.join(','),
          therapy: therapy.join(','),
          ratingStars: ratingStars.join(','),
          minRating: minRating?.toString() || '',
          minPrice: minPrice?.toString() || '',
          maxPrice: maxPrice?.toString() || '',
          maxDistance: maxDistance?.toString() || '',
          sort: sortParam,
          page: page.toString(),
          pageSize: RESULT_COUNT_PER_PAGE.toString(),
          ai: ai ? '1' : '',
          exact: exact ? '1' : '',
          drop: drop.join(','),
          near,
          nearName,
          tags: tags.join(','),
          cost: costType || '',
          online: online ? '1' : '',
          wait: shortWait ? 'short' : '',
          age: serviceAge || '',
        })
        const response = await fetch(`/api/search?${apiParams.toString()}`, { signal: controller.signal })
        if (stale) return

        const data = await response.json()
        if (stale) return
        if (!response.ok) {
          if (response.status === 422 && data?.code === 'country_required') {
            setError({ message: 'Include a city and country in your search to check local listings.', type: 'validation' })
            return
          }
          if (response.status === 422 && data?.code === 'too_many') {
            setError({ message: 'Too many listings match to check them all. Name a town, or choose a kind of place.', type: 'validation' })
            return
          }
          if (response.status === 422 && data?.code === 'location_required') {
            setError({ message: data.placeTyped ? 'We cannot measure distance for this place. Remove the distance filter to check listings there.' : 'Remove the distance filter or set a starting location to check distances.', type: 'validation' })
            return
          }
          throw new Error('Search unavailable')
        }
        const asked = typeof data.read === 'string' ? data.read : query
        const needs = supportNeeds(asked, conditions), typedPlace = placeScope(asked)
        // “March of Dimes Canada” looks like a place until the server has checked its towns.
        const placeTyped = typeof data.you?.placeTyped === 'boolean' ? data.you.placeTyped : Boolean(typedPlace)
        const saved = !placeTyped ? savedCountryScope(data.you?.savedCountry) : undefined
        const scope: Scope = data.checked ? data.scope ?? undefined : undefined
        // Another country's search must never come back as an ordinary one. “Sydney”
        // may be the one in Nova Scotia, for a person who lives there.
        const meant = (typedPlace?.assumed && countryCode(data.you?.country)) || typedPlace?.country
        const abroad = meant && meant !== 'CA' && scope?.country !== meant
        if (abroad || (needs.length && !data.checked) || (data.you?.savedCountry && !saved) || !completeSearchPage(data, needs, page, RESULT_COUNT_PER_PAGE, {
          costType, minPrice, maxPrice, maxDistance, scope, names: Array.isArray(data.names) ? data.names : [query],
        })) {
          throw new Error('Incomplete search')
        }
        setChecked({
          on: Boolean(data.checked), scope, notPlace: !placeTyped,
          lost: typeof data.you?.lost === 'string' ? data.you.lost : undefined,
          unused: Array.isArray(data.unused) ? data.unused.filter((w: unknown) => typeof w === 'string') : [],
          closest: Array.isArray(data.closest) ? data.closest.filter((r: any) => typeof r?.id === 'string' && r.name && Array.isArray(r.missing)) : [],
        })
        setUnderstood(data.understood || null)
        setRead(asked === query ? null : { of: query, as: asked })
        setTeam(data.team || {})
        setMine(data.mine || {})
        setCountry(data.you?.country || null)
        setResults(data.results)
        setTidbits(!limited && !data.checked && Array.isArray(data.tidbits) ? data.tidbits : [])
        // The page's Trending tiers, in one request (get_resource_badges).
        const ids = (data.results || []).filter((r: any) => r.kind !== 'product').map((r: any) => r.id)
        setTiers({})
        if (ids.length) {
          fetch('/api/resources/badges', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ resourceIds: ids }), signal: controller.signal })
            .then((r) => (r.ok ? r.json() : null))
            .then((j) => {
              if (stale) return
              const next: Record<string, string> = {}
              for (const [id, b] of Object.entries((j?.badges || {}) as Record<string, { trendingTier?: string | null }>)) if (b.trendingTier) next[id] = b.trendingTier
              setTiers(next)
            })
            .catch(() => {})
        }
        setTotal(data.total)
        setProductCount(data.productCount || 0)
        const info: NearInfo = {
          nearFirst: Boolean(data.nearFirst),
          radiusKm: data.radiusKm,
          nearCount: data.nearCount,
          savedCountry: saved?.country,
          place: data.you?.place || null,
          signedIn: Boolean(data.you?.signedIn),
        }
        setNearInfo(info)
        // How many of the first page are near, for Group 8's measure
        // "the percentage of search results returned within the user's
        // stated radius". Places only: shop items have no address.
        if (info.nearFirst && info.radiusKm !== undefined && page === 1) {
          const places = (data.results || []).filter((r: any) => r.kind !== 'product').slice(0, 20)
          const signature = apiParams.toString()
          if (places.length > 0 && trackedSearch.current !== signature) {
            trackedSearch.current = signature
            const near = places.filter((r: any) => isNear(r, info.radiusKm as number)).length
            track('rh_search', `${near}/${places.length}`)
          }
        }
        setError(null)
      } catch (error) {
        // Cancelled because a newer search started: nothing to say.
        if (stale) return
        setError({
          message: 'Could not check matching listings. Please try again.',
          type: error instanceof TypeError ? 'network' : 'server',
        })
        setResults([])
        setTidbits([])
        setTotal(0)
        setProductCount(0)
      } finally {
        if (!stale) setSettledSearch(searchKey)
      }
    }

    fetchResults()
    return () => {
      stale = true
      controller.abort()
    }
  }, [
    query,
    categories,
    barriers,
    conditions,
    lifeAreas,
    connectionTypes,
    ageRanges,
    specialTags,
    sourceTypes,
    activities,
    therapy,
    ratingStars,
    minRating,
    minPrice,
    maxPrice,
    maxDistance,
    sortParam,
    page,
    ai,
    limited,
    exact,
    drop,
    near,
    nearName,
    tags,
    costType,
    online,
    shortWait,
    serviceAge,
    searchKey,
  ])

  // A new search starts a new reading: AI only on Enter.
  const handleQueryChange = useCallback(
    (newQuery: string) => {
      updateSearchParams({ q: newQuery, ai: undefined, exact: undefined, drop: undefined })
    },
    [updateSearchParams]
  )
  const searchExactly = () => updateSearchParams({ exact: '1', ai: undefined, drop: undefined })
  const handleQuerySubmit = useCallback(
    (newQuery: string) => {
      // A mix of needs is checked by rule, listing by listing, never read by AI.
      updateSearchParams({ q: newQuery, ai: limited || supportNeeds(newQuery, conditions).length ? undefined : '1', exact: undefined, drop: undefined })
    },
    [updateSearchParams, conditions, limited]
  )



  // Odosa's three new filter groups. One shared shape — toggle membership in
  // the list and push it to the URL — so they behave exactly like the
  // existing category/barrier filters do.
  const handleConnectionTypeToggle = useCallback(
    (id: string) => {
      updateSearchParams({
        connectionTypes: connectionTypes.includes(id)
          ? connectionTypes.filter((c) => c !== id)
          : [...connectionTypes, id],
      })
    },
    [connectionTypes, updateSearchParams]
  )

  const handleAgeRangeToggle = useCallback(
    (id: string) => {
      updateSearchParams({
        ageRanges: ageRanges.includes(id)
          ? ageRanges.filter((a) => a !== id)
          : [...ageRanges, id],
      })
    },
    [ageRanges, updateSearchParams]
  )

  const handleSpecialTagToggle = useCallback(
    (id: string) => {
      updateSearchParams({
        specialTags: specialTags.includes(id)
          ? specialTags.filter((t) => t !== id)
          : [...specialTags, id],
      })
    },
    [specialTags, updateSearchParams]
  )

  const handleSourceTypeToggle = useCallback(
    (id: string) => {
      updateSearchParams({
        sourceTypes: sourceTypes.includes(id)
          ? sourceTypes.filter((t) => t !== id)
          : [...sourceTypes, id],
      })
    },
    [sourceTypes, updateSearchParams]
  )

  const handleActivityToggle = useCallback(
    (id: string) => {
      updateSearchParams({ activities: activities.includes(id) ? activities.filter((a) => a !== id) : [...activities, id] })
    },
    [activities, updateSearchParams]
  )

  const handleTherapyToggle = useCallback(
    (id: string) => {
      updateSearchParams({ therapy: therapy.includes(id) ? therapy.filter((t) => t !== id) : [...therapy, id] })
    },
    [therapy, updateSearchParams]
  )

  const handleCategoryToggle = useCallback(
    (category: string) => {
      const newCategories = categories.includes(category)
        ? categories.filter((c) => c !== category)
        : [...categories, category]
      updateSearchParams({ categories: newCategories })
    },
    [categories, updateSearchParams]
  )

  const handleBarrierToggle = useCallback(
    (barrier: string) => {
      const newBarriers = barriers.includes(barrier)
        ? barriers.filter((b) => b !== barrier)
        : [...barriers, barrier]
      updateSearchParams({ barriers: newBarriers })
    },
    [barriers, updateSearchParams]
  )

  const handleLifeAreaToggle = useCallback(
    (area: string) => {
      const newAreas = lifeAreas.includes(area)
        ? lifeAreas.filter((a) => a !== area)
        : [...lifeAreas, area]
      updateSearchParams({ lifeAreas: newAreas })
    },
    [lifeAreas, updateSearchParams]
  )

  const handleConditionsChange = useCallback(
    (next: string[]) => {
      updateSearchParams({ conditions: next })
    },
    [updateSearchParams]
  )

  const handleRatingStarsChange = useCallback(
    (next: number[]) => {
      updateSearchParams({ ratingStars: next.map((n) => n.toString()) })
    },
    [updateSearchParams]
  )

  const handlePriceChange = useCallback(
    (next: { min?: number; max?: number }) => {
      updateSearchParams({
        minPrice: next.min !== undefined ? next.min.toString() : undefined,
        maxPrice: next.max !== undefined ? next.max.toString() : undefined,
      })
    },
    [updateSearchParams]
  )

  const handleMinRatingChange = useCallback(
    (rating: number | undefined) => {
      updateSearchParams({ minRating: rating?.toString() })
    },
    [updateSearchParams]
  )

  const handleMaxDistanceChange = useCallback(
    (distance: number | undefined) => {
      updateSearchParams({ maxDistance: distance?.toString() })
    },
    [updateSearchParams]
  )

  const handleSortChange = useCallback(
    (rules: UiSortRule[]) => {
      updateSearchParams({ sort: rules.length === 0 ? undefined : encodeSortRules(rules) })
    },
    [updateSearchParams]
  )

  const handlePageChange = useCallback(
    (newPage: number) => {
      updateSearchParams({ page: newPage.toString() })
      window.scrollTo({ top: 0, behavior: 'smooth' })
    },
    [updateSearchParams]
  )

  const handleTagToggle = useCallback(
    (id: string) => {
      updateSearchParams({ tags: tags.includes(id) ? tags.filter((t) => t !== id) : [...tags, id] })
    },
    [tags, updateSearchParams]
  )
  // Sorting by cost is offered once "Paid" is chosen; leaving Paid drops it.
  const handleCostTypeChange = useCallback(
    (next: 'free' | 'paid' | undefined) => {
      const keep = sortRules.filter((r) => next === 'paid' || r.key !== 'cost')
      updateSearchParams({ cost: next, sort: keep.length === sortRules.length ? searchParams.get('sort') || undefined : encodeSortRules(keep) || undefined })
    },
    [sortRules, searchParams, updateSearchParams]
  )
  const handleOnlineChange = useCallback((next: boolean) => updateSearchParams({ online: next ? '1' : undefined }), [updateSearchParams])
  const handleShortWaitChange = useCallback((next: boolean) => updateSearchParams({ wait: next ? 'short' : undefined }), [updateSearchParams])
  const handleServiceAgeChange = useCallback((next: string | undefined) => updateSearchParams({ age: next }), [updateSearchParams])

  const clearFilters = useCallback(() => {
    updateSearchParams({
      // The words in the search box have their own Clear search control.
      ai: undefined,
      drop: undefined,
      categories: undefined,
      barriers: undefined,
      conditions: undefined,
      lifeAreas: undefined,
      connectionTypes: undefined,
      ageRanges: undefined,
      specialTags: undefined,
      sourceTypes: undefined,
      activities: undefined,
      therapy: undefined,
      ratingStars: undefined,
      minRating: undefined,
      minPrice: undefined,
      maxPrice: undefined,
      maxDistance: undefined,
      tags: undefined,
      cost: undefined,
      online: undefined,
      wait: undefined,
      age: undefined,
      sort: 'relevance',
    })
  }, [updateSearchParams])

  // The phone count and removable controls reflect the same filters, including
  // those opened directly from the home page or a shared URL.
  const filters = [
    ...categories.map(id => ({ key: `category-${id}`, label: id, off: () => handleCategoryToggle(id) })),
    ...lifeAreas.map(id => {
      const area = LIFE_AREAS.find(a => a.id === id)
      return { key: `area-${id}`, label: area ? t(area.label) : id, off: () => handleLifeAreaToggle(id) }
    }),
    ...tags.map(id => ({ key: `tag-${id}`, label: isTag(id) ? t(tagLabel(id)) : id, off: () => handleTagToggle(id) })),
    ...barriers.map(id => ({ key: `norm-${id}`, label: findNorm(id)?.label || id, off: () => handleBarrierToggle(id) })),
    ...conditions.map(token => {
      const { id, sub } = decodeCondition(token)
      const option = findCondition(id)
      const subOption = option?.subOptions?.find(s => s.id === sub)
      const label = option && subOption ? `${option.label}: ${subOption.label}` : option?.label || token
      return { key: `cond-${token}`, label, off: () => handleConditionsChange(conditions.filter(t => t !== token)) }
    }),
    ...activities.map(id => ({ key: `act-${id}`, label: ACTIVITIES.find(a => a.id === id)?.label || id, off: () => handleActivityToggle(id) })),
    ...therapy.map(id => ({
      key: `th-${id}`, label: fill(t('Therapy: {type}'), { type: THERAPY_TYPES.find(item => item.id === id)?.label || Object.values(THERAPY_SUBTYPES).flat().find(item => item.id === id)?.label || id }),
      off: () => handleTherapyToggle(id),
    })),
    ...specialTags.map(id => {
      const period = TRENDING_FILTERS.find(t => t.id === id)
      const label = SPECIAL_TAGS.find(t => t.id === id)?.label || (period ? t(`Trending ${period.label.toLowerCase()}`) : id)
      return { key: `sp-${id}`, label, off: () => handleSpecialTagToggle(id) }
    }),
    ...sourceTypes.map(id => ({ key: `src-${id}`, label: fill(t('Source: {source}'), { source: SOURCE_TYPES.find(item => item.id === id)?.label || id }), off: () => handleSourceTypeToggle(id) })),
    ...ageRanges.map(id => ({ key: `age-${id}`, label: AGE_RANGES.find(a => a.id === id)?.label || id, off: () => handleAgeRangeToggle(id) })),
    ...connectionTypes.map(id => ({ key: `connection-${id}`, label: CONNECTION_TYPES.find(c => c.id === id)?.label || id, off: () => handleConnectionTypeToggle(id) })),
  ]
  if (costType) filters.push({ key: 'cost', label: costType === 'free' ? t('Free') : t('Paid'), off: () => handleCostTypeChange(undefined) })
  if (online) filters.push({ key: 'online', label: t('Online'), off: () => handleOnlineChange(false) })
  if (shortWait) filters.push({ key: 'wait', label: t('Short wait'), off: () => handleShortWaitChange(false) })
  if (serviceAge) filters.push({ key: 'age', label: SERVICE_AGES.find(a => a.id === serviceAge)?.label || serviceAge, off: () => handleServiceAgeChange(undefined) })
  if (minPrice !== undefined || maxPrice !== undefined) {
    const label = minPrice === undefined && maxPrice !== undefined ? fill(t('Up to ${price}'), { price: maxPrice })
      : maxPrice === undefined && minPrice !== undefined ? fill(t('From ${price}'), { price: minPrice }) : `$${minPrice} – $${maxPrice}`
    filters.push({ key: 'price', label, off: () => handlePriceChange({ min: undefined, max: undefined }) })
  }
  if (ratingStars.length) filters.push({ key: 'stars', label: fill(t('{rating}+ stars'), { rating: Math.min(...ratingStars) }), off: () => handleRatingStarsChange([]) })
  if (minRating !== undefined) filters.push({ key: 'rating', label: fill(t('Rating: {rating}+ stars'), { rating: minRating }), off: () => handleMinRatingChange(undefined) })
  if (maxDistance !== undefined) filters.push({ key: 'distance', label: fill(t('Within {km} km'), { km: maxDistance }), off: () => handleMaxDistanceChange(undefined) })
  const hasActiveFilters = filters.length > 0

  // A search for one topic that is not on the profile: offer to add it
  // (Riipen Labs, Group 8). From a condition filter, or the words searched.
  const topicSearched = (() => {
    for (const token of conditions) {
      const norm = findNorm(decodeCondition(token).id)
      if (norm) return norm
    }
    return asked ? normForSearch(asked) : undefined
  })()

  // Near first, split into "Near <place>" and "Broader options". For a mix of
  // needs in a town: what is there, what is online, and what serves everyone.
  const radiusKm = nearInfo?.nearFirst ? nearInfo.radiusKm : undefined
  // “Northern Ontario” has a name in each language. “Toronto, ON” stays as it is.
  const place = t(nearInfo?.place || '')
  // Only for a town or province: from all of a country, what is “in” it isn't in the person's town.
  const reached = checked.on && (checked.scope?.city || checked.scope?.region || checked.scope?.area) && results.some((r) => r.reach && r.reach !== 'in')
  const sections = reached ? [
    { key: 'in', heading: fill(checked.scope?.around ? t('Near {place}') : t('In {place}'), { place }), items: results.filter((r) => r.reach === 'in' || r.reach === 'near') },
    { key: 'online', heading: t('Online'), items: results.filter((r) => r.reach === 'online') },
    { key: 'wide', heading: t('Across the province or Canada'), items: results.filter((r) => r.reach === 'wide') },
  ] : radiusKm !== undefined ? [
    { key: 'near', heading: place ? fill(t('Near {place}'), { place }) : t('Near you'), items: results.filter((r) => isNear(r, radiusKm)) },
    { key: 'broader', heading: t('Broader options'), items: results.filter((r) => !isNear(r, radiusKm)) },
  ] : [{ key: 'all', heading: null, items: results }]
  const nearCount = nearInfo?.nearCount ?? 0
  // Doctors, dentists and banks are never guessed to be free (lib/listingCost.js).
  const cannotBeFree = costType === 'free' && categories.length > 0 && categories.every((c) => ['doctor', 'dentist', 'bank'].includes(c.toLowerCase()))
  const cards = (items: SearchResult[]) => (
    <div className={viewMode === 'grid' ? 'mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-3' : 'space-y-4 mb-8'}>
      {items.map((resource) => (
        <ResourceCard
          key={resource.id}
          resource={resource}
          averageRating={resource.averageRating}
          ratingCount={resource.ratingCount}
          distance={resource.distance}
          showBadges={true}
          variant={viewMode}
          mine={mine[resource.id] || []}
          locationShared={Boolean(nearInfo?.place)}
          trendingTier={tiers[resource.id]}
          note={resource.missing?.length ? fill(t('Doesn’t mention: {needs}'), { needs: resource.missing.map(t).join(', ') }) : undefined}
          footer={
            (resource as any).kind === 'product' ? undefined : (
              <TeamAction
                resource={resource}
                initial={team[resource.id] || 'none'}
                signedIn={Boolean(nearInfo?.signedIn)}
                autoAdd={addAfterSignIn === resource.id}
                onChange={(state) => setTeam((t) => ({ ...t, [resource.id]: state }))}
              />
            )
          }
        />
      ))}
    </div>
  )
  const serviceCount = total - productCount
  const [beforeWords, afterWords] = t('Listings are in English, so we searched for “{words}”.').split('{words}')
  const [beforeLost, afterLost] = t(total > 0 ? 'These listings mention “{place}”. If it is a place, add its province or country to search there.'
    : 'We don’t know a place called “{place}”. If it is one, add its province or country.').split('{place}')
  // Typed in the search, or the town on the person's profile.
  const [beforePlace, afterPlace] = t(typedPlace ? 'Checking listings in {place}, not your saved location. Edit the place in your search to change it.'
    : 'Checking listings in {place}, from your profile. Type a different place to change it.').split('{place}')
  const fromHome = Boolean(nearInfo?.savedCountry && checked.scope?.city)

  // Filters that depend on what people have rated or saved find little until
  // more places are rated; say so instead of a bare "no results".
  const communityFilterActive =
    barriers.length > 0 ||
    connectionTypes.length > 0 ||
    ratingStars.length > 0 ||
    minRating !== undefined ||
    specialTags.some((t) => t === 'rare' || t === 'highly_requested' || t.startsWith('trending_'))

  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />

      <main id="main-content" className="flex-1">
        <div className="hub-shell py-5 sm:py-7">
          <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-6">
            <div className="flex flex-wrap items-center justify-between gap-2 lg:w-72">
              <h1 className="hub-title">{t('Find services')}</h1>
              <button type="button" onClick={() => setShowFilters(true)} aria-haspopup="dialog" aria-expanded={showFilters}
                aria-label={hasActiveFilters ? fill(t('Filters: {count} on'), { count: filters.length }) : undefined}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-indigo-800 lg:hidden">
                <SlidersHorizontal size={16} aria-hidden="true" /> {t('Filters')}
                {hasActiveFilters && <span>{filters.length}</span>}
              </button>
            </div>
            <SearchBar
              query={query}
              showSuggestions={!conditions.some(combinedFilter)}
              onQueryChange={handleQueryChange}
              onSubmit={handleQuerySubmit}
              placeholder={t('What do you need?')}
              label={t('Search for services and products')}
            />
          </div>

          <div className="flex flex-col lg:flex-row gap-6">
            {/* Filter Sidebar (Desktop) */}
            <aside className="hidden shrink-0 lg:block lg:w-72">
              {/* Odosa: the filter list must scroll on its OWN. It was sticky but
                  unbounded, so a list taller than the viewport could only be
                  reached by scrolling past every result first — with 1000 results
                  the bottom filters were effectively unreachable. Capping the
                  height to the viewport and scrolling inside fixes that; the
                  inner sections keep their own scrollbars. */}
              <div className="hub-sheet sticky top-[5.5rem] max-h-[calc(100dvh-6.5rem)] overflow-y-auto overscroll-contain p-4">
                <h2 className="flex items-center gap-2 border-b border-slate-200 pb-3 text-lg font-bold text-slate-900"><SlidersHorizontal size={18} aria-hidden="true" /> {t('Filters')}</h2>

                <FilterSidebar
                  categories={categories}
                  barriers={barriers}
                  conditions={conditions}
                  lifeAreas={lifeAreas}
                  minRating={minRating}
                  ratingStars={ratingStars}
                  minPrice={minPrice}
                  maxPrice={maxPrice}
                  maxDistance={maxDistance}
                  connectionTypes={connectionTypes}
                  ageRanges={ageRanges}
                  specialTags={specialTags}
                  sourceTypes={sourceTypes}
                  onConnectionTypeToggle={handleConnectionTypeToggle}
                  onAgeRangeToggle={handleAgeRangeToggle}
                  onSpecialTagToggle={handleSpecialTagToggle}
                  onSourceTypeToggle={handleSourceTypeToggle}
                  activities={activities}
                  therapy={therapy}
                  onActivityToggle={handleActivityToggle}
                  onTherapyToggle={handleTherapyToggle}
                  onCategoryToggle={handleCategoryToggle}
                  onBarrierToggle={handleBarrierToggle}
                  onLifeAreaToggle={handleLifeAreaToggle}
                  onConditionsChange={handleConditionsChange}
                  onMinRatingChange={handleMinRatingChange}
                  onRatingStarsChange={handleRatingStarsChange}
                  onPriceChange={handlePriceChange}
                  onMaxDistanceChange={handleMaxDistanceChange}
                  onClearFilters={hasActiveFilters ? clearFilters : undefined}
                  place={nearInfo?.place}
                  signedIn={nearInfo?.signedIn}
                  tags={tags}
                  costType={costType}
                  online={online}
                  serviceAge={serviceAge}
                  country={country}
                  onTagToggle={handleTagToggle}
                  onCostTypeChange={handleCostTypeChange}
                  onOnlineChange={handleOnlineChange}
                  shortWait={shortWait}
                  onShortWaitChange={handleShortWaitChange}
                  onServiceAgeChange={handleServiceAgeChange}
                />
              </div>
            </aside>

            {/* Main Content */}
            <div className="min-w-0 flex-1">
              {hasActiveFilters && (
                <div className="mb-4 flex flex-wrap items-center gap-2" role="group" aria-label={t('Applied filters')}>
                  {filters.map(({ key, label, off }) => (
                    <button type="button" key={key} onClick={off} className="inline-flex max-w-full items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1 text-left text-sm font-bold text-indigo-900 hover:bg-indigo-100">
                      {label}<X size={15} className="shrink-0" aria-hidden="true" /><span className="sr-only"> {t('(remove)')}</span>
                    </button>
                  ))}
                  {filters.length > 1 && <button type="button" onClick={clearFilters} className="px-2 text-sm font-bold text-indigo-800 hover:underline">{t('Clear all filters')}</button>}
                </div>
              )}
              {!error && !loading && inEnglish && <p className="mb-2 text-sm text-slate-700">
                {beforeWords}<strong lang="en" translate="no">{inEnglish}</strong>{afterWords}{' '}
                {(checked.on || !understood) && <button type="button" onClick={searchExactly} className="font-semibold text-indigo-800 underline">{t('Search the exact words instead')}</button>}
              </p>}
              {!error && !loading && (typedPlace || fromHome) && place && <p className="mb-2 text-sm text-slate-700">{beforePlace}<strong data-no-i18n="true">{place}</strong>{afterPlace}</p>}
              {!error && !loading && checked.lost && <p className="mb-2 text-sm text-slate-700">{beforeLost}<strong data-no-i18n="true">{checked.lost}</strong>{afterLost}</p>}
              {!error && !loading && nearInfo?.savedCountry && !fromHome && <p className="mb-2 text-sm text-slate-700">
                {fill(t('Checking listings in your saved country ({country}). Type a different place to change it.'), { country: new Intl.DisplayNames(lang, { type: 'region' }).of(nearInfo.savedCountry) || nearInfo.savedCountry })}
              </p>}
              {!error && !loading && needs.length > 0 && total > 0 && <p className="mb-2 text-sm text-slate-700">{t('Each of these mentions what you asked for. Check fit and eligibility with the service.')}</p>}
              {!error && !loading && checked.unused.length > 0 && <p className="mb-2 text-sm text-slate-700">{fill(t('We didn’t check: {words}'), { words: checked.unused.join(', ') })}</p>}
              {!checked.on && !error && !loading && understood && (
                <UnderstoodBanner
                  understood={understood}
                  onDrop={(part) => updateSearchParams({ drop: Array.from(new Set([...drop, part])) })}
                  onExact={searchExactly}
                  onFilterNorms={(ids) => updateSearchParams({ barriers: Array.from(new Set([...barriers, ...ids])) })}
                  onFilterAges={(ranges) => updateSearchParams({ ageRanges: Array.from(new Set([...ageRanges, ...ranges])) })}
                  normsApplied={understood.norms.some((n) => barriers.includes(n.id))}
                  agesApplied={understood.ages.some((a) => a.ranges.some((r) => ageRanges.includes(r)))}
                />
              )}
              {/* A sponsored listing, only when the team turns them on (Resource Accounts; off: the privacy page says we don't show ads). */}
              {!limited && !checked.on && page === 1 && !loading && !error && (searchParams.get('q') || categories.length > 0) && (
                <SponsoredCard q={searchParams.get('q') || ''} category={categories[0] || understood?.intents[0]?.id || ''} province={understood?.place?.province || ''} />
              )}
              {/* People who just want the full list can jump past the summary. */}
              {!checked.on && ai && page === 1 && !loading && !error && results.some((r: any) => r.kind !== 'product') && (
                <FoundSummary
                  services={results.filter((r: any) => r.kind !== 'product')}
                  understood={understood}
                  query={asked}
                  team={team}
                  signedIn={Boolean(nearInfo?.signedIn)}
                  nearFirst={Boolean(nearInfo?.nearFirst)}
                  onTeamChange={(id, state) => setTeam((t) => ({ ...t, [id]: state }))}
                />
              )}
              {!checked.on && !loading && !error && <CommunityChoiceBanner />}
              {/* Toolbar */}
              <div id="all-results" tabIndex={-1} className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                <div className="text-slate-700 sm:flex-1" role="status">
                  {loading ? t('Searching…') : !error && (total > 0 ? (
                    <>
                      {results.length ? <strong>{fill(t('Showing {start}–{end} of {total}'), {
                        start: (page - 1) * RESULT_COUNT_PER_PAGE + 1, end: Math.min(page * RESULT_COUNT_PER_PAGE, total), total,
                      })}</strong>
                        : <button className="font-semibold underline" onClick={() => handlePageChange(1)}>{t('No more listings on this page. Show the first page.')}</button>}
                      {/* A Shop category can legitimately return products only. */}
                      {productCount > 0 && (
                        <span className="block text-sm text-slate-600">
                          {serviceCount > 0 && fill(serviceCount === 1 ? t('{count} service') : t('{count} services'), { count: serviceCount }) + ', '}
                          {fill(productCount === 1 ? t('{count} shop item') : t('{count} shop items'), { count: productCount })}
                        </span>
                      )}
                    </>
                  ) : checked.on ? t('Nothing found yet') : t('No results found'))}
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <SortMultiSelect
                    value={sortRules}
                    onChange={handleSortChange}
                    allowCost={costType === 'paid'}
                    allowDistance={Boolean(nearInfo?.place)}
                  />
                  <ViewToggle value={viewMode} onChange={setViewMode} />
                </div>
              </div>

              {/* Where results are measured from (Riipen Labs, Group 8) */}
              {/* Only a few near: say so, so "Broader options" is no surprise. */}
              {!error && !loading && radiusKm !== undefined && page === 1 && nearCount > 0 &&
                nearCount < SPARSE && results.length > nearCount && (
                <p className="mb-4 flex flex-wrap items-center gap-x-2 text-sm text-gray-700" role="status">
                  <MapPin className="h-4 w-4 flex-shrink-0 text-violet-700" aria-hidden="true" />
                  {fill(nearCount === 1
                    ? t('Only {count} place within {km} km of {place} matches this search. Broader options are below.')
                    : t('Only {count} places within {km} km of {place} match this search. Broader options are below.'),
                  { count: nearCount, km: radiusKm, place: nearInfo?.place || t('you') })}
                  <Link href="/profile#location" className="font-medium text-blue-700 underline">
                    {t('Change location')}
                  </Link>
                </p>
              )}
              {!error && !loading && radiusKm !== undefined && page === 1 && nearInfo?.nearCount === 0 && results.length > 0 && (
                <div className="mb-6 rounded-lg border border-violet-200 bg-violet-50 p-4" role="status">
                  <p className="flex items-center gap-2 text-sm font-semibold text-violet-900">
                    <MapPin className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                    {fill(t('Nothing within {km} km of {place} matches this search'), { km: radiusKm, place: nearInfo.place || t('you') })}
                  </p>
                  <p className="mt-1 text-sm text-violet-900/80">
                    {t('These options are farther away or have no confirmed distance. Check where they provide services.')}{' '}
                    <Link href="/profile#location" className="font-medium underline">
                      {t('Change location')}
                    </Link>
                  </p>
                </div>
              )}
              {!error && !loading && nearInfo?.signedIn && !nearInfo.place && results.length > 0 && (
                <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3">
                  <p className="flex items-center gap-2 text-sm text-blue-900">
                    <MapPin className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                    {t('Set your location to see places near you first. It is private and optional.')}
                  </p>
                  <Link
                    href="/profile#location"
                    className="rounded-md bg-white px-3 py-1.5 text-sm font-medium text-blue-700 border border-blue-200 hover:bg-blue-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {t('Set location')}
                  </Link>
                </div>
              )}
              {!checked.on && !loading && !error && topicSearched && profile?.signedIn && (
                <AddTopicPrompt norm={topicSearched} profile={profile} onSaved={setProfile} />
              )}

              {/* Error State */}
              {error && !loading && (
                <div className="hub-sheet p-2 sm:p-5">
                  <ErrorState
                    title={error.type === 'network' ? t('Connection Error') : t('Error Loading Results')}
                    message={t(error.message)}
                    errorType={error.type}
                    onRetry={() => {
                      setError(null)
                      // Pushing the same address didn't fetch again; this does.
                      setRetryKey((k) => k + 1)
                    }}
                    showRetry={true}
                  />
                </div>
              )}

              {/* Tidbits as commentaries, when Commentaries or the Tidbits source is chosen. */}
              {!checked.on && !error && !loading && page === 1 && <TidbitCommentaries tidbits={tidbits} query={asked} />}

              {/* Results */}
              {!error && loading ? (
                <div
                  className={
                    viewMode === 'grid'
                      ? 'grid gap-4 sm:grid-cols-2 xl:grid-cols-3'
                      : 'space-y-4'
                  }
                >
                  {[...Array(6)].map((_, i) => (
                    <ResourceCardSkeleton key={i} />
                  ))}
                </div>
              ) : !error && results.length > 0 ? (
                <>
                  {sections.filter((group) => group.items.length > 0).map((group) => (
                    <section key={group.key} aria-label={group.heading || undefined}>
                      {group.heading && <h2 className="mb-3 text-xl font-bold text-slate-800">{group.heading}</h2>}
                      {cards(group.items)}
                    </section>
                  ))}

                  <Pagination
                    currentPage={page}
                    totalResults={total}
                    pageSize={RESULT_COUNT_PER_PAGE}
                    onPageChange={handlePageChange}
                  />
                </>
              ) : error || total > 0 || tidbits.length > 0 || checked.closest.length > 0 ? null : (
                <div className="hub-sheet p-2 sm:p-5">
                  <EmptyState
                    type="search"
                    title={t('No resources found')}
                    message={
                      cannotBeFree ? t('We can’t tell which of these are free. Remove “Free” to see them all.') :
                      typedPlace || checked.lost || nearInfo?.savedCountry ? t('No approved listing matched here. Our coverage varies by country. This does not mean no service exists.') :
                      checked.on ? t('No listing matched all of these needs and filters. Try another term or remove a filter.') +
                        (needs.includes('student') ? ' ' + t('For school support, ask accessibility services what you can start before paying for documentation.') : '') : shortWait
                        ? t('Only services with a short wait on record match this filter. Try removing “Short wait”.')
                        : communityFilterActive
                        ? t('Some filters depend on ratings or saves. Try removing one to see more options.')
                        : t('Try adjusting your search filters or browse by category.')
                    }
                    actionLabel={hasActiveFilters ? t('Clear all filters') : t('Browse Categories')}
                    onAction={hasActiveFilters ? clearFilters : undefined}
                  />
                </div>
              )}

              {/* Few or none have everything asked for: the ones with most of it, each saying what it doesn't mention. */}
              {!error && !loading && page === 1 && checked.closest.length > 0 && (
                <section aria-labelledby="closest-heading">
                  <h2 id="closest-heading" className="text-xl font-bold text-slate-800">{t('Closest matches')}</h2>
                  <p className="mb-3 text-slate-700">{t('These have most of what you asked for. Ask about the rest before you book.')}</p>
                  {cards(checked.closest)}
                </section>
              )}
              {!error && !loading && page === 1 && total < SPARSE && !cannotBeFree && (needs.length > 0 || typedPlace || checked.lost) && (
                <NextSteps needs={needs} country={checked.scope?.country ?? (country === 'Canada' ? 'CA' : country)} region={checked.scope?.region} kind={understood?.intents[0]?.id} />
              )}
              {!error && !loading && page === 1 && (typedPlace || checked.lost || needs.length > 0) && (
                total === 0 ? <OutsideSearch key={searchKey} signedIn={!!nearInfo?.signedIn} city={checked.lost ?? (typedPlace?.city && (nearInfo?.place?.split(',')[0] || placeTitle(typedPlace.city)))} country={checked.scope?.country ?? typedPlace?.country} /> :
                  <p className="mt-4 text-sm text-slate-700">{t('Google Maps search is offered only when no approved listing matches your search.')}</p>
              )}
              {!error && !loading && page === 1 && total === 0 && !typedPlace && !checked.lost && !needs.length && query && (
                <p className="mt-4 text-sm text-slate-700">{t('Include a city and country in your search to check Google Maps availability.')}</p>
              )}
              {!error && !loading && page === 1 && total === 0 && (!nearInfo?.savedCountry || nearInfo.savedCountry === 'CA') &&
                (!typedPlace || (/^(?:(?:downtown )?toronto|tmu|toronto metropolitan university)$/.test(typedPlace.city) && (!typedPlace.country || typedPlace.country === 'CA'))) && (needs.includes('tmu') ||
                (needs.includes('student') && (needs.includes('neuro') || needs.includes('adhd')))) && (
                <p className="mt-3 text-sm text-slate-800">
                  {t('At Toronto Metropolitan University in Ontario?')}{' '}
                  <a className="font-semibold text-indigo-800 underline" rel="noreferrer noopener" target="_blank"
                    href={`${(process.env.NEXT_PUBLIC_GOAL_PLANNING_URL || 'https://app.autinerary.ca').replace(/\/$/, '')}/kits/tmu`}>
                    {t('Draft an accommodations inquiry in Hurtle (new tab)')}
                  </a>. {t('This is a guide, not a matching listing.')}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Mobile Filter Overlay */}
        {showFilters && (
          <>
            <div
              className="fixed inset-0 z-[60] bg-slate-950/40 lg:hidden"
              onClick={() => setShowFilters(false)}
            />
            {/* Escape closes it, focus moves in and stays in, and goes back to Filters after (useDialogFocus). */}
            <aside
              ref={filtersPanel}
              role="dialog"
              aria-modal="true"
              aria-labelledby="mobile-filters-heading"
              tabIndex={-1}
              className="fixed left-0 top-0 z-[61] h-dvh w-96 max-w-[94vw] overflow-y-auto overscroll-contain bg-white shadow-xl outline-none lg:hidden"
            >
              <div className="px-3 pb-4 sm:px-4">
                <div className="sticky top-0 z-10 flex items-center justify-between gap-1 border-b border-slate-200 bg-white py-2">
                  <h2 id="mobile-filters-heading" className="shrink-0 text-lg font-bold text-slate-900">{t('Filters')}</h2>
                  <button type="button" className="hub-action ml-auto px-2 text-sm" onClick={closeFilters} aria-label={t('View results')}>
                    <span className="min-[380px]:hidden">{t('Results')}</span><span className="hidden min-[380px]:inline">{t('View results')}</span>
                  </button>
                  <button
                    onClick={closeFilters}
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-slate-700 hover:bg-slate-100"
                    aria-label={t('Close filters')}
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <FilterSidebar
                  categories={categories}
                  barriers={barriers}
                  conditions={conditions}
                  lifeAreas={lifeAreas}
                  minRating={minRating}
                  ratingStars={ratingStars}
                  minPrice={minPrice}
                  maxPrice={maxPrice}
                  maxDistance={maxDistance}
                  connectionTypes={connectionTypes}
                  ageRanges={ageRanges}
                  specialTags={specialTags}
                  sourceTypes={sourceTypes}
                  onConnectionTypeToggle={handleConnectionTypeToggle}
                  onAgeRangeToggle={handleAgeRangeToggle}
                  onSpecialTagToggle={handleSpecialTagToggle}
                  onSourceTypeToggle={handleSourceTypeToggle}
                  activities={activities}
                  therapy={therapy}
                  onActivityToggle={handleActivityToggle}
                  onTherapyToggle={handleTherapyToggle}
                  onCategoryToggle={handleCategoryToggle}
                  onBarrierToggle={handleBarrierToggle}
                  onLifeAreaToggle={handleLifeAreaToggle}
                  onConditionsChange={handleConditionsChange}
                  onMinRatingChange={handleMinRatingChange}
                  onRatingStarsChange={handleRatingStarsChange}
                  onPriceChange={handlePriceChange}
                  onMaxDistanceChange={handleMaxDistanceChange}
                  onClearFilters={hasActiveFilters ? clearFilters : undefined}
                  place={nearInfo?.place}
                  signedIn={nearInfo?.signedIn}
                  tags={tags}
                  costType={costType}
                  online={online}
                  serviceAge={serviceAge}
                  country={country}
                  onTagToggle={handleTagToggle}
                  onCostTypeChange={handleCostTypeChange}
                  onOnlineChange={handleOnlineChange}
                  shortWait={shortWait}
                  onShortWaitChange={handleShortWaitChange}
                  onServiceAgeChange={handleServiceAgeChange}
                />
              </div>
            </aside>
          </>
        )}
      </main>

      <Footer />
    </div>
  )
}

export default function SearchPage() {
  const { t } = useLanguage()
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen flex-col">
          <Navbar />
          <main id="main-content" className="flex-1">
            <div className="hub-shell py-6">
              <p className="mb-4" role="status">{t('Loading services…')}</p>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {[...Array(6)].map((_, i) => (
                  <ResourceCardSkeleton key={i} />
                ))}
              </div>
            </div>
          </main>
          <Footer />
        </div>
      }
    >
      <SearchResults />
    </Suspense>
  )
}