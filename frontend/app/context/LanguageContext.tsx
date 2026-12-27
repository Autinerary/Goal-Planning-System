'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { loadPreferences, savePreferences } from '@/lib/preferences'
import { isTranslated, loadPhrases, translate, type LanguageCode } from '@/lib/i18n'
import { carryLanguage, languageInLink } from '@/lib/pageWords'

const HUB = process.env.NEXT_PUBLIC_SERVICE_HUB_URL || 'http://localhost:3001'

interface LanguageContextValue {
  lang: LanguageCode
  /** The language whose words have all arrived (lib/i18n.ts, loadPhrases). */
  loaded: LanguageCode
  setLang: (code: LanguageCode) => void
  t: (key: string) => string
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: 'en',
  loaded: 'en',
  setLang: () => {},
  t: (k) => k,
})

/**
 * Provides the active UI language (persisted in preferences) and a `t()`
 * translator. Wraps the app so any component can call useTranslation().
 */
export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<LanguageCode>('en')
  const [loaded, setLoaded] = useState<LanguageCode>('en')

  useEffect(() => {
    const onPrefs = () => {
      const code = loadPreferences().language
      setLangState(isTranslated(code) ? code : 'en')
    }
    // Someone who chose a language in ResourceHub has it here too.
    const sent = languageInLink()
    if (sent && isTranslated(sent)) savePreferences({ language: sent })
    onPrefs()
    window.addEventListener('autinerary:prefs', onPrefs)
    window.addEventListener('storage', onPrefs)
    return () => {
      window.removeEventListener('autinerary:prefs', onPrefs)
      window.removeEventListener('storage', onPrefs)
    }
  }, [])

  useEffect(() => {
    document.documentElement.lang = lang
    let current = true
    void loadPhrases(lang).then((here) => { if (current && here) setLoaded(lang) })
    return () => { current = false }
  }, [lang])

  useEffect(() => carryLanguage(lang, new URL(HUB).origin), [lang])

  const setLang = useCallback((code: LanguageCode) => {
    if (!isTranslated(code)) return
    setLangState(code)
    savePreferences({ language: code })
  }, [])

  // eslint-disable-next-line react-hooks/exhaustive-deps -- `loaded`: the same key has a translation once the words are here.
  const t = useCallback((key: string) => translate(lang, key), [lang, loaded])

  const value = useMemo(() => ({ lang, loaded, setLang, t }), [lang, loaded, setLang, t])

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
}

export function useTranslation() {
  return useContext(LanguageContext)
}
