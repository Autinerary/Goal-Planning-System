'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { AI_CHANGED, AI_CHANGED_KEY } from '@/lib/aiChange'
import { APP_URL } from '@/lib/appSignIn'
import { useAuth } from '@/lib/auth/AuthContext'
import { childsAccount } from '@/lib/childAccount'

/**
 * Once, for people who had an account before the company behind our AI changed (lib/aiChange.ts), as in the app
 * (frontend/app/components/AiChangeNotice.tsx). Not in No-AI mode, where nothing goes to either company: the server
 * says so, as it does for the assistant (app/api/assistant/chat).
 */
export default function AiChangeNotice() {
  const { user } = useAuth()
  const pathname = usePathname() || '/'
  const publicHelp = pathname === '/help'
  const [show, setShow] = useState(false)

  useEffect(() => {
    let seen = false
    try {
      seen = localStorage.getItem(AI_CHANGED_KEY) === AI_CHANGED
    } catch {}
    if (publicHelp || seen || !user || user.created_at >= AI_CHANGED) return setShow(false)
    if (childsAccount(user)) return setShow(true)
    let gone = false
    fetch('/api/assistant/chat')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!gone) setShow(d?.signedIn === true && d.noAi === false) })
      .catch(() => {})
    return () => { gone = true }
  }, [user, publicHelp])

  if (!show || publicHelp || /^\/(login|signup|auth|onboarding)(\/|$)/.test(pathname)) return null
  const link = 'font-medium text-blue-800 underline underline-offset-2'
  return (
    <aside aria-labelledby="ai-change-heading" className="border-b border-blue-200 bg-blue-50 px-4 py-3">
      <div className="mx-auto flex max-w-5xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-gray-900">
          {childsAccount(user) ? (
            <>
              <span id="ai-change-heading" className="font-semibold">AI is now off on your account.</span>{' '}
              Our AI now comes from Google, and isn’t for people under 18. Search still works, by the words you type.
            </>
          ) : (
            <>
              <span id="ai-change-heading" className="font-semibold">Our AI now comes from Google, not OpenAI.</span>{' '}
              For some searches, match explanations and chat, we send relevant text to Gemini through
              Google Cloud Vertex AI’s US endpoint. You can turn AI off at any time:{' '}
              <a href={`${APP_URL}/profile/settings#no-ai`} className={link}>AI settings</a>.
            </>
          )}{' '}
          <a href={`${APP_URL}/privacy#others`} className={link}>More in Privacy</a>
        </p>
        <button
          type="button"
          onClick={() => {
            try {
              localStorage.setItem(AI_CHANGED_KEY, AI_CHANGED)
            } catch {}
            setShow(false)
          }}
          className="shrink-0 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
        >
          OK
        </button>
      </div>
    </aside>
  )
}
