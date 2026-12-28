'use client'

import { useState } from 'react'
import type { NextMove } from '@/lib/chatLookup'

/** In a chat, when few or no listings fit: one message to send, other places
 * to look, and someone to talk to now. Kept identical in both apps. */
export default function ChatNext({ next, t }: { next: NextMove; t: (text: string) => string }) {
  const [copied, setCopied] = useState(false)
  const { message } = next
  const places = (links: NextMove['links']) => <ul className="space-y-1">
    {links.map((l) => (
      <li key={l.url}>
        <a className="inline-block min-h-[32px] py-1 font-semibold underline" href={l.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
          <span data-no-i18n="true">{l.name}</span><span className="sr-only"> {t('(opens in a new tab)')}</span>
        </a>
        <span className="block">{t(l.note)}</span>
      </li>
    ))}
  </ul>
  return (
    <div className="mt-2 w-full space-y-3 rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-900">
      {message && <div>
        <strong>{t('Send this to one place')}</strong>
        <p className="mt-1 rounded bg-slate-100 p-2" lang="en" translate="no">{message}</p>
        <button type="button" className="mt-1 min-h-[44px] font-semibold underline"
          onClick={() => void navigator.clipboard?.writeText(message).then(() => setCopied(true), () => {})}>
          <span role="status">{copied ? t('Copied') : t('Copy message')}</span>
        </button>
      </div>}
      {next.links.length > 0 && <div>
        <strong>{t('Other places to look')}</strong>
        {places(next.links.slice(0, 3))}
        {/* The rest of what the search page lists, one tap away. */}
        {next.links.length > 3 && <details>
          <summary className="min-h-[44px] cursor-pointer py-3 font-semibold underline">{t('More places to look')}</summary>
          {places(next.links.slice(3))}
        </details>}
      </div>}
      <p>{t('Need to talk to someone now?')} <a className="inline-block min-h-[32px] py-1 font-semibold underline" href="/help#talk-now">{t('Help right now')}</a></p>
    </div>
  )
}
