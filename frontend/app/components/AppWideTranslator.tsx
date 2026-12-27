'use client'

import { useEffect } from 'react'
import { useTranslation } from '../context/LanguageContext'
import { findWords } from '@/lib/i18n'
import { changeWords } from '@/lib/pageWords'

/** The page's own words in the chosen language, wherever they are (lib/pageWords.ts). */
export default function AppWideTranslator() {
  const { lang, loaded } = useTranslation()

  useEffect(() => changeWords(lang === 'en' ? null : findWords(lang)), [lang, loaded])

  return null
}
