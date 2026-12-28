'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ExternalLink } from 'lucide-react'
import { birthDateState, isAdult } from '@/lib/age'
import { fetchWithTimeout } from '@/lib/backendTimeout'
import { childsAccount } from '@/lib/childAccount'
import type { Story } from '@/lib/experiences'
import { FEWEST, NO_CHOICES, NONE_YET, NOT_CHECKED, sharedLine } from '@/lib/mix'
import { goHubHref } from '@/lib/serviceHub'
import { useAuth } from '../context/AuthContext'

/**
 * “People with your mix”, beside the next step on the Path (the team, 27 December 2026): what helped people who saved
 * some of the same private norms, from real stories a person approved. Three or more, or it says there aren't.
 *
 * For signed-in adults, as in Path Market. Which norms were compared is never said here: someone may be looking over
 * your shoulder. What people wrote stays as they wrote it, out of the translations and out of any AI.
 */
type Answer = { needsChoices: boolean; shared: number; stories: Story[]; /** What to search for, for each story. */ near: (string | null)[]; /** Where their own story is. */ mine: string | null }

const link = 'inline-flex min-h-[44px] items-center gap-1 font-bold text-indigo-800 underline underline-offset-2'
const button = 'plan-action mt-3'

export default function PeopleWithYourMix() {
  const { supabaseUser: user } = useAuth()
  if (!user || user.is_anonymous || user.app_metadata?.provider === 'anonymous' || childsAccount(user)) return null
  if (isAdult(user.app_metadata?.date_of_birth)) return <Mix key={user.id} owner={user.id} />
  if (birthDateState(user) !== 'missing') return null
  return <Frame>
    <p>This card can show what helped people who share your private norms. Their stories are for adults, so add your date of birth first.</p>
    <Link className={button} href="/profile/settings#birth-date">Add my date of birth</Link>
  </Frame>
}

function Frame({ children, busy, stories }: { children: React.ReactNode; busy?: boolean; /** Tall: Quick links go beside it too (path.css). */ stories?: boolean }) {
  return <section aria-labelledby="mix-heading" aria-busy={busy} data-stories={stories} data-no-i18n="true" translate="no" data-phrases className="path-mix surface rounded-2xl text-slate-700">
    <h2 id="mix-heading" className="mb-2 text-lg font-bold text-slate-900">People with your mix</h2>
    {children}
  </section>
}

function isAnswer(data: any, owner: string): data is Answer {
  return data?.owner === owner && typeof data.needsChoices === 'boolean' && typeof data.shared === 'number' && Array.isArray(data.near) && Array.isArray(data.stories) &&
    (!data.stories.length || data.stories.length >= FEWEST) && data.stories.every((s: any) => typeof s?.goal === 'string' && typeof s.helped === 'string' && typeof s.firstStep === 'string')
}

function Mix({ owner }: { owner: string }) {
  const [answer, setAnswer] = useState<Answer | null>() // null: it couldn't be checked, which is never “nobody”
  const [tries, setTries] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setAnswer(undefined)
    fetchWithTimeout('/api/path-experiences', {
      method: 'POST', signal: controller.signal, credentials: 'include', cache: 'no-store', redirect: 'error',
      headers: { 'Content-Type': 'application/json', 'x-hurtle-owner': owner }, body: JSON.stringify({ action: 'mix' }),
    }).then(async (response) => {
      const data = response.ok ? await response.json() : null
      if (!isAnswer(data, owner)) throw Error()
      if (!controller.signal.aborted) setAnswer(data)
    }).catch(() => { if (!controller.signal.aborted) setAnswer(null) })
    return () => controller.abort()
  }, [owner, tries])

  return <MixCard answer={answer} retry={() => setTries(tries + 1)} />
}

export function MixCard({ answer, retry }: { answer?: Answer | null; retry: () => void }) {
  if (answer === undefined) return <Frame busy><p role="status">Checking for stories…</p></Frame>
  if (!answer) return <Frame>
    <p role="alert">{NOT_CHECKED}</p>
    <button type="button" className={button} onClick={retry}>Try again</button>
  </Frame>
  if (answer.needsChoices) return <Frame>
    <p>{NO_CHOICES} They’re never sent to AI.</p>
    <Link className={button} href="/profile/settings#private-norms">Choose private norms</Link>
  </Frame>
  if (!answer.stories.length) return <Frame>
    <p>{NONE_YET}</p>
    {answer.mine === 'pending' ? <p className="mt-2">Yours is waiting for a person to check it.</p>
      : answer.mine === 'approved' ? <p className="mt-2">Yours is approved. Thank you for sharing it.</p>
      : <>
        <p className="mt-2">{answer.mine ? 'Yours wasn’t approved. You can change it and send it again.' : 'Yours could be the first.'}</p>
        <Link className={button} href="/path-market?stories=share">{answer.mine ? 'Edit my story' : 'Share the first one'}</Link>
      </>}
  </Frame>
  return <Frame stories>
    <p>{sharedLine(answer.shared)}</p>
    <ul className="path-mix-stories mt-3">
      {answer.stories.slice(0, FEWEST).map((story, i) => <li key={i} className="min-w-0 border-t border-slate-200 pt-3">
        <h3 id={`mix-${i}`} translate="no" dir="auto" className="font-bold text-slate-900">{story.goal}</h3>
        <p className="mt-1 text-sm font-semibold text-slate-900">What helped</p>
        <p translate="no" dir="auto" className="line-clamp-4">{story.helped}</p>
        {answer.near[i] && <a className={link} aria-describedby={`mix-${i}`} target="_blank" rel="noopener noreferrer"
          href={goHubHref(`/search?${new URLSearchParams({ q: answer.near[i]! })}`)}>
          Find this near you <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span className="sr-only"> (opens ResourceHub in a new tab)</span>
        </a>}
      </li>)}
    </ul>
    <p className="mt-2 border-t border-slate-200 pt-3 text-sm">Real stories, each checked by a person. What helped them may not help you.</p>
    <Link className={link} href="/path-market?stories=mix">Read their full stories</Link>
  </Frame>
}
