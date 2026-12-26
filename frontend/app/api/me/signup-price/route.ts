import { createServerSupabase } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { isAdult } from '@/lib/age'
import { childsAccount } from '@/lib/childAccount'
import { consentedPrice, PRICE_RESEARCH_ON, PRICE_VERSION, signupWindow, validPrice } from '@/lib/signupPrice'

export const dynamic = 'force-dynamic'
const table = 'signup_price_interest'
const columns = 'user_id,monthly_usd,consent_version'
const respond = (value: object, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } })
const unavailable = () => respond({ error: 'Could not confirm your pricing answer.' }, 503)
const denied = () => respond({ error: 'Not available.' }, 403)

// The largest legitimate body is under 50 bytes. Bound streamed bodies too.
async function readAnswer(req: Request) {
  if (!/^application\/json(?:;|$)/i.test(req.headers.get('content-type') || '')) return null
  const reader = req.body?.getReader()
  if (!reader) return null
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let text = '', bytes = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > 256) { void reader.cancel().catch(() => {}); return null }
      text += decoder.decode(value, { stream: true })
    }
    return consentedPrice(JSON.parse(text + decoder.decode()))
  } catch { return null } finally { reader.releaseLock() }
}

async function handle(req: Request) {
  try {
    if (req.method !== 'GET' && req.headers.get('origin') !== new URL(req.url).origin) return denied()
    const { data: { user }, error } = await createServerSupabase().auth.getUser()
    if (error || !user?.id || user.is_anonymous || user.app_metadata?.provider === 'anonymous') {
      return respond({ error: 'Sign in first.' }, 401)
    }
    const owner = user.id
    if (req.headers.get('x-hurtle-owner') !== owner) return respond({ error: 'Account changed.' }, 409)
    // Viewing and removing a prior answer stay available after eligibility or flags change.
    if (req.method === 'DELETE') {
      if (req.headers.get('x-withdraw') !== 'signup-price') return denied()
      const result = await createAdminClient().from(table).delete().eq('user_id', owner).select('user_id')
      if (result.error || !Array.isArray(result.data) || result.data.length > 1 || result.data.some(row => row.user_id !== owner)) return unavailable()
      return respond({ owner, monthlyUsd: null })
    }
    if (req.method === 'POST') {
      if (!PRICE_RESEARCH_ON || !signupWindow(user.created_at) || childsAccount(user) || !isAdult(user.app_metadata?.date_of_birth)) return denied()
      const price = await readAnswer(req)
      if (price === null) return respond({ error: 'Choose an answer and confirm sharing.' }, 400)
      // Insert only. A second tab or a retry cannot change the first response.
      const saved = await createAdminClient().from(table).insert({ user_id: owner, monthly_usd: price, consent_version: PRICE_VERSION })
        .select(columns).single()
      if (saved.error?.code === '23505') return respond({ error: 'An answer already exists.' }, 409)
      if (saved.error || saved.data?.user_id !== owner || saved.data.monthly_usd !== price || saved.data.consent_version !== PRICE_VERSION) return unavailable()
      return respond({ owner, monthlyUsd: price }, 201)
    }
    const result = await createAdminClient().from(table).select(columns).eq('user_id', owner).maybeSingle()
    if (result.error) return unavailable()
    if (result.data === null) return respond({ owner, monthlyUsd: null })
    const row = result.data
    if (row?.user_id !== owner || row.consent_version !== PRICE_VERSION || !validPrice(row.monthly_usd)) return unavailable()
    return respond({ owner, monthlyUsd: row.monthly_usd })
  } catch { return unavailable() }
}

export { handle as GET, handle as POST, handle as DELETE }