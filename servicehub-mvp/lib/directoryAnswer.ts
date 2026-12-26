import type { SupabaseClient } from '@supabase/supabase-js'
import { coversPlace, matchesSupport, placeScope, supportGroups, supportNeeds, type Need } from './search/support'
import { audienceMatcher, type Listing } from './stepFit.js'
import { priceLabel } from './listingCost.js'

export type SourceCard = { id: string; name: string; cost: string; from: 'This step' | 'This goal' | 'Directory' }
export type DirectoryResult = { reply: string; sources: SourceCard[] }
export type Picks = {
  summary: string
  saved: Map<string, { here: boolean; accepts: (row: Listing) => boolean }>
  removed: Set<string>
}
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
const columns = 'id,name,category,description,status,is_first_party,age_ranges,tags,location,price,currency,cost_type,cost_source,source_type,source_ref,import_batch'
type Resource = Listing & { id: string; name: string; location: unknown; status: string; is_first_party?: boolean; price?: number }

// A city-only answer can complete the immediately preceding directory
// question. Rebuild only fixed search concepts, never the old turn, names,
// cards, places or profile. The proxy uses these outside of model history.
const venues = {
  pool: ['swim', 'pool', 'aquatic'], library: ['librar'], museum: ['museum'], park: ['park'],
  gym: ['gym'], playground: ['playground'],
}
type Filter = Need | keyof typeof venues
const keywords: Record<Filter, string> = {
  pool: 'pool', library: 'library', museum: 'museum', park: 'park', gym: 'gym', playground: 'playground',
  black: 'black', indigenous: 'indigenous', student: 'student', neuro: 'neurodivergent', adhd: 'adhd', autism: 'autism',
  academic: 'academic accommodation', tmu: 'tmu', doctor: 'doctor', therapy: 'therapy', group: 'support group',
  sibling: 'sibling', caregiver: 'caregiver', child: 'child', professional: 'professional', offer: '',
  free: 'free', cost: 'low cost', language: 'language support', support: 'support',
}
type Turn = { role: string; content: string; care?: boolean; sources?: unknown[] }
export function directoryFollowUp(history: Turn[], answer: string) {
  const last = history.at(-1), prior = history.at(-2)
  if (last?.role !== 'assistant' || !Array.isArray(last.sources) || last.care || prior?.role !== 'user' || prior.care) return
  const { needs, venue } = topicFor(prior.content)
  const filters = venue ? [...needs, venue] : needs
  return continuedSearch(filters, answer) ? filters : undefined
}

export function continuedSearch(filters: unknown, answer: string): string | undefined {
  if (!Array.isArray(filters) || !filters.length || filters.length > Object.keys(keywords).length ||
      !filters.every(k => typeof k === 'string' && Object.hasOwn(keywords, k) && k !== 'offer') ||
      new Set(filters).size !== filters.length || answer.length > 100) return
  const place = answer.trim().replace(/^(?:in|near|around|em|en|dans)\s+/i, '')
  if (!/^[\p{L}\p{M}\s.'’,-]+$/u.test(place) || /^(?:what|who|why|how|where|tell|next|can|i|we|help|show|find|plan)\b/i.test(place)) return
  const scope = placeScope(place)
  if (!scope || scope.terms || (!scope.country && !scope.city) || !filters.some(k => k === 'support' || k === 'doctor' || Object.hasOwn(venues, k))) return
  return `${(filters as Filter[]).map(id => keywords[id]).join(' ')} in ${scope.label}`
}

// Use an allowlist for the database prefilter. Never put a whole chat turn,
// city, profile or private selection into a PostgREST filter URL.
function topicFor(words: string) {
  const needs = supportNeeds(words)
  const group = supportGroups(needs)[0]
  if (group) return { needs, terms: group, specific: true }
  const venue = (Object.keys(venues) as (keyof typeof venues)[]).find(id =>
    venues[id].some(root => new RegExp(`\\b${root}\\w*\\b`, 'i').test(words)))
  if (venue) return { needs, venue, terms: venues[venue], specific: false }
  const term = words.toLowerCase().match(/\b(?:adhd|autis|therap|counsel|clinic|doctor|transport|transit|tutor|housing|employment|food bank)/u)?.[0]
  return { needs, terms: term ? [term] : [], specific: false }
}

/** The only service facts returned by chat. No prose, addresses, contact
 * records, uploaded names, scores or provider-supplied URLs are forwarded. */
export async function directoryAnswer(db: SupabaseClient, words: string, picks?: Picks): Promise<DirectoryResult> {
  const scope = placeScope(words)
  const { needs, terms, specific } = topicFor(words)
  const notes = picks ? [picks.summary] : []
  const sources: SourceCard[] = []
  const seen = new Set<string>()
  const accepts = audienceMatcher({ name: words })
  const base = () => db.from('resources').select(columns).eq('status', 'approved')
  const add = (row: Resource, from: SourceCard['from']) => {
    if (!uuid.test(row.id) || row.status !== 'approved' || !row.name?.trim() || row.is_first_party ||
        /@|:\/\/|\w\.\p{L}{2,}|(?:\d[\s.+-]*){7}/u.test(row.name) || seen.has(row.id) ||
        !coversPlace(row.location, scope) || !matchesSupport(row, needs) ||
        (terms.length && !specific && !terms.some(t => [row.name, row.category, row.description].some(s => s?.toLowerCase().includes(t))))) return
    seen.add(row.id)
    sources.push({ id: row.id, name: row.name.trim().slice(0, 140), cost: priceLabel(row), from })
  }
  if (picks?.saved.size) {
    try {
      const ids = [...picks.saved.keys()].filter(id => uuid.test(id))
      if (ids.length > 100) notes.push('Checking the first 100 saved listings.')
      const { data, error } = await base().in('id', ids.slice(0, 100)).abortSignal(AbortSignal.timeout(4500))
      if (error || !Array.isArray(data)) throw new Error()
      const rows = new Map((data as Resource[]).map(r => [r.id, r]))
      for (const [id, pick] of picks.saved) {
        const row = rows.get(id)
        if (row && pick.accepts(row) && (!terms.length || accepts(row))) add(row, pick.here ? 'This step' : 'This goal')
      }
      if (sources.length < picks.saved.size) notes.push('Only current listings that fit this request are shown.')
    } catch { notes.push('I couldn’t check the saved listings right now.') }
  }
  if (terms.length) {
    if (!scope) notes.push('Name a city and country to check nearby options.')
    else {
      try {
        const filter = terms.flatMap(term => ['name', 'category', 'description'].map(field => `${field}.ilike.%${term}%`)).join(',')
        const { data, error } = await base().or(filter).order('id').limit(251).abortSignal(AbortSignal.timeout(4500))
        if (error || !Array.isArray(data)) throw new Error()
        const previous = sources.length
        for (const row of (data as Resource[]).slice(0, 250)) {
          if (sources.length - previous >= 5) break
          if (!picks?.removed.has(row.id) && !picks?.saved.has(row.id) && accepts(row)) add(row, 'Directory')
        }
        if (!sources.length) notes.push(data.length > 250 ? 'No match in the first 250 listings checked. Try the full search.'
          : 'I couldn’t confirm a ResourceHub match for that request and place.')
      } catch { notes.push('Directory search is unavailable. Please try again.') }
    }
  } else if (!picks || scope) notes.push('What kind of help do you need? Include a city and country for a local search.')
  if (sources.length) notes.push('Check availability, eligibility and current fees with the provider before making a trip.')
  return { reply: notes.join(' '), sources: sources.slice(0, 25) }
}