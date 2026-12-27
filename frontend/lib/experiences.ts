import { privateChoices, type NormChoice } from './norms/private'
import { countryCodes } from './search/worldPlace.js'

export type Tag = Pick<NormChoice, 'id' | 'connection'>
export const questions = [
  ['goal', 'Goal', 100], ['tried', 'What I tried', 320], ['helped', 'What helped', 320],
  ['didntHelp', 'What didn’t help', 320], ['outcome', 'Outcome', 320], ['firstStep', 'First step', 160],
] as const
export type Story = Record<typeof questions[number][0] | 'country', string>

// Reject obvious contact details before review. Only a person can assess whether
// names, combinations of details, advice or provider claims are safe to publish.
export const contact = /@|:\/\/|(?:^|\s)\.{0,2}\/\S|\b(?:https?:|www\.|mailto:|tel:)|\b[\w-]+\.[a-z]{2,}\b|(?:\d[\s().+-]*){7}/i

export function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

// An allow-list on both write AND projection. Never spread whole database rows
// or accept new fields on a published story without a new consent decision.
export function isStory(value: unknown): value is Story {
  if (!record(value) || Object.keys(value).length !== questions.length + 1 || typeof value.country !== 'string' ||
      (value.country !== '' && !countryCodes.includes(value.country))) return false
  return questions.every(([key, , max]) => {
    const text = value[key]
    return typeof text === 'string' && text.length <= max && !contact.test(text.normalize('NFKC')) &&
      !/[\u202a-\u202e\u2066-\u2069]/.test(text) && (text.trim().length >= 3 || (key === 'didntHelp' && text === ''))
  })
}

export function isTags(value: unknown): value is Tag[] {
  return Array.isArray(value) && value.length <= 6 && privateChoices(value)?.every(t => !('impact' in t)) === true
}

/** The norms to match stories on: up to three, so that a story doesn't have to share everything about someone. */
export const MOST_PICKS = 3
export function isPicks(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.length <= MOST_PICKS && new Set(value).size === value.length &&
    value.every(id => typeof id === 'string' && id.length <= 40)
}

export function revision(value: unknown): value is string {
  return typeof value === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(value)
}