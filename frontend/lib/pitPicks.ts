/**
 * The Pit Stop's picks (the team, 27 December 2026): ResourceHub listings that mention what the person's plan says gets
 * in their way, each with why. By rule, with no AI: the search gets fixed words only, from the plan's norms and the town
 * on their profile, never private norms. Server only.
 */
import type { Search } from './directoryAnswer'
import { priceLabel } from './listingCost.js'
import { matchesSupport, needLabel, supportNeeds, type ListingEvidence, type Need } from './search/support'
import { audienceMatcher, type Listing } from './stepFit.js'

export type Pick = { id: string; kind: 'service' | 'product'; name: string; cost: string
  /** Which of their plan's needs the listing's own words mention. */ mentions: string[]; online?: true; wide?: true; town?: string }
export type Picks = { /** What the plan lists that a listing can be matched on. */ basis: string[]; town?: string; picks: Pick[] }

const MOST = 6, MOST_PRODUCTS = 3
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
// The norms setup offers (app/onboarding), as what a listing can mention. Others are read as search words.
const PLAN: Record<string, Need[]> = {
  autism: ['autism'], adhd: ['adhd'], audhd: ['adhd', 'autism'], ocd: ['ocd'], 'bipolar disorder': ['bipolar'], dyslexia: ['dyslexia'],
  anxiety: ['anxiety'], depression: ['depression'], 'physical impairment': ['mobility'], 'lgbtq+': ['lgbtq'],
  'english as an additional language': ['language'], 'language barrier': ['language'],
  'limited income': ['cost'], 'food insecurity': ['cost'], 'housing instability': ['cost'], 'limited technology access': ['cost'],
}
// A kind of help isn't something a person has.
const HELP: readonly string[] = ['support', 'group', 'therapy', 'doctor', 'walkin', 'speech', 'occupational', 'academic', 'tmu']
// The word a shop item would use.
const SHOP: Partial<Record<Need, string>> = { mobility: 'mobility', deaf: 'hearing', blind: 'low vision', lgbtq: 'lgbtq', neuro: 'neurodivergent' }

export function planNeeds(barriers: unknown): Need[] {
  const list = Array.isArray(barriers) ? barriers.filter((b): b is string => typeof b === 'string').slice(0, 20) : []
  return [...new Set(list.flatMap((label) => PLAN[label.trim().toLowerCase()] ?? supportNeeds(`${label} support`).filter((id) => !HELP.includes(id))))]
}

type Row = Listing & ListingEvidence & { id?: unknown; name?: unknown; status?: unknown; is_first_party?: unknown; reach?: unknown; location?: unknown }
// A day out mentions a need too (“a sensory map to ease anxiety”), and isn't a support for a step.
const outing = /^(?:museum|art gallery|zoo & aquarium|restaurant|caf[eé]|hotel|bank|park|amusement park)$/i
/** Only an approved, current listing of a support, whose name carries no phone number, address or link. */
const shown = (row: Row) => !outing.test(String((row as { category?: unknown }).category ?? '')) && typeof row.id === 'string' && uuid.test(row.id) && typeof row.name === 'string' && Boolean(row.name.trim()) &&
  row.status === 'approved' && !row.is_first_party && !/@|:\/\/|\w\.\p{L}{2,}|(?:\d[\s.+-]*){7}/u.test(row.name)
const where = (row: Row): Pick['town'] | undefined => {
  const city = (row.location as { city?: unknown } | null)?.city
  return typeof city === 'string' && city.trim() ? city.trim().slice(0, 80) : undefined
}

/** Each need in turn, so one with many listings doesn't fill the shelf. */
function inTurns<T>(lists: T[][]): T[] {
  return Array.from({ length: Math.max(0, ...lists.map((l) => l.length)) }, (_, i) => lists.flatMap((l) => l[i] ?? [])).flat()
}

/** Throws when ResourceHub can't be asked at all: that is never “nothing matches”. */
export async function pitPicks(search: Search, needs: readonly Need[], town?: string, audience?: 'child'): Promise<Picks> {
  const basis = needs.map(needLabel)
  if (!needs.length) return { basis, picks: [] }
  const accepts = audienceMatcher({ name: '' }, audience)
  const price = needs.includes('cost')
  const about = needs.filter((id) => id !== 'cost').slice(0, 3)
  const near: Record<string, string> = town ? { q: `in ${town}` } : { online: '1' }
  let failed = 0
  const ask = async (params: Record<string, string>) => {
    try {
      const data = await search(params) as { results?: unknown; products?: unknown } | null
      if (!Array.isArray(data?.results)) throw new Error('search')
      return { results: data.results as Row[], products: Array.isArray(data.products) ? data.products as Row[] : [] }
    } catch { failed++; return null }
  }
  const services = await Promise.all((about.length ? about : ['cost' as Need]).map(async (need) => {
    const fits = (row: Row) => shown(row) && accepts(row) && matchesSupport(row, [need])
    const low = price && need !== 'cost' ? await ask({ ...near, needs: `${need},cost`, pageSize: '8' }) : null
    const found = low?.results.some(fits) ? low : await ask({ ...near, needs: need, pageSize: '8' })
    return (found?.results ?? []).filter(fits)
  }))
  const goods = await Promise.all(about.slice(0, 2).map(async (need) => {
    const word = SHOP[need] ?? needLabel(need)
    const found = await ask({ q: word, include: 'products', pageSize: '1' })
    // Only when its own name or description says so: the reason shown has to be true.
    return (found?.products ?? []).filter((row) => typeof row.id === 'string' && uuid.test(row.id) && typeof row.name === 'string' &&
      `${row.name} ${(row as { description?: unknown }).description ?? ''}`.toLowerCase().includes(word.toLowerCase()))
  }))
  if (failed && !services.flat().length && !goods.flat().length) throw new Error('ResourceHub unavailable')
  const seen = new Set<unknown>()
  const once = (rows: Row[]) => rows.filter((row) => !seen.has(row.id) && seen.add(row.id))
  const mentions = (row: Row) => needs.filter((id) => id !== 'cost' && matchesSupport(row, [id])).map(needLabel)
  const picks: Pick[] = [
    ...once(inTurns(services)).slice(0, MOST).map((row): Pick => ({ id: row.id as string, kind: 'service', name: (row.name as string).trim().slice(0, 140),
      cost: priceLabel(row), mentions: mentions(row),
      ...(row.reach === 'online' ? { online: true as const } : row.reach === 'wide' ? { wide: true as const } : { town: where(row) }) })),
    ...once(inTurns(goods)).slice(0, MOST_PRODUCTS).map((row): Pick => ({ id: row.id as string, kind: 'product', name: (row.name as string).trim().slice(0, 140),
      cost: priceLabel({ ...row, kind: 'product' }),
      mentions: about.filter((id) => `${row.name} ${(row as { description?: unknown }).description ?? ''}`.toLowerCase().includes((SHOP[id] ?? needLabel(id)).toLowerCase())).map(needLabel) })),
  ]
  return { basis, ...(town && { town }), picks }
}
