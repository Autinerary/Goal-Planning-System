import type { SupabaseClient } from '@supabase/supabase-js'
import { topicOf } from './directoryAnswer'
import { isStory, MOST_PICKS, type Story } from './experiences'
import { FEWEST } from './mix'
import { privateChoices, privateKind, type NormChoice } from './norms/private'
import { KINDS } from './search/kinds'
import { readTyped } from './search/otherWordsHere'
import { needKind, needLabel } from './search/support'

/** What helped people who saved some of the same private choices: the card on the Path, and what the Explorer answers
 * with. Real, reviewed stories only, for signed-in adults (the callers check). Server only: which choices were compared
 * never leaves here, not to a page, a log, analytics or an AI. */
export type Mix = { needsChoices: boolean; /** How many of the choices every one of them shares, at least. */ shared: number; stories: Story[] }

const MOST_TRIES = 5

const weight = (c: NormChoice) => (/^(?:woman|man|cisgender)$/.test(c.id) ? 4 : c.impact ? { a_lot: 0, some: 1, little: 3 }[c.impact] : 2)

/** Which saved choices to compare, three at a time: something they have, something they are and something in the way,
 * the ones that matter most first. A language only when nothing else was saved: sharing English is no mix. */
export function triosOf(choices: readonly NormChoice[]): string[][] {
  const of = (kind: string) => choices.filter((c) => privateKind(c.id) === kind).sort((a, b) => weight(a) - weight(b)).map((c) => c.id)
  const lists = [of('condition'), of('identity'), of('barrier')]
  const mixed = choices.flatMap((_, i) => lists.flatMap((list) => list[i] ?? []))
  const order = mixed.length ? mixed : of('language')
  return Array.from({ length: Math.ceil(order.length / MOST_PICKS) }, (_, i) => order.slice(i * MOST_PICKS, (i + 1) * MOST_PICKS)).slice(0, MOST_TRIES)
}

/** Throws when it can't be checked: that is never “nobody shared a story”. */
export async function storiesForMix(db: Pick<SupabaseClient, 'from' | 'rpc'>, viewer: string): Promise<Mix> {
  const saved = await db.from('private_norms').select('user_id,choices').eq('user_id', viewer).maybeSingle()
  const choices = saved.data ? privateChoices(saved.data.choices) : []
  if (saved.error || !choices || (saved.data && saved.data.user_id !== viewer)) throw new Error('Stories unavailable')
  const none = { needsChoices: !choices.length, shared: 0, stories: [] }
  const tried = await Promise.all(triosOf(choices).map((picked) => db.rpc('matching_path_experiences', { viewer, picked })))
  const found = tried.map(({ data, error }) => {
    if (error || !Array.isArray(data) || !data.every((row) => isStory(row?.story) && Number.isInteger(row.shared) && row.shared > 0)) throw new Error('Stories unavailable')
    return data as { story: Story; shared: number }[]
  }).filter((rows) => rows.length >= FEWEST)
  const [best] = found.sort((a, b) => b[0].shared - a[0].shared)
  return best ? { needsChoices: false, shared: best[0].shared, stories: best.map((row) => row.story) } : none
}

/** What to look for on ResourceHub to do the same: our own search words, read from the story by rule and never copied
 * from it. Null when what helped isn't a service or a place. */
export function nearOf(story: Pick<Story, 'helped' | 'firstStep'>): string | null {
  return searchFrom(story.helped) ?? searchFrom(story.firstStep)
}
function searchFrom(text: string): string | null {
  const { needs, kinds } = topicOf(readTyped(text).text)
  const service = needs.find((id) => ['group', 'therapy', 'speech', 'occupational', 'doctor', 'walkin', 'academic'].includes(id))
  const place = KINDS.find((k) => k.id === kinds[0])?.triggers[0]
  if (!service && !place) return null
  const labels = (...of: string[]) => needs.filter((id) => of.includes(needKind(id))).map(needLabel)
  return [...needs.filter((id) => id === 'cost' || id === 'free').map(needLabel), ...labels('who', 'has'),
    service === 'walkin' ? 'walk-in clinic' : service ? needLabel(service) : place].join(' ')
}
