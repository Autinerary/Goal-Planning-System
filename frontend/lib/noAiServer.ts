import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createServerSupabase } from '@/lib/supabase/server'
import { NO_AI_REFUSED, noAiOn } from '@/lib/noAi'

/**
 * No-AI mode on the server (lib/noAi.ts): every route of this app that sends
 * words to a model asks here first. The switch is read from the account each
 * time, never taken from the browser. If it can't be read, it counts as on:
 * better to refuse once than to send what someone asked us not to.
 */
export async function noAiFor(supabase: SupabaseClient, userId: string): Promise<boolean> {
  try {
    const { data, error } = await supabase.from('profiles').select('preferences').eq('id', userId).maybeSingle()
    if (error) return true
    return noAiOn(data?.preferences)
  } catch {
    return true
  }
}

/** The signed-in person's switch, from their session cookie; false for a signed-out visitor. */
export async function noAiHere(): Promise<boolean> {
  try {
    const supabase = createServerSupabase()
    const { data: { user } } = await supabase.auth.getUser()
    return user ? await noAiFor(supabase, user.id) : false
  } catch {
    return false
  }
}

/** The answer for a route that only exists to use a model. */
export const noAiRefusal = () => NextResponse.json({ error: NO_AI_REFUSED, noAi: true }, { status: 403 })
