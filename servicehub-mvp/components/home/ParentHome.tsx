'use client'

import Link from 'next/link'
import { useLanguage } from '@/components/layout/Language'
import { Search, BookOpen, MessagesSquare, ArrowRight } from 'lucide-react'
import FieldGuide, { paper } from '@/components/ui/FieldGuide'
import type { Picture } from '@/lib/images/listing'
import ForYou from '@/components/home/ForYou'
import SafePrivate from '@/components/home/SafePrivate'
import ViewSwitch from '@/components/layout/ViewSwitch'
import { PARENT_MORE, PARENT_NEEDS } from '@/lib/parentView'
import { APP_URL } from '@/lib/appSignIn'

const NEED_ART: Record<string, Picture> = {
  assessment: 'notes', school: 'school', therapy: 'care',
  funding: 'wallet', parents: 'talk', respite: 'rest',
}

/**
 * ResourceHub's home page in the parent view (lib/parentView.ts): one search,
 * six things parents come for, places matched to what they told setup, the
 * starter kits and other parents, and how we keep a family's information.
 * Everything else on the usual home page (the complete directory, the rating lists,
 * the shop) is one button away: "Show all of ResourceHub".
 *
 * The team, December 2026: a "Simplified View (mainly for Parents)" here as
 * in the app, with Neurture's short, calm pages as the guide.
 */
export default function ParentHome({ userName, shortWaits }: { userName: string; shortWaits: number }) {
  const { t } = useLanguage()
  const more = [...PARENT_MORE, ...(shortWaits > 0 ? [{ label: 'Short waits', href: '/search?wait=short' }] : [])]
  return (
    <div data-parent-home className="[overflow-wrap:anywhere]">
      <div className="discovery">
        <div className="mx-auto max-w-5xl px-3 py-5 sm:px-6 sm:py-8 lg:px-8">
          <header className="mb-4 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="font-bold text-indigo-800">{t('Welcome,')} <bdi translate="no">{userName}</bdi></p>
              <h1 id="parent-home-heading" className="hub-heading mt-1 text-[clamp(1.875rem,4.4vw,3.25rem)] leading-[1.08] tracking-tight text-indigo-950">{t('Find help for your family')}</h1>
            </div>
            <FieldGuide picture="family" className="keep-colors w-[22%] max-w-36 shrink-0" />
          </header>
          <form action="/search" method="get" role="search" className="flex gap-2">
            <label htmlFor="parent-search" className="sr-only">
              {t('Search: say what you need')}
            </label>
            <input type="hidden" name="ai" value="1" />
            <input
              id="parent-search"
              type="search"
              name="q"
              placeholder={t('Quiet pool nearby')}
              className="hub-input flex-1"
            />
            <button
              type="submit"
              className="hub-action max-sm:px-3"
            >
              <Search size={18} aria-hidden="true" className="hidden sm:inline" />
              {t('Search')}
            </button>
          </form>
          <section aria-labelledby="parent-needs-heading" className="mt-5">
            <h2 id="parent-needs-heading" className="text-lg font-bold text-indigo-950">{t('Where would you like to start?')}</h2>
            <ul className="mt-3 grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-3">
              {PARENT_NEEDS.map((need) => {
                const picture = NEED_ART[need.id] || 'map'
                return (
                  <li key={need.id}>
                    <Link href={need.href} className="guide-tile h-full hover:underline" style={{ backgroundColor: paper[picture] }}>
                      <FieldGuide picture={picture} className="guide-icon keep-colors" />
                      <strong>{t(need.label)}</strong>
                      <span className="sr-only">: {t(need.hint)}</span>
                    </Link>
                  </li>
                )
              })}
            </ul>
            <nav className="mt-2 flex flex-wrap gap-x-5 text-sm" aria-label={t('More family support')}>
              {more.map((m) => (
                <Link key={m.href} href={m.href} className="inline-flex items-center font-bold text-indigo-800 underline underline-offset-4">{t(m.label)}</Link>
              ))}
            </nav>
          </section>
        </div>
      </div>

      <div className="mx-auto max-w-5xl space-y-6 px-3 py-6 sm:px-6 lg:px-8">
        {/* Places matched to the topic and needs from setup (components/home/ForYou). */}
        <ForYou />

        <section aria-labelledby="parent-more-heading">
          <h2 id="parent-more-heading" className="text-xl font-bold text-gray-900">
            {t('Guides and other parents')}
          </h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <a
              href={`${APP_URL}/kits`}
              className="flex items-start gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm transition-colors hover:border-blue-400 hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <BookOpen className="mt-0.5 h-6 w-6 shrink-0 text-blue-700" aria-hidden="true" />
              <span>
                <span className="block font-semibold text-gray-900">{t('Starter kits')}</span>
                <span className="block text-sm text-gray-700">{t('Prepare questions anywhere or choose a local guide.')}</span>
              </span>
            </a>
            <Link
              href="/community"
              className="flex items-start gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm transition-colors hover:border-blue-400 hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <MessagesSquare className="mt-0.5 h-6 w-6 shrink-0 text-blue-700" aria-hidden="true" />
              <span>
                <span className="block font-semibold text-gray-900">{t('Ask other parents')}</span>
                <span className="block text-sm text-gray-700">{t('Visit Tidbits for community Q&A.')}</span>
              </span>
            </Link>
          </div>
        </section>

        <SafePrivate />

        <section aria-label={t('Parent view')} className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-gray-700">{t('Parent view · Switch back any time.')}</p>
          <ViewSwitch
            to="all"
            info={t('Shows everything in ResourceHub. You can come back to the parent view from the top bar.')}
            className="inline-flex min-h-[2.75rem] items-center gap-2 rounded-lg border border-indigo-700 bg-white px-4 font-semibold text-indigo-800 hover:bg-indigo-50 disabled:opacity-60"
          >
            {t('Show all of ResourceHub')}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </ViewSwitch>
        </section>
      </div>
    </div>
  )
}
