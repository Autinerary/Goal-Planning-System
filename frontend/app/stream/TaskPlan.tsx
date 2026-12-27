'use client'

import { useState } from 'react'
import Link from 'next/link'
import { CalendarPlus, Copy, Check } from 'lucide-react'
import { PRIORITY_WORDS, calendarHref, deadlineWords, type Plan } from '@/lib/stream'

/** What a message asks the reader to do, in order, each one a step they can put in their calendar (Stream). */
export default function TaskPlan({ plan }: { plan: Plan }) {
  const [copied, setCopied] = useState(false)
  const today = new Date()

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(plan.reply)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="mt-3 space-y-5">
      {plan.summary && <p className="text-slate-900"><span className="font-semibold">In short: </span>{plan.summary}</p>}

      {!plan.has_tasks ? (
        <p className="text-slate-800">This message doesn’t seem to ask you to do anything.</p>
      ) : (
        <ol className="space-y-3">
          {plan.tasks.map((t) => (
            <li key={t.order} className="rounded-xl border border-slate-200 bg-white p-4" data-stream-task>
              <h3 className="text-base font-bold text-slate-900">
                <span className="mr-1 text-slate-600">{t.order}.</span> {t.task}
              </h3>
              <dl className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-800">
                <div><dt className="inline font-semibold">When: </dt><dd className="inline">{deadlineWords(t)}</dd></div>
                <div><dt className="inline font-semibold">How important: </dt><dd className="inline">{PRIORITY_WORDS[t.priority] || PRIORITY_WORDS.unclear}</dd></div>
              </dl>
              {t.what_to_do && <p className="mt-2 text-slate-900">{t.what_to_do}</p>}
              <dl className="mt-1 space-y-0.5 text-sm text-slate-800">
                {t.depends_on && <div><dt className="inline font-semibold">First: </dt><dd className="inline">{t.depends_on}</dd></div>}
                {t.deliverable && <div><dt className="inline font-semibold">What to hand in or send: </dt><dd className="inline">{t.deliverable}</dd></div>}
                {t.contact && <div><dt className="inline font-semibold">Who: </dt><dd className="inline">{t.contact}</dd></div>}
                {t.why && <div><dt className="inline font-semibold">Why: </dt><dd className="inline">{t.why}</dd></div>}
                {t.watch_out && <div><dt className="inline font-semibold">Watch out: </dt><dd className="inline">{t.watch_out}</dd></div>}
              </dl>
              <Link
                href={calendarHref(t, today)}
                className="mt-3 inline-flex min-h-[2.75rem] items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3 text-sm font-semibold text-indigo-900 hover:bg-indigo-100"
              >
                <CalendarPlus className="h-4 w-4" aria-hidden="true" />
                Add to my calendar<span className="sr-only">{`: ${t.task}`}</span>
              </Link>
            </li>
          ))}
        </ol>
      )}

      {plan.hidden_meanings.length > 0 && (
        <section aria-labelledby="stream-hidden">
          <h3 id="stream-hidden" className="text-lg font-bold text-slate-900">Words that mean more than they say</h3>
          <ul className="mt-2 space-y-2">
            {plan.hidden_meanings.map((h) => (
              <li key={h.phrase} className="rounded-lg border border-slate-200 bg-white p-3 text-slate-900">
                <span className="font-semibold">“{h.phrase}”</span>
                {h.literal && <span className="text-slate-700"> sounds like: {h.literal}</span>}
                <span className="block">What it means for you: {h.meaning}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {plan.questions.length > 0 && (
        <section aria-labelledby="stream-questions">
          <h3 id="stream-questions" className="text-lg font-bold text-slate-900">Questions you might ask</h3>
          <ul className="mt-2 list-disc space-y-1 pl-6 text-slate-900">
            {plan.questions.map((q) => <li key={q}>{q}</li>)}
          </ul>
        </section>
      )}

      {plan.reply && (
        <section aria-labelledby="stream-reply">
          <h3 id="stream-reply" className="text-lg font-bold text-slate-900">A reply you could send</h3>
          <p data-no-i18n="true" className="mt-2 whitespace-pre-wrap rounded-lg border border-slate-200 bg-white p-3 text-slate-900">{plan.reply}</p>
          <button
            type="button"
            onClick={copy}
            className="mt-2 inline-flex min-h-[2.75rem] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 hover:bg-slate-50"
          >
            {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
            {copied ? 'Copied' : 'Copy the reply'}
          </button>
          <span role="status" className="sr-only">{copied ? 'The reply is copied.' : ''}</span>
          <p className="mt-1 text-xs text-slate-600">Change it to sound like you before you send it.</p>
        </section>
      )}
    </div>
  )
}
