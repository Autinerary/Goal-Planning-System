import type { SupabaseClient } from '@supabase/supabase-js'

type ReadError = { code?: string; message?: string } | null | undefined
const visibility = ['status', 'kind', 'is_anonymous']
const tidbitColumns = 'kind, length_type, status, is_anonymous, group_id, source, external_url, external_platform, external_platform_url, byline, word_count, published_at, bite_count, well_done_count, well_done_sum, item_count'

// A missing-column code alone doesn't tell us which feature is unavailable.
function missingColumn(error: ReadError): string | undefined {
  const message = error?.message ?? ''
  if (error?.code === '42703') return /\bcolumn (?:(?:public\.)?community_posts\.)?"?(\w+)"? does not exist\b/i.exec(message)?.[1]
  if (error?.code === 'PGRST204') return /could not find the '(\w+)' column of '(?:public\.)?community_posts'/i.exec(message)?.[1]
}

export function missingContentNote(error: ReadError) {
  return missingColumn(error) === 'content_note'
}

/** Only a questions-only schema can be queried without publishing and anonymity checks.
 * Probe the other visibility fields separately, without reading any post text. A partial
 * migration, unavailable column or ambiguous response is not a legacy schema. */
export async function beforeTidbits(client: SupabaseClient, error: ReadError) {
  const missing = missingColumn(error)
  if (!missing || !visibility.includes(missing)) return false
  for (const column of visibility) {
    if (column === missing) continue
    const probe = await client.from('community_posts').select(column).limit(1)
    if (missingColumn(probe.error) !== column) return false
  }
  return true
}

/** Feed and detail must agree on visibility. A STEP 75 retry removes just the note. */
export async function readPostColumns<T>(
  client: SupabaseClient,
  base: string,
  read: (columns: string, tidbits: boolean) => PromiseLike<{ data: T | null; error: ReadError }>,
  allowQuestions = true,
) {
  let note = true
  const load = async (tidbits: boolean) => {
    const columns = [base, note && 'content_note', tidbits && tidbitColumns].filter(Boolean).join(', ')
    const { data, error } = await read(columns, tidbits)
    return { data, error, columns, tidbits }
  }
  let result = await load(true)
  if (missingContentNote(result.error)) {
    note = false
    result = await load(true)
  }
  if (result.error && await beforeTidbits(client, result.error)) {
    if (!allowQuestions) return { data: null, error: null, columns: base, tidbits: false }
    result = await load(false)
    if (note && missingContentNote(result.error)) {
      note = false
      result = await load(false)
    }
  }
  return result
}