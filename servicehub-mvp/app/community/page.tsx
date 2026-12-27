'use client'

import RelationshipBadge from '@/components/community/RelationshipBadge'
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { contentNoteLabel } from '@/lib/community/contentNotes'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  Search,
  MessagesSquare,
  Clock,
  TrendingUp,
  MessageCircleQuestion,
  CheckCircle2,
  Lightbulb,
  Plus,
  Award,
  ChefHat,
  Cookie,
  ExternalLink,
  PenLine,
  Users,
  Boxes,
} from 'lucide-react'
import ChefAvatar from '@/components/community/ChefAvatar'
import RulesDialog, { useCommunityRules } from '@/components/community/RulesDialog'
import type { CommunityPostSummary, FeedSort } from '@/types/community'
import BadgeList from '@/components/community/BadgeList'
import Navbar from '@/components/layout/Navbar'
import Footer from '@/components/layout/Footer'
import Breadcrumbs from '@/components/layout/Breadcrumbs'
import TidbitsFilterSidebar from '@/components/community/TidbitsFilterSidebar'
import { GroupReadError, useCommunityGroups } from '@/components/community/GroupDirectory'
import { lengthOf } from '@/lib/community/tidbits'
import { checkedTopics, discoverableGroup, offeredTopics, restrictsPosts, type FeedTopics } from '@/lib/community/discovery'

/** Posts per page of the feed (the posts API's own default). */
const FEED_PAGE_SIZE = 20

interface FeedResponse {
  topics?: FeedTopics | null
  posts: CommunityPostSummary[]
  page: number
  page_size: number
  /** False before STEP 83: questions only. */
  tidbits?: boolean
  chefs_pick?: CommunityPostSummary | null
}

// The Tidbits round (STEP 83): what kind of post, and the Tidbits' own filters.
const KINDS = [
  { id: 'all', label: 'All' },
  { id: 'tidbit', label: 'Tidbits' },
  { id: 'question', label: 'Questions' },
] as const
const SOURCES = [
  { id: '', label: 'From anywhere' },
  { id: 'internal_rated', label: 'Our own, rated' },
  { id: 'internal_unrated', label: 'Our own, not rated yet' },
  { id: 'external', label: 'Reviews of outside articles' },
]

/** "Tidbit · 320 words", the group, and where it came from. */
function TidbitBadges({ p }: { p: CommunityPostSummary }) {
  if (p.kind !== 'tidbit') return null
  return (
    <>
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-950">
        <ChefHat className="h-3 w-3" aria-hidden="true" /> {lengthOf(p.length_type).label}
      </span>
      {p.source === 'external' && (
        <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-950">
          <ExternalLink className="h-3 w-3" aria-hidden="true" /> Review{p.external_platform ? ` · ${p.external_platform}` : ''}
        </span>
      )}
      {(p.item_count ?? 0) > 0 && (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-950">
          <Boxes className="h-3 w-3" aria-hidden="true" /> {p.item_count} {p.item_count === 1 ? 'resource' : 'resources'}
        </span>
      )}
    </>
  )
}

const SORTS: ReadonlyArray<{ id: FeedSort; label: string; icon: typeof Clock }> = [
  { id: 'recent', label: 'Recent', icon: Clock },
  // The best Tidbits first, by their Well-Dones (the Tidbits round, Goal 10).
  { id: 'best', label: 'Best', icon: Award },
  { id: 'top', label: 'Top', icon: TrendingUp },
  { id: 'unanswered', label: 'Unanswered', icon: MessageCircleQuestion },
  { id: 'solved', label: 'Solved', icon: CheckCircle2 },
  // Odosa's "Solutions": posts where the author recorded the key sentence
  // that unlocked it. Distinct from Solved, which only means someone's
  // answer was accepted.
  { id: 'solutions', label: 'Solutions', icon: Lightbulb },
]

function FeedInner() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const sort = (searchParams?.get('sort') as FeedSort) || 'recent'
  const initialQ = searchParams?.get('q') ?? ''
  const initialBarrier = searchParams?.get('barrier') ?? ''
  const from = searchParams?.get('from') ?? ''
  const context = searchParams?.get('context') ?? ''

  const [q, setQ] = useState(initialQ)
  // Multi-select now (Odosa: same filter list as ResourceHub). The URL still
  // carries a comma-separated `barrier`, so existing single-value links from
  // Goal Planning keep working.
  const barriers = useMemo(() => initialBarrier.split(',').filter(Boolean), [initialBarrier])
  const [conditions, setConditions] = useState<string[]>([])
  const [lifeAreas, setLifeAreas] = useState<string[]>([])
  const [showFilters, setShowFilters] = useState(false)
  const [posts, setPosts] = useState<CommunityPostSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const kind = (searchParams?.get('kind') as 'all' | 'tidbit' | 'question') || 'all'
  const length = searchParams?.get('length') ?? ''
  const source = searchParams?.get('source') ?? ''
  const integrated = searchParams?.get('integrated') === '1'
  const group = searchParams?.get('group') ?? ''
  const [tidbitsOpen, setTidbitsOpen] = useState(true)
  const [chefsPick, setChefsPick] = useState<CommunityPostSummary | null>(null)
  const directory = useCommunityGroups()
  const groups = directory.groups?.filter(discoverableGroup) ?? []
  const [topics, setTopics] = useState<FeedTopics | null>({ norms: [], areas: [] })
  const rules = useCommunityRules()
  const [rulesOpen, setRulesOpen] = useState(false)
  // The first time someone opens Tidbits: the two pages of rules (Goal 2).
  useEffect(() => {
    if (rules.needed) setRulesOpen(true)
  }, [rules.needed])

  const withOriginContext = useCallback(
    (path: string) => {
      const params = new URLSearchParams()
      if (from) params.set('from', from)
      if (context) params.set('context', context)
      const query = params.toString()
      return query ? `${path}?${query}` : path
    },
    [from, context]
  )

  const setQuery = useCallback(
    (next: Partial<{ sort: FeedSort; q: string; barrier: string; kind: string; length: string; source: string; integrated: string; group: string }>) => {
      const params = new URLSearchParams(searchParams?.toString())
      for (const key of ['kind', 'length', 'source', 'integrated', 'group'] as const) {
        const v = next[key]
        if (v === undefined) continue
        if (v && v !== 'all') params.set(key, v)
        else params.delete(key)
      }
      if (next.sort !== undefined) params.set('sort', next.sort)
      if (next.q !== undefined) {
        if (next.q) params.set('q', next.q)
        else params.delete('q')
      }
      if (next.barrier !== undefined) {
        if (next.barrier) params.set('barrier', next.barrier)
        else params.delete('barrier')
      }
      router.push(`/community?${params.toString()}`)
    },
    [router, searchParams]
  )

  // The feed's filters, as the posts API reads them.
  const feedParams = useCallback(() => {
    const params = new URLSearchParams()
    params.set('sort', sort)
    if (q) params.set('q', q)
    // Conditions are norm tokens too ('autism:level_2'); send the base norm so
    // a level selection still narrows the feed rather than matching nothing.
    const normTokens = [...barriers, ...conditions.map((c) => c.split(':')[0])]
    const uniqueNorms = Array.from(new Set(normTokens.filter(Boolean)))
    if (uniqueNorms.length) params.set('barrier', uniqueNorms.join(','))
    if (lifeAreas.length) params.set('category', lifeAreas.join(','))
    if (kind !== 'all') params.set('kind', kind)
    if (kind !== 'question') {
      if (length) params.set('length', length)
      if (source) params.set('source', source)
      if (integrated) params.set('integrated', '1')
      if (group) params.set('group', group)
    }
    params.set('page_size', String(FEED_PAGE_SIZE))
    return params
  }, [sort, q, barriers, conditions, lifeAreas, kind, length, source, integrated, group])

  // "Show more": the next page of the same feed. Only the first 20 posts
  // ever loaded (bug audit, 17 November 2026, item 33). A full page means
  // there may be more. feedVersion changes with the filters, so a page that
  // arrives after they changed is dropped.
  const [feedPage, setFeedPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreError, setMoreError] = useState<string | null>(null)
  const feedVersion = useRef(0)
  const [retryFeed, setRetryFeed] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const version = ++feedVersion.current
    setLoading(true)
    setPosts([])
    setChefsPick(null)
    setError(null)
    setLoadingMore(false)
    setMoreError(null)
    const params = feedParams()
    fetch(`/api/community/posts?${params.toString()}`, { signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`Load failed (${res.status})`)
        return (await res.json()) as FeedResponse
      })
      .then((data) => {
        if (signal.aborted || version !== feedVersion.current) return
        if (!Array.isArray(data.posts)) throw new Error('Posts unavailable')
        setPosts(data.posts)
        setTopics(checkedTopics(data.topics))
        setFeedPage(1)
        setHasMore((data.posts ?? []).length >= FEED_PAGE_SIZE)
        setTidbitsOpen(data.tidbits !== false)
        setChefsPick(data.chefs_pick ?? null)
      })
      .catch(() => {
        if (signal.aborted || version !== feedVersion.current) return
        setTopics(null)
        setError('Posts couldn’t be loaded just now. Please try again.')
      })
      .finally(() => { if (!signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [feedParams, retryFeed])

  const showMore = async () => {
    if (loadingMore) return
    const version = feedVersion.current
    const next = feedPage + 1
    setLoadingMore(true)
    setMoreError(null)
    try {
      const params = feedParams()
      params.set('page', String(next))
      const res = await fetch(`/api/community/posts?${params.toString()}`)
      if (!res.ok) throw new Error(`Load failed (${res.status})`)
      const data = (await res.json()) as FeedResponse
      if (version !== feedVersion.current) return
      if (!Array.isArray(data.posts)) throw new Error('Posts unavailable')
      const more = data.posts
      // Activity can move a post between pages while reading: never twice.
      setPosts((cur) => {
        const seen = new Set(cur.map((p) => p.id))
        return [...cur, ...more.filter((p) => !seen.has(p.id))]
      })
      setFeedPage(next)
      setHasMore(more.length >= FEED_PAGE_SIZE)
    } catch {
      if (version === feedVersion.current) setMoreError('More posts couldn’t be loaded just now. Please try again.')
    } finally {
      if (version === feedVersion.current) setLoadingMore(false)
    }
  }

  const activeFilterCount = barriers.length + conditions.length + lifeAreas.length
  const filtered = activeFilterCount > 0 || Boolean(q.trim() || length || source || integrated || group) || kind !== 'all' || restrictsPosts(sort)

  const toggleIn = (list: string[], value: string) =>
    list.includes(value) ? list.filter((x) => x !== value) : [...list, value]

  const clearFilters = (all = false) => {
    setConditions([])
    setLifeAreas([])
    if (all) {
      setQ('')
      setQuery({ q: '', barrier: '', kind: 'all', length: '', source: '', integrated: '', group: '', sort: restrictsPosts(sort) ? 'recent' : sort })
    } else if (initialBarrier) setQuery({ barrier: '' })
  }

  const offered = offeredTopics(topics, barriers, conditions, lifeAreas)
  const filterPanel = (offered.norms.length > 0 || offered.areas.length > 0) && (
    <TidbitsFilterSidebar
      topics={offered}
      barriers={barriers}
      conditions={conditions}
      lifeAreas={lifeAreas}
      onBarrierToggle={b => setQuery({ barrier: toggleIn(barriers, b).join(',') })}
      onConditionsChange={setConditions}
      onLifeAreaToggle={(a) => setLifeAreas((cur) => toggleIn(cur, a))}
      onClear={() => clearFilters()}
    />
  )

  // Odosa: "Tabs above from ResourceHub are completely missing; how will a
  // user get back to ResourceHub from here?" - Tidbits rendered no Navbar,
  // so it was a dead end. Same chrome and same sidebar layout as search, so
  // the two read as one product rather than two apps.
  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />
      <Breadcrumbs items={[{ label: 'Home', href: '/' }, { label: 'Tidbits', href: '/community' }]} />
      <main id="main-content" className="hub-shell flex-1 pb-8 pt-3">
        <div className="mb-6 border-b border-slate-200 pb-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <MessagesSquare className="h-6 w-6 text-indigo-700" aria-hidden="true" />
                <h1 className="hub-title">Tidbits</h1>
              </div>
              <p className="mt-2 max-w-2xl text-slate-700">
                Ask a question or read about what worked for others. Post under a pseudonym or anonymously.
              </p>
              {/* Visible safety signals (Riipen Labs, Group 15: "clear moderation
                  policy, content warnings, and an easy report path, especially
                  for first-time posters"). */}
              <p className="mt-1 text-sm text-gray-600">
                Moderated by the Autinerary team. Report anything from the post itself.{' '}
                <Link href="/community/guidelines" className="font-bold text-indigo-800 underline underline-offset-2">Community guidelines</Link>
              </p>
              {/* Riipen Labs, Group 34: the community features "lack transparency";
                  explain how each one works and why it is there. Each line is what
                  the code does: generated pseudonyms, community_cast_vote (never
                  your own), the accept route, karma in 2026_community_tidbits.sql,
                  threshold badges, reports to the /admin/community queue, and
                  author delete. Update this when any of those change. */}
              <details className="mt-2 max-w-2xl text-sm text-gray-700">
                <summary className="min-h-[44px] cursor-pointer py-3 font-bold text-indigo-800 hover:underline">
                  How Tidbits works
                </summary>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  <li>A Tidbit is a short piece, up to 500 words; a Tadbit, up to 1000. You write them in a group you&apos;ve joined, and you can publish one anonymously.</li>
                  <li>Reading a Tidbit to the end is a Bite. Rating one, 1 to 5, is a Well-Done. Best puts the best-rated first, and the best of the week is the Chef&apos;s pick.</li>
                  <li>Slurs aren&apos;t published, and swear words are bleeped, automatically.</li>
                  <li>You post under a pseudonym, not your real name.</li>
                  <li>You can vote other people&apos;s posts and answers up or down.</li>
                  <li>The person who asked can accept one answer as the solution.</li>
                  <li>Helpful points are up-votes minus down-votes, plus 15 for each accepted answer.</li>
                  <li>Badges mark milestones, like a first post.</li>
                  <li>You can report a post or answer. A moderator reviews it and may remove it.</li>
                  <li>You can delete your own posts and answers.</li>
                  <li>It is a place to learn from each other, not a contest.</li>
                </ul>
              </details>
            </div>
            <div className="flex flex-col items-stretch gap-2 sm:items-end">
              <div className="flex flex-wrap gap-2">
                {tidbitsOpen && (
                  <Link href="/community/write" className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 font-bold text-indigo-800 hover:border-indigo-500">
                    <PenLine className="w-4 h-4" aria-hidden="true" />
                    Write a Tidbit
                  </Link>
                )}
                <Link
                  href={withOriginContext('/community/new')}
                  className="hub-action"
                >
                  <Plus className="w-4 h-4" />
                  Ask a question
                </Link>
              </div>
              {tidbitsOpen && (
                <div className="flex flex-wrap gap-x-4 text-sm">
                  <Link href="/community/mine" className="inline-flex items-center font-bold text-indigo-800 underline underline-offset-2">My Tidbits</Link>
                  {groups.length > 0 && <Link href="/community/groups" className="inline-flex items-center gap-1 font-bold text-indigo-800 underline underline-offset-2">
                    <Users className="h-4 w-4" aria-hidden="true" /> Groups
                  </Link>}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="flex gap-6">
          {/* Filters — same taxonomy as ResourceHub search, minus everything
              that only applies to a place you visit (cost, distance, rating,
              resource type). A post has no price and no address. */}
          {filterPanel && <aside className="hidden shrink-0 lg:block lg:w-72">
            {/* Same self-scrolling behaviour as the search sidebar. */}
            <div className="hub-sheet hub-filters sticky top-[5.5rem] max-h-[calc(100dvh-6.5rem)] overflow-y-auto overscroll-contain p-4">
              {filterPanel}
            </div>
          </aside>}

          <div className="flex-1 min-w-0">
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="relative min-w-0 flex-1">
          <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-600" aria-hidden="true" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onBlur={() => setQuery({ q })}
            onKeyDown={(e) => e.key === 'Enter' && setQuery({ q })}
            placeholder="Search posts…"
            aria-label="Search posts"
            className="hub-input pl-11"
          />
        </div>
        {filterPanel && <button
          type="button"
          onClick={() => setShowFilters((v) => !v)}
          aria-expanded={showFilters}
          className="lg:hidden inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50"
        >
          Filters
          {activeFilterCount > 0 && (
            <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded-full bg-blue-600 text-white text-xs font-semibold">
              {activeFilterCount}
            </span>
          )}
        </button>}
      </div>

      {tidbitsOpen && (
        <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label="What kind of post">
          {KINDS.map((k) => (
            <button
              key={k.id}
              type="button"
              aria-pressed={kind === k.id}
              onClick={() => setQuery({ kind: k.id })}
              className={`rounded-lg border px-3 py-1 text-sm ${kind === k.id ? 'border-indigo-700 bg-indigo-50 font-bold text-indigo-900' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'}`}
            >
              {k.label}
            </button>
          ))}
        </div>
      )}
      {tidbitsOpen && directory.failed && <GroupReadError retry={directory.retry} />}
      {tidbitsOpen && kind !== 'question' && (
        <div className="hub-sheet hub-filters mb-4 grid gap-3 p-3 text-sm sm:grid-cols-2 xl:grid-cols-4 [&_label]:min-w-0 [&_select]:mt-2">
          <label className="text-gray-900">
            <span className="block text-xs font-semibold text-gray-700">Length</span>
            <select value={length} onChange={(e) => setQuery({ length: e.target.value })} className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5">
              <option value="">Any length</option>
              <option value="tidbit">Tidbits (up to 500 words)</option>
              <option value="tadbit">Tadbits (up to 1000 words)</option>
              <option value="guide">Guides by Autinerary (longer)</option>
            </select>
          </label>
          <label className="text-gray-900">
            <span className="block text-xs font-semibold text-gray-700">Source</span>
            <select value={source} onChange={(e) => setQuery({ source: e.target.value })} className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5">
              {SOURCES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </label>
          {(groups.length > 0 || group) && <label className="text-gray-900">
            <span className="block text-xs font-semibold text-gray-700">Group</span>
            <select value={group} onChange={(e) => setQuery({ group: e.target.value })} className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5">
              <option value="">Every group</option>
              {group && !groups.some(g => g.slug === group) && <option value={group}>Selected group</option>}
              {groups.map((g) => <option key={g.slug} value={g.slug} data-no-i18n="true">{g.name}</option>)}
            </select>
          </label>}
          <label className="flex items-end gap-2 pb-1.5 text-gray-900">
            <input type="checkbox" checked={integrated} onChange={(e) => setQuery({ integrated: e.target.checked ? '1' : '' })} className="h-4 w-4" />
            Has Integrated Resources
          </label>
        </div>
      )}

      <nav className="flex flex-wrap gap-1.5 mb-4" aria-label="Sort posts">
        {SORTS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setQuery({ sort: id })}
            aria-pressed={sort === id}
            className={`inline-flex items-center gap-1.5 border-b-[3px] px-3 py-1.5 text-sm font-bold ${
              sort === id
                ? 'border-indigo-700 text-indigo-800'
                : 'border-transparent text-slate-600 hover:bg-indigo-50'
            }`}
          >
            <Icon className="w-3.5 h-3.5" aria-hidden="true" />
            {label}
          </button>
        ))}
      </nav>

      {/* Mobile filter drawer — the sidebar is hidden under lg */}
      {showFilters && filterPanel && (
        <div className="lg:hidden mb-4 bg-white rounded-lg shadow-sm border border-gray-200 p-4">
          {filterPanel}
        </div>
      )}

      {loading && <p className="text-sm text-gray-500">Loading…</p>}
      {!loading && !error && topics === null && <p role="status" className="text-sm text-slate-700">Topic filters are temporarily unavailable.</p>}
      {error && (
        <p role="alert" className="text-sm text-rose-800">
          {error}{' '}
          <button type="button" onClick={() => setRetryFeed(v => v + 1)} className="min-h-[44px] font-bold underline">Retry posts</button>
        </p>
      )}
      {!loading && !error && posts.length === 0 && (
        <div className="rounded-2xl border border-dashed border-gray-300 bg-white px-6 py-10 text-center">
          <MessageCircleQuestion className="w-8 h-8 mx-auto text-gray-300 mb-3" aria-hidden="true" />
          <h2 className="text-base font-semibold text-gray-900">
            {filtered ? 'Nothing matches those filters yet' : 'No tidbits yet'}
          </h2>
          <p className="text-sm text-gray-600 mt-1 max-w-md mx-auto">
            {filtered
              ? 'Try a different search or clear the filters to see all available posts.'
              : 'Tidbits is where people work through the things a resource listing never tells you. Ask what you are stuck on, or share what finally worked.'}
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {filtered && (
              <button
                type="button"
                onClick={() => clearFilters(true)}
                className="px-4 py-2 rounded-xl border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                Clear filters
              </button>
            )}
            <Link
              href={withOriginContext('/community/new')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-medium hover:bg-blue-700"
            >
              <Plus className="w-4 h-4" />
              Ask a question
            </Link>
            <Link
              href="/search"
              className="px-4 py-2 rounded-xl border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              Browse ResourceHub
            </Link>
          </div>
        </div>
      )}

      {chefsPick && (
        <Link href={withOriginContext(`/community/post/${chefsPick.id}`)} className="hub-sheet mb-5 flex items-start gap-3 p-4 hover:border-indigo-500">
          <div className="shrink-0 text-3xl" aria-hidden="true">🏆</div>
          <div className="min-w-0 flex-1">
            <p className="mb-1 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-800">
              <Award className="h-3.5 w-3.5" aria-hidden="true" /> Chef&apos;s pick this week
            </p>
            <h2 className="text-lg font-bold text-gray-900 leading-snug" data-no-i18n="true">{chefsPick.title}</h2>
            {chefsPick.excerpt && <p className="mt-1 line-clamp-2 text-sm text-gray-700" data-no-i18n="true">{chefsPick.excerpt}</p>}
            <p className="mt-2 text-xs font-medium text-amber-800">
              ⭐ {chefsPick.well_done_avg}/5 · {`${chefsPick.well_done_count} Well-Done${chefsPick.well_done_count === 1 ? '' : 's'}`} · by {chefsPick.author.pseudonym}
            </p>
          </div>
        </Link>
      )}

      <ul className="space-y-3">
        {posts.map((p) => (
          <li key={p.id}>
            <Link
              href={withOriginContext(`/community/post/${p.id}`)}
              className={`block rounded-2xl border-l-4 bg-white shadow-sm hover:shadow-md transition-all ${
                p.kind === 'tidbit'
                  ? 'border-l-amber-400 hover:border-l-amber-500'
                  : 'border-l-indigo-400 hover:border-l-indigo-500'
              }`}
            >
              <div className="p-4">
                {/* Badges row */}
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  <TidbitBadges p={p} />
                  {p.is_solved && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-semibold text-white">
                      <CheckCircle2 className="w-3 h-3" aria-hidden="true" /> Solved
                    </span>
                  )}
                  {p.is_locked && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-gray-200 px-2 py-0.5 text-xs font-semibold text-gray-700">
                      Locked
                    </span>
                  )}
                </div>

                {/* Title */}
                <h2 className="mb-1 text-lg font-bold leading-snug text-slate-900" data-no-i18n="true">{p.title}</h2>

                {/* Content previews */}
                {/* A content note (lib/community/contentNotes.ts): the note,
                    not the post's words, until someone opens it. */}
                {p.content_note && (
                  <p className="text-sm text-gray-800 mb-1">
                    <span className="font-semibold">Content note:</span> {contentNoteLabel(p.content_note)}. Open the post to read it.
                  </p>
                )}
                {!p.content_note && p.is_solved && p.solved_key_insight && (
                  <p className="text-sm text-emerald-700 mb-1 line-clamp-2">
                    <span className="font-bold">What helped:</span> {p.solved_key_insight}
                  </p>
                )}
                {!p.content_note && p.unlocking_moment && (
                  <p className="mb-1 line-clamp-2 text-sm italic text-slate-700">
                    “{p.unlocking_moment}”
                  </p>
                )}
                {!p.content_note && p.what_didnt_work && (
                  <p className="mb-1 line-clamp-2 text-sm text-slate-700">
                    <span className="font-bold">What didn’t work:</span> “{p.what_didnt_work}”
                  </p>
                )}
                {p.excerpt && <p className="text-sm text-gray-600 line-clamp-2 mb-2" data-no-i18n="true">{p.excerpt}</p>}

                {/* Tags */}
                {p.barrier_tags.length > 0 && (
                  <div className="flex flex-wrap gap-1 mb-3">
                    {p.barrier_tags.slice(0, 4).map((t) => (
                      <span key={t} className="rounded-full bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-700">#{t}</span>
                    ))}
                  </div>
                )}
              </div>

              {/* Social bottom bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 px-4 py-2.5 text-xs text-gray-500">
                {/* Author */}
                <div className="flex items-center gap-1.5 min-w-0">
                  <ChefAvatar author={p.author} size="sm" />
                  <span className="font-semibold text-gray-700 truncate" data-no-i18n="true">{p.author.pseudonym}</span>
                  {p.group && <span className="hidden sm:inline">in <span className="font-medium text-gray-600" data-no-i18n="true">{p.group.name}</span></span>}
                  <RelationshipBadge relationship={p.author_relationship} />
                  <BadgeList badges={p.author.top_badges} max={1} />
                  <span aria-hidden="true" className="text-gray-300">·</span>
                  <span>{new Date(p.last_activity_at).toLocaleDateString()}</span>
                </div>
                {/* Reactions */}
                <div className="flex items-center gap-3 shrink-0">
                  {p.kind === 'tidbit' ? (
                    <>
                      <span className="flex items-center gap-1 font-semibold text-amber-700">
                        <ChefHat className="h-3.5 w-3.5" aria-hidden="true" /> {p.well_done_avg ?? '–'}/5
                      </span>
                      <span className="flex items-center gap-1 text-amber-600">
                        <Cookie className="h-3.5 w-3.5" aria-hidden="true" /> {p.bite_count ?? 0}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className={`flex items-center gap-1 font-semibold ${p.score > 0 ? 'text-emerald-600' : p.score < 0 ? 'text-rose-600' : 'text-gray-500'}`}>
                        ↑ {p.score}
                      </span>
                      <span className="flex items-center gap-1">
                        <MessageCircleQuestion className="h-3.5 w-3.5" aria-hidden="true" /> {p.answer_count}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </Link>
          </li>
        ))}
        </ul>
        {hasMore && !loading && !error && (
          <div className="mt-4 flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={() => void showMore()}
              disabled={loadingMore}
              className="rounded-xl border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-800 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
            >
              {loadingMore ? 'Loading…' : 'Show more'}
            </button>
            {moreError && (
              <p role="alert" className="text-sm text-rose-700">
                {moreError}
              </p>
            )}
          </div>
        )}
        <p className="sr-only" aria-live="polite">
          {feedPage > 1 ? `Showing ${posts.length} posts.` : ''}
        </p>
          </div>
        </div>
        <RulesDialog
          open={rulesOpen}
          onClose={() => setRulesOpen(false)}
          onAgree={async () => {
            const ok = await rules.accept()
            if (ok) setRulesOpen(false)
            return ok
          }}
        />
      </main>
      <Footer />
    </div>
  )
}

export default function CommunityFeedPage() {
  return (
    <Suspense fallback={<div className="max-w-4xl mx-auto px-4 py-10 text-gray-500">Loading…</div>}>
      <FeedInner />
    </Suspense>
  )
}
