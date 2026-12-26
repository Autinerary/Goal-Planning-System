import { createClient as createServerSupabase } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { privateChoices } from '@/lib/norms/private'
import { childsAccount } from '@/lib/childAccount'

export const dynamic = 'force-dynamic'

const reply = (value: object, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } })
const unavailable = () => reply({ error: 'Private choices unavailable.' }, 503)

async function handle(req: Request) {
  try {
    const { data: { user }, error } = await createServerSupabase().auth.getUser()
    if (error || !user?.id || user.is_anonymous || user.app_metadata?.provider === 'anonymous') return reply({ error: 'Sign in first.' }, 401)
    const owner = user.id
    if (req.headers.get('x-hurtle-owner') !== owner) return reply({ error: 'Account changed.' }, 409)
    const admin = createAdminClient()
    if (req.method === 'GET') {
      const result = await admin.from('private_norms').select('user_id,choices').eq('user_id', owner).maybeSingle()
      if (result.error || (result.data && result.data.user_id !== owner)) return unavailable()
      const choices = result.data === null ? [] : privateChoices(result.data?.choices)
      return choices ? reply({ owner, choices }) : unavailable()
    }
    if (req.headers.get('origin') !== new URL(req.url).origin || !/^application\/json(?:;|$)/i.test(req.headers.get('content-type') || '')) {
      return reply({ error: 'Use your profile.' }, 403)
    }
    const raw = await req.text()
    let input
    try { input = raw.length <= 4096 ? JSON.parse(raw) : null } catch { return reply({ error: 'Invalid choices.' }, 400) }
    const choices = privateChoices(input?.choices)
    if (!choices || input?.owner !== owner || input.consent !== true || Object.keys(input).length !== 3) {
      return reply({ error: 'Choose valid details and confirm saving.' }, 400)
    }
    // A change of eligibility should never prevent removal.
    if (!choices.length) {
      const deleted = await admin.from('private_norms').delete().eq('user_id', owner).select('user_id')
      if (deleted.error || !Array.isArray(deleted.data) || deleted.data.some(row => row.user_id !== owner)) return unavailable()
      return reply({ owner, choices: [] })
    }
    const dob = user.app_metadata?.date_of_birth
    if (childsAccount(user) || typeof dob !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(dob) ||
        !Number.isFinite(Date.parse(dob)) || new Date(dob).toISOString().slice(0, 10) !== dob) {
      return reply({ error: 'An independent adult account is required.' }, 403)
    }
    const saved = await admin.from('private_norms').upsert({ user_id: owner, choices, consented_at: new Date().toISOString() },
      { onConflict: 'user_id' }).select('user_id,choices').single()
    const receipt = privateChoices(saved.data?.choices)
    if (saved.error || saved.data?.user_id !== owner || JSON.stringify(receipt) !== JSON.stringify(choices)) return unavailable()
    return reply({ owner, choices: receipt })
  } catch { return unavailable() }
}

export { handle as GET, handle as PUT }