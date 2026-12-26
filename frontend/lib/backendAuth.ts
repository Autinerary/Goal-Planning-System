import { createClient } from './supabase/client'

/**
 * Authorization header for calls to the FastAPI backend.
 *
 * The path endpoints used to be open — anyone with a user UUID could read
 * that person's barrierTypes and email. They now require a session, so every
 * browser call has to carry the access token.
 */
export async function backendToken(expectedOwner?: string): Promise<string | null> {
  try {
    const { data: { session }, error } = await createClient().auth.getSession()
    // A draft may still be on screen while another tab changes accounts.
    if (error || (expectedOwner !== undefined && (!expectedOwner || session?.user?.id !== expectedOwner))) return null
    return session?.access_token || null
  } catch {
    return null
  }
}

export async function backendAuthHeaders(expectedOwner?: string): Promise<Record<string, string>> {
  const token = await backendToken(expectedOwner)
  return token ? { Authorization: `Bearer ${token}` } : {}
}
