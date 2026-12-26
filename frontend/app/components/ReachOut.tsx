'use client'

import { useId, useState } from 'react'
import { REACH_OUT_MESSAGE, reachOutMailHref, reachOutSmsHref } from '@/lib/crisis'
import { translatePhrase } from '@/lib/i18n'
import { useTranslation } from '../context/LanguageContext'

const buttonClass = 'rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-sm font-medium text-slate-900 hover:bg-amber-100'

/**
 * "Message someone you trust", in the crisis card (app/components/CrisisLines): words to start with, which the person
 * can change, then send from their own phone or email to whoever they choose. Writing the first words is often the
 * hardest part (9 November 2026: the adult version of a supervisor being told, and only ever their choice).
 * Autinerary doesn't send it, see it or keep it.
 */
export default function ReachOut({ headingLevel = 3 }: { headingLevel?: 3 | 4 }) {
  const H = headingLevel === 4 ? 'h4' : 'h3'
  const id = useId()
  const { lang } = useTranslation()
  const words = (text: string) => translatePhrase(lang, text)
  // Only the untouched suggestion follows a change of language. An empty edit is an edit too.
  const [draft, setDraft] = useState<string | null>(null)
  const message = draft ?? words(REACH_OUT_MESSAGE)
  const [copied, setCopied] = useState<string | null>(null)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message)
      setCopied(message)
    } catch {
      setCopied(null)
    }
  }
  return (
    <div className="mt-3 border-t border-amber-200 pt-3">
      <H className="text-sm font-semibold text-slate-900">{words('Or message someone you trust')}</H>
      <p className="mt-1 text-sm text-slate-800">{words('Use these words or change them.')}</p>
      <label htmlFor={id} className="sr-only">{words('A message to someone you trust')}</label>
      <textarea id={id} value={message} onChange={(e) => { setDraft(e.target.value); setCopied(null) }} rows={3} maxLength={500} autoComplete="off" spellCheck={false}
        className="mt-2 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm text-slate-900" />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <a href={reachOutSmsHref(message)} className={buttonClass}>{words('Text it')}</a>
        <a href={reachOutMailHref(message, words('Can we talk?'))} className={buttonClass}>{words('Email it')}</a>
        <button type="button" onClick={copy} className={buttonClass}>{words('Copy it')}</button>
        <span role="status" className="text-sm text-slate-800">{copied === message ? words('Copied.') : ''}</span>
      </div>
      <p className="mt-1 text-xs text-slate-700">{words('You choose who to contact in your own app. Autinerary doesn’t send or save this message.')}</p>
    </div>
  )
}
