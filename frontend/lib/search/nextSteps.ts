import { DIRECTORIES, type Directory } from './directories'
import type { NextMove } from '../chatLookup'
import { kindsAsked } from './kinds'
import { needKind, needLabel, placeScope, supportNeeds, type Need } from './support'

/** What to do when nothing fits, worked out by rule: no AI, and nothing about
 * the person is sent anywhere. Kept identical in both apps. */
export interface NextSteps {
  /** A short message to send to one place. None for a library or a pool. */
  message?: string
  /** Directories and phone lines. */
  directories: Directory[]
  groups: Directory[]
}

const looking: Partial<Record<Need, string>> = {
  doctor: 'a doctor', therapy: 'therapy', speech: 'speech therapy', occupational: 'occupational therapy', group: 'a support group', academic: 'academic accommodations', language: 'an interpreter',
}
// The same for a kind of place someone writes to first, not a library or a pool.
const service: Record<string, string> = {
  diagnosis: 'an assessment', jobs: 'help with finding work', housing: 'housing support', food: 'food support', child_care: 'child care', doctor: 'a doctor', dentist: 'a dentist', therapy: 'therapy',
}
const people: Partial<Record<Need, string>> = {
  autism: 'autistic people', neuro: 'neurodivergent people', deaf: 'people who are Deaf or hard of hearing', blind: 'people who are blind or have low vision',
  mobility: 'people who use a wheelchair', newcomer: 'newcomers',
}

function question(id: Need): string | undefined {
  const label = needLabel(id)
  if (id === 'free') return 'Is there a free option, or can you refer me to one?'
  if (id === 'cost') return 'What does it cost, and do you have a lower price?'
  if (id === 'online') return 'Can we meet online?'
  if (id === 'child') return 'It is for a child.'
  switch (needKind(id)) {
    case 'speaks': return `Does someone there speak ${label}?`
    case 'who': return id === 'newcomer' ? 'Do you work with newcomers?' : `Do you have someone who works with ${label} clients?`
    case 'has': return `Do you work with ${people[id] ?? `people with ${label}`}?`
  }
}

/** Questions first about what a listing rarely says: who it is for, then the price. */
export function firstMessage(parts: readonly Need[], kind = '') {
  const need = parts.find((id) => looking[id])
  const asks = parts.filter(id => id !== 'cost' || !parts.includes('free')).flatMap((id) => question(id) ?? [])
  const order = (q: string) => (/cost|free option|online/.test(q) ? 1 : 0)
  return [`Hi, I’m looking for ${service[kind] ?? (need ? looking[need] : 'support')}.`, ...Array.from(new Set(asks)).sort((a, b) => order(a) - order(b)).slice(0, 4),
    ...(asks.length ? [] : ['Can you help, or tell me who can?']), 'Thank you.'].join(' ')
}

/** A kind of help someone names. A list of doctors is no use for therapy, and the other way round. */
const help: readonly Need[] = ['doctor', 'therapy', 'speech', 'occupational', 'academic', 'language']
/** The kinds of place a list of therapists or doctors can help with. Not housing, or a library. */
const careKinds = ['', 'diagnosis', 'therapy', 'doctor', 'support', 'school', 'campus']

type Place = { country?: string | null; region?: string | null }

export function nextSteps(parts: readonly Need[], place: Place = {}, kind = '', localFirst = false): NextSteps {
  const country = place.country?.toUpperCase() || 'CA'
  const region = place.region?.toLowerCase()
  const named = parts.filter((id) => help.includes(id))
  const care = careKinds.includes(kind)
  const who = parts.some((id) => needKind(id) === 'who')
  // Who someone is, and the kind of help they named, count most. Then what they have, the language, the price.
  const points = (d: Directory, id: Need) => {
    if (d.finds?.includes(id) || (d.for?.includes(id) && needKind(id) === 'who')) return 3
    if (d.for?.includes(id) || (d.speaks && needKind(id) === 'speaks')) return 2
    return (id === 'adhd' || id === 'autism') && d.for?.includes('neuro') ? 1 : 0
  }
  // A “clinic” is no need of its own, so a list of doctors counts for it here.
  const fit = (d: Directory) => parts.reduce((sum, id) => sum + points(d, id), kind === 'doctor' && d.finds?.includes(kind) ? 1 : 0)
  const rank = (d: Directory) => (fit(d) - (parts.includes('group') && d.finds && !d.finds.includes('group') ? 2 : 0)) * 3 +
    (d.countries ? 2 : 0) + (d.region ? 1 : 0) + (d.only ? 3 : 0) + (d.wide ? (who ? -4 : 2) : 0)
  const pick = (kinds: Directory['kind'][], most: number) => {
    const sites = new Set<string>()
    const found = DIRECTORIES.filter((d) => kinds.includes(d.kind) && (!d.countries || d.countries.includes(country)) && (!d.region || d.region === region) &&
      (d.only || []).every((any) => any.some((id) => parts.includes(id))) &&
      // Someone looking for support may want a therapist. Someone looking for a library doesn't.
      (fit(d) > 0 || (d.finds ? parts.length > 0 && !d.only : !d.for)) &&
      (!d.finds || (named.length ? named.some((id) => d.finds!.includes(id)) : care || d.also === kind)) &&
      // The groups are for adults. For a child, only their parents'.
      (d.kind !== 'group' || !parts.includes('child') || d.for?.includes('caregiver')))
      .sort((a, b) => (localFirst && place.country ? Number(!!b.countries) - Number(!!a.countries) : 0) || rank(b) - rank(a))
      // One link a site: 211 Ontario, not 211 Canada as well.
      .filter((d) => {
        const site = d.kind + new URL(d.url).hostname.split('.').slice(-2).join('.')
        return !sites.has(site) && sites.add(site)
      })
    const last = found.find((d, i) => d.always && i >= most)
    return last ? [...found.slice(0, most - 1), last] : found.slice(0, most)
  }
  return { message: parts.length || service[kind] ? firstMessage(parts, kind) : undefined, directories: pick(['directory', 'line'], 4), groups: pick(['group'], 2) }
}

/** The same for a small space, a chat or a step: two places to look and one group. */
export function nextMove(parts: readonly Need[], place: Place = {}, kind?: string, localFirst = false): NextMove {
  const { message, directories, groups } = nextSteps(parts, place, kind, localFirst)
  return { message, links: [...directories.slice(0, 2), ...groups.slice(0, 1)].map(({ name, url, note }) => ({ name, url, note })) }
}

/** The places the search page lists, for a chat: the same ones, those of a named country first. The first three are
 * two places to look and one group. */
export function searchMove(parts: readonly Need[], place: Place = {}, kind?: string, localFirst = false): NextMove {
  const { message, directories, groups } = nextSteps(parts, place, kind)
  if (localFirst && place.country) directories.sort((a, b) => Number(!!b.countries) - Number(!!a.countries))
  const links = [...directories.slice(0, 2), ...groups.slice(0, 1), ...directories.slice(2), ...groups.slice(1)]
  return { message, links: links.map(({ name, url, note }) => ({ name, url, note })) }
}

/** For a step of a plan that no service fits, from its name and the town on the person's profile. */
export function nextForStep(step: string, town = ''): NextMove {
  // A step often says who it is about and not that it is for support: “Meet other autistic adults”.
  const needs = supportNeeds(`${step} support`)
  return nextMove(needs, town ? placeScope(`in ${town}`) : {}, kindsAsked(step, needs)[0]?.id)
}
