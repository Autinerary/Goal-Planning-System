'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { loadPreferences, savePreferences } from '@/lib/preferences'
import { isTranslated, translate, type LanguageCode } from '@/lib/i18n'

interface LanguageContextValue {
  lang: LanguageCode
  setLang: (code: LanguageCode) => void
  t: (key: string) => string
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: 'en',
  setLang: () => {},
  t: (k) => k,
})

/**
 * Provides the active UI language (persisted in preferences) and a `t()`
 * translator. Wraps the app so any component can call useTranslation().
 */
export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<LanguageCode>('en')

  useEffect(() => {
    const onPrefs = () => {
      const code = loadPreferences().language
      setLangState(isTranslated(code) ? code : 'en')
    }
    onPrefs()
    window.addEventListener('autinerary:prefs', onPrefs)
    window.addEventListener('storage', onPrefs)
    return () => {
      window.removeEventListener('autinerary:prefs', onPrefs)
      window.removeEventListener('storage', onPrefs)
    }
  }, [])

  useEffect(() => { document.documentElement.lang = lang }, [lang])

  const setLang = useCallback((code: LanguageCode) => {
    if (!isTranslated(code)) return
    setLangState(code)
    savePreferences({ language: code })
  }, [])

  const t = useCallback((key: string) => translate(lang, key), [lang])

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t])

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
}

export function useTranslation() {
  return useContext(LanguageContext)
}
