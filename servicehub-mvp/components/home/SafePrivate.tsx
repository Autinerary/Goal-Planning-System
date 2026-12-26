import Link from 'next/link'
import { ShieldCheck } from 'lucide-react'
import { FAMILY_PRIVACY_SUMMARY, familyPrivacyLines } from '@/lib/familyPrivacy'
import { worldHelp } from '@/lib/worldHelp.js'
import { useLanguage } from '@/components/layout/Language'
import { APP_URL } from '@/lib/appSignIn'

/**
 * "Safe and private" on the parent view's home page: the same lines the app
 * shows parents (lib/familyPrivacy.ts, kept the same in both apps), each with
 * a link to the policy page that says it. Those pages are the app's.
 */
export default function SafePrivate() {
  const lines = familyPrivacyLines({ sponsored: process.env.NEXT_PUBLIC_SPONSORED === 'on' })
  const care = lines.find((l) => l.key === 'care')
  const help = worldHelp(useLanguage().lang)
  const rest = lines.filter((l) => l.key !== 'care')
  return (
    <section aria-labelledby="safe-private-heading" data-safe-private className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 sm:p-6">
      <h2 id="safe-private-heading" className="flex items-center gap-2 text-lg font-bold text-gray-900">
        <ShieldCheck className="h-5 w-5 text-emerald-700" aria-hidden="true" />
        Safe and private
      </h2>
      <p className="mt-2 text-sm text-gray-800">{FAMILY_PRIVACY_SUMMARY}</p>
      {care?.link && <p className="mt-2 text-sm text-gray-800">
        {help.note} {help.danger}{' '}
        <Link href={care.link.href} prefetch={false} className="font-medium text-emerald-900 underline underline-offset-2">{help.choose}</Link>
      </p>}
      <details className="mt-3">
        <summary className="cursor-pointer text-sm font-medium text-emerald-900 underline underline-offset-2">
          How we look after your family&rsquo;s information
        </summary>
        <ul className="mt-3 space-y-2 text-sm text-gray-800">
          {rest.map((l) => (
            <li key={l.key}>
              <span className="font-semibold text-gray-900">{l.title}.</span> {l.text}
              {l.link && (
                <>
                  {' '}
                  <a href={`${APP_URL}${l.link.href}`} className="font-medium text-emerald-900 underline underline-offset-2">
                    {l.link.label}
                  </a>
                </>
              )}
            </li>
          ))}
        </ul>
      </details>
    </section>
  )
}
