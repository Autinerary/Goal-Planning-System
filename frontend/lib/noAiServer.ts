import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createServerSupabase } from '@/lib/supabase/server'
import { CHILD_NO_AI, childsAccount } from '@/lib/childAccount'
import { usesGoogle } from '@/lib/cloudAi'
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

/** Whether this is a child's account while Google's model is the one that answers: then nothing it writes goes to it. */
export const childWithoutAi = (user: Parameters<typeof childsAccount>[0]): boolean => usesGoogle() && childsAccount(user)

/** Why the signed-in person's words can't go to a model, from their session cookie: their switch, or a child's
 *  account. False when they can, and for a signed-out visitor. */
export async function noAiHere(): Promise<false | 'switch' | 'child'> {
  try {
    const supabase = createServerSupabase()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return false
    if (await noAiFor(supabase, user.id)) return 'switch'
    return childWithoutAi(user) ? 'child' : false
  } catch {
    return false
  }
}

/** The answer for a route that only exists to use a model. */
export const noAiRefusal = (why: 'switch' | 'child' = 'switch') =>
  NextResponse.json({ error: why === 'child' ? CHILD_NO_AI : NO_AI_REFUSED, noAi: true }, { status: 403 })
