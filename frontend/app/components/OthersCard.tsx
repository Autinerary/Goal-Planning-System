'use client'

import Link from 'next/link'
import { ExternalLink } from 'lucide-react'
import type { OthersAnswer } from '@/lib/othersAnswer'
import { goHubHref } from '@/lib/serviceHub'

const link = 'inline-flex min-h-[44px] items-center gap-1 font-semibold underline'

/**
 * Under a chat's answer about what worked for other people (lib/othersAnswer.ts): their stories, or one small step and
 * a free peer group. What people wrote stays as they wrote it.
 */
export default function OthersCard({ found }: { found: OthersAnswer }) {
  return (
    <div className="mt-2 w-full space-y-3 rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-900">
      {found.stories?.map((story, i) => <div key={i} className={i ? 'border-t border-slate-200 pt-3' : undefined}>
        <p translate="no" dir="auto" className="font-bold">{story.goal}</p>
        <p className="mt-1 font-semibold">What helped</p>
        <p translate="no" dir="auto">{story.helped}</p>
        {story.near && <a className={link} target="_blank" rel="noopener noreferrer" href={goHubHref(`/search?${new URLSearchParams({ q: story.near })}`)}>
          Find this near you <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span className="sr-only"> (opens ResourceHub in a new tab)</span>
        </a>}
      </div>)}
      {found.stories && <div className="border-t border-slate-200 pt-2">
        <p>Real stories, each checked by a person. What helped them may not help you.</p>
        <Link className={link} href="/path-market?stories=mix">Read their full stories</Link>
      </div>}
      {found.step && <div>
        <p className="font-bold">One small step</p>
        <p>{found.step}</p>
      </div>}
      {found.group && <div>
        <p className="font-bold">A free peer group</p>
        <a className={link} href={found.group.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
          <span data-no-i18n="true">{found.group.name}</span> <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span>
        </a>
        <p>{found.group.note}</p>
      </div>}
    </div>
  )
}
