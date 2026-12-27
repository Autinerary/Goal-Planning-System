'use client'

import { useEffect, useMemo, useState } from 'react'
import { useAgentPath } from '../context/AgentPathContext'
import { useAuth } from '../context/AuthContext'
import { useTranslation } from '../context/LanguageContext'
import { findWords } from '@/lib/i18n'
import { changeWords } from '@/lib/pageWords'
import { keptWords, planBook, planTexts, translatePlan, type Words } from '@/lib/planWords'

/** The page in the chosen language, wherever its words are (lib/pageWords.ts), and the steps of the person's plan. */
export default function AppWideTranslator() {
  const { lang, loaded } = useTranslation()
  const { payload } = useAgentPath()
  const user = useAuth().supabaseUser?.id || ''
  const [words, setWords] = useState<Words>({})

  const texts = useMemo(() => (lang === 'en' ? [] : planTexts(payload)), [lang, payload])
  // `loaded`: our own words come first, and they arrive a moment after the choice.
  const book = useMemo(() => (texts.length && loaded === lang ? planBook(texts, words, findWords(lang)) : null), [texts, words, lang, loaded])

  useEffect(() => { setWords(user && lang !== 'en' ? keptWords(user, lang) : {}) }, [user, lang])
  useEffect(() => {
    if (!book?.missing.length || !user) return
    let current = true
    // Only for what this browser doesn't have yet.
    const kept = keptWords(user, lang)
    void translatePlan(user, lang, texts, book.missing.filter((text) => !Object.hasOwn(kept, text)), setWords, () => current)
    return () => { current = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `book` changes with every answer; the texts say what to ask for.
  }, [user, lang, loaded, texts])

  useEffect(() => changeWords(lang === 'en' ? null : findWords(lang), book?.own), [lang, loaded, book])

  return null
}
