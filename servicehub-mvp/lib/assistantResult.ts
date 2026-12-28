/** Server-only chat boundary. Both apps deploy independently; check-sponsored.mjs checks parity. */
type Failure = 'configuration' | 'connection' | 'upstream' | 'no_reply'
let alertAfter = 0

// Only fixed categories and status codes leave this function. Never pass a
// request, an upstream error, an agent name or the webhook URL to a logger.
async function alert(app: 'Hurtle' | 'ResourceHub', reason: Failure, status: number) {
  const text = `assistant_unavailable app=${app} reason=${reason} status=${status}`
  console.error(text)
  const url = process.env.ASSISTANT_ALERT_WEBHOOK_URL
  if (!url || Date.now() < alertAfter) return
  alertAfter = Date.now() + 300_000 // first failure, then at most once per warm instance per five minutes
  try {
    if (new URL(url).protocol !== 'https:') throw new Error()
    const sent = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }), signal: AbortSignal.timeout(1500), redirect: 'error', cache: 'no-store' })
    if (!sent.ok) throw new Error()
  } catch { console.error('assistant_alert_delivery_failed') }
}

export async function assistantResult(app: 'Hurtle' | 'ResourceHub', upstream: Response | 'configuration' | 'connection',
  lookup?: () => Promise<{ reply: string; sources: unknown[]; next?: unknown }>,
  /** Answers a question about what worked for other people, from the stories (Hurtle: lib/othersAnswer.ts). */
  others?: () => Promise<{ reply: string }>) {
  const json = (data: object, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
  const fail = async (reason: Failure, status = 503) => {
    await alert(app, reason, status)
    return json({ failed: true, reply: 'AI chat is unavailable right now. Please try again.' }, status)
  }
  if (typeof upstream === 'string') return fail(upstream)
  if (upstream.status === 429) return json({ failed: true, rateLimited: true, reply: 'Chat limit reached. Please try again later.' }, 429)
  if (!upstream.ok) {
    if ([400, 401, 403, 422].includes(upstream.status)) return json({ failed: true, error: 'Chat request not accepted.' }, upstream.status)
    return fail('upstream', upstream.status >= 500 ? upstream.status : 502)
  }
  const data = await upstream.json().catch(() => null)
  if (data?.noAi) return json({ noAi: true, childAccount: data.childAccount === true,
    reply: data.childAccount ? 'AI chat isn’t available on accounts for people under 18.' : 'No-AI mode is on. Chat is off.' })
  if (data?.configured === false) return fail('configuration')
  // Also recognise the old backend during a rolling deploy.
  const reply = typeof data?.reply === 'string' ? data.reply.trim() : ''
  if (!reply || data.failed || /^Sorry\s*[—,–-]\s*I couldn['’]t respond just now[.!]/i.test(reply)) return fail('no_reply')
  // Only the authenticated application can supply source cards. A model's
  // text, URLs, source objects and proposed IDs are never used for lookup.
  if (!data.safety?.care && !data.safety?.dropped && (data.grounding === 'directory' || data.grounding === 'paths')) {
    const base = { configured: true, local: true, model: null, modelLabel: null, safety: data.safety ?? null }
    if (data.grounding === 'paths') {
      try {
        if (others) {
          const found = await others()
          return json({ ...base, reply: found.reply, paths: true, others: found })
        }
      } catch { /* The words below say where the stories are. */ }
      return json({ ...base, reply, paths: true })
    }
    try {
      if (lookup) {
        const checked = await lookup()
        return json({ ...base, reply: checked.reply, sources: checked.sources, next: checked.next })
      }
    } catch { /* Unavailable is not an empty result. */ }
    return json({ ...base, reply: 'I couldn’t check those listings right now. Try ResourceHub search.', sources: [] })
  }
  return json({ configured: true, reply,
    model: typeof data.model === 'string' ? data.model : null,
    modelLabel: typeof data.modelLabel === 'string' ? data.modelLabel : null,
    safety: data.safety && typeof data.safety === 'object' ? data.safety : null })
}