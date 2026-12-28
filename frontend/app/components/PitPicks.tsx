'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import type { Picks } from '@/lib/pitPicks'
import { goHubHref } from '@/lib/serviceHub'
import { useAuth } from '../context/AuthContext'

export type PitAnswer = Picks & { owner: string; plan: boolean }
const link = 'inline-flex min-h-[44px] items-center gap-1 font-semibold text-slate-900 underline underline-offset-2'

/** The Pit Stop's shelf: ResourceHub listings matched to the person's plan, each with why (lib/pitPicks.ts). */
export default function PitPicks({ query, onPicks }: { query: string; onPicks?: (answer: PitAnswer | null) => void }) {
  const { supabaseUser: user } = useAuth()
  const owner = user && !user.is_anonymous ? user.id : null
  const [answer, setAnswer] = useState<PitAnswer | null>()
  const [tries, setTries] = useState(0)
  const retry = useCallback(() => setTries((n) => n + 1), [])

  useEffect(() => {
    if (!owner) return
    const controller = new AbortController()
    setAnswer(undefined)
    fetch('/api/pit-stop', { credentials: 'include', cache: 'no-store', signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: PitAnswer | null) => {
        if (controller.signal.aborted) return
        const mine = data && data.owner === owner && Array.isArray(data.picks) ? data : null
        setAnswer(mine)
        onPicks?.(mine)
      })
      .catch(() => { if (!controller.signal.aborted) setAnswer(null) })
    return () => controller.abort()
  }, [owner, tries, onPicks])

  return <Shelf signedIn={Boolean(owner)} answer={answer} query={query} retry={retry} />
}

export function Shelf({ signedIn, answer, query, retry }: { signedIn: boolean; answer: PitAnswer | null | undefined; query: string; retry: () => void }) {
  const search = <a className={link} href={goHubHref('/search')} target="_blank" rel="noopener noreferrer">
    Search ResourceHub <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span className="sr-only"> (opens ResourceHub in a new tab)</span>
  </a>
  const q = query.trim().toLowerCase()
  const picks = answer?.picks.filter((p) => !q || p.name.toLowerCase().includes(q)) ?? []
  return (
    <section aria-labelledby="pit-picks" className="rounded-2xl border border-purple-200 bg-white p-6 text-slate-900 shadow-sm" data-phrases>
      <h3 id="pit-picks" className="mb-1 text-lg font-bold">{answer?.picks.length ? 'Matched to your plan' : 'Your shelf'}</h3>
      {!signedIn ? <><p className="text-sm">Sign in to see listings matched to your plan.</p>{search}</>
        : answer === undefined ? <p className="text-sm" role="status">Checking ResourceHub…</p>
        : answer === null ? <div className="text-sm"><p role="status">We couldn’t check ResourceHub just now.</p><button type="button" className={link} onClick={retry}>Try again</button></div>
        : !answer.basis.length ? <><p className="text-sm">{answer.plan ? 'Your plan doesn’t say what gets in your way, so nothing here is matched to you yet.' : 'You don’t have a plan yet, so nothing here is matched to you.'}</p>{search}</>
        : !answer.picks.length ? <><p className="text-sm">Nothing in ResourceHub mentions what your plan lists yet. That doesn’t mean there’s no help.</p>{search}</>
        : <>
          <p className="mb-3 text-sm text-slate-600">From ResourceHub. Each one mentions something your plan lists. Check cost and fit before you go.</p>
          {!picks.length && <p className="text-sm italic text-slate-600">Nothing here matches “{query.trim()}”.</p>}
          <ul className="grid gap-3 md:grid-cols-2">
            {picks.map((p) => (
              <li key={p.id} className="min-w-0 rounded-xl border-2 border-slate-200 p-3 text-sm">
                <a className={`${link} break-words`} href={goHubHref(p.kind === 'product' ? `/shop/${p.id}` : `/resources/${p.id}`)} target="_blank" rel="noopener noreferrer">
                  <span data-no-i18n="true">{p.name}</span><span className="sr-only"> (opens ResourceHub in a new tab)</span>
                </a>
                {p.mentions.length > 0 && <p><span>Mentions:</span> {p.mentions.map((m, i) => <span key={m}>{i > 0 && ', '}<span>{m}</span></span>)}</p>}
                <p className="text-slate-600">
                  {p.kind === 'product' ? <span>Shop item</span> : p.online ? <span>Online</span> : p.wide ? <span>Across the province or Canada</span> : p.town ? <><span>In</span> <span data-no-i18n="true">{p.town}</span></> : null}
                  {' · '}<span>{p.cost}</span>
                </p>
              </li>
            ))}
          </ul>
          {search}
        </>}
    </section>
  )
}
