'use client'

import Link from 'next/link'
import HelpContacts from '@/components/HelpContacts'
import { LanguagePicker, useLanguage } from '@/components/layout/Language'

/** This exact public route needs neither a session nor a working assistant. */
export default function HelpPage() {
  const { lang, t } = useLanguage()
  return <main id="main-content" className="mx-auto max-w-2xl space-y-5 px-4 py-8">
    <Link href="/" className="font-bold text-indigo-900 underline">ResourceHub · {t('Home')}</Link>
    <section id="talk-now" className="rounded-xl border-2 border-amber-300 bg-amber-50 p-4">
      <h1 className="text-xl font-bold text-slate-900">{t('Talk to someone now')}</h1>
      <HelpContacts lang={lang} />
    </section>
    <div className="flex flex-wrap items-center gap-3"><LanguagePicker /></div>
  </main>
}