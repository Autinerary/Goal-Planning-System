'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { useAuth } from '../context/AuthContext'
import { useTranslation } from '../context/LanguageContext'
import { LogOut, User, ExternalLink, Settings, PlayCircle, Menu, X } from 'lucide-react'
import InfoModeButton from './InfoModeButton'
import VoiceNavigation from './VoiceNavigation'
import NotificationBell from './NotificationBell'
import FeedbackButton from './FeedbackButton'
import { goHubHref } from '@/lib/serviceHub'
import { useCssHeightVar } from '@/lib/useCssHeightVar'

function goToServiceHub() {
  // Route through /go/servicehub, which forwards the session so the user lands
  // on ServiceHub signed in (see lib/serviceHub.ts).
  window.location.href = goHubHref('/')
}

// Dual labels stay available in the menu at phone widths. Only the tools
// collapse; product switching, alerts and the plan tabs stay in sight.
const ITEM = 'flex min-h-[44px] min-w-[44px] flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 rounded-lg px-1 sm:px-2 py-1 text-xs sm:text-sm leading-tight hover:bg-slate-100'
const ICON = 'w-5 h-5 sm:w-4 sm:h-4'

const hideNavRoutes = ['/', '/login', '/signup', '/forgot-password', '/reset-password', '/auth/age', '/onboarding', '/checkin']

export default function Navigation() {
  const { user, logout, isLoading } = useAuth()
  const { t } = useTranslation()
  const pathname = usePathname()
  const navRef = useRef<HTMLElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  useEffect(() => setMenuOpen(false), [pathname])
  useEffect(() => {
    if (!menuOpen) return
    const closeOutside = (event: Event) => {
      if (!navRef.current?.contains(event.target as Node)) setMenuOpen(false)
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('focusin', closeOutside)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('focusin', closeOutside)
    }
  }, [menuOpen])
  const skipAuth = process.env.NEXT_PUBLIC_SKIP_AUTH === 'true'
  // Setup finished, or skipped for now (Riipen Labs, Group 33): the bar was
  // hidden until setup was done, so the app was a dead end without a plan.
  const inApp = skipAuth || (!!user && (user.hasCompletedOnboarding || !!user.skippedSetup))
  const shown = !isLoading && !hideNavRoutes.includes(pathname) && inApp
  // Page headers that stick to the top sit below this bar (lib/useCssHeightVar.ts).
  useCssHeightVar(navRef, '--nav-h', shown)

  if (isLoading || hideNavRoutes.includes(pathname)) {
    return null
  }

  if (!inApp) {
    return null
  }

  return (
    <nav ref={navRef} aria-label="Hurtle" className="trail-nav sticky top-0 z-50 border-b border-slate-200 bg-white text-slate-800" onKeyDown={e => {
      if (e.key === 'Escape' && menuOpen) { setMenuOpen(false); menuButton.current?.focus() }
    }}>
      <div className="plan-shell plan-bar relative">
        <div className="plan-nav-main flex min-h-14 flex-wrap items-center gap-1 py-1 sm:min-h-16 sm:gap-3">
          <Link href="/path" aria-label="Hurtle by Autinerary" className="plan-brand mr-auto flex min-h-[44px] items-center gap-1.5 sm:gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/autinerary-cloud.png" alt="" width="40" height="40" className="w-8 sm:w-10" />
            <span className="text-lg font-bold leading-none tracking-tight sm:text-xl">Hurtle<span className="mt-0.5 hidden text-xs font-normal tracking-normal text-slate-600 sm:block">by Autinerary</span></span>
          </Link>

          <button type="button" onClick={goToServiceHub} aria-label="Find resources in ResourceHub"
            data-info="Opens ResourceHub to find services and tools for your goals."
            className={`${ITEM} bg-indigo-50 font-bold text-indigo-800 hover:bg-indigo-100`}>
            <ExternalLink className={ICON} aria-hidden="true" />
            <span className="sm:hidden">Resources</span>
            <span className="hidden sm:inline">{t('nav.findResources')}</span>
          </button>
          <NotificationBell />
          <button type="button" ref={menuButton} className={`${ITEM} app-tools-toggle`} aria-expanded={menuOpen} aria-controls="app-tools" onClick={() => setMenuOpen(!menuOpen)}>
            {menuOpen ? <X className={ICON} aria-hidden="true" /> : <Menu className={ICON} aria-hidden="true" />} Menu
          </button>
          <div className="app-tools" data-open={menuOpen} id="app-tools">
            {/* The name opens Your profile (Riipen Labs, Group 34); it was plain text. */}
            <Link
              href="/profile"
              aria-label={`Your profile: ${user?.name || user?.email?.split('@')[0] || 'Guest'}`}
              data-info="Opens your profile: your name, what friends see, and your password."
              className={`${ITEM} text-slate-700 hover:bg-slate-100 hover:text-slate-900`}
            >
              <User className={ICON} aria-hidden="true" />
              <span className="sm:hidden">Profile</span>
              <span className="hidden max-w-[8rem] truncate sm:inline">{user?.name || user?.email?.split('@')[0] || 'Guest'}</span>
            </Link>

            {/* How this page works (components/PageGuide.tsx; Riipen Labs,
                Group 23: "opens guidance specific to the page the user is
                currently viewing"). The full tour is one button inside it. */}
            <button
              onClick={() => { setMenuOpen(false); window.dispatchEvent(new CustomEvent('autinerary:page-guide')) }}
              className={`${ITEM} text-slate-600 hover:text-slate-900 hover:bg-white/40`}
              title="How this page works"
            >
              <PlayCircle className={ICON} aria-hidden="true" />
              <span className="sm:hidden">Guide</span>
              <span className="hidden sm:inline">{t('nav.howItWorks')}</span>
            </button>

            {/* Family and Reels were here too, as icons only below 1024 pixels,
                and pushed the bar to three rows on a phone (Riipen Labs, Group
                32: "the navigation bar is condensed with various options";
                Group 33: the same layout on a phone and a computer, and less
                clutter on small screens). Both are places, so they are in All
                places on the Path, and Family is a Quick Link for parents. */}
            <InfoModeButton />
            <VoiceNavigation />

            {/* Goal 8: feedback to the team. From tablets up; on a phone the bar
                keeps one row, and Settings has it at the top. */}
            <FeedbackButton
              className={`${ITEM} hidden sm:flex text-slate-600 hover:text-slate-900 hover:bg-white/40`}
              label={t('nav.feedback')}
              iconClassName={ICON}
            />

            <Link
              href="/profile/settings"
              className={`${ITEM} text-slate-600 hover:text-slate-900 hover:bg-white/40`}
              title="Settings"
              data-info="Opens Settings, where you can change the language, how much of the app you see, colours, and where things sit on the screen."
            >
              <Settings className={ICON} aria-hidden="true" />
              <span>{t('nav.settings')}</span>
            </Link>

            <button
              onClick={logout}
              aria-label={t('nav.logout')}
              data-info="Signs you out of this account without deleting your saved progress."
              className={`${ITEM} text-slate-600 hover:text-slate-900 hover:bg-white/40`}
            >
              <LogOut className={ICON} aria-hidden="true" />
              <span>{t('nav.logout')}</span>
            </button>
          </div>
        </div>
      </div>
    </nav>
  )
}
