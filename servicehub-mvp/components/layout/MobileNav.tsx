'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Accessibility, ArrowLeft, Home, LayoutGrid, MessageSquareHeart, PlusCircle, Settings, X } from 'lucide-react'
import FeedbackLink from './FeedbackLink'
import { useLanguage } from './Language'
import ViewSwitch from './ViewSwitch'
import { useAuth } from '@/lib/auth/AuthContext'
import NotificationBell from '@/components/notifications/NotificationBell'

interface MobileNavProps {
  isOpen: boolean
  onClose: () => void
  backHref: string
  backLabel: string
  children: ReactNode
}

export default function MobileNav({ isOpen, onClose, backHref, backLabel, children }: MobileNavProps) {
  const { user } = useAuth()
  const { t } = useLanguage()
  const pathname = usePathname()
  const drawer = useRef<HTMLDialogElement>(null)

  useEffect(() => { onClose() }, [pathname, onClose])
  useEffect(() => {
    if (!isOpen || !drawer.current) return
    const dialog = drawer.current
    const overflow = document.body.style.overflow
    const desktop = window.matchMedia('(min-width: 1280px)')
    // Native modal focus handling follows which links are actually visible
    // (including the shorter parent menu). No delayed click interception.
    dialog.showModal()
    document.body.style.overflow = 'hidden'
    desktop.addEventListener('change', onClose)
    return () => {
      desktop.removeEventListener('change', onClose)
      document.body.style.overflow = overflow
      dialog.close()
    }
  }, [isOpen, onClose])

  return (
    <dialog id="mobile-navigation" ref={drawer} aria-labelledby="hub-menu-title" onCancel={onClose}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}
      className="hub-drawer fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-none w-96 max-w-[92vw] overflow-hidden bg-white p-0 text-slate-800 shadow-xl">
      {isOpen && (
        <div className="flex h-full flex-col">
          <header className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-2">
            <h2 id="hub-menu-title" className="text-lg font-bold">ResourceHub</h2>
            <button type="button" onClick={onClose} className="grid place-items-center rounded-lg hover:bg-slate-100" aria-label={t('Close menu')}>
              <X size={22} aria-hidden="true" />
            </button>
          </header>
          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain p-3 [overflow-wrap:anywhere]">
            <Link href="/" className="hub-nav-link" onClick={onClose} aria-current={pathname === '/' ? 'page' : undefined}><Home size={20} aria-hidden="true" />{t('Home')}</Link>
            <Link href="/help#talk-now" prefetch={false} data-info-exempt="true" className="hub-nav-link" onClick={onClose}><MessageSquareHeart size={20} aria-hidden="true" />{t('Help right now')}</Link>
            {children}
            {user && (
              <>
                <Link href="/resources/new" onClick={onClose} className="hub-nav-link parent-hide"><PlusCircle size={20} aria-hidden="true" />{t('Recommend a service')}</Link>
                <Link href="/community/settings" onClick={onClose} className="hub-nav-link parent-hide"><Settings size={20} aria-hidden="true" />{t('Tidbits settings')}</Link>
                <ViewSwitch to="all" onDone={onClose} className="hub-nav-link parent-only w-full text-left"><LayoutGrid size={20} aria-hidden="true" />{t('Show all of ResourceHub')}</ViewSwitch>
                <ViewSwitch to="parent" onDone={onClose} className="hub-nav-link all-only w-full text-left"><LayoutGrid size={20} aria-hidden="true" />{t('Parent view')}</ViewSwitch>
              </>
            )}
            <div className="border-t border-slate-200 pt-2">
              <Link href="/settings/accessibility" className="hub-nav-link" onClick={onClose}><Accessibility size={20} aria-hidden="true" />{t('Accessibility settings')}</Link>
              <FeedbackLink className="hub-nav-link"><MessageSquareHeart size={20} aria-hidden="true" />{t('Send feedback')}</FeedbackLink>
            </div>
            {user && (
              <div className="flex items-center gap-2 border-t border-slate-200 px-3 pt-3">
                <div className="min-w-0 flex-1 text-sm">
                  <p className="truncate font-bold">{user.email?.split('@')[0] || t('User')}</p>
                  <p className="truncate text-slate-600">{user.email}</p>
                </div>
                <NotificationBell userId={user.id} />
              </div>
            )}
          </div>
          <div className="shrink-0 border-t border-slate-200 p-4">
            <a className="hub-action w-full" href={backHref} onClick={onClose}><ArrowLeft size={18} aria-hidden="true" />{backLabel}</a>
          </div>
        </div>
      )}
    </dialog>
  )
}