import { createServerSupabase } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { isAdult } from '@/lib/age'
import { childsAccount } from '@/lib/childAccount'
import { isPicks, isStory, isTags, record, revision, type Story } from '@/lib/experiences'
import { nearOf, storiesForMix } from '@/lib/mixStories'
import { privateChoices } from '@/lib/norms/private'
import { recordAchievement } from '@/lib/server/achievements'

export const dynamic = 'force-dynamic'

const table = 'path_experiences'
const reviewColumns = 'revision,status,story,tags,matching_consent,consent_version'
const response = (data: object, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
const unavailable = () => response({ error: 'Could not confirm experiences.' }, 503)
const invalid = () => response({ error: 'Check the story and permissions.' }, 400)
const denied = () => response({ error: 'Not available for this account.' }, 403)
const conflict = () => response({ error: 'Account or revision changed.' }, 409)

function submission(row: unknown) {
  if (!record(row) || !revision(row.revision) || row.consent_version !== 1 || !isStory(row.story) ||
      !isTags(row.tags) || row.matching_consent !== (row.tags.length > 0) ||
      (row.status !== 'pending' && row.status !== 'approved' && row.status !== 'rejected')) throw Error()
  return { revision: row.revision, status: row.status, story: row.story, tags: row.tags }
}

function stories(rows: unknown): Story[] {
  if (!Array.isArray(rows)) throw Error()
  return rows.map(row => {
    if (!isStory(row?.story)) throw Error()
    return row.story
  })
}

async function handle(req: Request) {
  try {
    const session = createServerSupabase()
    const { data: { user }, error } = await session.auth.getUser()
    if (error || !user?.id || user.is_anonymous || user.app_metadata?.provider === 'anonymous') return response({ error: 'Sign in.' }, 401)
    const owner = user.id
    if (req.headers.get('x-hurtle-owner') !== owner) return conflict()
    const eligible = !childsAccount(user) && isAdult(user.app_metadata?.date_of_birth)
    const db = createAdminClient()
    const canReview = async () => {
      if (!eligible) return false
      const check = await session.rpc('is_admin')
      return !check.error && check.data === true
    }

    if (req.method === 'GET') {
      // Keep withdrawal available even if adult eligibility changes or the gallery fails.
      const own = await db.from(table).select(reviewColumns).eq('user_id', owner).maybeSingle()
      if (own.error) return unavailable()
      const mine = own.data === null ? null : submission(own.data)
      let gallery: Story[] | null = []
      let reviewer = false
      if (eligible) {
        try {
          const listed = await db.from(table).select('story').eq('status', 'approved').eq('consent_version', 1)
            .order('consented_at', { ascending: false }).limit(50)
          gallery = listed.error ? null : stories(listed.data)
        } catch { gallery = null }
        reviewer = await canReview().catch(() => false)
      }
      return response({ owner, eligible, canReview: reviewer, mine, stories: gallery })
    }

    if (req.headers.get('origin') !== new URL(req.url).origin || !/^application\/json(?:;|$)/i.test(req.headers.get('content-type') || '')) return denied()
    const raw = await req.text()
    if (raw.length > 8192) return invalid()
    let input: unknown
    try { input = JSON.parse(raw) } catch { return invalid() }
    if (!record(input)) return invalid()
    const size = Object.keys(input).length
    const prior = input.revision
    if (req.method === 'DELETE') {
      if (size !== 1 || !revision(prior)) return invalid()
      const removed = await db.from(table).delete().eq('user_id', owner).eq('revision', prior).select('revision').maybeSingle()
      if (removed.error) return unavailable()
      return removed.data?.revision === prior ? response({ owner, withdrawn: true }) : conflict()
    }
    if (!eligible) return denied()

    if (req.method === 'PUT') {
      if (size !== 6 || input.publish !== true || input.version !== 1 || !isStory(input.story) || !isTags(input.tags) ||
          input.allowMatching !== (input.tags.length > 0) || (prior !== null && !revision(prior))) return invalid()
      // No upsert: a stale edit must not resurrect a withdrawn submission. The
      // database issues a fresh revision and timestamp even for identical text.
      const values = { revision: crypto.randomUUID(), story: input.story, tags: input.tags,
        matching_consent: input.allowMatching, consent_version: 1, status: 'pending' }
      const write = prior === null ? db.from(table).insert({ user_id: owner, ...values })
        : db.from(table).update(values).eq('user_id', owner).eq('revision', prior)
      const saved = await write.select('user_id,revision,status').maybeSingle()
      if (saved.error) return saved.error.code === '23505' ? conflict() : unavailable()
      if (!saved.data) return conflict()
      if (saved.data.user_id !== owner || saved.data.status !== 'pending' || !revision(saved.data.revision) || saved.data.revision === prior) return unavailable()
      await recordAchievement(owner, 'first_story')
      return response({ owner, revision: saved.data.revision, status: 'pending' })
    }

    if (req.method === 'POST' && input.action === 'match') {
      // Up to three of the authenticated viewer's own stored filters. No arbitrary
      // probes, impact levels, tags, author handles or matching counts in the response.
      const { picked } = input
      if (size !== 2 || !isPicks(picked)) return invalid()
      const filters = await db.from('private_norms').select('user_id,choices').eq('user_id', owner).maybeSingle()
      if (filters.error) return unavailable()
      if (filters.data === null) return response({ owner, needsChoices: true, shared: 0, stories: [] })
      const saved = privateChoices(filters.data?.choices)
      if (filters.data?.user_id !== owner || !saved) return unavailable()
      // Their saved choices changed since they were shown.
      if (!picked.every(id => saved.some(c => c.id === id))) return conflict()
      const result = await db.rpc('matching_path_experiences', { viewer: owner, picked })
      if (result.error) return unavailable()
      const matches = stories(result.data)
      if (matches.length < 3) return response({ owner, needsChoices: false, shared: 0, stories: [] })
      return response({ owner, needsChoices: false, shared: result.data[0].shared, stories: matches })
    }

    if (req.method === 'POST' && input.action === 'mix' && size === 1) {
      // The same match, with the choices picked here. Which ones is never said.
      const [mix, own] = await Promise.all([storiesForMix(db, owner), db.from(table).select('status').eq('user_id', owner).maybeSingle()])
      if (own.error) return unavailable()
      return response({ owner, ...mix, near: mix.stories.map(nearOf), mine: own.data?.status ?? null })
    }

    if (!await canReview()) return denied()
    if (req.method === 'POST' && input.action === 'queue' && size === 1) {
      const pending = await db.from(table).select(reviewColumns).eq('status', 'pending').neq('user_id', owner)
        .order('consented_at', { ascending: true }).limit(25)
      if (pending.error || !Array.isArray(pending.data)) return unavailable()
      return response({ owner, queue: pending.data.map(submission) })
    }
    if (req.method === 'PATCH' && size === 3 && input.checked === true && revision(prior) &&
        (input.decision === 'approved' || input.decision === 'rejected')) {
      const result = await db.from(table).update({ status: input.decision }).neq('user_id', owner)
        .eq('revision', prior).eq('consent_version', 1).eq('status', 'pending').select('revision,status').maybeSingle()
      if (result.error) return unavailable()
      return result.data?.revision === prior && result.data.status === input.decision ? response({ owner, reviewed: true }) : conflict()
    }
    return invalid()
  } catch { return unavailable() }
}

export { handle as GET, handle as POST, handle as PUT, handle as DELETE, handle as PATCH }