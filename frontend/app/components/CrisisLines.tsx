'use client'

import { OAP_URGENT, smsHref, type CrisisLine } from '@/lib/crisis'
import { worldHelp } from '@/lib/worldHelp.js'
import { useTranslation } from '../context/LanguageContext'
import { useAuth } from '../context/AuthContext'
import HelpContacts from './HelpContacts'
import ReachOut from './ReachOut'

const linkClass = 'font-medium text-indigo-800 underline underline-offset-2'

/** A group's own lines (STEP 102; app/components/useGroupLines), such as its campus counselling. */
export type GroupLines = { name: string; lines: CrisisLine[] }

function Line({ line, words }: { line: CrisisLine; words: ReturnType<typeof worldHelp> }) {
  return (
    <li>
      <strong>{line.name}:</strong> {line.how.replace(/\.$/, '')}
      {line.sms && <>{' '}<a href={smsHref(line.sms, line.smsBody)} className={linkClass}>{words.text}</a></>}
      {line.sms && line.tel && ` ${words.or}`}
      {line.tel && <>{' '}<a href={`tel:${line.tel}`} className={linkClass}>{words.call}</a></>}.
    </li>
  )
}

/**
 * "Help right now": country-specific contacts with a text link first where a line takes
 * texts (many autistic people find a call the hardest way to reach out). Shown when someone picks "Help right now" in
 * setup or Start here (Riipen Labs, Group 24: "Immediate Need: ... Crisis Support"), on the glossary's "Talk to someone
 * now", and under an answer or a journal entry when the safety check thinks they may be at risk (backend
 * core/moderation.py). `ontario` adds the Ontario Autism Program's urgent response services, for parents; `groups` adds
 * the person's groups' own lines; `reachOut` adds "Message someone you trust" (app/components/ReachOut).
 */
export default function CrisisLines({ ontario = false, heading = 'Help right now', headingLevel = 2, className = '', groups = [], reachOut = false }: {
  ontario?: boolean
  heading?: string
  headingLevel?: 2 | 3
  className?: string
  groups?: GroupLines[]
  reachOut?: boolean
}) {
  const { lang } = useTranslation()
  const { supabaseUser } = useAuth()
  const words = worldHelp(lang)
  const title = heading === 'Talk to someone now' ? words.title : heading === 'Help right now' ? words.help : heading
  const H = headingLevel === 3 ? 'h3' : 'h2'
  return (
    <section data-care-card data-no-i18n="true" translate="no" aria-label={title} className={`min-w-0 break-words rounded-xl border-2 border-amber-300 bg-amber-50 p-4 text-left ${className}`}>
      <H className="text-lg font-bold text-slate-900">{title}</H>
      <HelpContacts lang={lang} />
      {ontario && <ul className="mt-2 text-sm text-slate-900"><Line line={OAP_URGENT} words={words} /></ul>}
      {groups.filter((g) => g.lines.length).map((g) => (
        <div key={g.name} className="mt-3">
          <p className="text-sm font-semibold text-slate-900">{g.name}:</p>
          <ul className="mt-1 space-y-1.5 text-sm text-slate-900">
            {g.lines.map((l) => <Line key={l.name} line={l} words={words} />)}
          </ul>
        </div>
      ))}
      {reachOut && <ReachOut key={supabaseUser?.id ?? 'guest'} headingLevel={headingLevel === 3 ? 4 : 3} />}
    </section>
  )
}
