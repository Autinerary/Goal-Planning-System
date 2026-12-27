'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Check, Copy } from 'lucide-react'
import { useLanguage } from '@/components/layout/Language'
import { nextSteps } from '@/lib/search/nextSteps'
import type { Need } from '@/lib/search/support'

/** What to do when the directory doesn't have it: one message to send, other
 * places to look, people online, and someone to talk to now. */
export default function NextSteps({ needs, country, region, kind }: { needs: readonly Need[]; country?: string | null; region?: string | null; kind?: string }) {
  const { t } = useLanguage()
  const [copied, setCopied] = useState(false)
  const { message, directories, groups } = nextSteps(needs, { country, region }, kind)
  const links = (items: typeof directories) => (
    <ul className="mt-1 space-y-2">
      {items.map((d) => (
        <li key={d.url}>
          <a className="font-bold text-indigo-800 underline underline-offset-2" href={d.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
            {d.name}<span className="sr-only"> {t('(opens in a new tab)')}</span>
          </a>
          <span className="block text-slate-700" lang="en">{d.note}</span>
        </li>
      ))}
    </ul>
  )
  return (
    <section aria-labelledby="next-steps" className="hub-sheet mt-6 p-4 sm:p-5">
      <h2 id="next-steps" className="text-xl font-bold text-slate-900">{t('What you can do next')}</h2>
      <ol className="mt-3 space-y-5 text-slate-800">
        {message && <li>
          <h3 className="font-bold">{t('Send this to one place')}</h3>
          <p className="mt-1 rounded-lg border border-slate-200 bg-slate-50 p-3" lang="en" translate="no">{message}</p>
          <button type="button" className="hub-action mt-2 inline-flex items-center gap-2 px-3 text-sm"
            onClick={() => void navigator.clipboard?.writeText(message).then(() => setCopied(true), () => {})}>
            {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
            <span role="status">{copied ? t('Copied') : t('Copy message')}</span>
          </button>
        </li>}
        {directories.length > 0 && (
          <li>
            <h3 className="font-bold">{t('Other places to look')}</h3>
            {links(directories)}
            <p className="mt-2 text-sm text-slate-700">{t('These are other websites. We don’t run them, so check each listing with the provider.')}</p>
          </li>
        )}
        {groups.length > 0 && (
          <li>
            <h3 className="font-bold">{t('Meet people online')}</h3>
            {links(groups)}
          </li>
        )}
        <li>
          <h3 className="font-bold">{t('Need to talk to someone now?')}</h3>
          <Link href="/help" className="font-bold text-indigo-800 underline underline-offset-2">{t('Help right now')}</Link>
        </li>
      </ol>
    </section>
  )
}
