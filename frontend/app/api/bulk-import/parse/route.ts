import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabase } from '@/lib/supabase/server'
import { childWithoutAi, noAiFor, noAiRefusal } from '@/lib/noAiServer'
import { askCloudForJson, cloudAiReady } from '@/lib/cloudAi'

export const dynamic = 'force-dynamic'
// A long list takes the model a while to write out.
export const maxDuration = 120

/**
 * POST /api/bulk-import/parse — freeform text in, structured items out.
 *
 * Odosa: "dump a list of recommended milestones & resources in a list, bullet
 * points, or really whatever format works, as long as it's text."
 *
 * Nothing is written here. This returns candidates for the user to correct,
 * which is the explicit requirement — the commit route is separate.
 *
 * The category and dimension vocabularies are read from the LIVE database and
 * passed into the prompt, then re-validated against that same list on the way
 * out. A model asked to classify freely will happily invent a plausible
 * category, and a suggestion filed under a category that does not exist is
 * invisible forever.
 */

// Matches CategorySelect in ServiceHub — a resource must land in a category
// the rest of the app can actually filter on.
const RESOURCE_CATEGORIES = [
  'therapist', 'school', 'doctor', 'park', 'store', 'app', 'book',
  'support_group', 'organization', 'workshop', 'recreation', 'other',
] as const

// Matches the path planner's dimension keys.
const DIMENSIONS = ['education', 'workplace', 'relationships', 'health', 'barrier'] as const

const LINES_AT_ONCE = 25
const MOST_PARTS = 8

export async function POST(req: NextRequest) {
  const supabase = createServerSupabase()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign-in required' }, { status: 401 })
  // No-AI mode (lib/noAi.ts): this route only exists to send what they gave us to a model.
  if (await noAiFor(supabase, user.id)) return noAiRefusal()
  if (childWithoutAi(user)) return noAiRefusal('child')

  if (!cloudAiReady()) {
    return NextResponse.json({ error: 'Reading a list isn’t set up yet.', code: 'no_api_key' }, { status: 503 })
  }

  let body: any
  try { body = await req.json() } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const text = String(body?.text || '').trim()
  if (text.length < 10) {
    return NextResponse.json({ error: 'Paste a list first.' }, { status: 400 })
  }
  // A cap that fits a long list but not a pasted book — the model call is
  // billed per token and a runaway paste is the obvious way to burn money.
  if (text.length > 20000) {
    return NextResponse.json(
      { error: 'That list is too long. Split it into a few smaller pastes.' },
      { status: 413 }
    )
  }

  // Real categories, from the database, not a hardcoded list that drifts.
  const { data: catRows } = await supabase
    .from('path_categories')
    .select('key, title')
    .order('sort_order')
  const categories = (catRows || []).map((c: any) => ({ key: String(c.key), title: String(c.title) }))
  const categoryKeys = new Set(categories.map((c) => c.key))

  const promptFor = (list: string) =>
    `Read this list and pull out every distinct MILESTONE (a step someone takes) ` +
    `and RESOURCE (a service, place, app, book, person or organisation).\n\n` +
    `For each item return:\n` +
    `  kind: "milestone" or "resource"\n` +
    `  name: short, as written\n` +
    `  description: one sentence, ONLY if the text actually says more. Otherwise null.\n` +
    `  categoryKey: one of [${categories.map((c) => c.key).join(', ')}] or null if genuinely unclear\n` +
    `  dimension: milestones only, one of [${DIMENSIONS.join(', ')}]\n` +
    `  resourceCategory: resources only, one of [${RESOURCE_CATEGORIES.join(', ')}]\n` +
    `  confidence: "high" if it is clearly stated, "low" if you inferred it\n\n` +
    `Rules: return an item for every line that has one; never merge or leave out lines ` +
    `because they look alike. Do not invent items that are not in the text. Do not invent details ` +
    `the text does not contain — leave description null rather than embellishing. ` +
    `Use ONLY the category values listed above.\n\n` +
    `Respond with ONLY a JSON array.\n\nLIST:\n${list}`

  // A long list is read in parts, side by side. Asked for 140 lines at once, the model gave back 20 of them, or ran
  // out of room (25 December 2026).
  const lines = text.split('\n').filter((l) => l.trim())
  const atOnce = Math.max(LINES_AT_ONCE, Math.ceil(lines.length / MOST_PARTS))
  const parts: string[] = []
  for (let i = 0; i < lines.length; i += atOnce) parts.push(lines.slice(i, i + atOnce).join('\n'))

  let read: any[]
  try {
    read = await Promise.all(parts.map((part) => askCloudForJson([{ role: 'user', content: promptFor(part) }], 'list',
      { maxTokens: 4000, timeoutMs: 25_000, openaiModel: process.env.OPENAI_PARSE_MODEL })))
  } catch (e) {
    console.error('[bulk-import/parse]', (e as Error).message)
    return NextResponse.json({ error: 'Couldn’t read that list just now. Please try again in a minute.' }, { status: 502 })
  }
  // A part that couldn't be read would be missing without a word, so say it instead.
  if (!read.every(Array.isArray)) {
    return NextResponse.json({ error: 'Could not read a list from that text.', code: 'unparseable' }, { status: 502 })
  }

  // The same place can be in two parts.
  const seen = new Set<string>()
  const items = read
    .flat()
    .filter((it) => it && typeof it.name === 'string' && it.name.trim())
    .filter((it) => {
      const same = `${it.kind} ${it.name.trim().toLowerCase()}`
      return !seen.has(same) && seen.add(same)
    })
    .slice(0, 200)
    .map((it, i) => {
      const kind = it.kind === 'resource' ? 'resource' : 'milestone'
      // Re-validate every classification. Anything the model invented
      // falls back to a safe default the user can then correct, rather
      // than being written as-is.
      const categoryKey =
        typeof it.categoryKey === 'string' && categoryKeys.has(it.categoryKey)
          ? it.categoryKey
          : null
      return {
        id: `bulk_${Date.now()}_${i}`,
        kind,
        name: String(it.name).trim().slice(0, 200),
        description:
          typeof it.description === 'string' && it.description.trim()
            ? it.description.trim().slice(0, 500)
            : null,
        categoryKey,
        dimension:
          kind === 'milestone' && DIMENSIONS.includes(it.dimension)
            ? it.dimension
            : kind === 'milestone'
            ? 'education'
            : null,
        resourceCategory:
          kind === 'resource' && RESOURCE_CATEGORIES.includes(it.resourceCategory)
            ? it.resourceCategory
            : kind === 'resource'
            ? 'other'
            : null,
        confidence: it.confidence === 'high' ? 'high' : 'low',
      }
    })

  return NextResponse.json({ items, categories })
}
