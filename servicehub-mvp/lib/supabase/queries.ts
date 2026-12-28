import { provinceKey } from '@/lib/places/province'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from './server'
import type { Database, Profile, ReviewerProfile, Resource, Rating, UserBarrier, SavedResource, Location, ContactInfo, BarrierScores } from '@/types/database'
import { lifeAreaKeywords } from '@/lib/search/lifeAreas'
import { conditionStems } from '@/lib/search/conditions'
import { SHORT_WAITS } from '@/lib/waits'
import { sharedCache, cacheKey } from '@/lib/cache/shared'
import { searchWords, cleanTerm, inNameDescriptionOrCategory, orIlikeValue } from '@/lib/search/words'
import {
  anySupport, combinedFilter, eventEnded, eventKinds, isNamed, matchesListing, missingNeeds, needScore, needWords, placeScope, supportGroups, supportNeeds, venueCategories, type Need, type Scope,
} from '@/lib/search/support'
import { borderStates, countiesIn, listingPlace, sameArea, stateOfBigCity } from '@/lib/search/worldPlace.js'
import { towns } from '@/lib/search/townsHere'
import type { Kind } from '@/lib/search/plan'
import { plainKey } from '@/lib/search/otherWords.js'
import { knownPrice } from '@/lib/listingCost.js'
import { weightFor, RELATIONSHIP_ORDER, type Relationship } from '@/lib/trust/relationship'
import { teamStates, type TeamState } from '@/lib/team'
import { createAdminClient } from './admin'
import { loadRaterContext, MIN_BREAKDOWN_GROUP, type RaterContext } from '@/lib/ratings/raterContext'
import { heldForReview } from '@/lib/moderation/queue'

type SupabaseLike = SupabaseClient<any, any, any>

/** Every list but a search in the US. Its government's list of health centers (scripts/import-health-centers.mjs) is
 * 16,500 places, half as many again as all the others, and no use to anybody elsewhere. */
export const notHealthCenters = 'source_type.is.null,source_type.neq.open_data'
/** Whether health centers in the US can be near this point. Windsor's nearest are across the border, in Detroit. */
export const nearHealthCenters = (at: { lat: number; lng: number }) => towns.at(at.lat, at.lng)?.country !== 'CA'

// ==================== Profile Queries ====================

export async function getProfile(userId: string): Promise<Profile | null> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .single()

  if (error) {
    console.error('Error fetching profile:', error)
    return null
  }

  return data
}

/**
 * The name and role a public review shows, for each reviewer the viewer may
 * read. Nothing else leaves the database: the reviews API used to attach the
 * whole profile row from getProfile, so email and location went out with it
 * (Riipen Labs, Group 34). Runs with the viewer's own session, so a profile
 * RLS hides from them is simply missing and the review reads "Anonymous", as
 * before. Since STEP 64 people read only their own row of profiles; other
 * people's public fields come from the public_profiles view, for the same
 * rows as before. Before STEP 64 the view doesn't exist and this falls back.
 */
export async function getReviewerProfiles(
  userIds: string[]
): Promise<Map<string, ReviewerProfile>> {
  const out = new Map<string, ReviewerProfile>()
  const ids = Array.from(new Set(userIds.filter(Boolean)))
  if (ids.length === 0) return out

  const supabase = createClient()
  let { data, error } = await supabase
    .from('public_profiles')
    .select('id, full_name, role')
    .in('id', ids)
  if (error && /public_profiles|does not exist|could not find/i.test(error.message || '')) {
    ;({ data, error } = await supabase.from('profiles').select('id, full_name, role').in('id', ids))
  }

  if (error) {
    console.error('Error fetching reviewer profiles:', error)
    return out
  }

  for (const p of (data ?? []) as Array<{ id: string } & ReviewerProfile>) {
    out.set(p.id, { full_name: p.full_name, role: p.role })
  }
  return out
}

export async function createProfile(profile: {
  id: string
  email?: string
  full_name?: string
  role?: Profile['role']
  location?: Location
}): Promise<Profile | null> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from('profiles')
    .insert(profile)
    .select()
    .single()

  if (error) {
    console.error('Error creating profile:', error)
    return null
  }

  return data
}

export async function updateProfile(userId: string, updates: Partial<Profile>): Promise<Profile | null> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from('profiles')
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq('id', userId)
    .select()
    .single()

  if (error) {
    console.error('Error updating profile:', error)
    return null
  }

  return data
}

// ==================== User Barriers Queries ====================

/**
 * Fetch user barriers. When called from a context outside the owning user's
 * session (cron, admin batch jobs), pass a service-role `client` so RLS does
 * not silently return an empty list.
 */
export async function getUserBarriers(userId: string, client?: SupabaseLike): Promise<UserBarrier[]> {
  const supabase = client ?? createClient()
  const { data, error } = await supabase
    .from('user_barriers')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })

  if (error) {
    console.error('Error fetching user barriers:', error)
    return []
  }

  return data || []
}

export async function addUserBarrier(barrier: {
  user_id: string
  barrier_category: string
  barrier_type: string
  severity?: number
  notes?: string
  /** How this person relates to the norm — drives rating weight (Odosa). */
  relationship?: string
  /** TRUE only when explicitly chosen; undeclared shows no badge. */
  relationship_declared?: boolean
}): Promise<UserBarrier | null> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from('user_barriers')
    .insert(barrier)
    .select()
    .single()

  if (error) {
    console.error('Error adding user barrier:', error)
    return null
  }

  // Regenerate user embedding in background after barrier update
  // Uncomment to enable automatic embedding regeneration:
  // import { generateUserEmbeddingJob } from '@/lib/embeddings/background-jobs'
  // generateUserEmbeddingJob(barrier.user_id).catch(console.error)

  return data
}

export async function deleteUserBarrier(barrierId: string): Promise<boolean> {
  const supabase = createClient()
  const { error } = await supabase
    .from('user_barriers')
    .delete()
    .eq('id', barrierId)

  if (error) {
    console.error('Error deleting user barrier:', error)
    return false
  }

  return true
}

// ==================== Resource Queries ====================

export async function getResources(filters?: {
  status?: Resource['status']
  category?: string
  /** Words in the name or description (the admin list's search box). */
  search?: string
  limit?: number
  offset?: number
}, client?: SupabaseLike): Promise<Resource[]> {
  // Pass the admin client for lists that must see every listing (the admin
  // area, after its admin check); otherwise the person's own session.
  const supabase = client ?? createClient()
  let query = supabase
    .from('resources')
    .select('*')
    .order('created_at', { ascending: false })
  if (!client) query = query.or(notHealthCenters)

  if (filters?.status) {
    query = query.eq('status', filters.status)
  }

  if (filters?.category) {
    query = query.eq('category', filters.category)
  }

  // The search box used to be ignored (bug audit, 17 November 2026, item 33).
  const search = filters?.search?.trim().slice(0, 200)
  if (search) {
    const like = orIlikeValue(search)
    query = query.or(`name.ilike.${like},description.ilike.${like}`)
  }

  if (filters?.limit) {
    query = query.limit(filters.limit)
  }

  if (filters?.offset) {
    query = query.range(filters.offset, filters.offset + (filters.limit || 10) - 1)
  }

  const { data, error } = await query

  if (error) {
    console.error('Error fetching resources:', error)
    return []
  }

  return data || []
}

export async function getResourceById(resourceId: string): Promise<Resource | null> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from('resources')
    .select('*')
    .eq('id', resourceId)
    .single()

  if (error) {
    console.error('Error fetching resource:', error)
    return null
  }

  return data
}

/**
 * A new listing from a signed-in person, saved with their own session and
 * always as pending: since STEP 105 people may only add pending listings that
 * aren't "Autinerary's Own" (bug audit, 17 November 2026, item 4). Approving
 * one is the server's job (app/api/resources/new, with the admin client).
 * It is not put in the moderation queue here; the route does that, with what
 * the validation agent found.
 */
export async function createResource(resource: {
  name: string
  description?: string
  category: string
  location?: Location
  contact_info?: ContactInfo
  price?: number | null
  image_url?: string
  submitted_by: string
}): Promise<Resource | null> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from('resources')
    .insert({ ...resource, status: 'pending' })
    .select()
    .single()

  if (error) {
    console.error('Error creating resource:', error)
    return null
  }

  return data
}

export async function updateResource(resourceId: string, updates: Partial<Resource>): Promise<Resource | null> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from('resources')
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq('id', resourceId)
    .select()
    .single()

  if (error) {
    console.error('Error updating resource:', error)
    return null
  }

  return data
}

/**
 * Get resource with aggregated rating data and statistics
 */
export type AreaAverages = { [area: string]: { average: number; count: number } }

/** Nested Rating Breakdown: area ratings grouped by rater diagnostic + level. */
export interface DiagnosticBreakdown {
  feature: string // rater diagnostic (barrier_type), e.g. 'autism'
  count: number // ratings from raters with this feature
  average: number // their overall stars
  areas: AreaAverages // area averages across all levels of this feature
  levels: Array<{ level: number; count: number; average: number; areas: AreaAverages }> // severity 1-5
}

/** How a resource's ratings break down by the rater's relationship to the norm.
 *  Shown openly so readers can judge the mix themselves (Odosa). */
export interface RelationshipMix {
  relationship: Relationship
  count: number
  average: number
}

/** Rating group: how one organisation's members rate a resource (Odosa). */
export interface OrgBreakdown {
  orgId: string
  name: string
  slug: string
  count: number
  average: number
  areas: AreaAverages
}

export interface ResourceDetail extends Resource {
  averageRating: number
  ratingCount: number
  ratingDistribution: { [key: number]: number } // { 5: 10, 4: 5, ... }
  barrierScores: { [barrier: string]: { average: number; count: number } }
  diagnosticBreakdown?: DiagnosticBreakdown[]
  orgBreakdown?: OrgBreakdown[]
  relationshipMix?: RelationshipMix[]
  weightedRating?: number
  userRating?: Rating | null // Current user's rating if logged in
  isSaved?: boolean // Whether current user has saved this resource
  teamState?: TeamState // Where it is on their team (lib/team.ts)
  recommendedByAutismCommunity?: boolean // If highly rated by users with autism barriers
}

export async function getResourceDetail(resourceId: string, userId?: string): Promise<ResourceDetail | null> {
  const supabase = createClient()

  // Get resource
  const { data: resource, error } = await supabase
    .from('resources')
    .select('*')
    .eq('id', resourceId)
    .single()

  if (error || !resource) {
    return null
  }

  // Get all ratings for this resource: the public fields only. Who the
  // raters are (their norms, relationships and groups) is read below, on the
  // server, and only aggregates leave it (bug audit, 17 November 2026, item 2).
  const { data: ratingRows } = await supabase
    .from('ratings')
    .select(RATING_COLUMNS)
    .eq('resource_id', resourceId)
  // A rating flagged by the validation agent waits for a moderator before it
  // counts (item 25); its author still sees their own.
  const held = await heldForReview('rating', (ratingRows || []).map((r: any) => r.id))
  const ratings = ((ratingRows || []) as unknown as Rating[]).filter((r) => !held.has(r.id) || (!!userId && r.user_id === userId))
  const raters = await loadRaterContext('ratings', ratings.map((r) => r.id))
  const raterOf = (r: Rating): RaterContext =>
    raters.get(r.id) || { diagnostics: {}, relationships: {}, orgIds: [], connectionTypes: [] }

  const ratingCount = ratings?.length || 0
  const averageRating =
    ratingCount > 0
      ? ratings!.reduce((sum, r) => sum + r.overall_score, 0) / ratingCount
      : 0

  // Calculate rating distribution
  const ratingDistribution: { [key: number]: number } = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  if (ratings) {
    for (const rating of ratings) {
      ratingDistribution[rating.overall_score] =
        (ratingDistribution[rating.overall_score] || 0) + 1
    }
  }

  // Calculate barrier scores
  const barrierScores: { [barrier: string]: { sum: number; count: number } } = {}
  if (ratings) {
    for (const rating of ratings) {
      if (rating.barrier_scores) {
        const scores = rating.barrier_scores as BarrierScores
        for (const [barrier, score] of Object.entries(scores)) {
          if (typeof score === 'number') {
            if (!barrierScores[barrier]) {
              barrierScores[barrier] = { sum: 0, count: 0 }
            }
            barrierScores[barrier].sum += score
            barrierScores[barrier].count += 1
          }
        }
      }
    }
  }

  // Convert barrier scores to averages
  const barrierAverages: { [barrier: string]: { average: number; count: number } } = {}
  for (const [barrier, data] of Object.entries(barrierScores)) {
    barrierAverages[barrier] = {
      average: data.count > 0 ? data.sum / data.count : 0,
      count: data.count,
    }
  }

  // Nested breakdown (Odosa): area ratings grouped by the RATER's diagnostic
  // feature + severity level (from rater_diagnostics denormalized on each
  // rating). Each area (sensory, mobility…) appears both under a feature/level
  // and in the general barrierAverages above.
  const featureAgg: Record<string, {
    count: number
    stars: number
    areas: Record<string, { sum: number; count: number }>
    levels: Record<number, { count: number; stars: number; areas: Record<string, { sum: number; count: number }> }>
  }> = {}
  if (ratings) {
    for (const rating of ratings) {
      const diags = raterOf(rating).diagnostics as Record<string, unknown>
      const scores = (rating.barrier_scores || {}) as BarrierScores
      const dims = Object.entries(scores).filter(([, s]) => typeof s === 'number') as [string, number][]
      for (const [feature, rawSev] of Object.entries(diags)) {
        const sev = typeof rawSev === 'number' ? Math.max(1, Math.min(5, Math.round(rawSev))) : 0
        const f = (featureAgg[feature] ||= { count: 0, stars: 0, areas: {}, levels: {} })
        f.count += 1
        f.stars += rating.overall_score
        const lvl = (f.levels[sev] ||= { count: 0, stars: 0, areas: {} })
        lvl.count += 1
        lvl.stars += rating.overall_score
        for (const [dim, score] of dims) {
          ;(f.areas[dim] ||= { sum: 0, count: 0 })
          f.areas[dim].sum += score
          f.areas[dim].count += 1
          ;(lvl.areas[dim] ||= { sum: 0, count: 0 })
          lvl.areas[dim].sum += score
          lvl.areas[dim].count += 1
        }
      }
    }
  }
  const toAvg = (m: Record<string, { sum: number; count: number }>) => {
    const out: Record<string, { average: number; count: number }> = {}
    for (const [k, v] of Object.entries(m)) out[k] = { average: v.count ? v.sum / v.count : 0, count: v.count }
    return out
  }
  // Small groups are left out (MIN_BREAKDOWN_GROUP): a group of one would say
  // which named reviewer has which norm.
  const diagnosticBreakdown = Object.entries(featureAgg)
    .filter(([, f]) => f.count >= MIN_BREAKDOWN_GROUP)
    .map(([feature, f]) => ({
      feature,
      count: f.count,
      average: f.count ? f.stars / f.count : 0,
      areas: toAvg(f.areas),
      levels: Object.entries(f.levels)
        .filter(([, l]) => l.count >= MIN_BREAKDOWN_GROUP)
        .map(([lvl, l]) => ({ level: Number(lvl), count: l.count, average: l.count ? l.stars / l.count : 0, areas: toAvg(l.areas) }))
        .sort((a, b) => a.level - b.level),
    }))
    .sort((a, b) => b.count - a.count)

  // Rating groups (Odosa): the same shape, grouped by the rater's ORGANISATION
  // instead of their diagnostic — "how this org's members rate this resource".
  // Org ids are snapshotted on each rating (rater_org_ids, read above with
  // the admin client), so no cross-user membership reads are needed. Only
  // admin-verified orgs are surfaced, so an unverified org can't present
  // itself as a trusted rating group.
  const orgAgg: Record<string, { sum: number; count: number; areas: Record<string, { sum: number; count: number }> }> = {}
  if (ratings) {
    for (const rating of ratings) {
      const orgIds: string[] = raterOf(rating).orgIds
      if (orgIds.length === 0) continue
      const scores = (rating.barrier_scores || {}) as BarrierScores
      const dims = Object.entries(scores).filter(([, sc]) => typeof sc === 'number') as [string, number][]
      for (const orgId of orgIds) {
        const o = (orgAgg[orgId] ||= { sum: 0, count: 0, areas: {} })
        o.sum += rating.overall_score
        o.count += 1
        for (const [dim, score] of dims) {
          ;(o.areas[dim] ||= { sum: 0, count: 0 })
          o.areas[dim].sum += score
          o.areas[dim].count += 1
        }
      }
    }
  }

  let orgBreakdown: OrgBreakdown[] = []
  const orgIdList = Object.keys(orgAgg).filter((id) => orgAgg[id].count >= MIN_BREAKDOWN_GROUP)
  if (orgIdList.length > 0) {
    const { data: orgRows } = await supabase
      .from('organizations')
      .select('id, name, slug, is_verified')
      .in('id', orgIdList)
      .eq('is_verified', true)
    orgBreakdown = (orgRows || [])
      .map((o: any) => {
        const agg = orgAgg[o.id]
        return {
          orgId: o.id,
          name: o.name,
          slug: o.slug,
          count: agg.count,
          average: agg.count ? agg.sum / agg.count : 0,
          areas: toAvg(agg.areas),
        }
      })
      .sort((a, b) => b.count - a.count)
  }

  // Relationship weighting (Odosa). We can't verify identity — documents are
  // forgeable and demanding proof would exclude undiagnosed people — so instead
  // every rating carries the rater's declared relationship to the norm, and we
  // weight by proximity: lived experience > family > professional > ally.
  // Nobody is excluded; the mix is just surfaced honestly.
  const relAgg: Record<string, { sum: number; count: number }> = {}
  let weightedSum = 0
  let weightTotal = 0
  if (ratings) {
    for (const rating of ratings) {
      const rels = raterOf(rating).relationships
      const values = Object.values(rels).filter((r) => typeof r === 'string')
      // A rater's strongest tie to any norm decides the weight — someone with
      // lived experience of one norm isn't demoted for also being an ally to
      // another.
      const best = values.length
        ? values.reduce((a, b) => (weightFor(b) > weightFor(a) ? b : a))
        : 'lived'
      const w = weightFor(best)
      weightedSum += rating.overall_score * w
      weightTotal += w
      const bucket = (relAgg[best] ||= { sum: 0, count: 0 })
      bucket.sum += rating.overall_score
      bucket.count += 1
    }
  }
  const weightedRating = weightTotal > 0 ? weightedSum / weightTotal : 0
  const relationshipMix: RelationshipMix[] = RELATIONSHIP_ORDER.filter((r) => relAgg[r] && relAgg[r].count >= MIN_BREAKDOWN_GROUP).map((r) => ({
    relationship: r,
    count: relAgg[r].count,
    average: relAgg[r].count ? relAgg[r].sum / relAgg[r].count : 0,
  }))

  // Get user's rating if logged in
  let userRating: Rating | null = null
  if (userId) {
    userRating = await getRatingByUserAndResource(resourceId, userId)
  }

  // Check if resource is saved, and where it is on the person's team
  // (lib/team.ts): unsaving a team member would take them off the team.
  let isSaved = false
  let teamState: TeamState = 'none'
  if (userId) {
    const { data: saved, error } = await supabase
      .from('saved_resources')
      .select('id')
      .eq('user_id', userId)
      .eq('resource_id', resourceId)
      .maybeSingle()
    isSaved = !error && !!saved
    if (isSaved) teamState = (await teamStates(supabase, userId, [resourceId]))[resourceId] || 'saved'
  }

  // Recommended by the autism community: at least 3 ratings from raters who
  // had autism among their norms when they rated, averaging 4 or more. From
  // the raters' snapshots (read on the server above); it used to read other
  // people's norms with the viewer's session, which only ever found their own.
  let recommendedByAutismCommunity = false
  if (ratings && ratings.length > 0) {
    const autismRatings = ratings.filter((r) =>
      Object.keys(raterOf(r).diagnostics).some((k) => k.trim().toLowerCase() === 'autism')
    )
    if (autismRatings.length >= 3) {
      const autismAverage =
        autismRatings.reduce((sum, r) => sum + r.overall_score, 0) / autismRatings.length
      recommendedByAutismCommunity = autismAverage >= 4.0
    }
  }

  return {
    ...resource,
    averageRating,
    ratingCount,
    ratingDistribution,
    barrierScores: barrierAverages,
    diagnosticBreakdown,
    orgBreakdown,
    relationshipMix,
    weightedRating,
    userRating: userRating || undefined,
    isSaved,
    teamState,
    recommendedByAutismCommunity,
  }
}

/**
 * Get similar resources (same category or nearby location)
 */
export async function getSimilarResources(
  resourceId: string,
  category?: string,
  location?: Location,
  limit: number = 6
): Promise<Resource[]> {
  const supabase = createClient()
  // A health center in the US is like the others in its town, not a doctor in Canada.
  const town = listingPlace(location)?.country === 'US' ? location?.city : undefined
  const others = () => {
    const query = supabase.from('resources').select('*').eq('status', 'approved').neq('id', resourceId)
    return (town ? query.eq('source_type', 'open_data').eq('location->>city', town) : query.or(notHealthCenters)).limit(limit)
  }

  // Prefer same category
  const { data: resources } = await (category ? others().eq('category', category) : others())

  if (!resources || resources.length === 0) {
    // Fallback: get any approved resources
    const { data: fallback } = await others()

    return fallback || []
  }

  return resources
}

// ==================== Rating Queries ====================

/**
 * The columns of a rating that may leave the server: what the review card,
 * the rating form and the counts use. Never `select('*')`: the rater_*
 * snapshot (the reviewer's norms, relationships and groups) is private and
 * read only through lib/ratings/raterContext.ts (bug audit, 17 November 2026,
 * item 2).
 */
export const RATING_COLUMNS = 'id, resource_id, user_id, overall_score, barrier_scores, comment, helpful_count, created_at'

/** A column the code asks for isn't there yet (wait_bucket before STEP 83). */
const columnMissing = (e: { code?: string; message?: string } | null | undefined) =>
  !!e && (e.code === '42703' || e.code === 'PGRST204' || /wait_bucket/.test(e.message || ''))

/**
 * A resource's ratings, newest first. A rating flagged by the validation
 * agent is left out until a moderator has looked at it (item 25), except for
 * its own author when `viewerId` is given.
 */
export async function getRatingsByResource(resourceId: string, viewerId?: string): Promise<Rating[]> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from('ratings')
    .select(RATING_COLUMNS)
    .eq('resource_id', resourceId)
    .order('created_at', { ascending: false })

  if (error) {
    console.error('Error fetching ratings:', error)
    return []
  }

  const rows = (data || []) as unknown as Rating[]
  if (rows.length === 0) return rows
  // Asked fresh for these ratings (not the 30-second shared list), so a rating flagged a moment ago is hidden at once.
  const held = await heldForReview('rating', rows.map((r) => r.id))
  return rows.filter((r) => !held.has(r.id) || (!!viewerId && r.user_id === viewerId))
}

/** The person's own rating of a resource (with how long they waited, after STEP 83), or null. */
export async function getRatingByUserAndResource(resourceId: string, userId: string): Promise<(Rating & { wait_bucket?: string | null }) | null> {
  const supabase = createClient()
  const read = (columns: string) =>
    supabase.from('ratings').select(columns).eq('resource_id', resourceId).eq('user_id', userId).maybeSingle()
  let { data, error } = await read(`${RATING_COLUMNS}, wait_bucket`)
  if (error && columnMissing(error)) ({ data, error } = await read(RATING_COLUMNS))

  if (error) {
    console.error('Error fetching rating:', error)
    return null
  }

  return (data as unknown as (Rating & { wait_bucket?: string | null }) | null) ?? null
}

type RatingWrite = {
  resource_id: string
  user_id: string
  overall_score: number
  barrier_scores?: BarrierScores
  comment?: string
  /** Rater's own diagnostics { barrier_type: severity 1-5 } — for the nested breakdown. */
  rater_diagnostics?: Record<string, number>
  /** Orgs the rater belonged to at rating time — powers per-organisation groups. */
  rater_org_ids?: string[]
  /** { barrier_type: relationship } for the rater — powers weighted averages. */
  rater_relationships?: Record<string, string>
  /** How the rater is connected to their norms (CONNECTION_TYPES ids) — the connection-type filter. */
  rater_connection_types?: string[]
}

/**
 * Save the person's rating of a resource: a new one, or their existing one
 * changed. `id` sets a new rating's id in advance (the ratings route puts a
 * flagged rating in the moderation queue before saving it, so it is never
 * shown unreviewed). Returns the public columns only.
 *
 * It no longer puts every rating with a comment in the moderation queue:
 * those inserts always failed (people can't write the queue), and the
 * ratings route now queues exactly the ratings the validation agent flags,
 * which stay hidden until a moderator looks (item 25).
 */
export async function createOrUpdateRating(rating: RatingWrite & { id?: string }): Promise<Rating | null> {
  const supabase = createClient()
  const { id, ...fields } = rating
  // Check if rating exists
  const existing = await getRatingByUserAndResource(fields.resource_id, fields.user_id)

  if (existing) {
    return updateOwnRating(existing.id, fields.user_id, fields)
  }

  const { data, error } = await supabase
    .from('ratings')
    .insert(id ? { id, ...fields } : fields)
    .select(RATING_COLUMNS)
    .single()

  if (error) {
    console.error('Error creating rating:', error)
    return null
  }

  return data as unknown as Rating
}

/**
 * Change the person's own existing rating (by its id). Never creates one.
 * Returns the public columns, or null when nothing was changed.
 */
export async function updateOwnRating(
  ratingId: string,
  userId: string,
  fields: Partial<Omit<RatingWrite, 'resource_id' | 'user_id'>> & { resource_id?: string; user_id?: string }
): Promise<Rating | null> {
  const supabase = createClient()
  // The rating stays on its resource and with its author.
  const changes: Record<string, unknown> = { ...fields }
  delete changes.resource_id
  delete changes.user_id
  const { data, error } = await supabase
    .from('ratings')
    .update(changes)
    .eq('id', ratingId)
    .eq('user_id', userId)
    .select(RATING_COLUMNS)
    .maybeSingle()

  if (error) {
    console.error('Error updating rating:', error)
    return null
  }

  return (data as unknown as Rating | null) ?? null
}

/**
 * Removed: markRatingHelpful().
 *
 * It did an unconditional helpful_count + 1 with no record of who voted,
 * so the Helpful button could be held down to inflate a review's count
 * without limit. Votes now live in rating_helpful_votes, keyed on
 * (rating_id, user_id), and a trigger maintains helpful_count. Go through
 * POST /api/ratings/[id]/helpful, which toggles one vote per person.
 *
 * Deliberately not left as a wrapper: nothing should be able to bump that
 * counter without writing a vote row.
 */

// ==================== Saved Resources Queries ====================

export async function getSavedResources(userId: string): Promise<SavedResource[]> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from('saved_resources')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })

  if (error) {
    console.error('Error fetching saved resources:', error)
    return []
  }

  return data || []
}

export async function saveResource(
  userId: string,
  resourceId: string,
  notes?: string,
  status: 'wishlist' | 'current' | 'past' = 'wishlist'
): Promise<SavedResource | null> {
  const supabase = createClient()
  // Saving something already saved keeps it as it is. It used to be written
  // again as 'wishlist', so saving a team member from "For you" took them off
  // the team (found building the three-click team, October 2026).
  const { data, error } = await supabase
    .from('saved_resources')
    .insert({ user_id: userId, resource_id: resourceId, notes, status })
    .select()
    .single()

  if (error?.code === '23505') {
    const { data: existing } = await supabase
      .from('saved_resources')
      .select('*')
      .eq('user_id', userId)
      .eq('resource_id', resourceId)
      .maybeSingle()
    if (existing && notes !== undefined) {
      await supabase.from('saved_resources').update({ notes }).eq('id', existing.id)
    }
    return existing
  }
  if (error) {
    console.error('Error saving resource:', error)
    return null
  }

  return data
}

export async function updateSavedResourceStatus(
  userId: string,
  resourceId: string,
  status: 'wishlist' | 'current' | 'past'
): Promise<SavedResource | null> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from('saved_resources')
    .update({ status })
    .eq('user_id', userId)
    .eq('resource_id', resourceId)
    .select()
    .single()

  if (error) {
    console.error('Error updating saved resource status:', error)
    return null
  }

  return data
}

export async function unsaveResource(userId: string, resourceId: string): Promise<boolean> {
  const supabase = createClient()
  const { error } = await supabase
    .from('saved_resources')
    .delete()
    .eq('user_id', userId)
    .eq('resource_id', resourceId)

  if (error) {
    console.error('Error unsaving resource:', error)
    return false
  }

  return true
}

// ==================== Moderation Queue Queries ====================

export async function getModerationQueue(status?: 'pending' | 'approved' | 'rejected'): Promise<any[]> {
  const supabase = createClient()
  let query = supabase
    .from('moderation_queue')
    .select('*')
    .order('created_at', { ascending: false })

  if (status) {
    query = query.eq('status', status)
  }

  const { data, error } = await query

  if (error) {
    console.error('Error fetching moderation queue:', error)
    return []
  }

  return data || []
}

export async function updateModerationStatus(
  queueId: string,
  status: 'approved' | 'rejected',
  reason?: string,
  reviewedBy?: string
): Promise<boolean> {
  const supabase = createClient()
  const { error } = await supabase
    .from('moderation_queue')
    .update({
      status,
      reason,
      reviewed_by: reviewedBy,
      reviewed_at: new Date().toISOString(),
    })
    .eq('id', queueId)

  if (error) {
    console.error('Error updating moderation status:', error)
    return false
  }

  // Also update the original item status
  const queueItem = await supabase
    .from('moderation_queue')
    .select('item_type, item_id')
    .eq('id', queueId)
    .single()

  if (queueItem.data) {
    if (queueItem.data.item_type === 'resource') {
      await supabase
        .from('resources')
        .update({ status })
        .eq('id', queueItem.data.item_id)
    } else if (queueItem.data.item_type === 'rating') {
      // Ratings don't have status, but you could add moderation flags if needed
    }
  }

  return true
}

// ==================== Search & Filter Queries ====================

export interface SearchFilters {
  query?: string // Text search
  support?: Need[] // required together, even if the sentence parser dropped words
  /** Kinds of place required with those needs, each with the word it was typed as. */
  kinds?: Kind[]
  /** What was typed, to say back what is missing, and what in it may be a service's own name. */
  raw?: string
  names?: string[]
  /** A place whose listings are checked one by one. A Canadian town in an
   *  ordinary search is a starting point (userLocation) instead. */
  scope?: Scope
  /**
   * Text as groups of words, each group required, any word in a group enough
   * (lib/search/understand.ts: "swimming" is swim, pool or aquatic). Used
   * instead of the query's words when set.
   */
  groups?: string[][]
  /**
   * More groups every listing must match, alongside the text: Activities
   * (Swimming, Horseback Riding, Animal Therapy) and therapy kinds
   * (lib/search/keywordFilters.ts).
   */
  keywordGroups?: string[][]
  /** Words that only count towards relevance (understood searches). */
  softWords?: string[]
  /**
   * Tags (lib/filters/tags.ts, STEP 78): every group required, any tag in a
   * group enough ("Daycare or Kindergarten", and "Free").
   */
  tagGroups?: string[][]
  /** Free or paid (STEP 78). */
  costType?: 'free' | 'paid'
  /** Online or in person; each includes services offered both ways. */
  delivery?: 'online' | 'in_person'
  /** Only listings with a wait of a month or less (STEP 83). */
  shortWait?: boolean
  /** Started (or was added) on or after this date, YYYY-MM-DD: "Age of service". */
  startedAfter?: string
  categories?: string[] // Category multi-select
  barriers?: string[] // Barrier types (e.g., 'autism', 'adhd')
  /**
   * Static-taxonomy condition tokens (e.g. 'autism:level_2', 'cluster_b').
   * Each token is decomposed into match keys that are tested against resource
   * tags + the keys of any rating's barrier_scores object.
   */
  conditions?: string[]
  /**
   * Life-area domain tokens (e.g. 'workplace', 'society', 'afterschool',
   * 'legacy') from the folded-in Resource Roadmap. Matched best-effort against
   * resource text/tags — see lib/search/lifeAreas.ts.
   */
  lifeAreas?: string[]
  minRating?: number // Minimum star rating (1-5)
  /**
   * One or more "X+ stars" buckets. If multiple are set (e.g. [4, 5]) the
   * lowest is used as the minimum threshold.
   */
  ratingStars?: number[]
  minPrice?: number // Lower bound on resource price (inclusive)
  maxPrice?: number // Upper bound on resource price (inclusive)
  /**
   * Age bands the resource serves (Odosa). A resource with an EMPTY
   * age_ranges means "not stated" and is excluded when this filter is
   * active — treating unknown as "serves everyone" would put toddlers in
   * front of adult services.
   */
  ageRanges?: string[]
  /**
   * Special tags: 'first_party' ("Autinerary's Own"), 'rare',
   * 'highly_requested'. rare/highly_requested are computed from real save
   * counts by get_resource_badges, so they are applied after the base query.
   */
  specialTags?: string[]
  /**
   * Connection types of the people who RATED the resource (Odosa). Filters
   * on the rater_connection_types snapshot, not on live profile reads —
   * RLS blocks reading another user's profile.
   */
  connectionTypes?: string[]
  /**
   * Commentary provenance (Odosa): 'reddit', 'youtube', 'news'… Only
   * commentary resources carry a source_type, so this narrows to those
   * automatically.
   */
  sourceTypes?: string[]
  maxDistance?: number // Maximum distance in km
  // User's location for distance calculation; the province orders
  // organisations that serve a whole province (compareNearFirst).
  userLocation?: { lat: number; lng: number; province?: string }
  status?: Resource['status'] // Resource status (default: 'approved')
}

export type SortOption = 'relevance' | 'rating' | 'distance' | 'reviews' | 'newest' | 'cost'

export interface SortRule {
  key: SortOption
  direction: 'asc' | 'desc'
}

/** One key on its own: cheapest and closest first, everything else highest first. */
const rulesOf = (sort: SortOption | SortRule[]): SortRule[] =>
  Array.isArray(sort) ? [...sort] : [{ key: sort, direction: sort === 'cost' || sort === 'distance' ? 'asc' : 'desc' }]

export interface SearchResult extends Resource {
  averageRating: number
  ratingCount: number
  distance?: number // Distance in km from user
  townKm?: number // With no map point: to the town it names, when that is near (townKm)
  tags?: string[] | null
  /** How it serves the place typed: in it, online, across the province or country, or near it. */
  reach?: 'in' | 'online' | 'wide' | 'near'
  /** Closest matches only: what was asked for that it doesn't mention, in the person's words. */
  missing?: string[]
}

export interface SearchOutcome {
  results: SearchResult[]
  total: number
  page: number
  pageSize: number
  /** Ordered near first (a location, and no sort chosen). */
  nearFirst?: boolean
  /** The radius "near" means, in km. */
  radiusKm?: number
  /** How many of all the results are within the radius. */
  nearCount?: number
  /** When few listings have everything asked for: the ones that have most of it. */
  closest?: SearchResult[]
  /** Too many in a province to check: ordered from its largest town instead. */
  around?: string
}

/**
 * How far counts as near, when no distance is chosen: the radius for "Near
 * you" in search, and for the fallback message when nothing is that close.
 */
export const NEAR_KM = 50
/** How far a search for only a place (“Toronto, Ontario”) looks around it. */
export const AROUND_KM = 25

type Placed = { distance?: number; townKm?: number; location?: unknown }

/**
 * How far the town a listing names is, for one with no map point: half of the
 * listings the team checked name a town and have none, and one in Toronto is
 * near Toronto. Only when it is near, and only to order by: it is the centre
 * of the town, not the place.
 */
export function townKm(from: { lat: number; lng: number }, location: unknown, radiusKm = NEAR_KM): number | undefined {
  const at = listingPlace(location)
  if (!at?.city || at.lat !== undefined || at.country !== 'CA') return undefined
  const town = towns.named({ city: at.city, region: at.region || undefined })
  const km = town && calculateDistance(from.lat, from.lng, town.lat, town.lng)
  return km !== undefined && km <= radiusKm ? km : undefined
}

const provinceOf = (r: Placed) => provinceKey((r.location as { province?: unknown } | null)?.province)

/**
 * 0: within the radius. 1: no map point, and serving the person's province or
 * all of Canada (provincial and national organisations have a province, or
 * none, but no point). 2: everything else, farther away.
 */
export function nearGroup(r: Placed, radiusKm: number, province?: string | null): 0 | 1 | 2 {
  const km = r.distance ?? r.townKm
  if (km !== undefined) return km <= radiusKm ? 0 : 2
  const theirs = provinceOf(r)
  if (!theirs) return 1
  return province && theirs === provinceKey(province) ? 1 : 2
}

/**
 * Near first: places within the radius, nearest first; then organisations for
 * the person's own province, then national ones; then farther places, nearest
 * first, and other provinces' organisations last. 0 when equally placed.
 */
export function compareNearFirst(a: Placed, b: Placed, radiusKm: number, province?: string | null): number {
  const ga = nearGroup(a, radiusKm, province)
  const gb = nearGroup(b, radiusKm, province)
  if (ga !== gb) return ga - gb
  if (ga === 1) return (provinceOf(a) ? 0 : 1) - (provinceOf(b) ? 0 : 1)
  const [kmA, kmB] = [a.distance ?? a.townKm, b.distance ?? b.townKm]
  if (kmA === undefined || kmB === undefined) return (kmA === undefined ? 1 : 0) - (kmB === undefined ? 1 : 0)
  return kmA - kmB
}

/**
 * Calculate distance between two coordinates using Haversine formula
 */
export function calculateDistance(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371 // Earth's radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLng = ((lng2 - lng1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return R * c
}

/** Missing or invalid coordinates cannot establish that a place is nearby. */
export function distanceFrom(origin: { lat: number; lng: number }, location: unknown): number | undefined {
  const point = location as Location | null
  if (typeof point?.lat !== 'number' || !(Math.abs(point.lat) <= 90) ||
      typeof point.lng !== 'number' || !(Math.abs(point.lng) <= 180)) return undefined
  return calculateDistance(origin.lat, origin.lng, point.lat, point.lng)
}

// PostgREST takes lists of ids in the URL, and a long list fails outright:
// 712 ids (one category's worth) came back HTTP 400. 200 ids is about 7 KB,
// well under the limit with the session cookie included.
const ID_BATCH = 200

/** Run a lookup over many ids in parallel batches, and join the rows. */
async function inBatches<T>(ids: string[], fetchRows: (batch: string[]) => Promise<T[]>): Promise<T[]> {
  const batches: string[][] = []
  for (let i = 0; i < ids.length; i += ID_BATCH) batches.push(ids.slice(i, i + ID_BATCH))
  return (await Promise.all(batches.map(fetchRows))).flat()
}

// PostgREST returns at most 1,000 rows per request, and search used to stop
// there: with 9,542 venues, every filter applied after that saw a tenth of the
// catalogue, so a condition filter on its own usually found nothing. Matches
// are now read in pages of 1,000, in id order so pages never overlap.
const PAGE_ROWS = 1000
const MAX_MATCHES = 20000
// The most rows worth checking one by one, for one search.
const MAX_CHECKED = 6000

type Page = PromiseLike<{ data: any[] | null; error: unknown; count?: number | null }>
// Pages read at once. The database stops a public read after about three
// seconds, and a dozen large ones at the same time all run out of it.
const PAGES_AT_ONCE = 4

/** More listings match than can be checked. Never the same as nothing found. */
export class TooManyMatches extends Error {}

/** A busy database stops a slow read (57014). Ask once more before giving up. */
async function again<T extends { error: unknown }>(ask: () => PromiseLike<T>): Promise<T> {
  const answer = await ask()
  return (answer.error as { code?: string } | null)?.code === '57014' ? ask() : answer
}

/**
 * Every matching row. With `complete`, a page that doesn't add up fails instead
 * of looking like fewer matches. The rows are counted, by a second query, only
 * when the first page is full: a page with room left is all there is, and a
 * count takes the database as long as the page did.
 */
async function readAll(
  page: (from: number, to: number, withCount: boolean) => Page,
  complete?: { count: () => PromiseLike<{ count?: number | null; error: unknown }>; most: number }
): Promise<any[]> {
  const first = await again(() => page(0, PAGE_ROWS - 1, !complete))
  if (first.error) throw first.error
  let count = first.count
  if (complete) {
    if (!Array.isArray(first.data)) throw new Error('Incomplete search candidates')
    count = first.data.length
    if (count >= PAGE_ROWS) {
      const counted = await again(complete.count)
      if (counted.error) throw counted.error
      if (typeof counted.count !== 'number' || !Number.isSafeInteger(counted.count) || counted.count < count) throw new Error('Incomplete search candidates')
      count = counted.count
    }
    if (count > complete.most) throw new TooManyMatches()
  }
  const rows = [...(first.data || [])]
  const total = Math.min(count ?? rows.length, MAX_MATCHES)
  for (let from = PAGE_ROWS; from < total; from += PAGES_AT_ONCE * PAGE_ROWS) {
    const pages = Array.from({ length: PAGES_AT_ONCE }, (_, i) => from + i * PAGE_ROWS).filter((start) => start < total)
    for (const next of await Promise.all(pages.map((start) => again(() => page(start, Math.min(start + PAGE_ROWS, total) - 1, false))))) {
      if (next.error) throw next.error
      if (complete && (!Array.isArray(next.data) || next.data.length !== Math.min(total - rows.length, PAGE_ROWS))) {
        throw new Error('Incomplete search candidates')
      }
      rows.push(...(next.data || []))
    }
  }
  return rows
}

interface RatingIndex {
  /** Average score and number of ratings, per resource. */
  stats: Map<string, { averageRating: number; ratingCount: number }>
  /** The norm keys in each resource's ratings (barrier_scores), as stored. */
  normKeys: Map<string, Set<string>>
  /** How many of each resource's ratings scored it for each norm key. */
  normCounts: Map<string, Map<string, number>>
  /** Connection types of the people who rated each resource. */
  raterTypes: Map<string, Set<string>>
}

// Every rating is read once a minute and shared, instead of looking up ratings
// for each search's matches (521 ratings today).
const ratingIndexCache = sharedCache<RatingIndex>({ ttlMs: 60_000, maxEntries: 1 })

function ratingIndex(): Promise<RatingIndex> {
  return ratingIndexCache('all', async () => {
    // Shared by everyone, so read as the service: the public ratings (the
    // view leaves out test accounts' for anyone but themselves), not whatever
    // the first visitor's session happened to see.
    let supabase: SupabaseLike
    try {
      supabase = createAdminClient()
    } catch {
      supabase = createClient()
    }
    const [rows, held, raters] = await Promise.all([
      readAll((from, to, withCount) =>
        supabase
          .from('ratings')
          .select('id, resource_id, overall_score, barrier_scores', withCount ? { count: 'exact' } : undefined)
          .order('id')
          .range(from, to)
      ),
      heldForReview('rating'),
      // How raters are connected to their norms is private: read on the
      // server (lib/ratings/raterContext.ts); only "some raters of this
      // resource are X" is used, and only for groups of MIN_BREAKDOWN_GROUP.
      loadRaterContext('ratings', 'all'),
    ])
    const sums = new Map<string, { sum: number; count: number }>()
    const normKeys = new Map<string, Set<string>>()
    const normCounts = new Map<string, Map<string, number>>()
    const typeCounts = new Map<string, Map<string, number>>()
    for (const r of rows) {
      // Flagged ratings wait for a moderator before they count (item 25).
      if (held.has(r.id)) continue
      const types = raters.get(r.id)?.connectionTypes || []
      if (types.length > 0) {
        const counts = typeCounts.get(r.resource_id) || new Map<string, number>()
        for (const t of new Set(types)) counts.set(t, (counts.get(t) || 0) + 1)
        typeCounts.set(r.resource_id, counts)
      }
      const s = sums.get(r.resource_id) || { sum: 0, count: 0 }
      s.sum += r.overall_score
      s.count += 1
      sums.set(r.resource_id, s)
      if (r.barrier_scores) {
        const keys = normKeys.get(r.resource_id) || new Set<string>()
        const counts = normCounts.get(r.resource_id) || new Map<string, number>()
        for (const key of Object.keys(r.barrier_scores)) {
          keys.add(key)
          counts.set(key, (counts.get(key) || 0) + 1)
        }
        normKeys.set(r.resource_id, keys)
        normCounts.set(r.resource_id, counts)
      }
    }
    const stats = new Map<string, { averageRating: number; ratingCount: number }>()
    for (const [id, s] of sums) stats.set(id, { averageRating: s.sum / s.count, ratingCount: s.count })
    const raterTypes = new Map<string, Set<string>>()
    for (const [id, counts] of typeCounts) {
      const kept = Array.from(counts).filter(([, n]) => n >= MIN_BREAKDOWN_GROUP).map(([t]) => t)
      if (kept.length > 0) raterTypes.set(id, new Set(kept))
    }
    return { stats, normKeys, normCounts, raterTypes }
  })
}

/**
 * Average score and number of ratings for every rated resource, from the same
 * shared index. The map is shared between requests: read it, never change it.
 */
export async function ratingStats(): Promise<Map<string, { averageRating: number; ratingCount: number }>> {
  return (await ratingIndex()).stats
}

/**
 * How many ratings scored each of these resources for a norm (its key in
 * barrier_scores, e.g. 'adhd'). Resources with none are left out.
 */
export async function ratingCountsForNorm(ids: string[], norm: string): Promise<Map<string, number>> {
  const index = await ratingIndex()
  const out = new Map<string, number>()
  for (const id of ids) {
    const n = index.normCounts.get(id)?.get(norm)
    if (n) out.set(id, n)
  }
  return out
}

/**
 * Listings with a wait of a month or less, by what people who used them said
 * or what the service states (STEP 83; the 5Qs report: "Waittime is a
 * universal bug"). Before STEP 83 there are none.
 */
/** How many services have a short wait on record (0 before STEP 83): the home page shows the "Short waits" link only when some do. */
export async function countShortWaits(): Promise<number> {
  const list = SHORT_WAITS.join(',')
  const { count, error } = await createClient()
    .from('resources')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'approved')
    .or(`wait_reported.in.(${list}),wait_stated.in.(${list})`)
  return error ? 0 : count ?? 0
}

async function shortWaitIds(): Promise<string[]> {
  const list = SHORT_WAITS.join(',')
  const { data, error } = await createClient()
    .from('resources')
    .select('id')
    .eq('status', 'approved')
    .or(`wait_reported.in.(${list}),wait_stated.in.(${list})`)
    .limit(5000)
  return error ? [] : (data || []).map((r: { id: string }) => r.id)
}

/**
 * What a condition filter matches. In a place's own text: the words people
 * use for it (conditionStems: 'learning disab' for Specific Learning
 * Disabilities). Among the norms its ratings carry: the condition, or with a
 * level ('autism:level_2') that level. A level used to add its own words, so
 * "Autism, Level 2" matched every page that said "level 2" (and an
 * underscore is a wildcard in LIKE): wider than Autism, not narrower.
 */
function conditionMatch(tokens: string[]): { text: Set<string>; rated: Set<string> } {
  const text = new Set<string>()
  const rated = new Set<string>()
  for (const token of tokens) {
    const colon = token.indexOf(':')
    const id = (colon === -1 ? token : token.slice(0, colon)).toLowerCase()
    const sub = colon === -1 ? undefined : token.slice(colon + 1).toLowerCase()
    for (const stem of conditionStems(id)) text.add(stem)
    rated.add(sub ? `${id}_${sub}` : id)
  }
  return { text, rated }
}

/** The text a search must match: its groups when set (understood searches), else each word. */
function textGroups(filters: Pick<SearchFilters, 'groups' | 'keywordGroups'>, words: string[]): string[][] {
  const base = filters.groups && filters.groups.length > 0
    ? filters.groups.map((g) => g.map(cleanTerm).filter(Boolean)).filter((g) => g.length > 0)
    : words.map((w) => [w])
  return [...base, ...extraGroups(filters)]
}

/** Activities and therapy kinds: more groups every listing must match (lib/search/keywordFilters.ts). */
function extraGroups(filters: Pick<SearchFilters, 'keywordGroups'>): string[][] {
  return (filters.keywordGroups || []).map((g) => g.map(cleanTerm).filter(Boolean)).filter((g) => g.length > 0)
}

/** The badge filters checked on the matches (get_resource_badges): Rare, Highly
 *  requested, and the Trending tiers. */
const BADGE_TAG = /^(rare|highly_requested|trending_(bronze|silver|gold|platinum))$/
const badgeFilters = (filters: Pick<SearchFilters, 'specialTags'>) => (filters.specialTags || []).filter((t) => BADGE_TAG.test(t))
const meetsBadge = (b: Record<string, any>, tag: string) => (tag.startsWith('trending_') ? b.trending_tier === tag.slice('trending_'.length) : Boolean(b[tag]))

function softWords(filters: Pick<SearchFilters, 'softWords'>): string[] {
  return (filters.softWords || []).map(cleanTerm).filter(Boolean)
}

// ── In the database (STEP 77, search_resource_page) ──
// The filters, the near-first order and the counts run in Postgres, one page
// at a time, so search works the same with tens of thousands of places
// (the team's planning note, October 2026: up to 50,000 more in Ontario).
// Until STEP 77 is applied the function is missing: search works as before,
// and asks again after a few minutes. Badge filters ("Rare", "Highly
// requested") still use the path below.
let pageFunctionMissingUntil = 0
class PageFunctionMissing extends Error {}
/** A listing's place in the order, before its full row is read. */
type Ranked = { id: string; distance: number | null; avg: number; n: number }
type Part<T> = { rows: T[]; total: number; near: number }
const pageCache = sharedCache<Part<Ranked>>({ ttlMs: 60_000, maxEntries: 200 })
// The most rows the function gives at once.
const DATABASE_ROWS = 100
// A list this short is read whole and put in order here. So are the few
// listings that give a price (15 in December 2026).
const SHORT_LIST = 300

// The page RPC ranks IDs, not descriptions. Check dated event candidates once
// for everyone. Its existing `allowed` filter can then count exactly which
// expired IDs would contribute to this search, including its nearby total.
const endedCache = sharedCache<Set<string>>({ ttlMs: 60_000, maxEntries: 1 })
function endedEvents() {
  return endedCache(new Date().toISOString().slice(0, 10), async () => {
    const db = createClient()
    const rows = await readAll((from, to, count) => db.from('resources')
      .select('id,name,category,description', count ? { count: 'exact' } : {})
      .eq('status', 'approved').or(inNameDescriptionOrCategory(['20__'])).or(inNameDescriptionOrCategory(eventKinds))
      .order('id').range(from, to))
    return new Set<string>(rows.filter(r => eventEnded(r)).map(r => r.id))
  })
}

/** One search the database can run. A price limit can take two. */
type Leg = { categories?: string[]; cost_type?: 'free' | 'paid'; min_price?: number; max_price?: number }
// Never "usually free" as a kind of place (lib/listingCost.js, usualCost).
const NEVER_ASSUMED_FREE = ['doctor', 'dentist', 'bank']

/**
 * The Free, Paid and price filters, as the database can run them. Few listings
 * give a price, so "up to $20" is the ones that do, then the kinds of place
 * that are usually free. Null when rows have to be read and checked instead.
 */
async function costLegs({ costType, minPrice, maxPrice, categories }: SearchFilters): Promise<Leg[] | null> {
  const from = minPrice && minPrice > 0 ? minPrice : 0
  if (!costType && !from && maxPrice == null) return [{ categories }]
  const legs: Leg[] = []
  if (costType !== 'free' && (from || maxPrice)) legs.push({ categories, cost_type: costType, min_price: from || 0.01, max_price: maxPrice })
  if (costType === 'paid' && !from && maxPrice == null) legs.push({ categories, cost_type: 'paid' })
  if (costType !== 'paid' && !from) {
    // A school is usually free only when its name says it is a public one.
    if (categories?.some((c) => c.toLowerCase() === 'school')) return null
    const kinds = categories?.length ? categories : (await getResourceCategories()).filter((c) => c.toLowerCase() !== 'school')
    if (!kinds.length) return null
    const free = kinds.filter((c) => !NEVER_ASSUMED_FREE.includes(c.toLowerCase()))
    if (free.length) legs.push({ categories: free, cost_type: 'free' })
  }
  return legs
}

async function searchPage(
  filters: SearchFilters,
  sort: SortOption | SortRule[],
  page: number,
  pageSize: number
): Promise<SearchOutcome | null> {
  if (Date.now() < pageFunctionMissingUntil) return null
  if (badgeFilters(filters).length > 0) return null

  const { userLocation, maxDistance } = filters
  const words = searchWords(filters.query)
  const nearFirst = Boolean(userLocation) && !Array.isArray(sort) && sort === 'relevance'
  const sortRules = rulesOf(sort)
  // In another order, equal places come nearest first and ones with no map point last.
  if (userLocation && !nearFirst) sortRules.push({ key: 'distance', direction: 'asc' })
  const measuredFirst = nearFirst || (sortRules[0].key === 'distance' && sortRules[0].direction === 'asc')
  const radiusKm = maxDistance ?? NEAR_KM

  try {
    const legs = await costLegs(filters)
    if (!legs) return null
    const [index, ended] = await Promise.all([ratingIndex(), endedEvents()])
    // The filters that come from ratings, as in matchResources.
    let allowed: Set<string> | null = null
    const narrow = (ids: string[]) => {
      const next = new Set(ids)
      allowed = allowed ? new Set(Array.from(allowed).filter((id) => next.has(id))) : next
    }
    const effectiveMinRating =
      filters.minRating ?? (filters.ratingStars && filters.ratingStars.length > 0 ? Math.min(...filters.ratingStars) : undefined)
    if (effectiveMinRating && effectiveMinRating > 1) {
      narrow(Array.from(index.stats).filter(([, st]) => st.averageRating >= effectiveMinRating).map(([id]) => id))
    }
    if (filters.barriers && filters.barriers.length > 0) {
      narrow(Array.from(index.normKeys).filter(([, keys]) => filters.barriers!.some((b) => keys.has(b))).map(([id]) => id))
    }
    if (filters.shortWait) narrow(await shortWaitIds())
    if (filters.connectionTypes && filters.connectionTypes.length > 0) {
      narrow(Array.from(index.raterTypes).filter(([, types]) => filters.connectionTypes!.some((t) => types.has(t))).map(([id]) => id))
    }
    const cond = filters.conditions && filters.conditions.length > 0 ? conditionMatch(filters.conditions) : null
    const condKeys = cond ? cond.text : null
    const condIds = cond
      ? Array.from(index.normKeys).filter(([, keys]) => Array.from(keys).some((k) => cond.rated.has(k.toLowerCase()))).map(([id]) => id)
      : []
    const allowedIds: string[] | null = allowed ? Array.from(allowed as Set<string>) : null
    if (allowedIds && allowedIds.length === 0) return { results: [], total: 0, page, pageSize }

    const excluded = allowedIds ? allowedIds.filter(id => ended.has(id)) : Array.from(ended)
    const ask = (groups: string[][], leg: Leg, offset: number, limit: number, ids = allowedIds): Promise<Part<Ranked>> => {
      const p = {
        groups,
        soft: softWords(filters),
        age_ranges: filters.ageRanges?.length ? filters.ageRanges : undefined,
        first_party: Boolean(filters.specialTags?.includes('first_party')),
        source_types: filters.sourceTypes?.length ? filters.sourceTypes : undefined,
        life: filters.lifeAreas?.length ? lifeAreaKeywords(filters.lifeAreas).map(cleanTerm).filter(Boolean) : undefined,
        cond_keys: condKeys ? Array.from(condKeys).map(cleanTerm).filter(Boolean) : undefined,
        cond_ids: condKeys ? condIds : undefined,
        allowed: ids ?? undefined,
        tag_groups: filters.tagGroups?.length ? filters.tagGroups : undefined,
        delivery: filters.delivery,
        started_after: filters.startedAfter,
        // STEP 113: the health centers within 100 km too.
        open_data: (userLocation && nearHealthCenters(userLocation)) || undefined,
        lat: userLocation?.lat,
        lng: userLocation?.lng,
        province: userLocation?.province,
        radius_km: radiusKm,
        max_km: maxDistance,
        near_first: nearFirst,
        sort: sortRules,
        offset,
        limit,
        status: filters.status || 'approved',
        ...leg,
        categories: leg.categories?.length ? leg.categories : undefined,
      }
      // Places a few hundred metres apart share a cached page, except under a limit.
      const about = (n?: number) => (maxDistance == null ? n?.toFixed(3) : n)
      return pageCache(cacheKey({ ...p, lat: about(p.lat), lng: about(p.lng) }), async () => {
        const supabase = createClient()
        const { data, error } = await again(() => supabase.rpc('search_resource_page', { p }))
        if (error) throw error.code === 'PGRST202' || /search_resource_page/.test(error.message || '') ? new PageFunctionMissing() : error
        const { rows, total, near_count: near } = data as { total: number; near_count: number; rows: Ranked[] }
        return { rows, total, near }
      })
    }

    /**
     * `size` rows of one leg, from the one numbered `start`. Under a distance
     * limit only measured places count. The function drops the far ones but
     * keeps those with no map point, so where these aren't last already, the
     * rows before the page are read too, to know how many to pass over.
     */
    const read = async (groups: string[][], leg: Leg, start: number, size: number): Promise<Part<Ranked>> => {
      const omit = excluded.length ? await ask(groups, leg, 0, 1, excluded) : { total: 0, near: 0 }
      const direct = !omit.total && (maxDistance == null || measuredFirst)
      const rows: Ranked[] = []
      let offset = direct ? start : 0
      let counted = offset
      for (;;) {
        const limit = direct ? Math.min(DATABASE_ROWS, size - rows.length) : DATABASE_ROWS
        const part = await ask(groups, leg, offset, limit)
        const near = part.near - omit.near
        const total = maxDistance == null ? part.total - omit.total : near
        for (const row of part.rows) {
          if (ended.has(row.id)) continue
          if (maxDistance != null && !(row.distance != null && row.distance <= maxDistance)) continue
          if (counted++ >= start && rows.length < size) rows.push(row)
        }
        offset += limit
        if (rows.length >= size || counted >= total || part.rows.length < limit) return { rows, total, near }
        // For a page far in, stop reading everything before it once the places
        // with no map point still to come are all at the end.
        if (!direct && !omit.total && offset === 1000 && start > counted) {
          const left = part.total - part.near - (offset - counted)
          const edge = left ? (await ask(groups, leg, part.total - left - 1, 2)).rows : []
          if (!left || (edge[0]?.distance != null && edge[1]?.distance == null)) {
            offset += start - counted
            counted = start
          }
        }
      }
    }
    const load = async (rows: Ranked[]): Promise<SearchResult[]> => {
      const full = await fullRows(rows.map((r) => r.id), filters.status || 'approved')
      // New objects: the cached ones are shared between requests.
      return rows.filter((r) => full[r.id]).map((r) => ({
        ...full[r.id], averageRating: r.avg || 0, ratingCount: r.n || 0, distance: r.distance ?? undefined,
      }) as SearchResult)
    }

    const run = async (groups: string[][], start: number, size: number): Promise<Part<SearchResult>> => {
      const [first, second] = legs
      if (!first) return { rows: [], total: 0, near: 0 }
      if (!second) {
        const found = await read(groups, first, start, size)
        return { ...found, rows: await load(found.rows) }
      }
      // “Up to $20” is the few with a price among the many that are usually
      // free, in the one order asked for. All the priced ones are read, and
      // the free ones as far around this page as those could move it.
      const priced = await read(groups, first, 0, SHORT_LIST)
      if (priced.total > SHORT_LIST) throw new Error('Too many prices to put in order')
      const from = Math.max(0, start - priced.total)
      const free = await read(groups, second, from, size + priced.total)
      const byRules = compareByRules(sortRules, Array.from(new Set([...groups.flat(), ...softWords(filters)])))
      const rows = inOneOrder(await load(priced.rows), await load(free.rows), (a, b) =>
        (nearFirst && compareNearFirst(a, b, radiusKm, userLocation?.province)) || byRules(a, b) || (a.id < b.id ? -1 : 1))
      return { rows: rows.slice(start - from, start - from + size), total: priced.total + free.total, near: priced.near + free.near }
    }

    const start = (page - 1) * pageSize
    let groups = textGroups(filters, words)
    let found = await run(groups, start, pageSize)
    // Nothing has every word: places with any of them, as below.
    if (found.total === 0 && !filters.groups?.length && words.length > 1) {
      groups = [words, ...extraGroups(filters)]
      found = await run(groups, start, pageSize)
    }
    // The function measures map points only.
    if (nearFirst && userLocation && maxDistance == null && found.near < found.total && found.total <= SHORT_LIST) {
      const rows = (await run(groups, 0, found.total)).rows.map((r) => ({ ...r, townKm: r.distance === undefined ? townKm(userLocation, r.location) : undefined }))
      rows.sort((a, b) => compareNearFirst(a, b, radiusKm, userLocation.province))
      found = { rows: rows.slice(start, start + pageSize), total: found.total, near: rows.filter((r) => nearGroup(r, radiusKm, userLocation.province) === 0).length }
    }
    // The price labels and the filter must agree on every row shown.
    if (found.rows.some((r) => !matchesListing(r, [], filters))) return null
    return {
      results: found.rows,
      total: found.total,
      page,
      pageSize,
      ...(nearFirst ? { nearFirst, radiusKm, nearCount: found.near } : {}),
    }
  } catch (error) {
    if (error instanceof PageFunctionMissing) pageFunctionMissingUntil = Date.now() + 5 * 60_000
    else console.error('Database search failed; searching the old way:', (error as Error)?.message || error)
    return null
  }
}

/** Two lists, each already in order, as one. */
function inOneOrder<T>(a: T[], b: T[], order: (x: T, y: T) => number): T[] {
  const rows: T[] = []
  let next = 0
  for (const row of b) {
    while (next < a.length && order(a[next], row) < 0) rows.push(a[next++])
    rows.push(row)
  }
  return [...rows, ...a.slice(next)]
}

const REACH_ORDER = { in: 0, online: 1, wide: 2, near: 3 } as const
/** Fewer matches than this, and the closest ones are shown too. */
const FEW = 3

/**
 * Comprehensive search function with filters, sorting, and pagination.
 *
 * `sort` accepts either a single SortOption (legacy) or an ordered array of
 * SortRule objects. With an array, rules are applied as a primary/secondary/
 * tertiary sort — the first non-equal comparison wins.
 */
export async function searchResources(
  filters: SearchFilters = {},
  sort: SortOption | SortRule[] = 'relevance',
  page: number = 1,
  pageSize: number = 20
): Promise<SearchOutcome> {
  if (filters.maxDistance != null && !filters.userLocation) throw new Error('Distance requires a starting point')
  const support = filters.support ?? supportNeeds(filters.query, filters.conditions)
  // A mix of needs, or a place with no map point, is checked listing by
  // listing: the database matches parts of words, and retries with any word.
  const checked = Boolean(support.length || filters.scope)
  if (!checked) {
    const fromDatabase = await searchPage(filters, sort, page, pageSize)
    if (fromDatabase) return fromDatabase
  }
  const { userLocation, maxDistance, kinds = [], raw = '', names, scope, ...rest } = filters
  const shared: SharedSearchFilters = {
    ...rest,
    support,
    services: support.length > 0,
    scope,
    names,
    conditions: rest.conditions?.filter((id) => !combinedFilter(id)),
    groups: support.length ? [...supportGroups(support), ...kinds.map((k) => k.terms), ...(rest.groups || [])] : rest.groups,
    within: userLocation && maxDistance != null ? { lat: userLocation.lat, lng: userLocation.lng, km: maxDistance } : undefined,
  }
  const words = searchWords(shared.query)
  const reach = scope ? towns.reach(scope) : null
  // Around a place there are few enough listings to read everything that
  // meets any of the needs once: the matches, and the closest ones.
  const any = support.length && !rest.groups?.length ? Array.from(new Set([...anySupport(support), ...kinds.flatMap((k) => k.terms)])) : []
  const anyOf: SharedSearchFilters | null = any.length ? { ...shared, support: [], groups: [any], services: true } : null
  const once = anyOf && areaFilter(shared) ? anyOf : null

  // Where each listing is, for this place or this person. Only this depends
  // on the person, so it is worked out after the shared (cached) matching.
  const radiusKm = maxDistance ?? NEAR_KM
  const placed = (rows: SearchResult[]) => rows.filter(r => !eventEnded(r)).map((resource) => ({
    ...resource,
    distance: userLocation ? distanceFrom(userLocation, resource.location) : undefined,
    townKm: userLocation ? townKm(userLocation, resource.location) : undefined,
    ...(reach && { reach: reach(resource)?.how }),
  })).filter((r) => maxDistance == null || (r.distance != null && r.distance <= maxDistance))

  // Which venues match, with their ratings, is the same for everyone with the
  // same filters and is the slow part, so it is shared (lib/cache/shared.ts).
  let matched: SearchResult[]
  let nearby: SearchResult[] | null = null
  try {
    if (once) {
      nearby = await matchResources(once)
      matched = nearby.filter((r) => matchesListing(r, support, { ...filters, scope }))
    } else {
      matched = support.length ? await matchResources(shared) : await matchCache(cacheKey(shared), () => matchResources(shared))
    }
    matched = matched.filter((r) => !otherKinds(r, kinds).length)
  } catch (error) {
    // Thousands of cafés “in Ontario” or “in the GTA” are too many to check: the
    // ones around its largest town, and none from the next province.
    const town = error instanceof TooManyMatches && !support.length && scope && !scope.city ? towns.start(scope) : undefined
    const around = town && (await searchPage({ ...rest, scope, maxDistance: AROUND_KM,
      userLocation: { lat: town.lat, lng: town.lng, province: town.region.toUpperCase() } }, sort, page, pageSize))
    if (around) return { ...around, around: `${town!.name}, ${town!.region.toUpperCase()}` }
    // A failed search is never “nothing found”, and its error can hold what was typed.
    throw error instanceof TooManyMatches ? error : new Error('Search unavailable')
  }
  // Near the town but not in it: offered as a close match, never counted as
  // one. An online or national service can meet a need, but isn't a library.
  const serves = (r: SearchResult) => r.reach === 'in' || (maxDistance != null ? r.reach === 'near' : support.length > 0 && (r.reach === 'online' || r.reach === 'wide'))
  const results = placed(matched).filter((r) => !reach || serves(r))

  // Near first (Riipen Labs, Group 8): with a location and no sort chosen,
  // places within the radius come first, nearest first. The default order
  // used to ignore distance, so a search from Surrey, BC put a school in
  // Montreal, 3,675 km away, among the ones in Vancouver. A distance filter
  // still removes everything beyond it; without one, farther places follow.
  const byDefault = !Array.isArray(sort) && sort === 'relevance'
  const inPlace = byDefault && Boolean(scope?.city || scope?.area)
  const nearFirst = Boolean(userLocation) && byDefault && !inPlace
  // A clinic inside a school is mostly for its students.
  const inSchool = (r: SearchResult) => Number(inPlace && !support.some((n) => n === 'child' || n === 'student') && Boolean(r.tags?.includes('in_a_school')))
  const byRules = compareByRules(sort, Array.from(new Set([...anySupport(support), ...textGroups(shared, words).flat(), ...softWords(filters)])))
  results.sort((a, b) =>
    (checked && Number(isNamed(b, names)) - Number(isNamed(a, names))) ||
    (inPlace && a.reach && b.reach && REACH_ORDER[a.reach] - REACH_ORDER[b.reach]) || inSchool(a) - inSchool(b) ||
    (nearFirst && compareNearFirst(a, b, radiusKm, userLocation?.province)) ||
    byRules(a, b) || (a.distance ?? Infinity) - (b.distance ?? Infinity) || 0)

  // Matching reads only the columns needed to filter and sort; the full rows
  // are read for the page being shown.
  const total = results.length
  const pageRows = await current(results.slice((page - 1) * pageSize, page * pageSize), checked, (row) => matchesListing(row, support, filters))
  // Few have everything asked for: show the ones that have most of it, and
  // what each doesn't mention, rather than “nothing found”.
  let closest: SearchResult[] | undefined
  if (anyOf && page === 1 && (total < FEW || support.includes('walkin'))) {
    closest = await closestMatches(shared, kinds, raw, placed(nearby ?? (await matchCache(cacheKey({ closest: anyOf }), () => matchResources(anyOf)).catch(() => []))),
      new Set(results.map((r) => r.id))).catch(() => undefined)
  }
  return {
    results: pageRows,
    total,
    page,
    pageSize,
    ...(closest?.length ? { closest } : {}),
    ...(nearFirst
      ? { nearFirst, radiusKm, nearCount: results.filter((r) => nearGroup(r, radiusKm, userLocation?.province) === 0).length }
      : {}),
  }
}

/** The page's full rows. A listing withdrawn or changed since it was matched
 * makes a checked page wrong as a whole, so it fails rather than miscounts. */
async function current(rows: SearchResult[], checked: boolean, stillFits: (row: Resource) => boolean): Promise<SearchResult[]> {
  let full: Record<string, Resource> = {}
  try {
    full = await fullRows(rows.map((r) => r.id), checked ? 'approved' : undefined)
  } catch (error) {
    if (checked) throw new Error('Support listings unavailable')
    console.error('Error loading resources for the page:', error)
  }
  if (rows.some((row) => (full[row.id] && eventEnded(full[row.id])) || (checked && (full[row.id]?.id !== row.id || !stillFits(full[row.id]))))) throw new Error('Incomplete search listings')
  return rows.map((r) => ({ ...(full[r.id] || {}), ...r }) as SearchResult)
}

/** The kinds of place typed that a listing isn't. */
function otherKinds(row: SearchResult, kinds: Kind[]) {
  const name = `${row.name} ${row.category}`.toLowerCase(), text = `${name} ${row.description || ''}`.toLowerCase()
  return kinds.filter((k) => !k.terms.some((term) => text.includes(term)) || k.not?.some((term) => name.includes(term)))
}

/**
 * Listings with most of what was asked for, best first, each with what it
 * doesn't mention. Never one for somebody else, and at most three missing the
 * same things, so a therapist list doesn't hide the community organisations.
 */
async function closestMatches(
  filters: SharedSearchFilters,
  kinds: Kind[],
  raw: string,
  rows: SearchResult[],
  shown: Set<string>
): Promise<SearchResult[]> {
  const needs = filters.support || []
  const all = needScore(needs) + 3 * kinds.length
  const scored = rows.flatMap((row) => {
    if (shown.has(row.id) || (filters.scope && !row.reach) || !matchesListing(row, [], filters)) return []
    const lacking = missingNeeds(row, needs)
    if (!lacking) return []
    const otherKind = otherKinds(row, kinds)
    const score = needScore(needs, lacking) + 3 * (kinds.length - otherKind.length)
    if (score * 2 < all || (score === all && row.reach !== 'near')) return []
    // “Support” itself is worth saying only when it is all that is missing.
    const named = lacking.length > 1 || otherKind.length ? lacking.filter((id) => id !== 'support') : lacking
    return [{ row: { ...row, missing: [...needWords(raw, named), ...otherKind.map((k) => k.said)] }, score }]
  }).sort((a, b) => b.score - a.score || REACH_ORDER[a.row.reach || 'in'] - REACH_ORDER[b.row.reach || 'in'] ||
    (a.row.distance ?? Infinity) - (b.row.distance ?? Infinity) || b.row.ratingCount - a.row.ratingCount)
  const alike = new Map<string, number>()
  const best = scored.filter(({ row }) => {
    const n = (alike.get(row.missing.join()) || 0) + 1
    alike.set(row.missing.join(), n)
    return n <= 3
  }).slice(0, 6).map(({ row }) => row)
  return current(best, true, (row) => missingNeeds(row, needs) !== null)
}

/** The chosen sort. Rules are applied in order: the first that differs wins. */
function compareByRules(sort: SortOption | SortRule[], scoringWords: string[]) {
  const sortRules = rulesOf(sort)
  const compareByRule = (a: SearchResult, b: SearchResult, rule: SortRule): number => {
    const factor = rule.direction === 'asc' ? 1 : -1
    switch (rule.key) {
      case 'cost': {
        const aPrice = knownPrice(a)
        const bPrice = knownPrice(b)
        // Push unknown prices to the end regardless of direction.
        if (aPrice == null && bPrice == null) return 0
        if (aPrice == null) return 1
        if (bPrice == null) return -1
        return (aPrice - bPrice) * factor
      }
      case 'rating': {
        if (a.averageRating === b.averageRating) {
          // Tie-break by review volume (always more = better).
          return b.ratingCount - a.ratingCount
        }
        return (a.averageRating - b.averageRating) * factor
      }
      case 'reviews': {
        return (a.ratingCount - b.ratingCount) * factor
      }
      case 'distance': {
        const distA = a.distance ?? Infinity
        const distB = b.distance ?? Infinity
        if (distA === distB) return 0
        // Ascending = closest first.
        return (distA - distB) * (rule.direction === 'desc' ? -1 : 1)
      }
      case 'newest': {
        return (
          (new Date(a.created_at).getTime() - new Date(b.created_at).getTime()) *
          (rule.direction === 'asc' ? 1 : -1)
        )
      }
      case 'relevance':
      default: {
        // Relevance scoring: name match > description match > rating > reviews.
        let aScore = 0
        let bScore = 0
        // Each search word in the name counts more than in the description.
        for (const w of scoringWords) {
          aScore += a.name.toLowerCase().includes(w) ? 10 : 0
          bScore += b.name.toLowerCase().includes(w) ? 10 : 0
          aScore += a.description?.toLowerCase().includes(w) ? 5 : 0
          bScore += b.description?.toLowerCase().includes(w) ? 5 : 0
        }
        aScore += a.averageRating
        bScore += b.averageRating
        if (aScore !== bScore) return (aScore - bScore) * (rule.direction === 'asc' ? 1 : -1)
        return b.ratingCount - a.ratingCount
      }
    }
  }
  return (a: SearchResult, b: SearchResult) => {
    for (const rule of sortRules) {
      const cmp = compareByRule(a, b, rule)
      if (cmp !== 0) return cmp
    }
    return 0
  }
}

type SharedSearchFilters = Omit<SearchFilters, 'userLocation' | 'maxDistance' | 'kinds' | 'raw'> & {
  /** Read only the listings around this point (a distance limit). */
  within?: { lat: number; lng: number; km: number }
  /** For a need: leave out the kinds of place that are never offered for one. */
  services?: boolean
}

// Columns needed to filter, sort and work out distance.
const MATCH_COLUMNS = 'id, name, description, category, location, delivery, price, created_at, age_ranges, tags, cost_type, cost_source, source_type, source_ref, import_batch'

// Light rows (MATCH_COLUMNS), so even a match on every venue is a few MB.
const matchCache = sharedCache<SearchResult[]>({ ttlMs: 60_000, maxEntries: 20 })

// Full rows for the pages being shown.
const rowCache = sharedCache<Record<string, Resource>>({ ttlMs: 60_000, maxEntries: 300 })

function fullRows(ids: string[], requiredStatus?: string): Promise<Record<string, Resource>> {
  if (ids.length === 0) return Promise.resolve({})
  const read = async () => {
    const supabase = createClient()
    const rows = await inBatches(ids, async (batch) => {
      let query = supabase.from('resources').select('*')
      if (requiredStatus) query = query.eq('status', requiredStatus)
      const { data, error } = await query.in('id', batch)
      if (error) throw error
      return data || []
    })
    return Object.fromEntries(rows.map((r) => [r.id, r as Resource]))
  }
  // A withdrawn or edited listing must not be restored from the detail cache.
  return requiredStatus ? read() : rowCache(cacheKey([...ids].sort()), read)
}

/**
 * Which rows to read for a place, as a PostgREST filter: the ones around it,
 * and the ones without a map point or online, which may serve it from
 * elsewhere. towns.reach then decides on each row; most give no town.
 */
function areaFilter({ scope, within, support }: SharedSearchFilters): string | undefined {
  const box = (lat: number, lng: number, km: number) => {
    const north = km / 110.5
    const east = km / (111.3 * Math.max(0.05, Math.cos((lat * Math.PI) / 180)))
    return `and(geo_lat.gte.${(lat - north).toFixed(4)},geo_lat.lte.${(lat + north).toFixed(4)},` +
      `geo_lng.gte.${(lng - east).toFixed(4)},geo_lng.lte.${(lng + east).toFixed(4)})`
  }
  if (within) return box(within.lat, within.lng, within.km)
  if (!scope) return undefined
  const elsewhere = 'geo_lat.is.null,delivery.in.(online,both)'
  const edges = towns.box(scope)
  if (edges) return `and(geo_lat.gte.${edges[0].toFixed(4)},geo_lat.lte.${edges[2].toFixed(4)},geo_lng.gte.${edges[1].toFixed(4)},geo_lng.lte.${edges[3].toFixed(4)}),${elsewhere}`
  const town = towns.named(scope)
  if (town) return `${box(town.lat, town.lng, support ? 100 : 60)},${elsewhere}`
  if (scope.country && scope.country !== 'CA') {
    return `and(location->>country.not.is.null,location->>country.neq.Canada),geo_province.in.(${borderStates.join(',')})`
  }
  // A town we have no map point for, by its name. The name was typed without
  // accents, so a letter that can carry one matches any.
  if (scope.city) return `location->>city.ilike.${anyAccent(scope.city)}${scope.country ? `,${elsewhere}` : ''}`
  return scope.region ? `geo_province.eq.${scope.region.toUpperCase()},geo_province.is.null` : undefined
}

const anyAccent = (city: string) => city.replace(/[^\p{L}\p{N} ]/gu, '').replace(/[aceinouy]/g, '_').replace(/ /g, '%')
/** A listing in this town, or in the US in this county (“Cook County”, “Queens”). sameArea then decides on each row. */
const inTown = (scope: NonNullable<Scope>) => [`location->>city.ilike.${anyAccent(scope.city)}`,
  ...countiesIn({ ...scope, country: 'US' }).names.map((name) => `location->>county.ilike.${anyAccent(name)}`)].join(',')

/** The open listings from US lists (health centers and scripts/import-us-resources.mjs) that a search reads, beside
 * the listings every search does: those around a point, or in the town, county or state it names, and that state's
 * statewide agencies. Never all of the US: that is too many to check. */
function centersIn({ scope, within }: SharedSearchFilters): string | undefined {
  if (within) return nearHealthCenters(within) ? 'source_type.eq.open_data' : undefined
  if (!scope?.country || scope.country === 'CA') return
  // Puerto Rico and Guam are countries here, and states in that list.
  const state = scope.country === 'US' ? scope.region : scope.country.toLowerCase()
  if (!scope.city && !state) return
  // A big city typed with no state (“in Houston”) still has one, for what serves the whole state.
  const home = state || (scope.country === 'US' ? stateOfBigCity[scope.city] : undefined)
  const statewide = home ? `,and(tags.cs.{statewide},geo_province.eq.${home})` : ''
  return `and(source_type.eq.open_data${scope.city ? `,or(${inTown(scope)}${statewide})` : ''}${state ? `,geo_province.eq.${state}` : ''})`
}

/** Where the listings of a town are, for one our own list of towns doesn't have (“Elora Ontario”, “Miami Beach”). */
const listedTowns = sharedCache<{ country?: string; region?: string } | null>({ ttlMs: 10 * 60_000, maxEntries: 500 })
export async function listedTown(scope: NonNullable<Scope>): Promise<{ country?: string; region?: string } | null> {
  const { city, region, country } = scope
  return listedTowns(cacheKey({ city, region, country }), async () => {
    const { data, error } = await createClient().from('resources').select('location').eq('status', 'approved').or(inTown(scope)).limit(300)
    if (error) throw error
    const found = (data || []).map((row) => listingPlace(row.location)).flatMap((at) =>
      at && sameArea(at, { ...scope, country: country && at.country ? country : at.country, region: at.region && region }) ? [at] : [])
    if (!found.length) return null
    // A name on both sides of the border is ours. In the US, Springfield is in several states and Miami Beach in one.
    const abroad = found.every((at) => at.country && at.country !== 'CA') ? found : []
    const [most] = Array.from(new Set(abroad.map((at) => at.country!)))
      .sort((a, b) => abroad.filter((at) => at.country === b).length - abroad.filter((at) => at.country === a).length)
    const states = new Set(abroad.filter((at) => at.country === most).map((at) => at.region))
    return { country: most, region: most === 'US' && states.size === 1 ? Array.from(states)[0] : undefined }
  }).catch(() => null)
}

/**
 * The venues matching everything except distance, with their ratings. The
 * same for everyone (approved venues and ratings are public), so it is
 * cached. Every filter runs in the database, so all matches are found, not
 * just those among the first 1,000 rows. Throws if a query fails.
 */
async function matchResources(filters: SharedSearchFilters): Promise<SearchResult[]> {
  const index = await ratingIndex()
  const words = searchWords(filters.query)
  const groups = textGroups(filters, words)

  // Filters that come from ratings narrow the venues to a list of ids.
  let allowed: Set<string> | null = null
  const narrow = (ids: string[]) => {
    const next = new Set(ids)
    allowed = allowed ? new Set(Array.from(allowed).filter((id) => next.has(id))) : next
  }

  // Minimum rating: explicit minRating wins, else the lowest selected
  // rating-star bucket. Unrated venues only pass a minimum of 1 or less.
  const effectiveMinRating =
    filters.minRating ??
    (filters.ratingStars && filters.ratingStars.length > 0 ? Math.min(...filters.ratingStars) : undefined)
  if (effectiveMinRating && effectiveMinRating > 1) {
    narrow(
      Array.from(index.stats)
        .filter(([, s]) => s.averageRating >= effectiveMinRating)
        .map(([id]) => id)
    )
  }

  // Norms: at least one rating scored the venue for a selected norm.
  if (filters.barriers && filters.barriers.length > 0) {
    narrow(
      Array.from(index.normKeys)
        .filter(([, keys]) => filters.barriers!.some((b) => keys.has(b)))
        .map(([id]) => id)
    )
  }
  // A short wait: what people who used it said, or what the service states (STEP 83).
  if (filters.shortWait) narrow(await shortWaitIds())
  // Connection types: at least one rating by someone with a chosen connection
  // (the rater_connection_types snapshot taken when they rated).
  if (filters.connectionTypes && filters.connectionTypes.length > 0) {
    narrow(
      Array.from(index.raterTypes)
        .filter(([, types]) => filters.connectionTypes!.some((t) => types.has(t)))
        .map(([id]) => id)
    )
  }
  if (allowed !== null && (allowed as Set<string>).size === 0) return []

  // Conditions match a venue's own text, or the norm keys in its ratings.
  const cond = filters.conditions && filters.conditions.length > 0 ? conditionMatch(filters.conditions) : null
  const condKeys = cond ? cond.text : null
  const condIds = cond
    ? Array.from(index.normKeys)
        .filter(([, keys]) => Array.from(keys).some((k) => cond.rated.has(k.toLowerCase())))
        .map(([id]) => id)
    : []

  const needs = filters.support || []
  const fits = (row: any) => matchesListing(row, needs, filters)
  // Someone may be typing a service's name (“Black Creek Community Health
  // Centre”), not a list of needs, so names are looked up beside them.
  const [matching, named] = await Promise.all([
    queryMatches(filters, groups, allowed, condKeys, condIds),
    needs.length ? Promise.all((filters.names || []).map(namedLike)).then((found) => found.flat()) : [],
  ])
  let rows = Array.from(new Map([...matching, ...named].map((r) => [r.id, r])).values()).filter(fits)
  // Nothing has every word: show venues with any of them, most words first.
  if (rows.length === 0 && !needs.length && !filters.scope && !filters.groups?.length && words.length > 1) {
    rows = (await queryMatches(filters, [words, ...extraGroups(filters)], allowed, condKeys, condIds)).filter(fits)
  }

  // "Rare", "Highly requested" and the Trending tiers come from real save
  // counts (get_resource_badges), so they are checked on the matches. Any one
  // keeps a venue; "Autinerary's Own" is a column, filtered in the query.
  const badgeTags = badgeFilters(filters)
  if (badgeTags.length > 0 && rows.length > 0) {
    const supabase = createClient()
    const keep = new Set<string>()
    const ids = rows.map((r) => r.id as string)
    for (let i = 0; i < ids.length; i += 1000) {
      const { data, error } = await supabase.rpc('get_resource_badges', { p_resource_ids: ids.slice(i, i + 1000) })
      if (error) throw error
      for (const b of (data || []) as Record<string, any>[]) {
        if (badgeTags.some((t) => meetsBadge(b, t))) keep.add(b.resource_id)
      }
    }
    rows = rows.filter((r) => keep.has(r.id))
  }

  return rows.map((r) => {
    const s = index.stats.get(r.id)
    return {
      ...r,
      averageRating: s?.averageRating || 0,
      ratingCount: s?.ratingCount || 0,
      distance: undefined,
    } as SearchResult
  })
}

/** Listings with all the typed words in their name, in that order (isNamed decides). */
async function namedLike(name: string): Promise<any[]> {
  const words = cleanTerm(name).split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  if (words.length < 2 || words.length > 8) return []
  const { data, error } = await createClient().from('resources').select(MATCH_COLUMNS)
    .eq('status', 'approved').ilike('name', `%${words.join('%')}%`).order('id').limit(50)
  if (error) throw error
  return data || []
}

/** Is this a listing's name, or whole words in one (“La Casa”)? Asked only about words of another language. */
const listingNames = sharedCache<boolean>({ ttlMs: 10 * 60_000, maxEntries: 500 })
export async function listingNamed(name: string): Promise<boolean> {
  const words = cleanTerm(name).split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  if (!words.length || words.length > 8) return false
  return listingNames(cacheKey({ words }), async () => {
    // One word has to be all of the name: “terapeuta” is in many. In the US list, so are words like “clínica dental”.
    const { data, error } = await createClient().from('resources').select('name').eq('status', 'approved').or(notHealthCenters)
      .ilike('name', words.length > 1 ? `%${words.join('%')}%` : words[0]).limit(20)
    if (error) throw error
    const said = ` ${plainKey(name)} `
    return (data || []).some((row) => ` ${plainKey(row.name)} `.includes(said))
  }).catch(() => false)
}

/** All venues matching the filters, as light rows. Every text group must match, any word in it. */
async function queryMatches(
  filters: SharedSearchFilters,
  groups: string[][],
  allowed: Set<string> | null,
  condKeys: Set<string> | null,
  condIds: string[]
): Promise<any[]> {
  const supabase = createClient()
  const area = areaFilter(filters), centers = centersIn(filters)
  // Results that are checked and counted must be read in full, or not at all.
  const checked = Boolean(filters.support?.length || filters.scope || filters.costType || filters.within)

  const base = (mode?: 'withCount' | 'countOnly') => {
    let query = supabase
      .from('resources')
      .select(mode === 'countOnly' ? 'id' : MATCH_COLUMNS, mode && { count: 'exact', head: mode === 'countOnly' })
      .eq('status', filters.status || 'approved')

    // Text: every group somewhere in the name, description or category; a
    // group is one search word, or the words that mean the same kind of place.
    for (const group of groups) query = query.or(inNameDescriptionOrCategory(group))
    if (area) query = query.or(area)
    query = query.or([notHealthCenters, ...(centers ? [centers] : [])].join(','))
    if (filters.services) query = query.not('category', 'in', `(${venueCategories.map((c) => `"${c}"`).join(',')})`)

    // Category filter.
    //
    // Matched case-insensitively rather than with .in(), which is exact. The
    // stored values are Title Case and sometimes multi-word -- 'Park',
    // 'Community Center', 'Support Group' -- while everything that LINKS to a
    // category uses a lowercase slug ('park'). ilike with no wildcards is an
    // exact match that ignores case. Values are escaped for the PostgREST
    // filter grammar because commas and parens are separators there.
    if (filters.categories && filters.categories.length > 0) {
      const escaped = filters.categories
        .map((c) => String(c).replace(/["\\]/g, '\\$&'))
        .map((c) => `category.ilike."${c}"`)
      query = query.or(escaped.join(','))
    }

    // Age bands: a resource matches if it serves ANY selected band. Resources
    // with an empty age_ranges do not match -- unknown is not universal.
    if (filters.ageRanges && filters.ageRanges.length > 0) {
      query = query.overlaps('age_ranges', filters.ageRanges)
    }

    // "Autinerary's Own" is a plain column.
    if (filters.specialTags?.includes('first_party')) {
      query = query.eq('is_first_party', true)
    }

    if (filters.sourceTypes && filters.sourceTypes.length > 0) {
      query = query.in('source_type', filters.sourceTypes)
    }

    // Tags, delivery and age (STEP 78), as the database search does. Free,
    // paid and a price are decided by matchesListing, from all the cost fields.
    for (const group of filters.tagGroups || []) {
      if (group.length > 0) query = query.overlaps('tags', group)
    }
    if (filters.costType) query = query.or(`cost_type.eq.${filters.costType},cost_type.is.null`)
    if (filters.minPrice && filters.minPrice > 0) query = query.gt('price', 0)
    if (filters.delivery) query = query.in('delivery', [filters.delivery, 'both'])
    if (filters.startedAfter) query = query.gte('created_at', filters.startedAfter)

    // Life areas (folded-in Resource Roadmap domains), best-effort: any of the
    // area's keywords in the name, description or category.
    if (filters.lifeAreas && filters.lifeAreas.length > 0) {
      const keywords = lifeAreaKeywords(filters.lifeAreas).map(cleanTerm).filter(Boolean)
      if (keywords.length > 0) query = query.or(inNameDescriptionOrCategory(keywords))
    }

    return query
  }

  // A condition filter is a union: venues whose text matches, plus venues
  // whose ratings carry the condition (in batches of ids). Rating-based
  // filters narrow every query to their ids, also in batches.
  const variants: { keys?: string[]; ids?: string[] }[] = condKeys
    ? [
        { keys: Array.from(condKeys).map(cleanTerm).filter(Boolean) },
        ...Array.from({ length: Math.ceil(condIds.length / ID_BATCH) }, (_, i) => ({
          ids: condIds.slice(i * ID_BATCH, (i + 1) * ID_BATCH),
        })),
      ]
    : [{}]
  const allowedIds = allowed ? Array.from(allowed) : null
  const allowedBatches: (string[] | null)[] = allowedIds
    ? Array.from({ length: Math.ceil(allowedIds.length / ID_BATCH) }, (_, i) =>
        allowedIds.slice(i * ID_BATCH, (i + 1) * ID_BATCH)
      )
    : [null]

  const found = new Map<string, any>()
  await Promise.all(
    allowedBatches.flatMap((batch) =>
      variants.map(async (variant) => {
        const matching = (mode?: 'withCount' | 'countOnly') => {
          let query = base(mode)
          if (batch) query = query.in('id', batch)
          if (variant.keys && variant.keys.length > 0) query = query.or(inNameDescriptionOrCategory(variant.keys))
          if (variant.ids) query = query.in('id', variant.ids)
          return query
        }
        const rows = await readAll(
          (from, to, withCount) => matching(withCount ? 'withCount' : undefined).order('id').range(from, to),
          checked ? { count: () => matching('countOnly'), most: MAX_CHECKED } : undefined
        )
        if (checked && (rows.some(row => typeof row?.id !== 'string' || !row.id.trim() ||
            typeof row.name !== 'string' || !row.name.trim()) || new Set(rows.map(row => row.id)).size !== rows.length)) {
          throw new Error('Invalid search candidates')
        }
        for (const row of rows) found.set(row.id, row)
      })
    )
  )
  return Array.from(found.values())
}

/**
 * Get all unique categories from approved resources
 */
// Read every approved place, not just the first 1000 rows the database sends
// by default: with about 9,700 places, small categories (Child Care, with 4)
// were missing from the filter list. Shared for a minute.
const categoriesCache = sharedCache<string[]>({ ttlMs: 60_000, maxEntries: 1 })

export async function getResourceCategories(): Promise<string[]> {
  try {
    return await categoriesCache('all', async () => {
      const supabase = createClient()
      // Every category, however many places (STEP 77); the old way below
      // until it is applied.
      const listed = await supabase.rpc('resource_categories')
      if (!listed.error && Array.isArray(listed.data)) {
        return (listed.data as unknown[]).map((c) => (typeof c === 'string' ? c : (c as any)?.resource_categories)).filter(Boolean)
      }
      const rows = await readAll((from, to, withCount) =>
        supabase
          .from('resources')
          .select('category', withCount ? { count: 'exact' } : undefined)
          .eq('status', 'approved')
          .order('id')
          .range(from, to),
      )
      return [...new Set(rows.map((r) => r.category).filter(Boolean))].sort()
    })
  } catch (error) {
    console.error('Error fetching categories:', error)
    return []
  }
}

/**
 * Get search suggestions based on common queries
 */
export async function getSearchSuggestions(query: string, limit: number = 5): Promise<string[]> {
  // These are names of listings. A place or a mix of needs isn't one.
  if (!query || query.length < 2 || placeScope(query) || supportNeeds(query).length > 1) return []

  const supabase = createClient()
  // Escaped and quoted (lib/search/words.ts): a comma, bracket, % or _ in what
  // someone typed used to change the filter itself.
  const like = orIlikeValue(query.slice(0, 200))
  const { data, error } = await supabase
    .from('resources')
    .select('name, category, description')
    .eq('status', 'approved')
    .or(notHealthCenters)
    .or(`name.ilike.${like},category.ilike.${like}`)
    .limit(limit * 2) // Get more to filter unique

  if (error) {
    console.error('Error fetching search suggestions:', error)
    return []
  }

  if (!data) return []

  // Extract unique suggestions from name and category
  const suggestions = new Set<string>()
  for (const resource of data) {
    if (eventEnded(resource)) continue
    if (resource.name.toLowerCase().includes(query.toLowerCase())) {
      suggestions.add(resource.name)
    }
    if (resource.category.toLowerCase().includes(query.toLowerCase())) {
      suggestions.add(resource.category)
    }
    if (suggestions.size >= limit) break
  }

  return Array.from(suggestions).slice(0, limit)
}
