import { HUB_URL } from './starterItems'

/** ResourceHub's own search, for the chats: given only fixed needs, kinds of place and a place, never a message.
 *  Public listings, asked without anyone's account. */
export async function hubSearch(params: Record<string, string>): Promise<unknown> {
  const res = await fetch(`${HUB_URL}/api/search?${new URLSearchParams(params)}`, { cache: 'no-store', signal: AbortSignal.timeout(9000) })
  if (!res.ok) throw new Error('search')
  return res.json()
}
