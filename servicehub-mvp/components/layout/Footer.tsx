'use client'

import Link from 'next/link'
import { openCookieSettings } from '@/lib/consent'
import FeedbackLink from './FeedbackLink'
import { useLanguage } from './Language'
import ListenButton from './ListenButton'
import PositiveNote from './PositiveNote'

export default function Footer() {
  const { t } = useLanguage()
  const currentYear = new Date().getFullYear()

  return (
    <>
    {/* Listening and a note for today, on every page (the planning note, October 2026, Goals 10 and 11). */}
    <aside aria-label={t('Listen, and a note for today')} className="border-t border-gray-200 bg-white py-3">
      <div className="hub-shell flex flex-wrap items-center justify-between gap-3">
        <PositiveNote />
        <ListenButton label={t('Listen to this page')} />
      </div>
    </aside>
    <footer className="bg-indigo-950 text-slate-200 [&_a:focus-visible]:outline-white [&_button:focus-visible]:outline-white" role="contentinfo">
      <div className="hub-shell py-9">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
          {/* About */}
          <div className="col-span-1 md:col-span-2">
            <h3 className="text-white text-lg font-semibold mb-4">ResourceHub</h3>
            <p className="mb-4 max-w-md leading-relaxed">
              {t('Places, services and products for neurodivergent people and the people who support them.')}{' '}
              {t('See how people with different experiences rated each resource.')}
            </p>
            <p className="text-sm text-slate-300">
              © {currentYear} Autinerary Corp., Ontario, Canada. {t('All rights reserved.')}
            </p>
          </div>

          {/* Quick Links */}
          <div>
            <h4 className="text-white text-sm font-semibold mb-4">{t('Quick Links')}</h4>
            <ul className="space-y-2 text-sm">
              <li>
                <Link
                  href="/search"
                  className="hover:text-white transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 rounded"
                >
                  {t('Search Resources')}
                </Link>
              </li>
              <li>
                <Link
                  href="/resources/new"
                  className="hover:text-white transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 rounded"
                >
                  {t('Recommend Resource')}
                </Link>
              </li>
              <li>
                <Link
                  href="/campus"
                  className="hover:text-white transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 rounded"
                >
                  {t('Near a college or university')}
                </Link>
              </li>
            </ul>
          </div>

          {/* Support */}
          <div>
            <h4 className="text-white text-sm font-semibold mb-4">{t('Support')}</h4>
            <ul className="space-y-2 text-sm">
              <li>
                <Link href="/help#talk-now" prefetch={false} data-info-exempt="true" className="font-bold underline underline-offset-4 hover:text-white">
                  {t('Help right now')}
                </Link>
              </li>
              <li>
                <a
                  href="mailto:aayush@autinerary.ca"
                  className="hover:text-white transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 rounded"
                >
                  {t('Contact us')}
                </a>
              </li>
              <li>
                <FeedbackLink className="hover:text-white transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 rounded">{t('Send feedback')}</FeedbackLink>
              </li>
              <li>
                <Link
                  href="/privacy"
                  className="hover:text-white transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 rounded"
                >
                  {t('Privacy Policy')}
                </Link>
              </li>
              <li>
                <Link
                  href="/terms"
                  className="hover:text-white transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 rounded"
                >
                  {t('Terms and Conditions')}
                </Link>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Bar: the rest of the policies, and the cookie settings (lib/consent.ts). */}
        <div className="mt-6 border-t border-white/25 pt-6">
          <ul className="flex flex-wrap justify-center gap-x-4 gap-y-2 text-sm">
            {[['/about', 'About and contact'], ['/cookies', 'Cookies'], ['/refunds', 'Refunds'], ['/delete-my-data', 'Delete my data'], ['/credits', 'Credits and licences']].map(([href, label]) => (
              <li key={href}>
                <Link href={href} className="hover:text-white underline underline-offset-2 transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 rounded">
                  {t(label)}
                </Link>
              </li>
            ))}
            <li>
              <button type="button" onClick={openCookieSettings} className="hover:text-white underline underline-offset-2 transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 rounded">
                {t('Cookie settings')}
              </button>
            </li>
          </ul>
        </div>
      </div>
    </footer>
    </>
  )
}
