import { PAYMENTS_ON } from './billing'

// This is a survey, not an offer or a plan. New collection is opt-in per build.
// Turning it off must never disable account export or withdrawal.
export const PRICE_RESEARCH_ON = !PAYMENTS_ON && process.env.NEXT_PUBLIC_SIGNUP_PRICE_RESEARCH === 'on'
export const SIGNUP_PRICES = [5, 10, 20] as const
export type MonthlyUsd = typeof SIGNUP_PRICES[number] | 0
export type PriceDraft = { monthlyUsd: MonthlyUsd; consent: boolean } | null
export const PRICE_VERSION = 1
export const PRICE_ENDPOINT = '/api/me/signup-price'

/** Zero is an explicit “I wouldn’t pay”. Skipping is not a zero. */
export function validPrice(value: unknown): value is MonthlyUsd {
  return value === 0 || SIGNUP_PRICES.some(price => price === value)
}

export function signupWindow(created: unknown, now = Date.now()): boolean {
  const elapsed = now - (typeof created === 'string' ? Date.parse(created) : NaN)
  return elapsed >= 0 && elapsed < 24 * 60 * 60_000
}

export function consentedPrice(input: unknown): MonthlyUsd | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const row = input as Record<string, unknown>
  return Object.keys(row).length === 3 && row.consent === true && row.version === PRICE_VERSION && validPrice(row.monthlyUsd)
    ? row.monthlyUsd : null
}

/** Only after account creation AND sign-in. Never include survey data in the
 * credentials, OAuth state, analytics or onboarding URL. Navigation need not
 * wait, and an unavailable survey never fails signup or queues a later retry. */
export async function sendSignupPrice(owner: string | undefined, draft: PriceDraft): Promise<void> {
  if (!PRICE_RESEARCH_ON || !owner || draft?.consent !== true || !validPrice(draft.monthlyUsd)) return
  try {
    await fetch(PRICE_ENDPOINT, {
      method: 'POST', credentials: 'same-origin', mode: 'same-origin', redirect: 'error',
      cache: 'no-store', referrerPolicy: 'origin', keepalive: true,
      headers: { 'Content-Type': 'application/json', 'x-hurtle-owner': owner },
      body: JSON.stringify({ version: PRICE_VERSION, monthlyUsd: draft.monthlyUsd, consent: true }),
    })
  } catch { /* No claim of a saved answer. Settings reads the actual record. */ }
}