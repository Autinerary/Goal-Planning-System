'use client'

import { previousPage } from '@/lib/navTrail'
import { useState, useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import Relationships from '../hare-world/Relationships'
import HareWorldSocial from '../hare-world/HareWorldSocial'
import SameGoals from '../hare-world/SameGoals'
import { Search, UserPlus, UserMinus, Users, UserCheck, BookOpen, Compass, Share2, Lock, Globe, MessageSquare, Bell, Trophy, Video, X, Filter, Heart, Star, Users2, Crown, Code, Eye, ChevronRight, ChevronLeft } from 'lucide-react'
import axios from 'axios'
import AgentInsightsBanner from '../components/AgentInsightsBanner'
import MerchantShopkeeper from '../components/MerchantShopkeeper'
import { useAgentPath } from '../context/AgentPathContext'
import { useAuth } from '../context/AuthContext'
import { resolveToolLink } from '@/lib/toolLink'
import { usePreferences } from '../context/usePreferences'
import { loadPreferences } from '@/lib/preferences'
import PeopleBoard, { type PeopleKind } from '../hare-world/PeopleBoard'
import PersonCard, { type CardPerson } from '../hare-world/PersonCard'
import SocialHub from '../hare-world/SocialHub'
import { goHubHref } from '@/lib/serviceHub'
import { backendAuthHeaders } from '@/lib/backendAuth'

// Service Hub URL - defaults to localhost:3001 (Service Hub should run on a different port)
const SERVICE_HUB_URL = process.env.NEXT_PUBLIC_SERVICE_HUB_URL || 'http://localhost:3001'
const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000'

// Every call to the backend carries the session's token (backend/api/auth_guard.py): without it, Hare World's
// messages, calls and memes all failed with 401 (bug audit, 17 November 2026, item 23).
const withAuth = async () => ({ headers: await backendAuthHeaders() })

/** A suggested link as an href, only when it is a web address (http or https); null for anything else. */
function webHref(raw: string | null | undefined): string | null {
  try {
    const url = new URL(String(raw || '').trim())
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null
  } catch {
    return null
  }
}

/**
 * Pit Stop and Hare World, one page each. They were two tabs of one page, and
 * Hare World (people and community) opened by default under the name "Pit
 * Stop", so neither was easy to find (Riipen Labs, Group 34: "a separate social
 * page (Hare World)" and "break Pit Stop into clearer sections"). /pit-stop is
 * tools and supports; /hare-world is friends, mentors, role models and groups.
 * Old links to /pit-stop?tab=haveworld go to /hare-world (app/pit-stop/page.tsx).
 */
export default function PitStopContent({ page }: { page: 'tools' | 'people' }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { toolRecommendation, payload: agentPayload } = useAgentPath()
  // Your goals, to offer when inviting someone to work on one together.
  const myGoals: string[] = ((agentPayload?.userProfile?.goals || []) as unknown[]).map((g) => String(g || '').trim()).filter(Boolean)
  const { user: authUser } = useAuth()
  const isSignedIn = !!authUser?.id
  
  // Which page this is; the view (people, groups, relationships) still comes from the URL.
  const initialView = searchParams.get('view') as 'people' | 'collab' | 'relationships' | 'social' || 'people'
  const activeTab: 'tools' | 'haveworld' = page === 'people' ? 'haveworld' : 'tools'
  // Filters the shelves by tool name (Odosa's sketch: magnifier at the top).
  const [toolQuery, setToolQuery] = useState('')
  const [haveWorldView, setHaveWorldViewState] = useState<'people' | 'collab' | 'relationships' | 'social'>(initialView)
  // The view is in the address too, so a link (or Back) opens the same tab.
  const setHaveWorldView = (view: 'people' | 'collab' | 'relationships' | 'social') => {
    setHaveWorldViewState(view)
    if (page === 'people') {
      const params = new URLSearchParams(searchParams.toString())
      params.set('view', view)
      // Not ?add= with it: kept, it opened the Add dialog again on every change of view.
      params.delete('add')
      router.replace(`/hare-world?${params.toString()}`, { scroll: false })
    }
  }
  
  // Update state when URL params change
  useEffect(() => {
    const view = searchParams.get('view') as 'people' | 'collab' | 'relationships' | 'social'
    if (view) setHaveWorldViewState(view)
  }, [searchParams])
  const [searchQuery, setSearchQuery] = useState('')
  const [showAddModal, setShowAddModal] = useState(false)
  const [selectedCategory, setSelectedCategory] = useState<'rolemodels' | 'mentors' | 'friends' | null>(null)
  const [showGroupModal, setShowGroupModal] = useState(false)
  const [showMatchModal, setShowMatchModal] = useState(false)
  const [currentMatchIndex, setCurrentMatchIndex] = useState(0)
  const [selectedCollabType, setSelectedCollabType] = useState<string | null>(null)
  const [showCategoryModal, setShowCategoryModal] = useState(false)
  const [showRemoveModal, setShowRemoveModal] = useState(false)
  const [actionType, setActionType] = useState<'add' | 'remove' | null>(null)
  const [showCodeModal, setShowCodeModal] = useState(false)
  const [selectedGroupForJoin, setSelectedGroupForJoin] = useState<{ id: string; name: string; code: string | null } | null>(null)
  const [codeInput, setCodeInput] = useState('')
  const [matchedProfiles, setMatchedProfiles] = useState<Array<{ id: string; name: string; dream: string }>>([])
  const [showMatchSuccess, setShowMatchSuccess] = useState(false)
  const [lastMatchedName, setLastMatchedName] = useState<string | null>(null)
  const [showFeatureModal, setShowFeatureModal] = useState<string | null>(null)
  const [selectedConversation, setSelectedConversation] = useState<string | null>(null)
  const [messageInput, setMessageInput] = useState('')
  const [messages, setMessages] = useState<any[]>([])
  const [isSendingMessage, setIsSendingMessage] = useState(false)
  const [activeCallId, setActiveCallId] = useState<string | null>(null)
  const [activeCallStartTime, setActiveCallStartTime] = useState<Date | null>(null)
  const [callDuration, setCallDuration] = useState(0)
  const [callHistory, setCallHistory] = useState<any[]>([])
  const [showCallHistory, setShowCallHistory] = useState(false)
  const [messagePollInterval, setMessagePollInterval] = useState<NodeJS.Timeout | null>(null)
  const [memeFeed, setMemeFeed] = useState<any[]>([])
  const [showMemeFeed, setShowMemeFeed] = useState(false)
  const [isSharingMeme, setIsSharingMeme] = useState(false)
  const [showTextMemeModal, setShowTextMemeModal] = useState(false)
  const [textMemeInput, setTextMemeInput] = useState('')
  const [activeSearchQuery, setActiveSearchQuery] = useState('')
  const [removeError, setRemoveError] = useState('')
  const [showSuggestPanel, setShowSuggestPanel] = useState(false)
  const [pendingRemoval, setPendingRemoval] = useState<{ id: string; name: string; category: string } | null>(null)

  // Real-user social state (Phase A: profiles + Facebook-style requests)
  type SearchResult = { id: string; display_name: string | null; email: string | null; avatar_emoji: string; dream: string | null; connection_state: string | null }
  type PendingRequest = { id: string; category: string; requested_at: string; requester: { id: string; display_name: string | null; avatar_emoji?: string; dream?: string | null } }
  type Suggestion = { id: string; from_user_id: string; name: string; url: string | null; description: string | null; note: string | null; status: string; created_at: string; from: { id: string; display_name: string | null; avatar_emoji: string | null } | null }
  const [pendingInbox, setPendingInbox] = useState<PendingRequest[]>([])
  const [suggestionInbox, setSuggestionInbox] = useState<Suggestion[]>([])
  const [userSearchQuery, setUserSearchQuery] = useState('')
  const [userSearchResults, setUserSearchResults] = useState<SearchResult[]>([])
  const [isUserSearching, setIsUserSearching] = useState(false)
  const [addMode, setAddMode] = useState<'search' | 'manual'>('search')
  
  // Social activity feeds — start empty (no fabricated people/activity). These
  // populate as real friend activity / mentor suggestions / support messages
  // arrive; empty lists render honest "nothing yet" states.
  const [rivalNotifications, setRivalNotifications] = useState<Array<{ id: string; rival: string; task: string; time: string }>>([])
  const [mentorTasks, setMentorTasks] = useState<Array<{ id: string; mentor: string; task: string; due: string; completed: boolean }>>([])
  const [supportMessages, setSupportMessages] = useState<Array<{ id: string; from: string; message: string; time: string }>>([])

  // Mock data - converted to state so it can be modified.
  // When the user is signed in we replace these with rows from /api/connections.
  // Real connections only — start empty; /api/connections populates on mount.
  // Empty lists render honest "no connections yet" states, never sample people.
  const [roleModels, setRoleModels] = useState<CardPerson[]>([])
  const [mentors, setMentors] = useState<CardPerson[]>([])
  const [friends, setFriends] = useState<CardPerson[]>([])
  // The person whose card is open (Riipen Labs, Group 34, slide 20).
  const [openPerson, setOpenPerson] = useState<{ person: CardPerson; kind: PeopleKind } | null>(null)
  const { prefs, update: updatePreferences } = usePreferences()
  // People you blocked (STEP 65; available once it is applied), and what
  // happened last, for screen readers and everyone else.
  type BlockedPerson = { id: string; display_name: string | null; avatar_emoji: string | null; blocked_at: string }
  const [blocks, setBlocks] = useState<{ available: boolean; people: BlockedPerson[] }>({ available: false, people: [] })
  const [peopleStatus, setPeopleStatus] = useState('')
  const [confirmBlockRequest, setConfirmBlockRequest] = useState<string | null>(null)
  // Messages, notes, calls, tasks and goals together work once STEP 66 is applied.
  const [socialOn, setSocialOn] = useState(false)

  const [connectionsLoading, setConnectionsLoading] = useState(false)
  const [connectionsError, setConnectionsError] = useState<string | null>(null)

  // Collab Types
  const collabTypes = [
    { id: 'parent_child', label: 'Parent/Child', icon: '👨‍👩‍👧‍👦' },
    { id: 'siblings', label: 'Siblings', icon: '👫' },
    { id: 'education', label: 'Education', icon: '📚' },
    { id: 'work', label: 'Work', icon: '💼' },
    { id: 'dating', label: 'Dating Relationships', icon: '💑' },
    { id: 'mentorship', label: 'Mentorship', icon: '🤝' },
  ]

  // Collab Groups — start empty (no fabricated groups/leaders). Groups the
  // user creates via the Create Group flow appear here; an empty list renders
  // an honest "no groups yet" state.
  // Collab groups are DB-backed (they used to live only in local state and
  // vanished on refresh, and the Create modal created nothing).
  const [collabGroups, setCollabGroups] = useState<Array<{ id: string; name: string; type: string; rules?: string | null; isLeader: boolean; members: number; isPublic: boolean; code: string | null; joined: boolean }>>([])
  const [collabLoading, setCollabLoading] = useState(true)
  const [collabUnavailable, setCollabUnavailable] = useState(false)
  const [galleryAvailable, setGalleryAvailable] = useState(false)
  useEffect(() => {
    if (activeTab !== 'haveworld') return
    const controller = new AbortController()
    fetch('/api/role-models?preview=1', { cache: 'no-store', signal: controller.signal })
      .then(r => r.ok ? r.json() : null)
      .then(j => { if (!controller.signal.aborted) setGalleryAvailable(Boolean(j?.roleModels?.length)) })
      .catch(() => { if (!controller.signal.aborted) setGalleryAvailable(false) })
    return () => controller.abort()
  }, [activeTab])
  const [collabError, setCollabError] = useState('')
  const [joinCodeInput, setJoinCodeInput] = useState('')
  const [groupForm, setGroupForm] = useState({ name: '', type: '', isPublic: true, rules: '' })
  const [creatingGroup, setCreatingGroup] = useState(false)

  const loadCollabGroups = () => {
    setCollabUnavailable(false)
    setCollabLoading(true)
    fetch('/api/collab-groups', { cache: 'no-store', credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!Array.isArray(j?.groups)) throw Error()
        setCollabGroups(j.groups.filter((g: { members: number; joined: boolean; isLeader: boolean }) => g.members > 0 || g.joined || g.isLeader))
      })
      .catch(() => setCollabUnavailable(true))
      .finally(() => setCollabLoading(false))
  }
  useEffect(() => { loadCollabGroups() }, [])

  // Escape closes Create Collab Group, as its Close button does.
  useEffect(() => {
    if (!showGroupModal) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowGroupModal(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showGroupModal])

  const createCollabGroup = async () => {
    setCollabError('')
    if (groupForm.name.trim().length < 2) { setCollabError('Give the group a name.'); return }
    setCreatingGroup(true)
    try {
      const res = await fetch('/api/collab-groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          name: groupForm.name.trim(),
          type: groupForm.type || selectedCollabType || collabTypes[0].id,
          isPublic: groupForm.isPublic,
          rules: groupForm.rules.trim(),
        }),
      })
      const j = await res.json().catch(() => null)
      if (!res.ok) { setCollabError(j?.error || 'Could not create the group.'); return }
      setCollabGroups((prev) => [j.group, ...prev])
      // A new group of another type would be hidden by the type filter.
      if (selectedCollabType && j.group?.type !== selectedCollabType) setSelectedCollabType(null)
      setShowGroupModal(false)
      setGroupForm({ name: '', type: '', isPublic: true, rules: '' })
    } finally {
      setCreatingGroup(false)
    }
  }

  /** Validate a private group's code SERVER-side. The old modal compared it in
   *  the browser, which meant every private code was shipped to every client. */
  const submitJoinCode = async (code: string, onDone?: () => void) => {
    setCollabError('')
    const trimmed = code.trim()
    if (!trimmed) return
    const res = await fetch('/api/collab-groups/membership', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ joinCode: trimmed }),
    })
    const j = await res.json().catch(() => null)
    if (!res.ok) { alert(j?.error || 'Invalid code. Please try again.'); return }
    loadCollabGroups()
    onDone?.()
  }

  const joinByCode = async () => {
    setCollabError('')
    const code = joinCodeInput.trim()
    if (!code) return
    const res = await fetch('/api/collab-groups/membership', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ joinCode: code }),
    })
    const j = await res.json().catch(() => null)
    if (!res.ok) { setCollabError(j?.error || 'Could not join.'); return }
    setJoinCodeInput('')
    loadCollabGroups()
  }

  const toggleGroupMembership = async (group: { id: string; joined: boolean; isPublic: boolean; name?: string }, closeGroup = false): Promise<boolean> => {
    setCollabError('')
    const res = await fetch('/api/collab-groups/membership', {
      method: group.joined ? 'DELETE' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ groupId: group.id, closeGroup }),
    })
    const j = await res.json().catch(() => null)
    if (!res.ok) {
      // The only one left: leaving closes the group, so ask that plainly.
      if (j?.code === 'last_member' && confirm(`You’re the only one in ${group.name || 'this group'}. Leaving closes it for good. Close the group?`)) {
        return toggleGroupMembership(group, true)
      }
      setCollabError(j?.code === 'leader' ? `${j.error} Open the group to choose the new leader.` : j?.error || 'Could not update membership.')
      return false
    }
    loadCollabGroups()
    return true
  }
  const [showJoinSuccessModal, setShowJoinSuccessModal] = useState(false)
  const [joinedGroupName, setJoinedGroupName] = useState<string | null>(null)

  // Match Profiles (for swiping) — no fabricated people. Real match
  // suggestions require the similarity-matching backend (pattern embeddings);
  // until that ships, this stays empty and the Matching card says so honestly.
  const matchProfiles: Array<{ id: string; name: string; dream: string; interests: { name: string; degree: number }[]; mutualFriends: string[]; collabType: string }> = []

  // Real role models only — no invented metrics (modelCount/rating were fake).
  const roleModelsWithMetrics = roleModels


  // NOTE: auto-redirect to ServiceHub removed — users now stay on the Tools tab
  // and explicitly click "Go to Resource Hub" at the bottom to navigate away.

  const handleAddConnection = (category: 'rolemodels' | 'mentors' | 'friends') => {
    setSelectedCategory(category)
    setShowAddModal(true)
  }

  // One shape for a connection from /api/connections, with the public
  // profile fields the person card shows.
  const toPerson = (c: any, fallbackStatus: string): CardPerson => ({
    id: c.id,
    name: c.name,
    role: c.role || '',
    status: c.status || fallbackStatus,
    icon: c.icon || '👤',
    target_user_id: c.target_user_id || null,
    created_at: c.created_at || null,
    connected_at: c.connected_at || null,
    inbound_category: c.inbound_category || null,
    direction: c.direction,
    username: c.username || null,
    pronouns: c.pronouns || null,
    bio: c.bio || null,
    avatar_url: c.avatar_url || null,
    friend_dream: c.friend_dream || null,
    my_shares: c.my_shares ?? null,
    my_watch: c.my_watch ?? null,
    their_shares: c.their_shares ?? null,
  })

  // /hare-world?add=friends|mentors|rolemodels opens Search for that list
  // (the Path's "Find friends" and "Find a mentor" menus), once: ?add= then
  // leaves the address, so closing the dialog or changing the view doesn't
  // open it again (bug audit, 17 November 2026).
  useEffect(() => {
    const add = searchParams.get('add')
    if (page === 'people' && (add === 'friends' || add === 'mentors' || add === 'rolemodels')) {
      setAddMode('search')
      handleAddConnection(add)
      const params = new URLSearchParams(searchParams.toString())
      params.delete('add')
      const rest = params.toString()
      router.replace(rest ? `/hare-world?${rest}` : '/hare-world', { scroll: false })
    }
  }, [searchParams, page]) // eslint-disable-line react-hooks/exhaustive-deps

  // ===== Backend-backed connections =====
  // Fetch the signed-in user's connections from /api/connections and replace the local seed lists.
  useEffect(() => {
    if (!isSignedIn) return
    let cancelled = false
    setConnectionsLoading(true)
    setConnectionsError(null)
    fetch('/api/connections', { credentials: 'include' })
      .then(async (res) => {
        if (!res.ok) {
          // Most likely 401 (not signed in) or 500 (table not migrated yet). Fall back to mock data silently.
          const body = await res.json().catch(() => ({}))
          throw new Error(body?.error || `Failed to load connections (${res.status})`)
        }
        return res.json()
      })
      .then((data) => {
        if (cancelled) return
        const grouped = data?.connections || {}
        setRoleModels((grouped.rolemodels || []).map((c: any) => toPerson(c, 'pending')))
        setMentors((grouped.mentors || []).map((c: any) => toPerson(c, 'pending')))
        setFriends((grouped.friends || []).map((c: any) => toPerson(c, 'pending')))
      })
      .catch((err) => {
        if (!cancelled) {
          console.warn('[pit-stop] /api/connections fallback to local seed:', err?.message)
          setConnectionsError(err?.message || 'Could not load saved connections; showing demo data.')
        }
      })
      .finally(() => {
        if (!cancelled) setConnectionsLoading(false)
      })
    return () => { cancelled = true }
  }, [isSignedIn])

  const persistAddConnection = async (
    category: 'rolemodels' | 'mentors' | 'friends',
    payload: { name: string; role?: string; status?: 'pending' | 'connected' | 'matched'; icon?: string; match_dream?: string }
  ): Promise<{ id: string; name: string; role: string; status: string; icon: string } | null> => {
    if (!isSignedIn) return null
    try {
      const res = await fetch('/api/connections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ category, ...payload }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        console.warn('[pit-stop] add connection failed:', body?.error)
        return null
      }
      const body = await res.json()
      const c = body?.connection
      if (!c) return null
      return { id: c.id, name: c.name, role: c.role || '', status: c.status, icon: c.icon || '👤' }
    } catch (e) {
      console.warn('[pit-stop] add connection error:', e)
      return null
    }
  }

  const persistRemoveConnection = async (id: string): Promise<boolean> => {
    if (!isSignedIn) return true // local-only
    // Skip persistence for client-only ids (mock seeds or match_ ids) that aren't UUIDs
    const looksLikeUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
    if (!looksLikeUuid) return true
    try {
      const res = await fetch(`/api/connections/${id}`, { method: 'DELETE', credentials: 'include' })
      return res.ok
    } catch (e) {
      console.warn('[pit-stop] remove connection error:', e)
      return false
    }
  }

  const handleRemoveConnection = async (id: string, category: string) => {
    const setList = category === 'rolemodel' ? setRoleModels : category === 'mentor' ? setMentors : setFriends
    let removed: any = null
    let index = -1
    setList((prev: any[]) => {
      index = prev.findIndex((p) => p.id === id)
      removed = index >= 0 ? prev[index] : null
      return prev.filter((p) => p.id !== id)
    })
    setRemoveError('')
    // Wait for the server: a failed delete used to come back on the next visit with no word.
    const ok = await persistRemoveConnection(id)
    if (!ok && removed) {
      setList((prev: any[]) => {
        const next = [...prev]
        next.splice(Math.max(0, index), 0, removed)
        return next
      })
      setRemoveError(`${removed.name} couldn’t be removed. Please try again.`)
    }
  }

  // ===== Phase A: Pending inbox (incoming friend requests) =====
  const refreshPendingInbox = async () => {
    if (!isSignedIn) return
    try {
      const res = await fetch('/api/connections/pending', { credentials: 'include' })
      if (!res.ok) return
      const body = await res.json()
      setPendingInbox(body.pending || [])
    } catch (e) {
      console.warn('[pit-stop] pending inbox fetch error:', e)
    }
  }
  useEffect(() => { refreshPendingInbox() }, [isSignedIn]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!isSignedIn) return
    let cancelled = false
    fetch('/api/social/messages', { credentials: 'include', cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => { if (!cancelled && json) setSocialOn(Boolean(json.available)) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [isSignedIn])

  useEffect(() => {
    if (!isSignedIn) return
    let cancelled = false
    fetch('/api/blocks', { credentials: 'include', cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => { if (!cancelled && json) setBlocks({ available: Boolean(json.available), people: json.people || [] }) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [isSignedIn])

  // Block someone: every connection and request between you goes, both ways.
  const blockPerson = async (targetId: string, name: string) => {
    try {
      const res = await fetch('/api/blocks', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ target: targetId }) })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) { setPeopleStatus(body.error || 'That person could not be blocked. Please try again.'); return }
      const keep = (p: CardPerson) => p.target_user_id !== targetId
      setFriends((prev) => prev.filter(keep))
      setMentors((prev) => prev.filter(keep))
      setRoleModels((prev) => prev.filter(keep))
      setPendingInbox((prev) => prev.filter((r) => r.requester.id !== targetId))
      setBlocks((prev) => ({ ...prev, people: [{ id: targetId, display_name: name, avatar_emoji: null, blocked_at: new Date().toISOString() }, ...prev.people.filter((b) => b.id !== targetId)] }))
      setOpenPerson(null)
      setConfirmBlockRequest(null)
      setPeopleStatus(`${name} is blocked.`)
    } catch {
      setPeopleStatus('That person could not be blocked. Please try again.')
    }
  }

  const unblockPerson = async (person: BlockedPerson) => {
    try {
      const res = await fetch('/api/blocks', { method: 'DELETE', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ target: person.id }) })
      if (!res.ok) { setPeopleStatus('That person could not be unblocked. Please try again.'); return }
      setBlocks((prev) => ({ ...prev, people: prev.people.filter((b) => b.id !== person.id) }))
      setPeopleStatus(`${person.display_name || 'They'} ${person.display_name ? 'is' : 'are'} unblocked. You can find each other again.`)
    } catch {
      setPeopleStatus('That person could not be unblocked. Please try again.')
    }
  }

  // ===== Phase B: Suggestion inbox (resources friends have recommended to me) =====
  const refreshSuggestionInbox = async () => {
    if (!isSignedIn) return
    try {
      const res = await fetch('/api/suggestions?box=inbox', { credentials: 'include' })
      if (!res.ok) return
      const body = await res.json()
      setSuggestionInbox(body.inbox || [])
    } catch (e) {
      console.warn('[pit-stop] suggestion inbox fetch error:', e)
    }
  }
  useEffect(() => { refreshSuggestionInbox() }, [isSignedIn]) // eslint-disable-line react-hooks/exhaustive-deps

  const updateSuggestionStatus = async (id: string, status: 'viewed' | 'accepted' | 'dismissed') => {
    // Optimistically remove if dismissed/accepted (it's "handled")
    if (status === 'dismissed' || status === 'accepted') {
      setSuggestionInbox(prev => prev.filter(s => s.id !== id))
    } else {
      setSuggestionInbox(prev => prev.map(s => s.id === id ? { ...s, status } : s))
    }
    try {
      await fetch(`/api/suggestions/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ status }),
      })
    } catch (e) {
      console.warn('[pit-stop] update suggestion status error:', e)
      // Refetch on error to sync state
      refreshSuggestionInbox()
    }
  }

  const acceptPendingRequest = async (id: string) => {
    try {
      const res = await fetch(`/api/connections/${id}/accept`, { method: 'POST', credentials: 'include' })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        console.warn('[pit-stop] accept failed:', body?.error)
        return
      }
      // Drop from inbox locally, then re-fetch the user's full connection list
      // so the now-connected friend appears in the right column.
      setPendingInbox(prev => prev.filter(p => p.id !== id))
      // Trigger a reload of /api/connections so the new friend appears
      // (cheap: just re-run the effect by bumping a key — here we just hit it again inline)
      try {
        const r = await fetch('/api/connections', { credentials: 'include' })
        if (r.ok) {
          const body = await r.json()
          const g = body?.connections || {}
          setFriends((g.friends || []).map((c: any) => toPerson(c, 'connected')))
          setMentors((g.mentors || []).map((c: any) => toPerson(c, 'connected')))
          setRoleModels((g.rolemodels || []).map((c: any) => toPerson(c, 'connected')))
        }
      } catch {}
    } catch (e) {
      console.warn('[pit-stop] accept error:', e)
    }
  }

  const declinePendingRequest = async (id: string) => {
    try {
      // RLS lets the target_user_id DELETE pending rows -> reuse the existing endpoint
      const res = await fetch(`/api/connections/${id}`, { method: 'DELETE', credentials: 'include' })
      if (res.ok) setPendingInbox(prev => prev.filter(p => p.id !== id))
    } catch (e) {
      console.warn('[pit-stop] decline error:', e)
    }
  }

  // ===== Phase A: User search for sending connection requests =====
  useEffect(() => {
    if (!isSignedIn) return
    const q = userSearchQuery.trim()
    if (q.length < 2) { setUserSearchResults([]); return }
    let cancelled = false
    setIsUserSearching(true)
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/users/search?q=${encodeURIComponent(q)}`, { credentials: 'include' })
        if (!res.ok) { if (!cancelled) setUserSearchResults([]); return }
        const body = await res.json()
        if (!cancelled) setUserSearchResults(body.results || [])
      } catch {
        if (!cancelled) setUserSearchResults([])
      } finally {
        if (!cancelled) setIsUserSearching(false)
      }
    }, 250) // debounce
    return () => { cancelled = true; clearTimeout(t) }
  }, [userSearchQuery, isSignedIn])

  const sendRealUserRequest = async (target: SearchResult, category: 'rolemodels' | 'mentors' | 'friends') => {
    try {
      const res = await fetch('/api/connections', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category,
          name: target.display_name || target.email || 'Friend',
          role: 'Pending Request',
          icon: target.avatar_emoji || '👤',
          target_user_id: target.id,
          status: 'pending',
        }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        alert(body.error || 'Failed to send request')
        return
      }
      // Mark this user as pending in the in-modal results so the button switches to "Pending"
      setUserSearchResults(prev => prev.map(r => r.id === target.id ? { ...r, connection_state: 'pending' } : r))
      // Optimistically reflect outgoing pending row in the appropriate column
      const newRow = { id: body.connection?.id || `tmp_${Date.now()}`, name: target.display_name || target.email || 'Friend', role: 'Pending', status: 'pending', icon: target.avatar_emoji || '👤', target_user_id: target.id }
      if (category === 'rolemodels') setRoleModels(prev => [...prev, newRow])
      else if (category === 'mentors') setMentors(prev => [...prev, newRow])
      else setFriends(prev => [...prev, newRow])
    } catch (e) {
      console.warn('[pit-stop] send request error:', e)
      alert('Network error sending request')
    }
  }

  // Confirm-then-remove flow so the user sees exactly which connection is being deleted
  const requestRemoveConnection = (id: string, name: string, category: string) => {
    setPendingRemoval({ id, name, category })
  }

  const confirmRemoveConnection = () => {
    if (!pendingRemoval) return
    handleRemoveConnection(pendingRemoval.id, pendingRemoval.category)
    setPendingRemoval(null)
  }

  // Filter helper for the search bar
  const matchesSearch = (name: string, role: string) => {
    const q = activeSearchQuery.trim().toLowerCase()
    if (!q) return true
    return name.toLowerCase().includes(q) || role.toLowerCase().includes(q)
  }

  // The search box finds groups too ("Find/Search people or groups"): by
  // name, rules or type, within the type chosen above.
  const groupQuery = activeSearchQuery.trim().toLowerCase()
  const shownGroups = collabGroups.filter(
    (g: any) =>
      (!selectedCollabType || g.type === selectedCollabType) &&
      (!groupQuery || `${g.name} ${g.rules || ''} ${collabTypes.find((t) => t.id === g.type)?.label || ''}`.toLowerCase().includes(groupQuery))
  )

  /**
   * Everyone the user can actually open a conversation with.
   *
   * Only connections whose request has been accepted: messaging someone
   * who has not agreed to connect is not something this app should offer.
   */
  const messageablePeople = [...roleModels, ...mentors, ...friends].filter(
    (p: any) => (p.status ?? 'connected') === 'connected'
  )

  /**
   * The subtitle shown under a connection's name.
   *
   * `role` is filled with the placeholder text 'Pending Request' when a
   * request is sent. Once the request is accepted that text is stale, and
   * an accepted friend kept reading "Pending Request" on the card. The
   * accept endpoint now clears it and a migration backfills old rows;
   * this guard covers anything written before either lands.
   */
  const displayRole = (role: string, status?: string): string => {
    const placeholder = ['Pending Request', 'Pending Connection'].includes((role || '').trim())
    if (!placeholder) return role || ''
    return status === 'connected' ? '' : 'Pending request'
  }
  // The same person can be listed twice (your friend, and someone who chose
  // you as a mentor): each Remove says which, as its row does.
  const removeLabel = (p: { name: string; role: string; status?: string; target_user_id?: string | null }) =>
    [`Remove ${p.name}`, displayRole(p.role, p.target_user_id ? p.status : 'connected')].filter(Boolean).join(': ')

  /**
   * The signed-in user's real id, or null.
   *
   * This used to read a 'user' key out of localStorage that nothing writes
   * any more, then fall back to the literal string 'demo_user'. That string
   * went straight into ?user_id= on every messaging, meme and call request,
   * and the backend correctly rejected it with "user_id must be a valid
   * user id" — which is the error testers hit on Send and on Share Text
   * Meme. The session already knows who this is; ask it.
   *
   * Returns null rather than a placeholder so callers must handle the
   * signed-out case instead of sending a fake id to the API.
   */
  const getUserId = (): string | null => authUser?.id ?? null

  const handleSendMessage = async () => {
    if (!messageInput.trim() || !selectedConversation || isSendingMessage) return
    
    const userId = getUserId()
    if (!userId) {
      alert('Please sign in to send messages.')
      return
    }

    setIsSendingMessage(true)
    try {
      const response = await axios.post(`${API_URL}/api/messaging/send?user_id=${userId}`, {
        receiver_id: selectedConversation,
        content: messageInput.trim()
      }, await withAuth())
      
      setMessages(prev => [...prev, response.data])
      setMessageInput('')
    } catch (error: any) {
      console.error('Error sending message:', error)
      alert(error.response?.data?.detail || 'Failed to send message. Please try again.')
    } finally {
      setIsSendingMessage(false)
    }
  }

  const handleStartCall = async (mentorId: string, mentorName: string) => {
    const userId = getUserId()
    if (!userId) {
      alert('Please sign in to start a call.')
      return
    }
    try {
      const response = await axios.post(`${API_URL}/api/calls/start?user_id=${userId}`, {
        receiver_id: mentorId,
        call_type: 'mentor',
        notes: `Video call with ${mentorName}`
      }, await withAuth())
      
      const callId = response.data.id
      setActiveCallId(callId)
      setActiveCallStartTime(new Date())
      setCallDuration(0)
      setShowFeatureModal(null)
    } catch (error: any) {
      console.error('Error starting call:', error)
      alert(error.response?.data?.detail || 'Failed to start call. Please try again.')
    }
  }

  const handleEndCall = async () => {
    if (!activeCallId) return

    const userId = getUserId()
    if (!userId) {
      alert('Please sign in to end this call.')
      return
    }

    try {
      await axios.post(`${API_URL}/api/calls/${activeCallId}/end?user_id=${userId}`, null, await withAuth())
      
      setActiveCallId(null)
      setActiveCallStartTime(null)
      setCallDuration(0)
      
      // Refresh call history
      if (showCallHistory) {
        loadCallHistory()
      }
      
      alert('Call ended and saved to database!')
    } catch (error: any) {
      console.error('Error ending call:', error)
      alert(error.response?.data?.detail || 'Failed to end call.')
    }
  }

  const loadCallHistory = async () => {
    const userId = getUserId()
    if (!userId) return
    try {
      const response = await axios.get(`${API_URL}/api/calls/history?user_id=${userId}`, await withAuth())
      setCallHistory(response.data)
    } catch (error) {
      console.error('Error loading call history:', error)
    }
  }

  const formatDuration = (seconds: number) => {
    const mins = Math.floor(seconds / 60)
    const secs = seconds % 60
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
  }

  // Load call history when component mounts or when showing history
  useEffect(() => {
    if (showCallHistory) {
      loadCallHistory()
    }
  }, [showCallHistory])

  // Poll for new messages when in a conversation
  useEffect(() => {
    if (selectedConversation && showFeatureModal === 'messaging') {
      const interval = setInterval(async () => {
        const userId = getUserId()
        if (!userId) return
        try {
          const response = await axios.get(`${API_URL}/api/messaging/conversation/${selectedConversation}?user_id=${userId}`, await withAuth())
          setMessages(response.data)
        } catch (error) {
          console.error('Error polling messages:', error)
        }
      }, 2000) // Poll every 2 seconds
      
      setMessagePollInterval(interval)
      
      return () => {
        clearInterval(interval)
        setMessagePollInterval(null)
      }
    }
  }, [selectedConversation, showFeatureModal])

  const handleRequestConnection = async (username: string, category: 'rolemodels' | 'mentors' | 'friends') => {
    const defaultName = `New ${category === 'rolemodels' ? 'Role Model' : category === 'mentors' ? 'Mentor' : 'Friend'}`
    const name = (username || '').trim() || defaultName

    // Try to persist first; if signed in this gives us a real UUID back
    const persisted = await persistAddConnection(category, {
      name,
      role: 'Pending Connection',
      status: 'pending',
      icon: '👤',
    })

    const newConnection = persisted || {
      id: `${category.charAt(0)}${Date.now()}`,
      name,
      role: 'Pending Connection',
      status: 'pending',
      icon: '👤'
    }

    if (category === 'rolemodels') {
      setRoleModels(prev => [...prev, newConnection])
    } else if (category === 'mentors') {
      setMentors(prev => [...prev, newConnection])
    } else if (category === 'friends') {
      setFriends(prev => [...prev, newConnection])
    }

    setShowAddModal(false)
    setSelectedCategory(null)
  }

  // Keep call timer running even when modal is closed
  useEffect(() => {
    if (activeCallId) {
      const timer = setInterval(() => {
        setCallDuration(prev => prev + 1)
      }, 1000)
      
      return () => {
        clearInterval(timer)
      }
    }
  }, [activeCallId])

  return (
    <div className="min-h-screen p-4 md:p-8 relative overflow-hidden surface-veil">
      <div className="max-w-6xl mx-auto mb-4 space-y-3 relative z-10">
        <AgentInsightsBanner agent="adaptation" />
        <AgentInsightsBanner agent="reflection_analysis" />
        <AgentInsightsBanner agent="pattern_recognition" />
      </div>
      {/* Background decorations */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-20 left-10 w-72 h-72 bg-cyan-500/20 rounded-full blur-3xl animate-pulse" style={{ animationDuration: '4s' }} />
        <div className="absolute bottom-20 right-10 w-96 h-96 bg-purple-500/20 rounded-full blur-3xl animate-pulse" style={{ animationDuration: '5s', animationDelay: '1s' }} />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-pink-500/15 rounded-full blur-3xl animate-pulse" style={{ animationDuration: '6s', animationDelay: '2s' }} />
      </div>
      <div className="relative z-10">
      <div className="max-w-6xl mx-auto">
        {/* Back button — always visible, goes to previous page (or /path if no history) */}
        <button
          onClick={() => {
            // A page in the app to go back to (lib/navTrail.ts), or the Path.
            if (previousPage()) router.back()
            else router.replace('/path')
          }}
          className="mb-4 inline-flex items-center gap-2 px-4 py-2 bg-white border border-slate-300 rounded-lg text-sm font-semibold text-slate-800 hover:bg-slate-50 hover:border-slate-400 shadow-sm transition-all"
        >
          <ChevronLeft className="w-4 h-4" />
          Back
        </button>
        {/* Header — Tool Market / Shed / Shop, or Hare World */}
        {page === 'people' ? (
          <div className="mb-6">
            <div className="flex items-center gap-3 mb-2">
              <span className="text-4xl" aria-hidden="true">🐇</span>
              <div>
                <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">Hare World</h1>
                <p className="text-slate-600 text-sm">Your people: friends, mentors and role models, and groups to join</p>
              </div>
            </div>
            <p className="text-slate-700">
              Find people with similar experiences and learn from each other.{' '}
              <Link href="/help#hare-world" className="font-medium text-indigo-800 underline underline-offset-2">What is Hare World?</Link>
            </p>
          </div>
        ) : (
          <div className="mb-6">
            <div className="flex items-center gap-3 mb-2">
              <span className="text-4xl" aria-hidden="true">🛒</span>
              <div>
                <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">Pit Stop</h1>
                <p className="text-slate-600 text-sm italic">Your cart of tools &amp; supports. Add what helps, skip the rest</p>
              </div>
              <div className="flex gap-1 ml-auto text-2xl" aria-hidden="true">
                <span title="Key">🔑</span><span title="Hammer">🔨</span><span title="Shield">🛡️</span><span title="Boots">👢</span><span title="Wrench">🔧</span>
              </div>
            </div>
            <p className="text-slate-700">
              Tools and supports for the steps in your plan, and services in ResourceHub.{' '}
              <Link href="/help#pit-stop" className="font-medium text-indigo-800 underline underline-offset-2">What is Pit Stop?</Link>
            </p>
          </div>
        )}

        {/* The two pages, side by side, so each stays one tap from the other. */}
        <nav aria-label="Pit Stop and Hare World" className="flex gap-4 mb-6 border-b-2 border-slate-300">
          <Link
            href="/pit-stop"
            aria-current={page === 'tools' ? 'page' : undefined}
            className={`px-6 py-3 font-medium transition-all border-b-2 ${
              page === 'tools'
                ? 'border-cyan-500 text-blue-700'
                : 'border-transparent text-slate-600 hover:text-slate-800'
            }`}
          >
            Tools &amp; Resources: Pit Stop <span aria-hidden="true">🔧</span>
          </Link>
          <Link
            href="/hare-world"
            aria-current={page === 'people' ? 'page' : undefined}
            className={`px-6 py-3 font-medium transition-all border-b-2 ${
              page === 'people'
                ? 'border-purple-500 text-purple-700'
                : 'border-transparent text-slate-600 hover:text-slate-800'
            }`}
          >
            People: Hare World <span aria-hidden="true">🐇</span>
          </Link>
        </nav>

        {/* Tools Tab - Redirects to ServiceHub */}
        {activeTab === 'tools' && (
          <div className="space-y-4 pb-36">
            {/* Shop counter search — filters the shelves below by name. */}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" aria-hidden="true" />
              <input
                type="search"
                value={toolQuery}
                onChange={(e) => setToolQuery(e.target.value)}
                placeholder="Search your tools by name…"
                aria-label="Search your recommended tools by name"
                className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-cyan-400 focus:border-transparent"
              />
            </div>

            {/* Browse resources by life area — the former Resource Roadmap
                domains, now a filter in ResourceHub Search. */}
            <a href={goHubHref('/search')} target="_blank" rel="noopener noreferrer" className="block group">
              <div className="rounded-2xl border border-cyan-200 bg-gradient-to-br from-cyan-50 via-white to-blue-50 p-6 shadow-sm transition-all hover:shadow-md hover:border-cyan-300">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <Compass className="w-5 h-5 text-indigo-700" aria-hidden="true" />
                    </div>
                    <h3 className="text-lg font-bold text-slate-900">Browse resources by life area</h3>
                    <p className="text-sm text-slate-600 mt-1">
                      Filter resources by life domain: insurance &amp; legacy planning, workplace
                      fit, independent living, and after-school activities, in ResourceHub Search.
                    </p>
                    {/* Said on a phone too: hidden there, the card read as text
                        (Riipen Labs, Group 33: the same on a phone and a
                        computer, and actions that look like actions). */}
                    <span className="mt-3 inline-block text-sm font-semibold text-cyan-800 underline underline-offset-2">
                      Open ResourceHub search →<span className="sr-only"> (opens in a new tab)</span>
                    </span>
                  </div>
                </div>
              </div>
            </a>

            {/* Agent-recommended pit-stop tools (from tool_recommendation agent) */}
            {(() => {
              const pit: any = toolRecommendation?.pit_stop_tools || {}
              const buckets: Array<{ key: string; label: string; icon: string; color: string }> = [
                { key: 'services', label: 'Services', icon: '🔑', color: 'border-cyan-200 bg-cyan-50' },
                { key: 'products', label: 'Products', icon: '👢', color: 'border-amber-200 bg-amber-50' },
                { key: 'commentaries', label: 'Commentaries', icon: '🏋️', color: 'border-purple-200 bg-purple-50' },
                { key: 'other', label: 'Other', icon: '🔨', color: 'border-slate-200 bg-slate-50' },
              ]
              const q = toolQuery.trim().toLowerCase()
              const match = (t: any) =>
                !q ||
                String(t?.name || '').toLowerCase().includes(q) ||
                String(t?.description || '').toLowerCase().includes(q)

              const hasAnyAtAll = buckets.some((b) => (pit[b.key] || []).length > 0)
              if (!hasAnyAtAll) return null

              const hasMatches = buckets.some((b) => (pit[b.key] || []).some(match))
              return (
                <div className="bg-white rounded-2xl border border-purple-200 p-6 shadow-sm">
                  <h3 className="text-lg font-bold mb-1">Recommended for you</h3>
                  <p className="text-sm text-slate-600 mb-4">Personalised pit-stop picks from your tool recommendation agent.</p>
                  {!hasMatches && (
                    <p className="text-sm text-slate-500 italic">
                      Nothing on your shelves matches “{toolQuery.trim()}”. Try the Resource Hub below
                      for the full catalogue.
                    </p>
                  )}
                  <div className="grid md:grid-cols-2 gap-4">
                    {buckets.map((b) => {
                      const items = (pit[b.key] || []).filter(match).slice(0, 4)
                      if (!items.length) return null
                      return (
                        <div key={b.key} className={`rounded-xl border-2 ${b.color} p-4`}>
                          <div className="font-semibold mb-2 flex items-center gap-2"><span>{b.icon}</span>{b.label}</div>
                          <ul className="space-y-2">
                            {items.map((t: any) => (
                              <li key={t.id} className="text-sm flex gap-2">
                                {/* Per-item icon (Odosa: "stays same, but add icons").
                                    Inherits the bucket's icon so it never implies
                                    a distinction the data does not carry. */}
                                <span aria-hidden="true" className="mt-0.5 flex-shrink-0 text-base leading-none">{b.icon}</span>
                                <div className="min-w-0">
                                <a href={resolveToolLink(t.url, t.name).href} target="_blank" rel="noopener noreferrer" className="font-medium text-slate-900 underline underline-offset-2">{t.name}</a>
                                {t.description && <div className="text-xs text-slate-600 line-clamp-2">{t.description}</div>}
                                {/* What this helps with (agent-generated, when present) */}
                                {Array.isArray(t.helpsWith) && t.helpsWith.length > 0 && (
                                  <div className="mt-1.5 space-y-1">
                                    {t.helpsWith.slice(0, 2).map((g: any, gi: number) => (
                                      <div key={gi}>
                                        <div className="text-[0.6875rem] font-semibold text-slate-700">Category: {g.category}</div>
                                        <ul className="mt-0.5 space-y-0.5">
                                          {(g.points || []).slice(0, 2).map((p: string, pi: number) => (
                                            <li key={pi} className="text-[0.6875rem] text-slate-500 flex gap-1">
                                              <span className="text-purple-400 flex-shrink-0">•</span><span>{p}</span>
                                            </li>
                                          ))}
                                        </ul>
                                      </div>
                                    ))}
                                  </div>
                                )}
                                </div>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })()}

          {/* "Looking for more tools & services?" was a third way to ResourceHub
              on this page, after "Browse resources by life area" above and Find
              resources in the top bar (Riipen Labs, Group 31: Pit Stop "only
              leads to more options that are already displayed"). Its button
              also replaced this page in the history, so Back skipped it. */}
          {/* The shopkeeper. Line is built from the real shelf count — never a
              greeting that implies stock we do not have. */}
          {(() => {
            const pit: any = toolRecommendation?.pit_stop_tools || {}
            const stocked = ['services', 'products', 'commentaries', 'other']
              .reduce((n, k) => n + (pit[k] || []).length, 0)
            const line = stocked > 0
              ? `${stocked} tool${stocked === 1 ? '' : 's'} picked out for you today.`
              : 'Shelves are bare for now. Finish onboarding and I\u2019ll stock them.'
            return <MerchantShopkeeper line={line} />
          })()}
          </div>
        )}

        {/* Hare World Tab */}
        {activeTab === 'haveworld' && (
          <div className="space-y-6">
            {/* Role Model Galleria entry point (Odosa: "Role Model Galleria
                in Hare World"). Own route rather than inlined here — this
                file is already the largest page in the app. */}
            {galleryAvailable && <Link href="/hare-world/role-models" className="block group">
              <div className="relative overflow-hidden rounded-2xl border border-purple-200 bg-gradient-to-br from-purple-50 via-white to-fuchsia-50 p-6 shadow-sm transition-all hover:shadow-md hover:border-purple-300">
                <div className="flex items-center gap-3">
                  <Users className="w-6 h-6 text-purple-600 flex-shrink-0" />
                  <div>
                    <p className="font-bold text-slate-900">Role Model Galleria</p>
                    <p className="text-sm text-slate-500">Browse profiles reviewed for the community.</p>
                  </div>
                  <ChevronRight className="w-5 h-5 text-purple-400 ml-auto group-hover:translate-x-1 transition-transform" />
                </div>
              </div>
            </Link>}

            {/* Tidbits Community CTA */}
            <a
              href={goHubHref('/community?from=hare-world&context=pit-stop')}
              target="_blank"
              rel="noopener noreferrer"
              className="block group"
            >
              <div className="relative overflow-hidden rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-cyan-50 p-6 shadow-sm transition-all hover:shadow-md hover:border-emerald-300">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-2">
                      <Compass className="w-5 h-5 text-emerald-600" aria-hidden="true" />
                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-xs font-semibold uppercase tracking-wide">
                        Tidbits Community
                      </span>
                    </div>
                    <h3 className="text-lg font-bold text-slate-900">Get insights from people who&apos;ve been there</h3>
                    <p className="text-sm text-slate-600 mt-1">
                      Ask for help, and learn what worked for people with similar experiences, in Tidbits&apos; questions and answers.
                    </p>
                    {/* On a phone the action beside the card is hidden, so it is
                        said here (Riipen Labs, Group 33). */}
                    <span className="mt-3 inline-block text-sm font-semibold text-emerald-800 underline underline-offset-2 sm:hidden">
                      View related posts →
                    </span>
                  </div>
                  <div className="hidden sm:flex flex-col items-end gap-1">
                    <span className="text-3xl">💡</span>
                    <span className="text-xs font-medium text-emerald-700 group-hover:underline">View related posts →</span>
                  </div>
                </div>
              </div>
            </a>

            {/* Description */}
            <div className="bg-white rounded-2xl border border-purple-200 p-6 shadow-sm">
              <h2 className="text-xl font-bold mb-2">People &amp; Community <span className="text-slate-600 font-normal text-base">(Hare World)</span></h2>
              <p className="text-slate-600 mb-4">Your people hub. Connect with role models, mentors, and friends, and join collaboration groups.</p>
              
              {/* View Toggle */}
              <div className="flex flex-wrap gap-2 mb-4" role="group" aria-label="Hare World">
                <button
                  onClick={() => setHaveWorldView('people')}
                  aria-pressed={haveWorldView === 'people'}
                  className={`px-4 py-2 rounded-lg font-medium transition-all ${
                    haveWorldView === 'people'
                      ? 'bg-purple-700 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  People
                </button>
                <button
                  onClick={() => setHaveWorldView('collab')}
                  aria-pressed={haveWorldView === 'collab'}
                  className={`px-4 py-2 rounded-lg font-medium transition-all ${
                    haveWorldView === 'collab'
                      ? 'bg-purple-700 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Collab Groups
                </button>
                <button
                  onClick={() => setHaveWorldView('relationships')}
                  aria-pressed={haveWorldView === 'relationships'}
                  className={`px-4 py-2 rounded-lg font-medium transition-all ${
                    haveWorldView === 'relationships'
                      ? 'bg-purple-700 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  Relationships
                </button>
                {/* Hare World Social (the team's notes, October 2026): moments from finished tasks and milestones. */}
                <button
                  onClick={() => setHaveWorldView('social')}
                  aria-pressed={haveWorldView === 'social'}
                  className={`px-4 py-2 rounded-lg font-medium transition-all ${
                    haveWorldView === 'social'
                      ? 'bg-purple-700 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  Hare World Social
                </button>
              </div>
              
              {/* Search Bar */}
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      setActiveSearchQuery(searchQuery)
                    }
                  }}
                  placeholder="Find/Search people or groups... (press Enter)"
                  className="w-full pl-10 pr-24 py-3 border border-slate-200 rounded-lg focus:outline-none focus:border-purple-500 bg-white text-slate-900 placeholder-slate-400"
                />
                {activeSearchQuery && (
                  <button
                    onClick={() => { setSearchQuery(''); setActiveSearchQuery('') }}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-xs px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded"
                  >
                    Clear
                  </button>
                )}
              </div>
              {activeSearchQuery && (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-800">
                  <span>
                    Showing your {haveWorldView === 'collab' ? 'groups' : 'people'} matching <span className="font-semibold">“{activeSearchQuery}”</span>.
                  </span>
                  {/* Your people and groups are filtered; someone new is found here. */}
                  {isSignedIn && haveWorldView !== 'collab' && (
                    <button
                      type="button"
                      onClick={() => {
                        setAddMode('search')
                        handleAddConnection('friends')
                        setUserSearchQuery(activeSearchQuery)
                      }}
                      className="font-semibold text-purple-800 underline underline-offset-2"
                    >
                      Find someone new called “{activeSearchQuery}”
                    </button>
                  )}
                </div>
              )}
              {/* Connection persistence note */}
              {isSignedIn ? (
                <p className="mt-2 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-3 py-2">
                  ✓ Saving to your account. Add/Remove/Match changes persist across sessions{connectionsLoading ? ' · loading…' : ''}{connectionsError ? ` · ${connectionsError}` : ''}.
                </p>
              ) : (
                <p className="mt-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded px-3 py-2">
                  ℹ️ Sign in to save these connections. Right now they only live in this browser tab.
                </p>
              )}
              {/* Profile/Discovery quick link */}
              {isSignedIn && (
                <div className="mt-2 flex items-center justify-between text-xs">
                  <span className="text-slate-500">Want to be found by friends?</span>
                  <Link
                    href="/profile#discovery"
                    className="text-purple-800 hover:text-purple-900 font-medium underline underline-offset-2"
                  >
                    Profile &amp; Discovery →
                  </Link>
                </div>
              )}
            </div>

            {/* Pending friend-request inbox (the Path menus link to #requests) */}
            <div id="requests" className="scroll-mt-24" />
            {isSignedIn && pendingInbox.length > 0 && (
              <div className="bg-white rounded-2xl border border-amber-200 p-6 shadow-sm">
                <h3 className="text-lg font-bold mb-1 flex items-center gap-2">
                  <Bell className="w-5 h-5 text-amber-500" />
                  Friend requests ({pendingInbox.length})
                </h3>
                <p className="text-sm text-slate-600 mb-4">
                  People who want to connect with you. If you accept, you can each see the other&apos;s path, calendar and race
                  progress. You can remove them at any time.
                </p>
                <div className="space-y-2">
                  {pendingInbox.map((p) => (
                    <div key={p.id} className="flex items-center justify-between gap-3 p-3 bg-amber-50 border border-amber-100 rounded-lg">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="text-2xl">{p.requester.avatar_emoji || '👤'}</span>
                        <div className="min-w-0">
                          <div className="font-medium text-sm truncate" data-no-i18n={p.requester.display_name ? 'true' : undefined}>{p.requester.display_name || '(no name)'}</div>
                          <div className="text-xs text-slate-500 truncate">
                            wants to add you as a <strong>{p.category === 'rolemodels' ? 'role model' : p.category === 'mentors' ? 'mentor' : 'friend'}</strong>
                            {p.requester.dream ? ` · "${p.requester.dream}"` : ''}
                          </div>
                        </div>
                      </div>
                      {confirmBlockRequest === p.id ? (
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <span className="text-xs text-slate-800">Block them? They aren&apos;t told.</span>
                          <button
                            onClick={() => blockPerson(p.requester.id, p.requester.display_name || 'This person')}
                            className="px-3 py-1.5 bg-slate-900 hover:bg-black text-white text-xs font-medium rounded-lg"
                          >
                            Block
                          </button>
                          <button
                            onClick={() => setConfirmBlockRequest(null)}
                            className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-xs font-medium rounded-lg"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <button
                          onClick={() => acceptPendingRequest(p.id)}
                          className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium rounded-lg"
                        >
                          Accept
                        </button>
                        <button
                          onClick={() => declinePendingRequest(p.id)}
                          className="px-3 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-medium rounded-lg"
                        >
                          Decline
                        </button>
                        {blocks.available && (
                          <button
                            onClick={() => setConfirmBlockRequest(p.id)}
                            aria-label={`Block ${p.requester.display_name || 'this person'}`}
                            className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-xs font-medium rounded-lg"
                          >
                            Block
                          </button>
                        )}
                      </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Resource suggestion inbox */}
            {isSignedIn && suggestionInbox.length > 0 && (
              <div className="bg-white rounded-2xl border border-emerald-200 p-6 shadow-sm">
                <h3 className="text-lg font-bold mb-1 flex items-center gap-2">
                  <Share2 className="w-5 h-5 text-emerald-700" aria-hidden="true" />
                  Resources friends suggested ({suggestionInbox.length})
                </h3>
                <p className="text-sm text-slate-600 mb-4">Things people who know you thought you should check out.</p>
                <div className="space-y-2">
                  {suggestionInbox.map((s) => (
                    <div key={s.id} className="p-3 bg-emerald-50 border border-emerald-100 rounded-lg">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          <span className="text-2xl flex-shrink-0">{s.from?.avatar_emoji || '👤'}</span>
                          <div className="min-w-0 flex-1">
                            <div className="text-xs text-slate-500 mb-0.5">
                              {s.from?.display_name ? <>Suggested by <strong data-no-i18n="true">{s.from.display_name}</strong></> : 'Suggested by a friend'}
                            </div>
                            <div data-no-i18n="true" className="font-medium text-sm text-slate-900 truncate">{s.name}</div>
                            {s.note && (
                              <div data-no-i18n="true" className="text-xs text-slate-600 italic mt-1">“{s.note}”</div>
                            )}
                            {/* A link only when it is a web address (http or https):
                                a friend's suggestion could hold "javascript:". */}
                            {s.url && (webHref(s.url) ? (
                              <a
                                href={webHref(s.url)!}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs text-emerald-700 hover:text-emerald-800 underline mt-1 inline-block break-all"
                              >
                                {s.url}
                              </a>
                            ) : (
                              <span className="text-xs text-slate-600 mt-1 inline-block break-all">{s.url}</span>
                            ))}
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-1 flex-shrink-0">
                          <button
                            onClick={() => updateSuggestionStatus(s.id, 'accepted')}
                            className="px-3 py-1 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium rounded-lg"
                          >
                            Got it
                          </button>
                          <button
                            onClick={() => updateSuggestionStatus(s.id, 'dismissed')}
                            className="px-3 py-1 bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-medium rounded-lg"
                          >
                            Dismiss
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <p role="status" className={peopleStatus ? 'rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm text-slate-800' : 'sr-only'}>{peopleStatus}</p>

            {/* People View: Riipen Labs, Group 34's layout (slide 19) */}
            {haveWorldView === 'people' && (
              <PeopleBoard
                friends={friends}
                mentors={mentors}
                roleModels={roleModels}
                visible={(p) => matchesSearch(p.name, p.role)}
                describe={(p) => displayRole(p.role, p.target_user_id ? p.status : 'connected')}
                onAdd={(kind, mode) => { setAddMode(mode); handleAddConnection(kind) }}
                onOpen={(person, kind) => setOpenPerson({ person: person as CardPerson, kind })}
              />
            )}

            {/* Updates, notes of support, memes, calls, mentor tasks and goals
                together (Riipen Labs, Group 34; STEP 66). */}
            {haveWorldView === 'people' && isSignedIn && <SameGoals />}
            {haveWorldView === 'people' && isSignedIn && <SocialHub goals={myGoals} />}

            {/* Collab Groups View */}
            {haveWorldView === 'collab' && (
              <div className="space-y-6">
                {/* Collab Types */}
                {(collabGroups.length > 0 || selectedCollabType) && <div className="bg-white rounded-2xl border border-indigo-200 p-6 shadow-sm">
                  <h3 className="text-lg font-bold mb-4">Collaborate</h3>
                  <div className="grid md:grid-cols-3 gap-4">
                    {collabTypes.filter(type => selectedCollabType === type.id || collabGroups.some(g => g.type === type.id)).map((type) => (
                      <button
                        key={type.id}
                        onClick={() => {
                          setSelectedCollabType(selectedCollabType === type.id ? null : type.id)
                        }}
                        className={`flex items-center gap-3 p-4 rounded-lg transition-all text-left border-2 cursor-pointer ${
                          selectedCollabType === type.id
                            ? 'bg-indigo-100 border-indigo-400 hover:bg-indigo-200'
                            : 'bg-slate-50 border-transparent hover:bg-slate-100 hover:border-indigo-300'
                        }`}
                      >
                        <span className="text-2xl">{type.icon}</span>
                        <span className="font-medium">{type.label}</span>
                      </button>
                    ))}
                  </div>
                </div>}

                {/* Collab Groups */}
                <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-lg font-bold">Collab Groups (via Collab Type)</h3>
                    <button
                      onClick={() => {
                        // Start with the type you're looking at.
                        if (selectedCollabType) setGroupForm((f) => ({ ...f, type: f.type || selectedCollabType }))
                        setShowGroupModal(true)
                      }}
                      className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white rounded-lg font-medium hover:shadow-lg transition-all flex items-center gap-2"
                    >
                      <UserPlus className="w-4 h-4" />
                      Create Group
                    </button>
                  </div>
                  <p className="text-sm text-slate-600 mb-4">
                    Like Mentor Groups but w/o mentor. Search if public & get via code if private.
                  </p>
                  
                  {/* Join a private group by code */}
                  <div className="flex gap-2 mb-4">
                    <input
                      value={joinCodeInput}
                      aria-label="Code for a private group"
                      onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                      onKeyDown={(e) => { if (e.key === 'Enter') joinByCode() }}
                      placeholder="Have a code? Enter it to join a private group"
                      className="flex-1 px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono tracking-wider focus:outline-none focus:border-indigo-500"
                    />
                    <button
                      onClick={joinByCode}
                      disabled={!joinCodeInput.trim()}
                      className="px-4 py-2 rounded-lg border border-indigo-200 text-indigo-700 text-sm font-semibold hover:bg-indigo-50 disabled:opacity-50"
                    >
                      Join
                    </button>
                  </div>
                  {collabError && (
                    <p className="text-sm text-red-600 mb-3">{collabError}</p>
                  )}

                  <div className="space-y-4">
                    {collabLoading && (
                      <p className="text-sm text-slate-500 text-center py-6">Loading groups…</p>
                    )}
                    {collabUnavailable && <p role="alert">Couldn’t load groups. <button className="underline" onClick={loadCollabGroups}>Try again</button></p>}
                    {!collabUnavailable && !collabLoading && collabGroups.length === 0 && (
                      <p className="text-sm text-slate-700 text-center py-6">No groups yet. Create one above and invite your people.</p>
                    )}
                    {!collabLoading && collabGroups.length > 0 && shownGroups.length === 0 && (
                      <p className="text-sm text-slate-700 text-center py-6">
                        No groups match{activeSearchQuery ? ` “${activeSearchQuery}”` : ''}{selectedCollabType ? ` in ${collabTypes.find((t) => t.id === selectedCollabType)?.label}` : ''}.{' '}
                        <button type="button" onClick={() => { setSelectedCollabType(null); setSearchQuery(''); setActiveSearchQuery('') }} className="font-semibold text-indigo-800 underline">Show all groups</button>
                      </p>
                    )}
                    {shownGroups.map((group) => (
                      <div key={group.id} className="border border-slate-200 rounded-lg p-4 hover:border-indigo-300 transition-all">
                        <div className="flex items-start justify-between">
                          <div className="flex-1">
                            <div className="flex items-center gap-2 mb-2">
                              <h4 className="font-bold text-lg" data-no-i18n="true">{group.name}</h4>
                              {group.isLeader && (
                                <Crown className="w-5 h-5 text-amber-500" />
                              )}
                            </div>
                            <div className="flex items-center gap-4 text-sm text-slate-600 mb-2">
                              <span className="flex items-center gap-1">
                                <Users2 className="w-4 h-4" />
                                {group.members} members
                              </span>
                              <span className="flex items-center gap-1">
                                {group.isPublic ? (
                                  <>
                                    <Eye className="w-4 h-4 text-green-500" />
                                    Public
                                  </>
                                ) : (
                                  <>
                                    <Lock className="w-4 h-4 text-amber-500" />
                                    Private
                                  </>
                                )}
                              </span>
                              <span className="px-2 py-1 bg-indigo-100 text-indigo-700 rounded text-xs">
                                {collabTypes.find(t => t.id === group.type)?.label}
                              </span>
                            </div>
                            {group.isLeader && (
                              <p className="text-xs text-amber-600 font-medium">You are the group leader - you set rules</p>
                            )}
                            {!group.isPublic && group.code && (
                              <div className="mt-2 flex items-center gap-2">
                                <Code className="w-4 h-4 text-slate-500" />
                                <span className="text-sm font-mono bg-slate-100 px-2 py-1 rounded">Code: {group.code}</span>
                              </div>
                            )}
                            {group.rules && <p className="mt-2 text-sm text-slate-800"><span className="font-semibold">Rules:</span> {group.rules}</p>}
                            {(group.joined || group.isPublic) && (
                              <Link href={`/hare-world/groups/${group.id}`} className="mt-2 inline-block text-sm font-semibold text-indigo-800 underline underline-offset-2">
                                Open the group{group.joined ? ': members and rules' : ''}
                              </Link>
                            )}
                          </div>
                          <button 
                            onClick={() => {
                              // Real join/leave — persisted server-side.
                              if (group.joined) {
                                if (confirm(`Leave ${group.name}?`)) toggleGroupMembership(group)
                              } else if (group.isPublic) {
                                // "Successfully joined" only when it did (it used to show either way).
                                toggleGroupMembership(group).then((ok) => {
                                  if (!ok) return
                                  setJoinedGroupName(group.name)
                                  setShowJoinSuccessModal(true)
                                  setTimeout(() => {
                                    setShowJoinSuccessModal(false)
                                    setJoinedGroupName(null)
                                  }, 2000)
                                })
                              } else {
                                // Private: joining needs the code.
                                setSelectedGroupForJoin({ id: group.id, name: group.name, code: group.code })
                                setShowCodeModal(true)
                                setCodeInput('')
                              }
                            }}
                            className={`px-4 py-2 rounded-lg transition-all text-sm font-medium cursor-pointer ${
                              group.joined
                                ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                                : 'bg-indigo-500 text-white hover:bg-indigo-600'
                            }`}
                          >
                            {group.joined ? '✓ Joined' : 'Join'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Hare World Social */}
            {haveWorldView === 'social' && (
              <div className="bg-white rounded-2xl border border-purple-200 p-6 shadow-sm">
                {isSignedIn ? <HareWorldSocial /> : <p className="text-slate-800">Sign in to see Hare World Social.</p>}
              </div>
            )}

            {/* Relationships View */}
            {haveWorldView === 'relationships' && (
              <div className="space-y-6">
                {/* Relationships: matching between people who opt in (STEP 87). */}
                <div className="bg-white rounded-2xl border border-pink-200 p-6 shadow-sm">
                  <h3 className="text-lg font-bold mb-1">Relationships / Matching</h3>
                  <div className="mb-4 p-3 bg-pink-50 border border-pink-200 rounded-lg text-sm text-slate-800">
                    <strong className="text-pink-900">How is this different from Friends in the People tab?</strong>
                    <ul className="mt-1 list-disc pl-4 space-y-0.5">
                      <li><strong>People › Friends</strong>: you add specific people you already know.</li>
                      <li><strong>Matching</strong>: meet new people who also joined, on a similar path. <em>Ask to connect</em> sends a friend request they can accept or not.</li>
                    </ul>
                  </div>
                  {isSignedIn ? <Relationships /> : <p className="text-sm text-slate-800">Sign in to meet people on a similar path.</p>}
                </div>

                {/* Role Models — real connections only, no invented metrics */}
                <div className="bg-white rounded-2xl border border-orange-200 p-6 shadow-sm">
                  <h3 className="text-lg font-bold mb-4">Role Models</h3>
                  {roleModelsWithMetrics.length === 0 && (
                    <p className="text-sm text-slate-700 py-3">
                      No role models yet.{' '}
                      <button type="button" onClick={() => { setAddMode('search'); handleAddConnection('rolemodels') }} className="font-semibold text-indigo-800 underline">Find one</button>
                    </p>
                  )}
                  <div className="space-y-4">
                    {roleModelsWithMetrics.map((rm) => (
                      <div key={rm.id} className="border border-orange-200 rounded-lg p-4 bg-orange-50">
                        <div className="flex items-center gap-3">
                          <div className="w-12 h-12 rounded-full bg-gradient-to-br from-orange-400 to-orange-600 flex items-center justify-center text-white font-bold">
                            {rm.icon}
                          </div>
                          <div>
                            <div className="font-bold" data-no-i18n="true">{rm.name}</div>
                            <div className="text-sm text-slate-600">{displayRole(rm.role, rm.target_user_id ? rm.status : 'connected')}</div>
                            {rm.status === 'pending' && rm.target_user_id && <div className="text-xs text-amber-700 mt-0.5">Request pending</div>}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Functions Section - Only show in People view */}
            {haveWorldView === 'people' && (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
              <h3 className="text-lg font-bold mb-1">What you can do here</h3>
              <p className="text-sm text-slate-500 mb-4">Search for people, add connections, or manage who&apos;s on your team.</p>
              <div className="grid md:grid-cols-2 gap-4">
                <button 
                  onClick={() => {
                    // Focus the search input
                    const searchInput = document.querySelector('input[placeholder*="Find/Search"]') as HTMLInputElement
                    if (searchInput) {
                      searchInput.focus()
                      searchInput.scrollIntoView({ behavior: 'smooth', block: 'center' })
                    }
                  }}
                  className="flex items-center gap-3 p-4 bg-slate-50 rounded-lg hover:bg-slate-100 transition-all text-left cursor-pointer"
                >
                  <Search className="w-5 h-5 text-slate-600" />
                  <span className="font-medium">Find/Search</span>
                </button>
                <button 
                  onClick={() => {
                    setActionType('add')
                    setShowCategoryModal(true)
                  }}
                  className="flex items-center gap-3 p-4 bg-slate-50 rounded-lg hover:bg-slate-100 transition-all text-left cursor-pointer"
                >
                  <UserPlus className="w-5 h-5 text-slate-600" />
                  <span className="font-medium">Add</span>
                </button>
                <button 
                  onClick={() => {
                    setActionType('remove')
                    setShowRemoveModal(true)
                  }}
                  className="flex items-center gap-3 p-4 bg-slate-50 rounded-lg hover:bg-slate-100 transition-all text-left cursor-pointer"
                >
                  <UserMinus className="w-5 h-5 text-slate-600" />
                  <span className="font-medium">Remove</span>
                </button>
                <button 
                  onClick={() => {
                    router.push('/reflection?contextType=people&mode=write')
                  }}
                  className="flex items-center gap-3 p-4 bg-slate-50 rounded-lg hover:bg-slate-100 transition-all text-left cursor-pointer"
                >
                  <BookOpen className="w-5 h-5 text-slate-600" aria-hidden="true" />
                  {/* Not the Path's Journal: this one asks about your people. */}
                  <span>
                    <span className="block font-medium">Journal about your people</span>
                    <span className="block text-xs text-slate-600">How it is going with the people in your life</span>
                  </span>
                </button>
                {/* Suggest: something useful to one of your people. */}
                <button
                  type="button"
                  onClick={() => setShowSuggestPanel((v) => !v)}
                  aria-expanded={showSuggestPanel}
                  className="flex items-center gap-3 p-4 bg-slate-50 rounded-lg hover:bg-slate-100 transition-all text-left cursor-pointer"
                >
                  <Share2 className="w-5 h-5 text-slate-600" aria-hidden="true" />
                  <span>
                    <span className="block font-medium">Suggest</span>
                    <span className="block text-xs text-slate-700">A resource, a task or a note of support for one of your people</span>
                  </span>
                </button>
                {/* Share / Restrict / Private: who can find you here, and on
                    each person's card, what they can see (STEP 87). */}
                <Link
                  href="/profile#discovery"
                  className="flex items-center gap-3 p-4 bg-slate-50 rounded-lg hover:bg-slate-100 transition-all text-left"
                >
                  <Lock className="w-5 h-5 text-slate-600" aria-hidden="true" />
                  <span>
                    <span className="block font-medium">Share / Restrict / Private</span>
                    <span className="block text-xs text-slate-700">Who can find you (Your profile), and on each person’s card what they can see</span>
                  </span>
                </Link>
              </div>
              {removeError && <p role="alert" className="mt-3 text-sm text-red-800">{removeError}</p>}
              {showSuggestPanel && (
                <div className="mt-4 rounded-xl border border-slate-200 p-4" data-suggest-panel>
                  <h4 className="font-semibold text-slate-900">Suggest something to…</h4>
                  {[...friends, ...mentors, ...roleModels].filter((p: any) => p.target_user_id && p.status !== 'pending').length === 0 ? (
                    <p className="mt-2 text-sm text-slate-700">Once someone accepts your request, you can suggest things to them here.</p>
                  ) : (
                    <ul className="mt-2 divide-y divide-slate-100">
                      {[...friends.map((p) => ({ p, kind: 'friends' as const })), ...mentors.map((p) => ({ p, kind: 'mentors' as const })), ...roleModels.map((p) => ({ p, kind: 'rolemodels' as const }))]
                        .filter(({ p }: any) => p.target_user_id && p.status !== 'pending')
                        .map(({ p, kind }: any) => (
                          <li key={p.id} className="flex flex-wrap items-center gap-2 py-2">
                            <span data-no-i18n="true" className="min-w-0 flex-1 font-medium text-slate-900">{p.icon} {p.name}</span>
                            <Link href={`/friend/${p.target_user_id}?suggest=1`} className="rounded-lg border border-emerald-300 px-3 py-1.5 text-sm font-semibold text-emerald-900 hover:bg-emerald-50">
                              A resource
                            </Link>
                            <button type="button" onClick={() => setOpenPerson({ person: p as CardPerson, kind })} className="rounded-lg border border-purple-300 px-3 py-1.5 text-sm font-semibold text-purple-900 hover:bg-purple-50">
                              A task or a note
                            </button>
                          </li>
                        ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
            )}

            {/* More - Only show in People view. Messages, memes, calls, mentor
                tasks, updates and notes of support didn't work (Riipen Labs,
                Group 34: "bugs undermine trust"); they were rebuilt on the
                database's rules (STEP 66) and live in SocialHub above. The old
                modals below called the backend and are no longer opened. */}
            {haveWorldView === 'people' && (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
              <h3 className="text-lg font-bold mb-4">More</h3>
              <button
                onClick={() => {
                  router.push('/races?compare=rolemodel')
                }}
                className="flex w-full items-center gap-3 p-4 bg-purple-50 rounded-lg border border-purple-200 hover:bg-purple-100 hover:border-purple-300 transition-all text-left cursor-pointer md:w-1/2"
              >
                <Trophy className="w-5 h-5 text-purple-700" aria-hidden="true" />
                <div>
                  <div className="font-medium">Your people&apos;s journeys</div>
                  <div className="text-xs text-slate-600">See how the people you follow are doing, to learn from them. It isn&apos;t a contest.</div>
                </div>
              </button>
              <details className="mt-4 rounded-lg border border-slate-200 p-4">
                <summary className="cursor-pointer text-sm font-medium text-slate-800">Coming later</summary>
                <p className="mt-2 text-sm text-slate-700">
                  Planned but not working yet, so not offered: chat inside collab groups.
                </p>
              </details>
              {blocks.people.length > 0 && (
                <details id="blocked" className="mt-4 rounded-lg border border-slate-200 p-4">
                  <summary className="cursor-pointer text-sm font-medium text-slate-800">Blocked people ({blocks.people.length})</summary>
                  <p className="mt-2 text-sm text-slate-700">Only you can see this list. Unblocking doesn&apos;t reconnect you; either of you can send a request again.</p>
                  <ul className="mt-3 space-y-2">
                    {blocks.people.map((b) => (
                      <li key={b.id} className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 p-3">
                        <span className="flex min-w-0 items-center gap-2">
                          <span aria-hidden="true">{b.avatar_emoji || '👤'}</span>
                          <span className="truncate text-sm font-medium text-slate-900" data-no-i18n={b.display_name ? 'true' : undefined}>{b.display_name || 'Someone on Autinerary'}</span>
                        </span>
                        <button
                          onClick={() => unblockPerson(b)}
                          className="shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100"
                        >
                          Unblock
                        </button>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
            )}
          </div>
        )}

        {openPerson && (
          <PersonCard
            person={openPerson.person}
            kind={openPerson.kind}
            note={prefs.peopleNotes?.[openPerson.person.id] || ''}
            onNoteChange={(note) => updatePreferences({ peopleNotes: { ...(loadPreferences().peopleNotes || {}), [openPerson.person.id]: note } })}
            onClose={() => setOpenPerson(null)}
            onRemove={() => {
              const { person, kind } = openPerson
              setOpenPerson(null)
              requestRemoveConnection(person.id, person.name, kind === 'rolemodels' ? 'rolemodel' : kind === 'mentors' ? 'mentor' : 'friend')
            }}
            onBlock={blocks.available && openPerson.person.target_user_id ? () => blockPerson(openPerson.person.target_user_id!, openPerson.person.name) : null}
            social={socialOn ? { goals: myGoals } : null}
          />
        )}

        {/* Add Connection Modal — Phase A: search real users (default) or add free-form */}
        {showAddModal && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 overlay-scroll">
            <div className="bg-white rounded-2xl p-6 max-w-lg w-full mx-4 shadow-xl max-h-[85vh] flex flex-col">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-xl font-bold">
                  Add {selectedCategory === 'rolemodels' ? 'Role Model' : selectedCategory === 'mentors' ? 'Mentor' : 'Friend'}
                </h3>
                <button
                  onClick={() => {
                    setShowAddModal(false)
                    setSelectedCategory(null)
                    setUserSearchQuery('')
                    setUserSearchResults([])
                    setAddMode('search')
                  }}
                  aria-label="Close"
                  className="p-2 hover:bg-slate-100 rounded-lg transition-colors"
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>

              {/* Mode toggle */}
              <div className="flex gap-2 mb-4 border-b border-slate-200">
                <button
                  onClick={() => setAddMode('search')}
                  className={`px-3 py-2 text-sm font-medium border-b-2 transition-colors ${
                    addMode === 'search' ? 'border-purple-500 text-purple-700' : 'border-transparent text-slate-500 hover:text-slate-700'
                  }`}
                >
                  Search on Autinerary
                </button>
                <button
                  onClick={() => setAddMode('manual')}
                  className={`px-3 py-2 text-sm font-medium border-b-2 transition-colors ${
                    addMode === 'manual' ? 'border-purple-500 text-purple-700' : 'border-transparent text-slate-500 hover:text-slate-700'
                  }`}
                >
                  Add by name
                </button>
              </div>

              {addMode === 'search' && (
                <div className="space-y-3 flex-1 overflow-hidden flex flex-col">
                  {!isSignedIn && (
                    <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded px-3 py-2">
                      Sign in to search for and request real users.
                    </p>
                  )}
                  <input
                    type="text"
                    value={userSearchQuery}
                    onChange={(e) => setUserSearchQuery(e.target.value)}
                    disabled={!isSignedIn}
                    placeholder="Search by name or email…"
                    className="w-full px-4 py-2 border border-slate-200 rounded-lg focus:outline-none focus:border-purple-500 disabled:bg-slate-100 disabled:text-slate-400"
                  />
                  <p className="text-xs text-slate-500">
                    People appear here only when they have turned on Discoverable, in <a href="/profile#discovery" className="text-purple-800 underline">Profile &amp; Discovery</a>.
                  </p>
                  <div className="flex-1 overflow-y-auto -mx-1 px-1 space-y-2">
                    {isUserSearching && <p className="text-xs text-slate-500 italic">Searching…</p>}
                    {!isUserSearching && userSearchQuery.trim().length >= 2 && userSearchResults.length === 0 && (
                      <p className="text-sm text-slate-600 py-4 text-center">Nobody found. People show up here only after they turn on Discoverable in Settings, under Profile &amp; Discovery, so you may need to ask them to.</p>
                    )}
                    {userSearchResults.map((r) => {
                      const state = r.connection_state
                      const disabled = state === 'pending' || state === 'connected' || state === 'incoming'
                      return (
                        <div key={r.id} className="flex items-center justify-between gap-3 p-3 border border-slate-200 rounded-lg hover:bg-slate-50">
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="text-2xl">{r.avatar_emoji || '👤'}</span>
                            <div className="min-w-0">
                              <div className="font-medium text-sm truncate" data-no-i18n={r.display_name ? 'true' : undefined}>{r.display_name || '(no name)'}</div>
                              {r.dream && <div data-no-i18n="true" className="text-xs text-slate-500 truncate">"{r.dream}"</div>}
                            </div>
                          </div>
                          <button
                            onClick={() => selectedCategory && sendRealUserRequest(r, selectedCategory)}
                            disabled={disabled || !selectedCategory}
                            className={`text-xs px-3 py-1.5 rounded-lg font-medium transition-colors ${
                              state === 'connected'
                                ? 'bg-emerald-100 text-emerald-700 cursor-default'
                                : state === 'pending' || state === 'incoming'
                                ? 'bg-amber-100 text-amber-800 cursor-default'
                                : 'bg-purple-500 hover:bg-purple-600 text-white'
                            }`}
                          >
                            {state === 'connected' ? 'Connected' : state === 'pending' ? 'Pending' : state === 'incoming' ? 'Asked you: see Friend requests' : 'Send Request'}
                          </button>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {addMode === 'manual' && (
                <div className="space-y-4">
                  <p className="text-xs text-slate-500">
                    Adds a local contact card. Doesn't send a request, useful for people who aren't on the app yet.
                  </p>
                  <div>
                    <label className="block text-sm font-medium mb-2">Name:</label>
                    <input
                      type="text"
                      id="username-input"
                      placeholder="Enter a name"
                      className="w-full px-4 py-2 border border-slate-200 rounded-lg focus:outline-none focus:border-purple-500"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && selectedCategory) {
                          const input = e.target as HTMLInputElement
                          handleRequestConnection(input.value, selectedCategory)
                        }
                      }}
                    />
                  </div>
                  <div className="flex gap-3">
                    <button
                      onClick={() => {
                        setShowAddModal(false)
                        setSelectedCategory(null)
                      }}
                      className="flex-1 px-4 py-2 border border-slate-200 rounded-lg font-medium hover:bg-slate-50 transition-all"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={() => {
                        if (selectedCategory) {
                          const input = document.getElementById('username-input') as HTMLInputElement
                          handleRequestConnection(input?.value || '', selectedCategory)
                        }
                      }}
                      className="flex-1 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white rounded-lg font-medium hover:shadow-lg transition-all"
                    >
                      Add Contact
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Create Group Modal */}
        {showGroupModal && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 overlay-scroll">
            <div role="dialog" aria-modal="true" aria-labelledby="create-group-title" className="bg-white rounded-2xl p-6 max-w-md w-full mx-4 shadow-xl" data-create-group>
              <div className="flex items-center justify-between mb-4">
                <h3 id="create-group-title" className="text-xl font-bold">Create Collab Group</h3>
                <button
                  onClick={() => setShowGroupModal(false)}
                  aria-label="Close"
                  className="p-2 hover:bg-slate-100 rounded-lg transition-colors"
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
              <div className="space-y-4">
                <div>
                  <label htmlFor="group-name" className="block text-sm font-medium mb-2">Group Name:</label>
                  <input
                    id="group-name"
                    type="text"
                    value={groupForm.name}
                    onChange={(e) => setGroupForm({ ...groupForm, name: e.target.value })}
                    placeholder="Enter group name"
                    maxLength={80}
                    autoFocus
                    className="w-full px-4 py-2 border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label htmlFor="group-type" className="block text-sm font-medium mb-2">Collab Type:</label>
                  <select
                    id="group-type"
                    value={groupForm.type || collabTypes[0].id}
                    onChange={(e) => setGroupForm({ ...groupForm, type: e.target.value })}
                    className="w-full px-4 py-2 border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-500"
                  >
                    {collabTypes.map((type) => (
                      <option key={type.id} value={type.id}>{type.label}</option>
                    ))}
                  </select>
                </div>
                <fieldset>
                  <legend className="block text-sm font-medium mb-2">Visibility:</legend>
                  <div className="flex flex-wrap gap-4">
                    <label className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="visibility"
                        checked={groupForm.isPublic}
                        onChange={() => setGroupForm({ ...groupForm, isPublic: true })}
                      />
                      <span>Public (searchable)</span>
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="visibility"
                        checked={!groupForm.isPublic}
                        onChange={() => setGroupForm({ ...groupForm, isPublic: false })}
                      />
                      <span>Private (code required)</span>
                    </label>
                  </div>
                </fieldset>
                <div>
                  <label htmlFor="group-rules-new" className="block text-sm font-medium mb-2">Group Rules:</label>
                  <textarea
                    id="group-rules-new"
                    value={groupForm.rules}
                    onChange={(e) => setGroupForm({ ...groupForm, rules: e.target.value })}
                    placeholder="Set rules (e.g., If groups can see others' data)"
                    className="w-full px-4 py-2 border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-500 h-24"
                  />
                  <p className="text-xs text-slate-700 mt-1">As group leader, you set the rules</p>
                </div>
                {collabError && (
                  <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{collabError}</p>
                )}
                <div className="flex gap-3">
                  <button
                    onClick={() => setShowGroupModal(false)}
                    className="flex-1 px-4 py-2 border border-slate-200 rounded-lg font-medium hover:bg-slate-50 transition-all"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={createCollabGroup}
                    disabled={creatingGroup || groupForm.name.trim().length < 2}
                    className="flex-1 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white rounded-lg font-medium hover:shadow-lg transition-all disabled:opacity-50"
                  >
                    {creatingGroup ? 'Creating…' : 'Create Group'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Category Selection Modal */}
        {showCategoryModal && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 overlay-scroll">
            <div className="bg-white rounded-2xl p-6 max-w-md w-full mx-4 shadow-xl">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-xl font-bold">
                  {actionType === 'add' ? 'Add Connection' : 'Select Category'}
                </h3>
                <button
                  onClick={() => {
                    setShowCategoryModal(false)
                    setActionType(null)
                  }}
                  aria-label="Close"
                  className="p-1 text-slate-600 hover:text-slate-800"
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
              <div className="space-y-3">
                <button
                  onClick={() => {
                    if (actionType === 'add') {
                      handleAddConnection('rolemodels')
                    }
                    setShowCategoryModal(false)
                    setActionType(null)
                  }}
                  className="w-full p-4 bg-orange-50 border border-orange-200 rounded-lg hover:bg-orange-100 transition-all text-left"
                >
                  <div className="font-medium text-orange-900">Role Models</div>
                  <div className="text-sm text-orange-700">Add a role model connection</div>
                </button>
                <button
                  onClick={() => {
                    if (actionType === 'add') {
                      handleAddConnection('mentors')
                    }
                    setShowCategoryModal(false)
                    setActionType(null)
                  }}
                  className="w-full p-4 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-all text-left"
                >
                  <div className="font-medium text-blue-900">Mentors</div>
                  <div className="text-sm text-blue-700">Add a mentor connection</div>
                </button>
                <button
                  onClick={() => {
                    if (actionType === 'add') {
                      handleAddConnection('friends')
                    }
                    setShowCategoryModal(false)
                    setActionType(null)
                  }}
                  className="w-full p-4 bg-pink-50 border border-pink-200 rounded-lg hover:bg-pink-100 transition-all text-left"
                >
                  <div className="font-medium text-pink-900">Friends</div>
                  <div className="text-sm text-pink-700">Add a friend connection</div>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Confirm Remove (single connection) */}
        {pendingRemoval && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 overlay-scroll">
            <div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4 shadow-xl">
              <h3 className="text-xl font-bold mb-2">Remove connection?</h3>
              <p className="text-slate-600 mb-6">
                Are you sure you want to remove <span className="font-semibold text-slate-900" data-no-i18n="true">{pendingRemoval.name}</span> from your connections? This ends the connection for both of you, and they aren&apos;t told.
              </p>
              <div className="flex gap-3">
                <button
                  onClick={() => setPendingRemoval(null)}
                  className="flex-1 px-4 py-2 bg-slate-100 text-slate-700 rounded-lg hover:bg-slate-200 transition-all font-medium"
                >
                  Cancel
                </button>
                <button
                  onClick={confirmRemoveConnection}
                  className="flex-1 px-4 py-2 bg-red-700 text-white rounded-lg hover:bg-red-800 transition-all font-medium"
                >
                  Remove
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Remove Connection Modal */}
        {showRemoveModal && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 overlay-scroll">
            <div className="bg-white rounded-2xl p-6 max-w-md w-full mx-4 shadow-xl">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-xl font-bold">Remove Connection</h3>
                <button
                  onClick={() => setShowRemoveModal(false)}
                  aria-label="Close"
                  className="p-1 text-slate-600 hover:text-slate-800"
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
              <p className="text-slate-700 mb-4">
                Choose who to remove: role models, then mentors, then friends.
              </p>
              <div className="space-y-3 mb-4">
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {roleModels.map((rm) => (
                    <div key={rm.id} className="flex items-center justify-between p-3 bg-orange-50 rounded-lg">
                      <div>
                        <div className="font-medium text-orange-900" data-no-i18n="true">{rm.name}</div>
                        <div className="text-sm text-orange-700">{displayRole(rm.role, rm.target_user_id ? rm.status : 'connected')}</div>
                      </div>
                      <button
                        onClick={() => {
                          requestRemoveConnection(rm.id, rm.name, 'rolemodel')
                          setShowRemoveModal(false)
                        }}
                        aria-label={removeLabel(rm)}
                        className="p-2 hover:bg-red-100 rounded transition-colors"
                      >
                        <UserMinus className="w-4 h-4 text-red-600" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                  {mentors.map((m) => (
                    <div key={m.id} className="flex items-center justify-between p-3 bg-blue-50 rounded-lg">
                      <div>
                        <div data-no-i18n="true" className="font-medium text-blue-900">{m.name}</div>
                        <div className="text-sm text-blue-700">{displayRole(m.role, m.target_user_id ? m.status : 'connected')}</div>
                      </div>
                      <button
                        onClick={() => {
                          requestRemoveConnection(m.id, m.name, 'mentor')
                          setShowRemoveModal(false)
                        }}
                        aria-label={removeLabel(m)}
                        className="p-2 hover:bg-red-100 rounded transition-colors"
                      >
                        <UserMinus className="w-4 h-4 text-red-600" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                  {friends.map((f) => (
                    <div key={f.id} className="flex items-center justify-between p-3 bg-pink-50 rounded-lg">
                      <div>
                        <div className="font-medium text-pink-900" data-no-i18n="true">{f.name}</div>
                        <div className="text-sm text-pink-700">{displayRole(f.role, f.target_user_id ? f.status : 'connected')}</div>
                      </div>
                      <button
                        onClick={() => {
                          requestRemoveConnection(f.id, f.name, 'friend')
                          setShowRemoveModal(false)
                        }}
                        aria-label={removeLabel(f)}
                        className="p-2 hover:bg-red-100 rounded transition-colors"
                      >
                        <UserMinus className="w-4 h-4 text-red-600" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                  {roleModels.length === 0 && mentors.length === 0 && friends.length === 0 && (
                    <div className="text-center text-slate-500 py-4">No connections to remove</div>
                  )}
                </div>
              </div>
              <button
                onClick={() => setShowRemoveModal(false)}
                className="w-full px-4 py-2 bg-slate-100 text-slate-700 rounded-lg hover:bg-slate-200 transition-all"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Join Success Modal */}
        {showJoinSuccessModal && joinedGroupName && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 overlay-scroll">
            <div className="bg-white rounded-2xl p-6 max-w-md w-full mx-4 shadow-xl">
              <div className="text-center">
                <div className="text-5xl mb-4">🎉</div>
                <h3 className="text-xl font-bold mb-2">Successfully Joined!</h3>
                <p className="text-slate-600 mb-4">
                  You've joined <span className="font-semibold">{joinedGroupName}</span>
                </p>
                <button
                  onClick={() => {
                    setShowJoinSuccessModal(false)
                    setJoinedGroupName(null)
                  }}
                  className="px-6 py-2 bg-indigo-500 text-white rounded-lg font-medium hover:bg-indigo-600 transition-all"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Group Code Input Modal */}
        {showCodeModal && selectedGroupForJoin && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 overlay-scroll">
            <div className="bg-white rounded-2xl p-6 max-w-md w-full mx-4 shadow-xl">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-xl font-bold">Join Private Group</h3>
                <button
                  onClick={() => {
                    setShowCodeModal(false)
                    setSelectedGroupForJoin(null)
                    setCodeInput('')
                  }}
                  aria-label="Close"
                  className="p-2 hover:bg-slate-100 rounded-lg transition-colors"
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
              <div className="space-y-4">
                <div>
                  <p className="text-sm text-slate-600 mb-2">
                    Enter the group code to join <span className="font-semibold" data-no-i18n="true">{selectedGroupForJoin.name}</span>:
                  </p>
                  <input
                    type="text"
                    value={codeInput}
                    aria-label="Group code"
                    onChange={(e) => setCodeInput(e.target.value)}
                    placeholder="Enter group code"
                    className="w-full px-4 py-3 border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-500 text-center font-mono text-lg tracking-wider bg-white text-slate-900 placeholder-slate-400"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        submitJoinCode(codeInput, () => {
                          setShowCodeModal(false)
                          setSelectedGroupForJoin(null)
                          setCodeInput('')
                        })
                      }
                    }}
                    autoFocus
                  />
                </div>
                <div className="flex gap-3">
                  <button
                    onClick={() => {
                      setShowCodeModal(false)
                      setSelectedGroupForJoin(null)
                      setCodeInput('')
                    }}
                    className="flex-1 px-4 py-2 border border-slate-200 rounded-lg font-medium hover:bg-slate-50 transition-all"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => {
                      const name = selectedGroupForJoin.name
                      submitJoinCode(codeInput, () => {
                        setShowCodeModal(false)
                        setSelectedGroupForJoin(null)
                        setCodeInput('')
                        setJoinedGroupName(name)
                        setShowJoinSuccessModal(true)
                        setTimeout(() => {
                          setShowJoinSuccessModal(false)
                          setJoinedGroupName(null)
                        }, 2000)
                      })
                    }}
                    className="flex-1 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white rounded-lg font-medium hover:shadow-lg transition-all"
                  >
                    Join Group
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Match Modal (Swipe Interface) */}
        {showMatchModal && matchProfiles[currentMatchIndex] && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 overlay-scroll">
            <div className="bg-white rounded-2xl p-6 max-w-md w-full mx-4 shadow-xl relative">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-xl font-bold">Match Prompt: Dream(s)</h3>
                <button
                  onClick={() => {
                    setShowMatchModal(false)
                    setCurrentMatchIndex(0)
                  }}
                  className="p-2 hover:bg-slate-100 rounded-lg transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              
              <div className="space-y-4">
                <div className="text-center">
                  <div className="w-20 h-20 rounded-full bg-gradient-to-br from-pink-400 to-rose-500 mx-auto mb-3 flex items-center justify-center text-white text-2xl font-bold">
                    {matchProfiles[currentMatchIndex].name.charAt(0)}
                  </div>
                  <h4 className="text-xl font-bold" data-no-i18n="true">{matchProfiles[currentMatchIndex].name}</h4>
                </div>

                <div className="bg-pink-50 rounded-lg p-4">
                  <div className="text-sm font-medium mb-2">Dream:</div>
                  <div data-no-i18n="true" className="text-slate-700">"{matchProfiles[currentMatchIndex].dream}"</div>
                </div>

                <div>
                  <div className="text-sm font-medium mb-2">Interests + Degree of interest:</div>
                  <div className="space-y-2">
                    {matchProfiles[currentMatchIndex].interests.map((interest, idx) => (
                      <div key={idx} className="flex items-center justify-between">
                        <span data-no-i18n="true" className="text-sm">{interest.name}</span>
                        <div className="flex gap-1">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <Star
                              key={star}
                              className={`w-4 h-4 ${
                                star <= interest.degree
                                  ? 'text-amber-500 fill-amber-500'
                                  : 'text-slate-300'
                              }`}
                            />
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {matchProfiles[currentMatchIndex].mutualFriends.length > 0 && (
                  <div>
                    <div className="text-sm font-medium mb-2">Also friends with:</div>
                    <div className="flex flex-wrap gap-2">
                      {matchProfiles[currentMatchIndex].mutualFriends.map((friend, idx) => (
                        <button
                          key={idx}
                          onClick={() => {
                            // In production, this would navigate to friend's profile
                            alert(`Viewing ${friend}'s profile...`)
                          }}
                          className="text-sm text-blue-600 hover:text-blue-800 hover:underline cursor-pointer"
                        >
                          {friend}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex gap-3 pt-4">
                  <button
                    onClick={() => {
                      // Pass - move to next profile
                      if (currentMatchIndex < matchProfiles.length - 1) {
                        setCurrentMatchIndex(currentMatchIndex + 1)
                      } else {
                        // No more profiles, show summary or close
                        if (matchedProfiles.length > 0) {
                          alert(`You passed on this profile. You've matched with ${matchedProfiles.length} person${matchedProfiles.length > 1 ? 's' : ''}!`)
                        }
                        setShowMatchModal(false)
                        setCurrentMatchIndex(0)
                      }
                    }}
                    className="flex-1 px-4 py-3 border border-slate-300 rounded-lg font-medium hover:bg-slate-50 transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <ChevronLeft className="w-5 h-5" />
                    Pass
                  </button>
                  <button
                    onClick={async () => {
                      const currentProfile = matchProfiles[currentMatchIndex]
                      
                      // Add to matched profiles if not already matched
                      if (!matchedProfiles.find(m => m.id === currentProfile.id)) {
                        setMatchedProfiles(prev => [...prev, {
                          id: currentProfile.id,
                          name: currentProfile.name,
                          dream: currentProfile.dream
                        }])
                        // Also add to the Friends column in the People view so the match is actually useful.
                        // Persist as a friend with status 'matched' when signed in.
                        const persisted = await persistAddConnection('friends', {
                          name: currentProfile.name,
                          role: `Matched. “${currentProfile.dream}”`,
                          status: 'matched',
                          icon: '💖',
                          match_dream: currentProfile.dream,
                        })
                        const newFriend = persisted || {
                          id: `match_${currentProfile.id}`,
                          name: currentProfile.name,
                          role: `Matched. “${currentProfile.dream}”`,
                          status: 'matched',
                          icon: '💖'
                        }
                        setFriends(prev => prev.find(f => f.name === currentProfile.name && (f.role || '').startsWith('Matched'))
                          ? prev
                          : [...prev, newFriend]
                        )
                        setLastMatchedName(currentProfile.name)
                        setShowMatchSuccess(true)
                        
                        // Auto-hide success message after 2 seconds
                        setTimeout(() => {
                          setShowMatchSuccess(false)
                        }, 2000)
                      }
                      
                      // Move to next profile after a brief delay
                      setTimeout(() => {
                        if (currentMatchIndex < matchProfiles.length - 1) {
                          setCurrentMatchIndex(currentMatchIndex + 1)
                        } else {
                          // No more profiles, show summary
                          alert(`🎉 You've matched with ${matchedProfiles.length + 1} person${matchedProfiles.length > 0 ? 's' : ''}! Check your connections.`)
                          setShowMatchModal(false)
                          setCurrentMatchIndex(0)
                        }
                      }, 1500)
                    }}
                    className="flex-1 px-4 py-3 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white rounded-lg font-medium hover:shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <ChevronRight className="w-5 h-5" />
                    Match
                  </button>
                </div>
                
                {/* Match Success Overlay */}
                {showMatchSuccess && lastMatchedName && (
                  <div className="absolute inset-0 bg-gradient-to-br from-pink-500/90 to-rose-500/90 rounded-2xl flex items-center justify-center z-10 animate-pulse">
                    <div className="text-center text-white">
                      <div className="text-6xl mb-4">🎉</div>
                      <div className="text-2xl font-bold mb-2">It's a Match!</div>
                      <div className="text-lg">You matched with {lastMatchedName}</div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Feature Modals */}
        {showFeatureModal === 'rival' && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 overlay-scroll">
            <div className="bg-white rounded-2xl p-6 max-w-md w-full mx-4 shadow-xl">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-xl font-bold flex items-center gap-2">
                  <Bell className="w-5 h-5 text-amber-600" />
                  Rival Notifications
                </h3>
                <button onClick={() => setShowFeatureModal(null)} className="p-2 hover:bg-slate-100 rounded-lg">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="space-y-3 max-h-96 overflow-y-auto">
                {rivalNotifications.length > 0 ? (
                  rivalNotifications.map((notif) => (
                    <div key={notif.id} className="p-3 bg-amber-50 border border-amber-200 rounded-lg">
                      <div className="font-medium text-amber-900">{notif.rival}</div>
                      <div data-no-i18n="true" className="text-sm text-slate-700">{notif.task}</div>
                      <div className="text-xs text-slate-500 mt-1">{notif.time}</div>
                    </div>
                  ))
                ) : (
                  <p className="text-slate-500 text-center py-4">No rival notifications yet</p>
                )}
              </div>
            </div>
          </div>
        )}

        {showFeatureModal === 'mentor' && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 overlay-scroll">
            <div className="bg-white rounded-2xl p-6 max-w-md w-full mx-4 shadow-xl">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-xl font-bold flex items-center gap-2">
                  <UserCheck className="w-5 h-5 text-blue-600" />
                  Mentor Tasks
                </h3>
                <button onClick={() => setShowFeatureModal(null)} className="p-2 hover:bg-slate-100 rounded-lg">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="space-y-3 max-h-96 overflow-y-auto">
                {mentorTasks.length === 0 && (
                  <p className="text-slate-500 text-center py-4">No mentor tasks yet. They appear when a connected mentor suggests one.</p>
                )}
                {mentorTasks.map((task) => (
                  <div key={task.id} className={`p-3 border rounded-lg ${task.completed ? 'bg-slate-50 border-slate-200' : 'bg-blue-50 border-blue-200'}`}>
                    <div className="flex items-start justify-between">
                      <div className="flex-1">
                        <div data-no-i18n="true" className="font-medium text-slate-900">{task.task}</div>
                        <div className="text-sm text-slate-600">From: {task.mentor}</div>
                        <div className="text-xs text-slate-500 mt-1">Due: {task.due}</div>
                      </div>
                      <button
                        onClick={() => {
                          setMentorTasks(prev => prev.map(t => 
                            t.id === task.id ? { ...t, completed: !t.completed } : t
                          ))
                        }}
                        className={`px-3 py-1 rounded text-xs font-medium ${
                          task.completed 
                            ? 'bg-slate-200 text-slate-600' 
                            : 'bg-blue-500 text-white hover:bg-blue-600'
                        }`}
                      >
                        {task.completed ? 'Completed' : 'Mark Done'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {showFeatureModal === 'support' && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 overlay-scroll">
            <div className="bg-white rounded-2xl p-6 max-w-md w-full mx-4 shadow-xl">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-xl font-bold flex items-center gap-2">
                  <MessageSquare className="w-5 h-5 text-indigo-700" aria-hidden="true" />
                  Support Messages
                </h3>
                <button onClick={() => setShowFeatureModal(null)} className="p-2 hover:bg-slate-100 rounded-lg">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="space-y-3 max-h-96 overflow-y-auto">
                {supportMessages.length === 0 && (
                  <p className="text-slate-500 text-center py-4">No support messages yet. Encouragement from your people shows up here.</p>
                )}
                {supportMessages.map((msg) => (
                  <div key={msg.id} className="p-3 bg-pink-50 border border-pink-200 rounded-lg">
                    <div className="font-medium text-pink-900">{msg.from}</div>
                    <div className="text-sm text-slate-700 mt-1" data-no-i18n="true">{msg.message}</div>
                    <div className="text-xs text-slate-500 mt-1">{msg.time}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {showFeatureModal === 'messaging' && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 overlay-scroll">
            <div className="bg-white rounded-2xl p-6 max-w-2xl w-full mx-4 shadow-xl max-h-[80vh] flex flex-col">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <h3 className="text-xl font-bold flex items-center gap-2">
                    <MessageSquare className="w-5 h-5 text-green-600" />
                    Moderated Messaging
                  </h3>
                  {/* Was just "Live", which a tester asked the meaning of.
                      It marks that the thread is polling, so say that. */}
                  {selectedConversation && messagePollInterval && (
                    <span
                      className="flex items-center gap-1 text-xs bg-green-100 text-green-700 px-2 py-1 rounded-full"
                      title="This conversation refreshes on its own. New messages appear without reloading."
                    >
                      <span className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></span>
                      Updating automatically
                    </span>
                  )}
                </div>
                <button 
                  onClick={() => {
                    if (messagePollInterval) {
                      clearInterval(messagePollInterval)
                      setMessagePollInterval(null)
                    }
                    setShowFeatureModal(null)
                    setSelectedConversation(null)
                    setMessages([])
                  }} 
                  className="p-2 hover:bg-slate-100 rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              
              {!selectedConversation ? (
                <div className="space-y-4 flex-1 overflow-y-auto">
                  {/* This said "All messages are reviewed for safety", which
                      isn't so: nobody reads messages unless one is reported
                      (api/social/report). Say what does happen. */}
                  <p className="text-slate-600 text-sm">
                    Only people you&rsquo;re connected to can message you. If a message worries you, report it in{' '}
                    <Link href="/hare-world/messages" className="font-medium text-slate-800 underline underline-offset-2">Messages</Link>{' '}
                    and the team will look at it, or block the person from their card.
                  </p>
                  {/* A tester reported this modal "only shows a description".
                      That is what happens with no connections: the list below
                      was the entire rest of the modal, so an empty list left
                      one sentence and nothing to do. The .slice(0, 3) was a
                      second bug — someone with ten connections could only
                      message three of them, with no indication why. */}
                  {messageablePeople.length === 0 && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
                      <p className="font-medium text-slate-800 mb-1">No one to message yet</p>
                      <p>
                        Messaging works with people you are connected to. Add a friend, mentor or role
                        model in People &amp; Community, and once they accept they will appear here.
                      </p>
                    </div>
                  )}
                  <div className="space-y-2">
                    {messageablePeople.map((person) => (
                      <button
                        key={person.id}
                        onClick={async () => {
                          setSelectedConversation(person.id)
                          const userId = getUserId()
                          if (!userId) { setMessages([]); return }
                          try {
                            const response = await axios.get(`${API_URL}/api/messaging/conversation/${person.id}?user_id=${userId}`, await withAuth())
                            setMessages(response.data)
                          } catch (error) {
                            console.error('Error loading conversation:', error)
                            setMessages([])
                          }
                        }}
                        className="w-full p-3 bg-green-50 border border-green-200 rounded-lg hover:bg-green-100 text-left"
                      >
                        <div className="font-medium" data-no-i18n="true">{person.name}</div>
                        <div className="text-xs text-slate-600">Click to start conversation</div>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col flex-1 min-h-0">
                  <div className="flex-1 overflow-y-auto space-y-2 mb-4 p-2 bg-slate-50 rounded-lg">
                    {messages.length > 0 ? (
                      messages.map((msg, index) => {
                        const isNew = index === messages.length - 1 && Date.now() - new Date(msg.created_at).getTime() < 5000
                        // "Is this mine?" used to compare sender_id against the
                        // literal 'demo_user', which no row ever contains, so
                        // every message you sent rendered as if it came from
                        // the other person. Compare against the real id.
                        const isMine = !!authUser?.id && msg.sender_id === authUser.id
                        return (
                          <div
                            key={msg.id}
                            className={`p-2 rounded-lg transition-all ${
                              isMine
                                ? 'bg-green-500 text-white ml-auto max-w-[80%]'
                                : 'bg-white border border-slate-200 max-w-[80%]'
                            } ${isNew ? 'animate-pulse' : ''}`}
                          >
                            <div className="text-sm" data-no-i18n="true">{msg.content}</div>
                            <div className={`text-xs mt-1 ${isMine ? 'text-green-100' : 'text-slate-500'}`}>
                              {new Date(msg.created_at).toLocaleTimeString()}
                            </div>
                          </div>
                        )
                      })
                    ) : (
                      <p className="text-center text-slate-500 py-4">No messages yet. Start the conversation!</p>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={messageInput}
                      onChange={(e) => setMessageInput(e.target.value)}
                      onKeyDown={async (e) => {
                        if (e.key === 'Enter' && messageInput.trim() && !isSendingMessage) {
                          await handleSendMessage()
                        }
                      }}
                      placeholder="Type a message..."
                      className="flex-1 px-4 py-2 border border-slate-200 rounded-lg focus:outline-none focus:border-green-500 bg-white text-slate-900 placeholder-slate-400"
                    />
                    <button
                      onClick={handleSendMessage}
                      disabled={!messageInput.trim() || isSendingMessage}
                      className="px-6 py-2 bg-green-500 text-white rounded-lg hover:bg-green-600 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {isSendingMessage ? 'Sending...' : 'Send'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {showFeatureModal === 'memes' && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 overlay-scroll">
            <div className="bg-white rounded-2xl p-6 max-w-2xl w-full mx-4 shadow-xl max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <h3 className="text-xl font-bold flex items-center gap-2">
                    <span className="text-2xl">😄</span>
                    MEMES
                  </h3>
                  <button
                    onClick={async () => {
                      setShowMemeFeed(!showMemeFeed)
                      if (!showMemeFeed) {
                        const userId = getUserId()
                        if (!userId) { setMemeFeed([]); return }
                        try {
                          const response = await axios.get(`${API_URL}/api/memes/feed?user_id=${userId}`, await withAuth())
                          setMemeFeed(response.data)
                        } catch (error) {
                          console.error('Error loading meme feed:', error)
                          setMemeFeed([])
                        }
                      }
                    }}
                    className="ml-2 px-3 py-1 text-sm bg-slate-100 hover:bg-slate-200 rounded-lg"
                  >
                    {showMemeFeed ? 'Hide' : 'Show'} Feed
                  </button>
                </div>
                <button onClick={() => setShowFeatureModal(null)} className="p-2 hover:bg-slate-100 rounded-lg">
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Meme Feed */}
              {showMemeFeed && (
                <div className="mb-6">
                  <h4 className="font-bold mb-3 text-slate-800">Meme Feed</h4>
                  <div className="space-y-4 max-h-96 overflow-y-auto">
                    {memeFeed.length > 0 ? (
                      memeFeed.map((meme) => (
                        <div key={meme.id} className="p-4 bg-yellow-50 border border-yellow-200 rounded-lg">
                          <div className="flex items-start justify-between mb-2">
                            <div className="flex-1">
                              {meme.content_type === 'emoji' && (
                                <div className="text-4xl mb-2" data-no-i18n="true">{meme.content}</div>
                              )}
                              {meme.caption && (
                                <div className="text-sm text-slate-700 mb-2" data-no-i18n="true">{meme.caption}</div>
                              )}
                              <div className="text-xs text-slate-500">
                                {new Date(meme.created_at).toLocaleString()}
                              </div>
                            </div>
                            <button
                              onClick={async () => {
                                const userId = getUserId()
                                if (!userId) return
                                try {
                                  await axios.post(`${API_URL}/api/memes/like?user_id=${userId}&meme_id=${meme.id}`, null, await withAuth())
                                  // Refresh feed
                                  const response = await axios.get(`${API_URL}/api/memes/feed?user_id=${userId}`, await withAuth())
                                  setMemeFeed(response.data)
                                } catch (error) {
                                  console.error('Error liking meme:', error)
                                }
                              }}
                              className={`ml-2 px-3 py-1 rounded-lg text-sm ${
                                meme.liked_by_user
                                  ? 'bg-red-500 text-white'
                                  : 'bg-white border border-slate-300 hover:bg-red-50'
                              }`}
                            >
                              ❤️ {meme.likes}
                            </button>
                          </div>
                        </div>
                      ))
                    ) : (
                      <p className="text-center text-slate-500 py-4">No memes in feed yet. Share one to get started!</p>
                    )}
                  </div>
                </div>
              )}

              {/* Share Memes */}
              <div className="space-y-4">
                <p className="text-slate-600 text-sm">Share memes and fun content with your connections!</p>
                <div className="grid grid-cols-2 gap-3">
                  {['🎯', '💪', '🚀', '✨'].map((emoji, idx) => (
                    <button
                      key={idx}
                      onClick={async () => {
                        if (isSharingMeme) return
                        const userId = getUserId()
                        if (!userId) {
                          alert('Please sign in to share a meme.')
                          return
                        }
                        setIsSharingMeme(true)
                        try {
                          await axios.post(`${API_URL}/api/memes/share?user_id=${userId}`, {
                            content_type: 'emoji',
                            content: emoji,
                            caption: `Shared ${emoji} meme!`
                          }, await withAuth())
                          alert(`✅ ${emoji} meme shared successfully!`)
                          // Refresh feed if open
                          if (showMemeFeed) {
                            const response = await axios.get(`${API_URL}/api/memes/feed?user_id=${userId}`, await withAuth())
                            setMemeFeed(response.data)
                          }
                        } catch (error: any) {
                          console.error('Error sharing meme:', error)
                          alert(error.response?.data?.detail || 'Failed to share meme. Please try again.')
                        } finally {
                          setIsSharingMeme(false)
                        }
                      }}
                      disabled={isSharingMeme}
                      className="p-4 bg-yellow-50 border border-yellow-200 rounded-lg hover:bg-yellow-100 text-3xl disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => setShowTextMemeModal(true)}
                  disabled={isSharingMeme}
                  className="w-full px-4 py-2 bg-yellow-500 text-white rounded-lg hover:bg-yellow-600 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Share Text Meme
                </button>
              </div>
            </div>
          </div>
        )}

        {showFeatureModal === 'mentor-call' && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 overlay-scroll">
            <div className="bg-white rounded-2xl p-6 max-w-2xl w-full mx-4 shadow-xl max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-xl font-bold flex items-center gap-2">
                  <Video className="w-5 h-5 text-rose-600" />
                  Mentor Video Calls
                </h3>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      setShowCallHistory(!showCallHistory)
                      if (!showCallHistory) loadCallHistory()
                    }}
                    className="px-3 py-1 text-sm bg-slate-100 hover:bg-slate-200 rounded-lg"
                  >
                    {showCallHistory ? 'Hide' : 'Show'} History
                  </button>
                  <button onClick={() => setShowFeatureModal(null)} className="p-2 hover:bg-slate-100 rounded-lg">
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Active Call Interface */}
              {activeCallId && (
                <div className="mb-6 p-6 bg-gradient-to-br from-rose-50 to-pink-50 border border-rose-300 rounded-xl">
                  <div className="text-center">
                    <div className="w-20 h-20 rounded-full bg-rose-500 mx-auto mb-4 flex items-center justify-center">
                      <Video className="w-10 h-10 text-white" />
                    </div>
                    <h4 className="text-xl font-bold text-rose-900 mb-2">Call in Progress</h4>
                    <div className="text-4xl font-mono font-bold text-rose-700 mb-4">
                      {formatDuration(callDuration)}
                    </div>
                    <div className="flex gap-3 justify-center">
                      <button
                        onClick={handleEndCall}
                        className="px-6 py-3 bg-red-500 text-white rounded-full hover:bg-red-600 font-medium flex items-center gap-2"
                      >
                        <X className="w-5 h-5" />
                        End Call
                      </button>
                    </div>
                    <p className="text-xs text-rose-600 mt-4">Call ID: {activeCallId}</p>
                  </div>
                </div>
              )}

              {/* Call History */}
              {showCallHistory && (
                <div className="mb-6">
                  <h4 className="font-bold mb-3 text-slate-800">Call History</h4>
                  <div className="space-y-2 max-h-60 overflow-y-auto">
                    {callHistory.length > 0 ? (
                      callHistory.map((call) => (
                        <div key={call.id} className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                          <div className="flex items-center justify-between">
                            <div className="flex-1">
                              <div className="font-medium text-slate-900">
                                {call.call_type === 'mentor' ? 'Mentor Call' : 'Call'}
                              </div>
                              <div className="text-xs text-slate-600">
                                {call.started_at ? new Date(call.started_at).toLocaleString() : 'Scheduled'}
                              </div>
                              {call.duration && (
                                <div className="text-xs text-slate-500 mt-1">
                                  Duration: {formatDuration(call.duration)}
                                </div>
                              )}
                            </div>
                            <div className="text-right">
                              <div className={`text-xs px-2 py-1 rounded ${
                                call.status === 'completed' ? 'bg-green-100 text-green-700' :
                                call.status === 'in_progress' ? 'bg-blue-100 text-blue-700' :
                                'bg-slate-100 text-slate-700'
                              }`}>
                                {call.status}
                              </div>
                            </div>
                          </div>
                          {call.notes && (
                            <div className="text-xs text-slate-600 mt-2 italic" data-no-i18n="true">{call.notes}</div>
                          )}
                        </div>
                      ))
                    ) : (
                      <p className="text-center text-slate-500 py-4">No call history yet</p>
                    )}
                  </div>
                </div>
              )}

              {/* Start New Call */}
              {!activeCallId && (
                <div className="space-y-4">
                  <p className="text-slate-600 text-sm">Schedule or start a video call with your mentors. Calls are saved to your database.</p>
                  <div className="space-y-2">
                    {mentors.map((mentor) => (
                      <div key={mentor.id} className="p-3 bg-rose-50 border border-rose-200 rounded-lg">
                        <div className="flex items-center justify-between">
                          <div>
                            <div className="font-medium" data-no-i18n="true">{mentor.name}</div>
                            <div className="text-xs text-slate-600">{mentor.role}</div>
                          </div>
                          <button
                            onClick={() => handleStartCall(mentor.id, mentor.name)}
                            className="px-4 py-2 bg-rose-500 text-white rounded-lg hover:bg-rose-600 text-sm"
                          >
                            Call
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Floating Active Call Indicator */}
        {activeCallId && (
          <div className="fixed bottom-6 right-6 bg-gradient-to-br from-rose-500 to-pink-600 text-white p-4 rounded-2xl shadow-2xl z-50 animate-pulse">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-full bg-white/20 flex items-center justify-center">
                <Video className="w-6 h-6" />
              </div>
              <div>
                <div className="font-bold text-sm">Call in Progress</div>
                <div className="text-xs opacity-90">{formatDuration(callDuration)}</div>
              </div>
              <button
                onClick={() => setShowFeatureModal('mentor-call')}
                className="ml-2 px-3 py-1 bg-white/20 hover:bg-white/30 rounded-lg text-xs font-medium"
              >
                View call
              </button>
            </div>
          </div>
        )}

        {/* Text Meme Input Modal */}
        {showTextMemeModal && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 overlay-scroll">
            <div className="bg-white rounded-2xl p-6 max-w-md w-full mx-4 shadow-xl">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-xl font-bold">Share Text Meme</h3>
                <button 
                  onClick={() => {
                    setShowTextMemeModal(false)
                    setTextMemeInput('')
                  }} 
                  className="p-2 hover:bg-slate-100 rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="space-y-4">
                <textarea
                  value={textMemeInput}
                  onChange={(e) => setTextMemeInput(e.target.value)}
                  placeholder="Enter your meme text..."
                  className="w-full px-4 py-3 border border-slate-200 rounded-lg focus:outline-none focus:border-yellow-500 resize-none bg-white text-slate-900 placeholder-slate-400"
                  rows={4}
                />
                <div className="flex gap-3">
                  <button
                    onClick={() => {
                      setShowTextMemeModal(false)
                      setTextMemeInput('')
                    }}
                    className="flex-1 px-4 py-2 bg-slate-200 text-slate-700 rounded-lg hover:bg-slate-300"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={async () => {
                      if (!textMemeInput.trim()) return
                      
                      const userId = getUserId()
                      if (!userId) {
                        alert('Please sign in to share a meme.')
                        return
                      }
                      setIsSharingMeme(true)
                      try {
                        await axios.post(`${API_URL}/api/memes/share?user_id=${userId}`, {
                          content_type: 'text',
                          content: textMemeInput.trim(),
                          caption: 'Text meme'
                        }, await withAuth())
                        setShowTextMemeModal(false)
                        setTextMemeInput('')
                        alert('✅ Text meme shared successfully!')
                        // Refresh feed if open
                        if (showMemeFeed) {
                          const response = await axios.get(`${API_URL}/api/memes/feed?user_id=${userId}`, await withAuth())
                          setMemeFeed(response.data)
                        }
                      } catch (error: any) {
                        console.error('Error sharing meme:', error)
                        alert(error.response?.data?.detail || 'Failed to share meme. Please try again.')
                      } finally {
                        setIsSharingMeme(false)
                      }
                    }}
                    disabled={!textMemeInput.trim() || isSharingMeme}
                    className="flex-1 px-4 py-2 bg-yellow-500 text-white rounded-lg hover:bg-yellow-600 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSharingMeme ? 'Sharing...' : 'Share'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
      </div>
    </div>
  )
}
