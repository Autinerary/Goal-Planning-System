'use client'

import { isTranslated, TRANSLATED_LANGUAGES, translatePhrase } from '@/lib/i18n'
import { useTranslation } from '../context/LanguageContext'

/** Visitors can choose their language before they have access to Settings. */
export default function PublicLanguage({ compact = false }: { compact?: boolean } = {}) {
  const { lang, setLang, t } = useTranslation()
  const notice = translatePhrase(lang, 'These words were translated by AI. Tell us if something reads wrong.')
  return <div translate="no" className={`${compact ? 'max-w-full' : 'mb-3'} flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-800`}>
    <label className="flex max-w-full flex-wrap items-center gap-2 font-semibold">
      <span className={compact ? 'sr-only' : undefined}>{t('settings.language')}</span>
      <select className="min-h-11 max-w-full rounded-lg border border-slate-400 bg-white px-2" value={lang}
        title={compact && lang !== 'en' ? notice : undefined}
        onChange={e => { const code = e.target.value; if (isTranslated(code)) setLang(code) }}>
        {TRANSLATED_LANGUAGES.map(l => <option key={l.code} value={l.code} lang={l.code}>{l.label}</option>)}
      </select>
    </label>
    {lang !== 'en' && <span>{notice}</span>}
  </div>
}