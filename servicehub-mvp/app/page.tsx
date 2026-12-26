import { Suspense } from 'react'
import { cookies } from 'next/headers'
import { Fraunces } from 'next/font/google'
import { createClient } from '@/lib/supabase/server'
import Navbar from '@/components/layout/Navbar'
import Footer from '@/components/layout/Footer'
import { UiText } from '@/components/layout/Language'
import type { Phrase } from '@/lib/language'
import ResourceCard from '@/components/resources/ResourceCard'
import { HomeListSkeleton } from '@/components/ui/Skeleton'
import PreviewGrid from '@/components/ui/PreviewGrid'
import { homeLists, type HomeList } from '@/lib/homeLists'
import RecommendationResult from '@/components/agents/RecommendationResult'
import { orchestrator } from '@/lib/agents/orchestrator'
import { getUserBarriers, getProfile, getResources, getRatingsByResource, getResourceCategories, countShortWaits } from '@/lib/supabase/queries'
import type { UserRequest } from '@/lib/agents/orchestrator/types'
import { 
  getPopularResources, 
  getMostUsefulResources, 
  getAvoidancesResources,
  getHighestRatedByCategory,
  getLocationResources,
  getCheapestResources,
  getRecommendedResources
} from '@/lib/resources/recommendations'
import { isSelfListing, SELF_LISTING_SLACK } from '@/lib/resources/selfListing'
import DiscoveryCard from '@/components/agents/DiscoveryCard'
import DiscoveryIntro from '@/components/home/DiscoveryIntro'
import SectionCarousel from '@/components/ui/SectionCarousel'
import SetLocationPrompt from '@/components/resources/SetLocationPrompt'
import PersonalizedBanner from '@/components/agents/PersonalizedBanner'
import ForYou from '@/components/home/ForYou'
import ParentHome from '@/components/home/ParentHome'
import ViewSwitch from '@/components/layout/ViewSwitch'
import { VIEW_COOKIE, cleanView } from '@/lib/parentView'
import type { Location } from '@/types/database'
import Link from 'next/link'
import {
  Search,
  Users,
  AlertTriangle,
  MapPin,
  Star,
  ChevronRight,
} from 'lucide-react'

const displayFont = Fraunces({
  subsets: ['latin'], display: 'swap', variable: '--font-display',
  axes: ['opsz', 'SOFT'], fallback: ['Georgia', 'Times New Roman', 'serif'],
})

function EmptyCollection({ message }: { message: Phrase }) {
  return <p className="py-4"><UiText text={message} /> <Link href="/search" className="font-bold text-indigo-800 underline"><UiText text="Browse all services" /></Link></p>
}

async function RecommendedSection() {
  const supabase = createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  // Show section even without user - will show general recommendations
  if (!user) {
    // Show general popular resources instead of personalized recommendations
    try {
      const popularResources = await getPopularResources(8)
      if (popularResources && popularResources.length > 0) {
        // Popular, not matched to anyone: no match score or confidence.
        return (
          <section className="mb-12" aria-labelledby="recommended-heading">
            {/* The loader can return newest listings without any reviews. */}
            <RecommendationResult
              resources={popularResources}
              title="Places to explore"
              subtitle="Sign in to see places matched to you."
              showConfidence={false}
              showExplanations={false}
              showSynthesis={false}
            />
          </section>
        )
      }
    } catch (error) {
      console.error('Error loading popular resources:', error)
    }
    return <EmptyCollection message="No suggestions to show right now." />
  }

  try {
    // Get user barriers
    const userBarriers = await getUserBarriers(user.id)
    if (userBarriers.length === 0) {
      // Show section even if no barriers, with a message
      return (
        <section className="mb-12" aria-labelledby="recommended-heading">
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-6">
            <div className="flex items-center gap-3 mb-2">
              <Search className="h-5 w-5 text-indigo-700" aria-hidden="true" />
              <h2 id="recommended-heading" className="text-2xl font-bold text-gray-900">
                <UiText text="Places matched to you" />
              </h2>
            </div>
            <p className="text-sm text-gray-600">
              <UiText text="Add a topic to" /> <Link href="/profile" className="underline"><UiText text="your profile" /></Link>{' '}
              <UiText text="to see places rated by people who share it." />
            </p>
          </div>
        </section>
      )
    }

    // Convert to agent input format
    const barriers = userBarriers.map((b) => ({
      category: b.barrier_category,
      type: b.barrier_type,
      severity: b.severity || undefined,
      notes: b.notes || undefined,
    }))

    // Get user location from profile
    const profile = await getProfile(user.id)
    const location = (profile?.location as Location) || undefined
    // No coordinates means "near you" cannot work. 0,0 counts as none:
    // ResourceHub onboarding writes it when geocoding fails.
    const hasCoords = Boolean(location?.lat && location?.lng)

    // Use orchestrator to coordinate agents
    const userRequest: UserRequest = {
      userId: user.id,
      requestType: 'recommendations',
      context: {
        location,
      },
      barriers,
    }

    let orchestrationResult
    let recommendationOutput: any = null
    let synthesis: any = null

    try {
      orchestrationResult = await orchestrator.handleRequest(userRequest)
      recommendationOutput = orchestrationResult.agentOutputs.RecommendationAgent as any
      synthesis = orchestrationResult.metadata?.synthesis
    } catch (orchestratorError) {
      console.error('Orchestrator error, using fallback:', orchestratorError)
      // Continue to fallback logic below
    }

    // Fallback: If agent returns no recommendations, use simple recommendation algorithm
    let finalResources: any[] = []
    let finalExplanations: string[] = []
    let finalConfidence: number | undefined
    let finalSynthesisExplanation: string | undefined = undefined
    let finalAgentContributions: any[] | undefined = undefined
    let finalMemory: { runCount: number; lastTopResources: string[] } | null = null

    // Helper to format barrier types for display
    const formatBarrierType = (type: string) => {
      return type
        .split('_')
        .map(word => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ')
    }

    const barrierTypesFormatted = barriers.map(b => formatBarrierType(b.type))
    const barrierTypesList = barrierTypesFormatted.length > 0 
      ? barrierTypesFormatted.slice(0, 3).join(', ') + (barrierTypesFormatted.length > 3 ? ', and more' : '')
      : 'your profile'

    // Only the agent's own list carries a match score, a confidence and the
    // agents' notes. The fallbacks below used to invent all three, and gave
    // places with no reviews random star ratings and review counts. They now
    // say only what is true (Riipen Labs, Group 8: "personalization claims
    // match what the product can actually deliver").
    let fromAgent = false
    // Fallback lists can include unrated listings and are not location-filtered.
    let title = 'Places to explore'
    let subtitle = 'These can be in any city.'
    if (recommendationOutput?.resources && recommendationOutput.resources.length > 0) {
      fromAgent = true
      // A missing match or confidence is not a percentage. Never infer it
      // from a star rating or substitute an arbitrary minimum.
      finalResources = recommendationOutput.resources.map((resource: any) => ({
        ...resource,
        score: Number.isFinite(resource.score) && resource.score >= 0 && resource.score <= 100 ? resource.score : undefined,
      }))
      finalExplanations = recommendationOutput.explanations || []
      const confidence = synthesis?.confidence ?? recommendationOutput.confidence
      if (Number.isFinite(confidence) && confidence >= 0 && confidence <= 100) finalConfidence = confidence
      finalSynthesisExplanation = synthesis?.explanation || orchestrationResult?.explanation
      finalAgentContributions = synthesis?.agentContributions
      finalMemory = recommendationOutput.memory || null
      // Matched only when ratings from people with similar norms are behind
      // it. The cold start ('ratings') goes by distance and community rating.
      if (recommendationOutput.basis === 'ratings') {
        subtitle = hasCoords ? 'Sorted with AI by distance and available ratings.' : 'Sorted with AI using available ratings. These can be in any city.'
      } else if (recommendationOutput.basis === 'similar_people') {
        if (hasCoords) title = 'Places matched to you'
        subtitle = `AI suggestions based on ratings from people with similar needs. ${hasCoords ? 'Nearby places come first.' : 'These can be in any city.'}`
      } else {
        subtitle = 'AI suggestions from ResourceHub.'
      }
    } else {
      // Fallback: places rated by people who share these norms, then what is
      // popular, then any places.
      console.log('Agent returned no recommendations, using fallback algorithm...')
      try {
        const fallbackResources = await getRecommendedResources(user.id, 8)

        if (fallbackResources && fallbackResources.length > 0) {
          finalResources = fallbackResources
          subtitle = 'Rated highly by people with similar needs. These can be in any city.'
          finalExplanations = finalResources.map((resource: any) => {
            const parts: string[] = [
              `Based on those who matched your Diagnostics profile (${barrierTypesList})`,
            ]
            if (resource.similarUsers > 0) {
              parts.push(
                `rated highly by ${resource.similarUsers} similar ${resource.similarUsers === 1 ? 'person' : 'people'}`
              )
            }
            if (resource.averageRating >= 4) {
              parts.push(`${resource.averageRating.toFixed(1)}★ average`)
            }
            return parts.join(' • ')
          })
          finalSynthesisExplanation = `These were rated highly by people with similar norms (${barrierTypesList}).`
        } else {
          const popularResources = await getPopularResources(8)
          if (popularResources && popularResources.length > 0) {
            finalResources = popularResources
            finalSynthesisExplanation = 'These are general listings, not matches to your profile.'
          } else {
            // Not Autinerary's own listing (lib/resources/selfListing.ts).
            const anyResources = await getResources({ status: 'approved', limit: 8 + SELF_LISTING_SLACK })
            finalResources = (anyResources || []).filter((r) => !isSelfListing(r)).slice(0, 8)
            finalExplanations = finalResources.map(() => 'From ResourceHub')
            finalSynthesisExplanation = `Nothing has been rated for your norms (${barrierTypesList}) yet. These are places in ResourceHub to start with.`
            title = 'Places in ResourceHub'
          }
        }
      } catch (fallbackError) {
        console.error('Fallback recommendation error:', fallbackError)
      }
    }

    // Always show the section, even if no recommendations yet
    // RecommendationResult component handles empty state
    return (
      <section className="mb-12" aria-labelledby="recommended-heading">
        {!hasCoords && <SetLocationPrompt />}
        {/* Without coordinates, none of the agent's framing (confidence, its
            summary, its past sessions, what each agent did): the heading and
            the line under it say what the places are. */}
        <RecommendationResult
          resources={finalResources}
          title={title}
          subtitle={subtitle}
          explanations={finalExplanations}
          confidence={finalConfidence}
          showConfidence={fromAgent && hasCoords && finalConfidence !== undefined}
          showExplanations={true}
          synthesisExplanation={
            hasCoords || !fromAgent ? finalSynthesisExplanation || orchestrationResult?.explanation : undefined
          }
          agentContributions={fromAgent && hasCoords ? finalAgentContributions || synthesis?.agentContributions : undefined}
          showSynthesis={true}
          memory={hasCoords ? finalMemory : null}
        />
      </section>
    )
  } catch (error) {
    console.error('Error generating agent recommendations:', error)
    // Show error state instead of returning null
    return (
      <section className="mb-12" aria-labelledby="recommended-heading">
        <div className="bg-red-50 border border-red-200 rounded-lg p-6">
          <div className="flex items-center gap-3 mb-2">
            <AlertTriangle className="h-5 w-5 text-red-700" aria-hidden="true" />
            <h2 id="recommended-heading" className="text-2xl font-bold text-gray-900">
              <UiText text="Places to explore" />
            </h2>
          </div>
          <p className="text-sm text-red-600">
            <UiText text="Unable to load recommendations at this time. Please try again later." />
          </p>
        </div>
      </section>
    )
  }
}

async function HighestRatingsSection() {
  // Only services that have ratings (getPopularResources falls back to the newest listings when nothing is rated at
  // all, which belongs under "Recommended", not under "Highest Ratings"). Ratings of test and made-up accounts are left
  // out (STEP 99), so for now few services have enough; with none, no heading over nothing.
  const popular = (await getPopularResources(4)).filter((resource: any) => (resource.ratingCount || 0) > 0)

  if (popular.length === 0) {
    return <EmptyCollection message="There aren’t enough reviews for this list yet." />
  }

  return (
    <section className="mb-12" aria-labelledby="highest-ratings-heading">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center">
          <Star className="w-6 h-6 text-yellow-600 mr-2" aria-hidden="true" />
          <h2 id="highest-ratings-heading" className="text-2xl font-bold text-gray-900">
            <UiText text="Highest Ratings" />
          </h2>
        </div>
        {/* Sort values the search page reads (decodeSortRules in app/search/page.tsx). "popular", "price" and
            "helpful" weren't, so these links opened an unsorted search (bug audit, 17 November 2026). */}
        <Link
          href="/search?sort=rating:desc"
          className="text-sm text-blue-600 hover:text-blue-700 font-medium focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 rounded"
        >
          <UiText text="See all, highest rated first" />
        </Link>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        {popular.map((resource: any) => (
          <ResourceCard
            key={resource.id}
            resource={resource}
            averageRating={resource.averageRating || 0}
            ratingCount={resource.ratingCount || 0}
            showBadges={true}
          />
        ))}
      </div>
    </section>
  )
}

async function HighestRatingsByCategorySection() {
  const allCategories = await getResourceCategories()
  const topCategories = allCategories.slice(0, 3) // Show top 3 categories

  // Only categories with services rated by enough people (STEP 99 left out test and made-up accounts' ratings); with
  // none, no heading over nothing.
  const lists = (
    await Promise.all(topCategories.map(async (category) => ({ category, resources: await getHighestRatedByCategory(category, 6) })))
  ).filter((list) => list.resources.length > 0)

  if (lists.length === 0) {
    return <EmptyCollection message="There aren’t enough reviews to compare categories yet." />
  }

  return (
    <section className="mb-12" aria-labelledby="highest-by-category-heading">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center">
          <Star className="w-6 h-6 text-yellow-600 mr-2" aria-hidden="true" />
          <h2 id="highest-by-category-heading" className="text-2xl font-bold text-gray-900">
            <UiText text="Highest Ratings by Category" />
          </h2>
        </div>
      </div>

      <div className="space-y-3">
        {lists.map(({ category, resources }, i) => (
          <details key={category} open={i === 0}>
            <summary className="cursor-pointer py-3 text-lg font-bold capitalize text-indigo-900">{category}</summary>
            <PreviewGrid more={`More in ${category}`}>
              {resources.map((resource: any) => (
                <ResourceCard key={resource.id} resource={resource} averageRating={resource.averageRating} ratingCount={resource.ratingCount} />
              ))}
            </PreviewGrid>
          </details>
        ))}
      </div>
    </section>
  )
}

async function AvoidancesSection() {
  const avoidances = await getAvoidancesResources(12)

  if (avoidances.length === 0) {
    return <EmptyCollection message="There are no listings to show here right now." />
  }

  return (
    <section className="mb-12" aria-labelledby="avoidances-heading">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center">
          <AlertTriangle className="w-6 h-6 text-red-600 mr-2" aria-hidden="true" />
          <h2 id="avoidances-heading" className="text-2xl font-bold text-gray-900">
            <UiText text="Resources to Avoid" />
          </h2>
        </div>
      </div>

      <div className="bg-red-50 border border-red-200 rounded-lg p-4 mb-6">
        <p className="text-sm text-red-800">
          <strong><UiText text="Note:" /></strong> <UiText text="These resources have consistently low ratings (1-2 stars) from multiple users. Review the reasons below before engaging." />
        </p>
      </div>

      <PreviewGrid more="More community concerns">
        {avoidances.map((resource: any) => (
          <div key={resource.id} className="min-w-0">
            <ResourceCard
              resource={resource}
              averageRating={resource.averageRating || 0}
              ratingCount={resource.ratingCount || 0}
              variant="list"
            />
            {resource.avoidReasons && resource.avoidReasons.length > 0 && (
              <div className="mt-4 pt-4 border-t border-gray-200">
                <h4 className="text-sm font-semibold text-gray-900 mb-2"><UiText text="Reasons to Avoid:" /></h4>
                <ul className="space-y-1">
                  {resource.avoidReasons.slice(0, 3).map((reason: string, idx: number) => (
                    <li key={idx} className="text-sm text-gray-600 flex items-start">
                      <span className="text-red-500 mr-2">•</span>
                      <span className="line-clamp-2">{reason}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ))}
      </PreviewGrid>
    </section>
  )
}

async function CheapestSection() {
  const cheapest = await getCheapestResources(3)

  if (cheapest.length === 0) {
    return <EmptyCollection message="No paid listings to show right now." />
  }

  return (
    <section id="cheapest" aria-labelledby="cheapest-heading">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="cheapest-heading" className="sr-only">
            <UiText text="Lowest prices" />
          </h2>
          <p className="text-sm text-slate-700">
            <UiText text="Paid listings, lowest price first." />
          </p>
        </div>
        <Link
          href="/search?sort=cost:asc"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 hover:text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <UiText text="See all" />
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cheapest.map((resource: any) => (
          <ResourceCard
            key={resource.id}
            resource={resource}
            averageRating={resource.averageRating || 0}
            ratingCount={resource.ratingCount || 0}
          />
        ))}
      </div>
    </section>
  )
}

async function LocationCollectionsSection() {
  const supabase = createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  // Location-based resources require user profile, so skip if no user
  if (!user) {
    return null
  }

  const profile = await getProfile(user.id)
  const userLocation = (profile?.location as Location) || undefined

  if (!userLocation?.lat || !userLocation?.lng) {
    return <><SetLocationPrompt /><EmptyCollection message="A location is needed for nearby results." /></>
  }

  const locationResources = await getLocationResources(userLocation, 6)

  if (locationResources.length === 0) {
    return <EmptyCollection message="No nearby collections to show right now." />
  }
  const placeName = [userLocation.city, userLocation.province].filter(Boolean).join(', ')

  return (
    <section className="mb-12" aria-labelledby="location-collections-heading">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center">
          <MapPin className="w-6 h-6 text-blue-600 mr-2" aria-hidden="true" />
          <h2 id="location-collections-heading" className="text-2xl font-bold text-gray-900">
            {placeName ? <UiText text="Near {place}" values={{ place: placeName }} /> : <UiText text="In Your Location" />}
          </h2>
        </div>
        <Link
          href="/search"
          className="text-sm text-blue-600 hover:text-blue-700 font-medium focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 rounded"
        >
          <UiText text="See everything near you" />
        </Link>
      </div>

      <div className="space-y-3">
        {locationResources.map(({ category, resources }, i) => (
          <details key={category} open={i === 0}>
            <summary className="cursor-pointer py-3 text-lg font-bold capitalize text-indigo-900">{category}</summary>
            <PreviewGrid more={`More in ${category}`}>
              {resources.map((resource: any) => (
                <ResourceCard
                  key={resource.id}
                  resource={resource}
                  averageRating={resource.averageRating || 0}
                  ratingCount={resource.ratingCount || 0}
                  distance={resource.distance}
                />
              ))}
            </PreviewGrid>
          </details>
        ))}
      </div>
    </section>
  )
}

async function QualityListsSection() {
  // The query can fall back to new, unreviewed listings.
  const mostUseful = (await getMostUsefulResources(3)).filter(r => 'helpfulCount' in r && Number(r.helpfulCount) > 0)

  if (mostUseful.length === 0) {
    return <EmptyCollection message="No reviews have been marked helpful yet." />
  }

  return (
    <section id="quality-lists" aria-labelledby="quality-lists-heading">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="quality-lists-heading" className="sr-only">
            <UiText text="Helpful reviews" />
          </h2>
          <p className="text-sm text-slate-700">
            <UiText text="Reviews readers found helpful." />
          </p>
        </div>
        <Link
          href="/search?sort=reviews:desc"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 hover:text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <UiText text="See all" />
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {mostUseful.map((resource: any) => (
          <ResourceCard
            key={resource.id}
            resource={resource}
            averageRating={resource.averageRating}
            ratingCount={resource.ratingCount}
            variant="grid"
          />
        ))}
      </div>
    </section>
  )
}

async function RecentlyAddedSection() {
  const recentlyAdded = await getResources({ status: 'approved', limit: 3 })
  if (!recentlyAdded.length) {
    return <EmptyCollection message="No recent listings to show right now." />
  }

  // Get ratings for each resource
  const resourcesWithRatings = await Promise.all(
    recentlyAdded.map(async (resource) => {
      const ratings = await getRatingsByResource(resource.id)
      const averageRating =
        ratings.length > 0
          ? ratings.reduce((sum, r) => sum + r.overall_score, 0) / ratings.length
          : 0
      return {
        ...resource,
        averageRating,
        ratingCount: ratings.length,
      }
    })
  )

  return (
    <section id="recently-added" aria-labelledby="recently-added-heading">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="recently-added-heading" className="sr-only">
            <UiText text="Recently added" />
          </h2>
          <p className="text-sm text-slate-700">
            <UiText text="New places and services." />
          </p>
        </div>
        <Link
          href="/search?sort=newest"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 hover:text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <UiText text="See all" />
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {resourcesWithRatings.map((resource: any) => (
          <ResourceCard
            key={resource.id}
            resource={resource}
            averageRating={resource.averageRating}
            ratingCount={resource.ratingCount}
            variant="grid"
          />
        ))}
      </div>
    </section>
  )
}

async function ClustersProfilesSection() {
  try {
    const supabase = createClient()

    // Try to get cached patterns first
    const { data: cachedPatterns } = await supabase
      .from('pattern_discoveries')
      .select('*')
      .order('discovered_at', { ascending: false })
      .limit(6)

    if (!cachedPatterns || cachedPatterns.length === 0) {
      return <EmptyCollection message="No community patterns to show yet." />
    }

    return (
      <section className="mb-12" aria-labelledby="clusters-heading">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center">
            <Users className="mr-2 h-5 w-5 text-indigo-700" aria-hidden="true" />
            <h2 id="clusters-heading" className="text-2xl font-bold text-gray-900">
              <UiText text="Clusters & Profiles" />
            </h2>
          </div>
          <Link
            href="/search"
            className="text-sm text-blue-600 hover:text-blue-700 font-medium focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 rounded"
          >
            <UiText text="Explore patterns" />
          </Link>
        </div>

        <PreviewGrid more="More community patterns">
          {cachedPatterns.map((pattern) => (
            <DiscoveryCard key={pattern.id} pattern={pattern} />
          ))}
        </PreviewGrid>
      </section>
    )
  } catch (error) {
    console.error('Error loading patterns:', error)
    return <EmptyCollection message="Community patterns couldn’t load." />
  }
}

/** Keep optional feeds out of the initial page, including their queries and
 * loading placeholders. Do not run the recommendation agents just to hide them. */
function SelectedCollection({ id }: { id: HomeList['id'] }) {
  switch (id) {
    case 'matches': return <><ForYou /><PersonalizedBanner /></>
    case 'recent': return <RecentlyAddedSection />
    case 'prices': return <CheapestSection />
    case 'helpful': return <QualityListsSection />
    case 'explore': return <RecommendedSection />
    case 'ratings': return <HighestRatingsSection />
    case 'categories': return <HighestRatingsByCategorySection />
    case 'concerns': return <AvoidancesSection />
    case 'nearby': return <LocationCollectionsSection />
    case 'patterns': return <ClustersProfilesSection />
  }
}

export default async function Home({ searchParams }: { searchParams?: { collection?: string | string[] } }) {
  const supabase = createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  // Note: Onboarding check is handled by middleware.ts
  // No need to check here to avoid redundant database queries

  const userName = user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'there'
  const shortWaits = await countShortWaits()
  // The parent view (lib/parentView.ts): a shorter home page for a parent, from the cookie that signing in sets.
  // "all" is a parent who chose to see everything: the usual page, with the way back.
  const view = user ? cleanView(cookies().get(VIEW_COOKIE)?.value) : null
  const lists = homeLists(Boolean(user), searchParams?.collection)

  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />

      <main id="main-content" className={`${displayFont.variable} flex-1`} role="main">
        {view === 'parent' ? (
          <ParentHome userName={userName} shortWaits={shortWaits} />
        ) : (
        <>
        {view === 'all' && (
          <div className="border-b border-indigo-200 bg-indigo-50 px-4 py-2 text-center text-sm text-indigo-950" data-all-view-note>
            <UiText text="You’re seeing all of ResourceHub." />{' '}
            <ViewSwitch to="parent" className="font-semibold underline underline-offset-2">
              <UiText text="Back to the parent view" />
            </ViewSwitch>
          </div>
        )}
        <DiscoveryIntro name={user ? userName : undefined} shortWaits={shortWaits} />

        <div className="hub-shell pb-8 pt-2">
          <SectionCarousel {...lists} />
          <section className="pt-3" aria-labelledby="active-list-label" data-collection={lists.active.id}>
            <span className="sr-only" id="active-list-label"><UiText text={lists.active.title} /></span>
            <Suspense key={lists.active.id} fallback={<HomeListSkeleton />}>
              <SelectedCollection id={lists.active.id} />
            </Suspense>
          </section>
        </div>
        </>
        )}

      </main>

      <Footer />
    </div>
  )
}
