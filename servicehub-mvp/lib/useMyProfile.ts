'use client'

import { useCallback, useEffect, useState } from 'react'
import type { MyProfile } from '@/lib/onboarding/profile'

/** GET /api/me/profile, as the profile page and the prompts read it. */
export interface MyProfileResponse extends Partial<MyProfile> {
  signedIn: boolean
  saved?: { total: number; byCategory: Record<string, number> }
}

/** The signed-in person's ResourceHub profile; null while loading. */
export function useMyProfile(owner?: string) {
  const [profile, setProfile] = useState<MyProfileResponse | null>(null)

  const reload = useCallback(async (signal?: AbortSignal) => {
    let data: MyProfileResponse
    try {
      const res = await fetch('/api/me/profile', {
        cache: 'no-store', credentials: 'include', redirect: 'error', signal,
        headers: owner ? { 'x-hurtle-owner': owner } : undefined,
      })
      data = res.ok ? await res.json() : { signedIn: false }
    } catch {
      data = { signedIn: false }
    }
    if (!signal?.aborted) setProfile(data)
    return data
  }, [owner])

  useEffect(() => {
    const controller = new AbortController()
    void reload(controller.signal)
    return () => controller.abort()
  }, [reload])

  return { profile, setProfile, reload }
}

/** Saves a change and returns the updated profile, or an error message. */
export async function saveProfile(
  url: string,
  init: RequestInit,
  owner?: string
): Promise<{ profile?: MyProfileResponse; error?: string }> {
  try {
    const res = await fetch(url, {
      ...init,
      credentials: 'include',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', ...(init.headers || {}), ...(owner && { 'x-hurtle-owner': owner }) },
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) return { error: data?.error || 'Could not save that. Please try again.' }
    return { profile: data }
  } catch {
    return { error: 'Could not reach ResourceHub. Please try again.' }
  }
}
