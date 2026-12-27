import { createClient } from '../../../../lib/supabase/server'
import { childsAccount } from '../../../../lib/childAccount'
import { noAiFor } from '../../../../lib/noAiServer'
import { usesGoogle } from '../../../../lib/cloudAi'
import { completeJSON } from '../../../../lib/llm'
import { rateLimited } from '../../../../lib/rateLimit'
import {
  chooseWording, hitsIn, isRequest, MAX_HITS, searchText, TOPICS, placeType, type Topic,
} from '../../../../lib/search/outside'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function reply(body: object, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

// Account settings may veto discovery, never grant it. Don't fall back to the
// site's Google provider for an account that has selected another model.
function optedOut(meta: Record<string, unknown> | undefined) {
  return !!meta && (!!meta.no_ai || !!meta.private_mode || !!meta.own_model ||
    (meta.ai_provider !== undefined && meta.ai_provider !== 'google') ||
    (meta.ai_mode !== undefined && meta.ai_mode !== 'google' && meta.ai_mode !== 'cloud'))
}

// Needs its own key for the Places API (New), in a Google project with a daily limit, not the
// one the Google ratings use: 60 searches a day stays inside the free 5,000 a month (setup/RUNBOOK.md).
async function eligible(request: Request) {
  try {
    if (process.env.RESOURCEHUB_OUTSIDE_SEARCH !== 'on') return 'off'
    if (request.headers.has('x-no-ai')) return 'settings'
    const key = process.env.GOOGLE_OUTSIDE_SEARCH_KEY?.trim()
    if (!key || !usesGoogle() || !process.env.GOOGLE_VERTEX_API_KEY?.trim() ||
      (process.env.PRIVATE_MODE && process.env.PRIVATE_MODE !== 'off')) return 'off'

    const db = await createClient()
    const { data: { user }, error } = await db.auth.getUser()
    if (error || !user?.id || user.is_anonymous !== false || user.app_metadata?.provider === 'anonymous') return 'sign-in'
    if (user.app_metadata?.is_child || user.user_metadata?.is_child || childsAccount(user)) return 'restricted'
    // Don't ask for a birth date when the account cannot use cloud search anyway.
    if (optedOut(user.app_metadata) || optedOut(user.user_metadata) || await noAiFor(user.id) !== false) return 'settings'
    // Require a valid server-recorded date. A client-supplied date cannot qualify.
    const day = user.app_metadata?.date_of_birth
    if (!day && !user.user_metadata?.date_of_birth) return 'birth-date'
    if (typeof day !== 'string' || !/^[1-9]\d{3}-\d\d-\d\d$/.test(day) || !Number.isFinite(Date.parse(day)) ||
      new Date(day).toISOString().slice(0, 10) !== day) return 'review'
    return { id: user.id, key }
  } catch {
    // Distinguish a guard outage from a denial without disclosing which check failed.
    return undefined
  }
}

export async function GET(request: Request) {
  const access = await eligible(request)
  // No IDs, dates, profile settings, private choices or provider details. Ordinary
  // availability checks still return just a boolean, as do cross-site requests.
  const guidance = request.headers.get('x-outside-guidance') === '1' && (request.headers.get('sec-fetch-site') ?? 'same-origin') === 'same-origin'
  return reply({ available: typeof access === 'object', ...(guidance && typeof access === 'string' && { reason: access }) }, access === undefined ? 503 : 200)
}

// Content-Length can be absent on streamed requests. Bound reads before parsing.
async function submission(request: Request) {
  const reader = request.body?.getReader()
  if (!reader) return null
  try {
    const bytes = new Uint8Array(1024)
    let used = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (used + value.byteLength > bytes.length) {
        await reader.cancel()
        return null
      }
      bytes.set(value, used)
      used += value.byteLength
    }
    const input: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, used)))
    return isRequest(input) ? input : null
  } catch {
    return null
  } finally {
    reader.releaseLock()
  }
}

// Deliberately cannot accept a user, location, search history or Places response.
async function wordingFor(topic: Topic) {
  const [first, second] = TOPICS[topic]
  const answer = await completeJSON<{ choice: number }>(
    'Choose the phrase most likely to find community services. Return exactly {"choice":1} or {"choice":2}.',
    `General search topic ${topic}: 1 = ${first}, 2 = ${second}.`, { temperature: 0, maxTokens: 100 })
  return chooseWording(topic, answer)
}

export async function POST(request: Request) {
  const access = await eligible(request)
  if (access === undefined) return reply({ error: 'failed' }, 503)
  if (typeof access !== 'object') return reply({ error: 'unavailable' }, 403)
  const origin = request.headers.get('origin')
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site' ||
      request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return reply({ error: 'invalid' }, 400)
  }

  const input = await submission(request)
  if (!input) return reply({ error: 'invalid' }, 400)

  try {
    if (rateLimited('outside', access.id, 3, 60_000)) return reply({ error: 'limited' }, 429)
    request.signal.throwIfAborted()
    const wording = await wordingFor(input.topic)
    if (!wording) return reply({ error: 'failed' }, 502)

    request.signal.throwIfAborted()
    const current = await eligible(request)
    if (typeof current !== 'object' || current.id !== access.id) return reply({ error: 'unavailable' }, 403)
    const type = placeType(input.topic)
    const response = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST', cache: 'no-store', redirect: 'error',
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(6_000)]),
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': access.key,
        // All of these are in the Text Search Pro price. Opening hours, ratings and phone numbers cost more.
        'X-Goog-FieldMask': 'places.displayName,places.addressComponents,places.googleMapsUri,places.types,places.businessStatus,places.attributions',
      },
      body: JSON.stringify({
        textQuery: searchText(wording, input.city, input.country), regionCode: input.country,
        ...(type && { includedType: type, strictTypeFiltering: true }), pageSize: MAX_HITS,
      }),
    })
    // The day's limit at Google is used up.
    if (response.status === 429) return reply({ error: 'limited' }, 429)
    if (!response.ok) return reply({ error: 'failed' }, 502)
    const results = hitsIn(await response.json(), input)
    return results === null ? reply({ error: 'failed' }, 502) : reply({ results })
  } catch {
    // Never surface upstream errors, prompts, credentials, or a failed lookup as zero matches.
    return reply({ error: 'failed' }, 502)
  }
}