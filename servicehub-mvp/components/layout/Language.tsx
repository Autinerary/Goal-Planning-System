'use client'

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { fill, isLanguage, LANGUAGES, storedLanguage, translate, type Language, type Phrase } from '@/lib/language'

const PREFERENCE = 'rh_language'
interface LanguageChoice {
  lang: Language
  t: (english: string) => string
  setLang: (lang: Language) => void
}

const LanguageContext = createContext<LanguageChoice | null>(null)

export function LanguageProvider({ children }: { children: ReactNode }) {
  // SSR and the first client render agree. Only an explicit choice writes storage.
  const [lang, setCurrent] = useState<Language>('en')

  useEffect(() => {
    function restore(event?: StorageEvent) {
      if (event?.key != null && event.key !== PREFERENCE) return
      try {
        const storage = window.localStorage
        if (event?.storageArea && event.storageArea !== storage) return
        // Read the latest choice, including after another tab removes it or clears storage.
        setCurrent(storedLanguage(storage.getItem(PREFERENCE)))
      } catch { /* Storage is optional. Keep the current in-memory choice. */ }
    }
    restore()
    window.addEventListener('storage', restore)
    return () => window.removeEventListener('storage', restore)
  }, [])

  useEffect(() => { document.documentElement.lang = lang }, [lang])

  const setLang = useCallback((next: Language) => {
    if (!isLanguage(next)) return
    setCurrent(next)
    try { window.localStorage.setItem(PREFERENCE, next) } catch { /* This visit only. */ }
  }, [])

  const value = useMemo<LanguageChoice>(() => ({ lang, setLang, t: english => translate(lang, english) }), [lang, setLang])
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
}

export function useLanguage() {
  const choice = useContext(LanguageContext)
  if (!choice) throw new Error('useLanguage requires LanguageProvider')
  return choice
}

/** A small client boundary for known UI literals in server-rendered pages. */
export function UiText({ text, values }: { text: Phrase; values?: Record<string, string | number> }) {
  const { t } = useLanguage()
  return <>{values ? fill(t(text), values) : t(text)}</>
}

export function LanguagePicker() {
  const { lang, setLang, t } = useLanguage()
  const id = useId()
  return (
    <>
      <div className="flex min-w-0 items-center gap-2">
        <label htmlFor={id} className="font-bold">{t('Language')}</label>
        <select id={id} aria-describedby={`${id}-scope`} value={lang}
          className="min-h-[44px] min-w-0 rounded-lg border border-slate-300 bg-white px-2 text-slate-900"
          onChange={event => {
            const next = event.currentTarget.value
            if (isLanguage(next)) setLang(next)
          }}>
          {Object.entries(LANGUAGES).map(([code, name]) => <option key={code} value={code} lang={code}>{name}</option>)}
        </select>
      </div>
      <span id={`${id}-scope`} className="order-last w-full text-sm text-slate-700 sm:order-none sm:w-auto">
        {t('Partial translation: some pages are in English.')}
      </span>
    </>
  )
}