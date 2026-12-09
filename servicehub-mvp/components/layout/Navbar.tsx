'use client'

import { useState, useEffect, useCallback, Suspense } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useAuth } from '@/lib/auth/AuthContext'
import AuthButton from '@/components/auth/AuthButton'
import MobileNav from './MobileNav'
import { Search, Home, User, Shield, Menu, ArrowLeft, Sparkles, ShoppingBag, Handshake, FolderKanban, PlusCircle, Star, Palette } from 'lucide-react'
import NotificationBell from '@/components/notifications/NotificationBell'
import InfoModeButton from './InfoModeButton'

function NavbarInner() {
  const { user } = useAuth()
  const searchParams = useSearchParams()
  const [isAdmin, setIsAdmin] = useState(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  // Where did the user come from? Determines the back-link target/label.
  const goalPlanningBase = process.env.NEXT_PUBLIC_GOAL_PLANNING_URL || 'http://localhost:3000'
  const from = searchParams?.get('from') ?? null
  const backHref = from === 'hare-world'
    ? `${goalPlanningBase}/pit-stop?tab=haveworld`
    : `${goalPlanningBase}/path`
  const backLabel = from === 'hare-world' ? 'Back to Hare World' : 'My Journey'
  
  // Memoize the close handler to prevent unnecessary re-renders
  const handleCloseMenu = useCallback(() => {
    setMobileMenuOpen(false)
  }, [])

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

  const ITEM = 'flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-all'

  return (
    <nav className="sticky top-0 z-50 bg-white/90 backdrop-blur-sm shadow-sm border-b border-slate-200" role="navigation" aria-label="Main navigation">
      <div className="max-w-7xl mx-auto px-3 sm:px-4">
        <div className="flex justify-between items-center h-16 gap-2">

          {/* Logo */}
          <Link href="/" className="flex items-center gap-2 shrink-0" aria-label="ResourceHub Home">
            <div className="w-8 h-8 bg-indigo-600 hover:bg-indigo-700 rounded-lg flex items-center justify-center transition-colors">
              <span className="font-bold text-sm text-white" aria-hidden="true">R</span>
            </div>
            <span className="font-bold text-lg text-slate-800 hidden sm:block">ResourceHub</span>
          </Link>

          {/* Nav links — desktop */}
          <div className="hidden md:flex items-center gap-1">
            <Link href="/search-all" data-info="Search everything at once: services, products and Tidbits." className={`${ITEM} text-slate-600 hover:text-slate-900 hover:bg-slate-100`}>
              <Search className="w-4 h-4" aria-hidden="true" />
              Search
            </Link>
            <Link href="/search" data-info="Find services near you, with filters for norms, cost, waits and more." className={`${ITEM} text-slate-600 hover:text-slate-900 hover:bg-slate-100`}>
              <Handshake className="w-4 h-4" aria-hidden="true" />
              Services
            </Link>
            <Link href="/shop" data-info="Products people recommend." className={`${ITEM} text-slate-600 hover:text-slate-900 hover:bg-slate-100`}>
              <ShoppingBag className="w-4 h-4" aria-hidden="true" />
              Shop
            </Link>
            <Link href="/community" data-info="Tidbits: short pieces and questions from people who have been there." className={`${ITEM} text-slate-600 hover:text-slate-900 hover:bg-slate-100`}>
              <Sparkles className="w-4 h-4" aria-hidden="true" />
              Tidbits
            </Link>
            <Link href="/visuals" data-info="Real art by people in the community. No AI-generated art." className={`${ITEM} text-slate-600 hover:text-slate-900 hover:bg-slate-100`}>
              <Palette className="w-4 h-4" aria-hidden="true" />
              Visuals
            </Link>
            {/* Resource Manager and Recommend: signed in only, as before 4 Dec 2026. Shown signed out,
                they only led to sign-in, and pushed Sign in past the edge of a 1280 px screen. */}
            {user && (
              <Link href="/my-resources" data-info="Your saved services, and the team you are building." className={`${ITEM} text-slate-600 hover:text-slate-900 hover:bg-slate-100`}>
                <FolderKanban className="w-4 h-4" aria-hidden="true" />
                Resource Manager
              </Link>
            )}
            <Link href="/help-us-rate" data-info="Rate services you have used, so others can choose well." className={`${ITEM} text-slate-600 hover:text-slate-900 hover:bg-slate-100`}>
              <Star className="w-4 h-4" aria-hidden="true" />
              Help us rate our resources!
            </Link>
            {isAdmin && (
              <Link href="/admin" className={`${ITEM} text-slate-600 hover:text-slate-900 hover:bg-slate-100`}>
                <Shield className="w-4 h-4" aria-hidden="true" />
                Admin
              </Link>
            )}
          </div>

          {/* Right side. Narrower gaps on phones, so the bar fits a 320 px screen (WCAG 1.4.10). */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {user && (
              <Link href="/resources/new" data-info="Recommend a service ResourceHub should list." className={`${ITEM} hidden md:flex text-white bg-indigo-600 hover:bg-indigo-700`}>
                <PlusCircle className="w-4 h-4" aria-hidden="true" />
                Recommend
              </Link>
            )}
            <a href={backHref} className={`${ITEM} hidden md:flex text-slate-600 hover:text-slate-900 hover:bg-slate-100`}>
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              {backLabel}
            </a>
            <InfoModeButton />
            {user && (
              <div className="hidden md:block">
                <NotificationBell userId={user.id} />
              </div>
            )}
            <AuthButton />
            <div className="md:hidden">
              <button
                type="button"
                onClick={(e) => { e.preventDefault(); e.stopPropagation(); setMobileMenuOpen(prev => !prev) }}
                className="inline-flex items-center justify-center p-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 min-w-[44px] min-h-[44px]"
                aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
                aria-expanded={mobileMenuOpen}
                aria-controls="mobile-navigation"
              >
                <Menu className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </div>

      <MobileNav
        isOpen={mobileMenuOpen}
        onClose={handleCloseMenu}
        isAdmin={isAdmin}
        backHref={backHref}
        backLabel={backLabel}
      />
    </nav>
  )
}

export default function Navbar() {
  // useSearchParams inside NavbarInner forces this whole tree to opt out of
  // static prerendering. The Suspense boundary is required by Next.js 14 so
  // the rest of the page can still prerender.
  return (
    <Suspense fallback={<nav className="bg-white shadow-sm border-b border-gray-200 h-16" aria-hidden="true" />}>
      <NavbarInner />
    </Suspense>
  )
}
