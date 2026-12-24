'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useAuth } from '../context/AuthContext'
import TrailStamp from './brand/TrailStamp'
import { Home } from 'lucide-react'

// Pages where the button shouldn't appear.
const HIDE_ON = [
  '/path',
  '/',
  '/login',
  '/signup',
  '/forgot-password',
  '/reset-password',
  '/onboarding',
  '/auth/age',
  '/checkin',
]

/** Back to the Path from any page (Preta, December 2026). Only for someone signed in: signed out, the Path is the
 *  sign-in page. Under dialogs (z-40, below their z-50), so it never sits on top of one. */
export default function FloatingHomeButton() {
  const pathname = usePathname()
  const { supabaseUser } = useAuth()

  if (!supabaseUser) return null
  if (HIDE_ON.some((p) => pathname === p || pathname.startsWith(p + '/'))) return null

  return (
    <div className="path-launch fixed bottom-5 left-5 z-40 group">
      <Link
        href="/path"
        aria-label="Go to your Path"
        className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-indigo-200 bg-white shadow-lg transition-all hover:border-indigo-400 hover:shadow-xl active:scale-95"
      >
        <TrailStamp place="/path" />
        <Home className="trail-plain text-indigo-800" size={22} aria-hidden="true" />
      </Link>
      <span aria-hidden="true" className="pointer-events-none absolute bottom-14 left-0 whitespace-nowrap rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
        Back to your Path
      </span>
    </div>
  )
}
