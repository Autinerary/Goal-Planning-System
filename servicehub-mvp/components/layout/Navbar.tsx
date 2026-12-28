'use client'

import { Suspense, useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { ArrowLeft, FolderKanban, Handshake, Map as MapIcon, Menu, MessagesSquare, Palette, PlusCircle, Search, Shield, ShoppingBag, Star } from 'lucide-react'
import { useAuth } from '@/lib/auth/AuthContext'
import AuthButton from '@/components/auth/AuthButton'
import NotificationBell from '@/components/notifications/NotificationBell'
import InfoModeButton from './InfoModeButton'
import { LanguagePicker, useLanguage } from './Language'
import MobileNav from './MobileNav'
import ViewSwitch from './ViewSwitch'

/** The two presentations share routes, active states and parent-view rules. */
function Destinations({ signedIn, isAdmin, onClose }: { signedIn: boolean; isAdmin: boolean; onClose?: () => void }) {
  const path = usePathname()
  const { t } = useLanguage()
  const links = [
    { href: '/search-all', label: 'Search', Icon: Search, info: 'Search everything at once: services, products and Tidbits.' },
    { href: '/search', label: 'Services', parent: 'Services', Icon: Handshake, info: 'Find services near you, with filters for norms, cost, waits and more.' },
    { href: '/shop', label: 'Shop', Icon: ShoppingBag, info: 'Products, with filters like tagless, fragrance-free and quiet.' },
    { href: '/community', label: 'Tidbits', parent: 'Ask other parents', Icon: MessagesSquare, info: 'Tidbits: short pieces and questions from people who have been there.' },
    { href: '/visuals', label: 'Visuals', Icon: Palette, info: 'Real art by people in the community. No AI-generated art.' },
    ...(signedIn ? [{ href: '/my-resources', label: onClose ? 'Resource Manager' : 'Saved', parent: 'Saved', Icon: FolderKanban, info: 'Your saved services, and the team you are building.' }] : []),
    { href: '/help-us-rate', label: onClose ? 'Rate resources' : 'Rate', Icon: Star, info: 'Rate services you have used, so others can choose well.' },
    ...(isAdmin ? [{ href: '/admin', label: 'Admin', parent: 'Admin', Icon: Shield, info: 'Admin dashboard.' }] : []),
  ]
  return (
    <>
      {links.map(({ href, label, parent, Icon, info }) => {
        const active = path === href || path?.startsWith(`${href}/`) || (href === '/search' && path?.startsWith('/resources/') && path !== '/resources/new')
        return (
          <Link key={href} href={href} onClick={onClose} data-info={t(info)} aria-current={active ? 'page' : undefined}
            className={`hub-nav-link ${parent ? '' : 'parent-hide'}`}>
            {onClose && <Icon size={20} aria-hidden="true" />}
            {parent && parent !== label
              ? <><span className="parent-hide">{t(label)}</span><span className="parent-only">{t(parent)}</span></>
              : t(label)}
          </Link>
        )
      })}
    </>
  )
}

function NavbarInner() {
  const { user } = useAuth()
  const { t } = useLanguage()
  const searchParams = useSearchParams()
  const [isAdmin, setIsAdmin] = useState(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  const goalPlanningBase = process.env.NEXT_PUBLIC_GOAL_PLANNING_URL || 'http://localhost:3000'
  const fromHareWorld = searchParams?.get('from') === 'hare-world'
  const backHref = fromHareWorld ? `${goalPlanningBase}/pit-stop?tab=haveworld` : `${goalPlanningBase}/path`
  const backLabel = fromHareWorld ? t('Back to Hare World') : t('My plan in Hurtle')
  const handleCloseMenu = useCallback(() => setMobileMenuOpen(false), [])

  useEffect(() => {
    async function checkAdmin() {
      if (!user) {
        setIsAdmin(false)
        return
      }
      try {
        const response = await fetch('/api/admin/check')
        if (response.ok) {
          const data = await response.json()
          setIsAdmin(data.isAdmin || false)
        }
      } catch (error) {
        setIsAdmin(false)
      }
    }
    checkAdmin()
  }, [user])

  return (
    <nav className="sticky top-0 z-50 border-b border-slate-200 bg-white" aria-label={t('Main navigation')}>
      <div className="hub-shell hub-topbar flex min-h-16 flex-wrap items-center justify-between gap-2 py-1.5">
        <Link href="/" className="flex shrink-0 items-center gap-2 text-slate-800" aria-label={t('ResourceHub Home')}>
          <svg className="h-8 w-8 text-indigo-800 sm:h-9 sm:w-9" viewBox="0 0 40 40" fill="none" aria-hidden="true">
            <path fill="currentColor" d="M2 9l12-5 12 5 12-5v27l-12 5-12-5-12 5z" />
            <path stroke="white" strokeOpacity=".45" strokeWidth="1.5" d="M14 5v26M26 9v26" />
            <path fill="white" d="M20 9a8 8 0 0 0-8 8c0 5 8 13 8 13s8-8 8-13a8 8 0 0 0-8-8Z" />
            <circle cx="20" cy="17" r="3.5" fill="currentColor" />
          </svg>
          <span className="hub-wordmark text-xl font-bold leading-none tracking-tight">ResourceHub<span className="mt-0.5 hidden text-xs font-normal tracking-normal text-slate-600 sm:block">{t('by Autinerary')}</span></span>
        </Link>
        <div className="hub-rail hidden min-w-0 flex-wrap items-center xl:flex">
          <Destinations signedIn={!!user} isAdmin={isAdmin} />
        </div>
        <div className="flex flex-wrap items-center justify-end gap-0 sm:gap-1">
          {user && (
            <Link href="/resources/new" aria-label={t('Recommend a service')} title={t('Recommend a service')} data-info={t('Recommend a service ResourceHub should list.')} className="hub-recommend parent-hide hidden min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-lg px-2 text-sm font-bold text-indigo-800 hover:bg-indigo-50 xl:flex">
              <PlusCircle size={18} aria-hidden="true" /> <span>{t('Recommend')}</span>
            </Link>
          )}
          <a href={backHref} data-plan-link aria-label={backLabel} title={backLabel} data-info={t('Opens your plan in Autinerary.')}
            className={`${user ? 'inline-flex' : 'hidden xl:inline-flex'} items-center justify-center gap-1.5 rounded-lg bg-indigo-50 px-2 text-sm font-bold text-indigo-800 hover:bg-indigo-100`}>
            <MapIcon size={19} aria-hidden="true" className="xl:hidden" />
            <ArrowLeft size={16} aria-hidden="true" className="hidden xl:block" />
            <span className="hidden sm:inline">{fromHareWorld ? 'Hare World' : t('My plan')}</span>
          </a>
          {user && (
            <>
              <ViewSwitch to="all" info={t('Shows everything in ResourceHub: the shop, rating lists, art and more.')} className="parent-only hidden items-center rounded-lg px-2 text-sm font-bold text-slate-700 hover:bg-slate-100 xl:flex">{t('Show all')}</ViewSwitch>
              <ViewSwitch to="parent" info={t('Back to the shorter ResourceHub for parents.')} className="all-only hidden items-center rounded-lg px-2 text-sm font-bold text-indigo-800 hover:bg-indigo-50 xl:flex">{t('Parent view')}</ViewSwitch>
            </>
          )}
          <InfoModeButton />
          {user && <div className="hidden xl:block"><NotificationBell userId={user.id} /></div>}
          <AuthButton className="hub-account" />
          <button type="button" className="inline-flex items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 xl:hidden"
            aria-label={t('Open menu')} aria-expanded={mobileMenuOpen} aria-controls="mobile-navigation" aria-haspopup="dialog" onClick={() => setMobileMenuOpen(true)}>
            <Menu size={22} aria-hidden="true" />
          </button>
        </div>
      </div>
      <MobileNav isOpen={mobileMenuOpen} onClose={handleCloseMenu} backHref={backHref} backLabel={backLabel}>
        <Destinations signedIn={!!user} isAdmin={isAdmin} onClose={handleCloseMenu} />
      </MobileNav>
    </nav>
  )
}

export default function Navbar() {
  const { t } = useLanguage()
  return (
    <>
      {/* Public even while the account and route are loading. Keep the sticky row compact. */}
      <nav aria-label={t('Language and help')} data-info-exempt="true" className="border-b border-slate-200 bg-indigo-50">
        <div className="hub-shell flex flex-wrap items-center gap-x-3 gap-y-1 py-1 text-sm">
          <LanguagePicker />
          <Link href="/help#talk-now" prefetch={false} className="ml-auto inline-flex items-center font-bold text-indigo-800 underline underline-offset-4">
            {t('Help right now')}
          </Link>
        </div>
      </nav>
      <Suspense fallback={<nav className="h-16 border-b border-gray-200 bg-white" aria-hidden="true" />}>
        <NavbarInner />
      </Suspense>
    </>
  )
}