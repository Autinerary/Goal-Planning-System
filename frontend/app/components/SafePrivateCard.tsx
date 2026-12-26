'use client'

import Link from 'next/link'
import { ShieldCheck } from 'lucide-react'
import { FAMILY_PRIVACY_SUMMARY, familyPrivacyLines } from '@/lib/familyPrivacy'
import { worldHelp } from '@/lib/worldHelp.js'
import { useTranslation } from '../context/LanguageContext'

const SPONSORED = process.env.NEXT_PUBLIC_SPONSORED === 'on'

/**
 * "Safe and private" on the parent view's Home (lib/parentView.ts): one
 * sentence, where to get help in a crisis, and the rest a click away, so the
 * page stays calm (lib/familyPrivacy.ts has the lines, from the Privacy page
 * and the Terms).
 */
export default function SafePrivateCard() {
  const lines = familyPrivacyLines({ sponsored: SPONSORED })
  const care = lines.find((l) => l.key === 'care')
  const help = worldHelp(useTranslation().lang)
  return (
    <section aria-labelledby="safe-private-heading" className="mb-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-5" data-safe-private>
      <h2 id="safe-private-heading" className="flex items-center gap-2 text-lg font-bold text-slate-900">
        <ShieldCheck className="h-5 w-5 text-emerald-700" aria-hidden="true" />
        Safe and private
      </h2>
      <p className="mt-1 text-sm text-slate-800">{FAMILY_PRIVACY_SUMMARY}</p>
      {care?.link && <p className="mt-2 text-sm text-slate-800" translate="no">
        {help.note} {help.danger}{' '}
        <Link href={care.link.href} prefetch={false} className="font-medium text-indigo-800 underline underline-offset-2">{help.choose}</Link>
      </p>}
      <details className="mt-3">
        <summary className="cursor-pointer text-sm font-medium text-indigo-800 underline underline-offset-2">
          How we look after your family’s information
        </summary>
        <ul className="mt-2 space-y-2">
          {lines.filter((l) => l.key !== 'care').map((l) => (
            <li key={l.key} className="text-sm text-slate-800">
              <span className="font-semibold text-slate-900">{l.title}.</span> {l.text}
              {l.link && (
                <>
                  {' '}
                  <Link href={l.link.href} className="font-medium text-indigo-800 underline underline-offset-2 hover:text-indigo-950">
                    {l.link.label}
                  </Link>
                </>
              )}
            </li>
          ))}
        </ul>
      </details>
    </section>
  )
}
