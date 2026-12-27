'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useAuth } from '@/app/context/AuthContext'
import { AI_CHANGED, AI_CHANGED_KEY } from '@/lib/aiChange'
import { childsAccount } from '@/lib/childAccount'
import { useNoAi } from '@/lib/useNoAi'

/**
 * Once, for people who had an account before the company behind our AI changed (lib/aiChange.ts): the Privacy Policy
 * promises to say so in the app. Not in No-AI mode, where nothing goes to either company, and not on the policy
 * itself or the sign-in pages. New accounts have the current policy from the start.
 */
export default function AiChangeNotice() {
  const { supabaseUser } = useAuth()
  const noAi = useNoAi()
  const pathname = usePathname() || '/'
  const [show, setShow] = useState(false)

  useEffect(() => {
    let seen = false
    try {
      seen = localStorage.getItem(AI_CHANGED_KEY) === AI_CHANGED
    } catch {}
    setShow(!seen && !!supabaseUser && supabaseUser.created_at < AI_CHANGED)
  }, [supabaseUser])

  if (!show || noAi || ['/help', '/privacy', '/login', '/signup', '/auth/age'].includes(pathname)) return null
  const link = 'font-medium text-indigo-800 underline underline-offset-2'
  return (
    <aside aria-labelledby="ai-change-heading" className="border-b border-indigo-200 bg-indigo-50 px-4 py-3">
      <div className="mx-auto flex max-w-5xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-slate-900">
          {childsAccount(supabaseUser) ? (
            <>
              <span id="ai-change-heading" className="font-semibold">AI answers are now off on your account.</span>{' '}
              Our AI now comes from Google, and isn’t for people under 18. Your plan, calendar and journal still work.
            </>
          ) : (
            <>
              <span id="ai-change-heading" className="font-semibold">Our AI now comes from Google, not OpenAI.</span>{' '}
              When you use our cloud AI for planning, suggestions or chat, we send relevant text to Gemini through
              Google Cloud Vertex AI’s US endpoint. You can turn AI off at any time:{' '}
              <Link href="/profile/settings#no-ai" className={link}>AI settings</Link>.
            </>
          )}{' '}
          <Link href="/privacy#others" className={link}>More in Privacy</Link>
        </p>
        <button
          type="button"
          onClick={() => {
            try {
              localStorage.setItem(AI_CHANGED_KEY, AI_CHANGED)
            } catch {}
            setShow(false)
          }}
          className="shrink-0 rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800"
        >
          OK
        </button>
      </div>
    </aside>
  )
}
