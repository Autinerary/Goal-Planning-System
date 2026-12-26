'use client'

import { useState, useEffect, useRef, ChangeEvent } from 'react'
import { Search, X } from 'lucide-react'
import { useLanguage } from '@/components/layout/Language'
import { placeScope, supportNeeds } from '@/lib/search/support'

interface SearchBarProps {
  query: string
  onQueryChange: (query: string) => void
  /** Enter: a search someone means to run (read with AI on /search). Else onQueryChange. */
  onSubmit?: (query: string) => void
  placeholder?: string
  showSuggestions?: boolean
  /** The box's name for screen readers. */
  label?: string
}

export default function SearchBar({
  query,
  onQueryChange,
  onSubmit,
  placeholder,
  showSuggestions = true,
  label,
}: SearchBarProps) {
  const { t } = useLanguage()
  const [localQuery, setLocalQuery] = useState(query)
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [showSuggestionsList, setShowSuggestionsList] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const searchRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const timeoutRef = useRef<NodeJS.Timeout>()
  // Suggestions are for someone typing. A search opened from a link
  // (/search?q=autism, as Start here's links are) used to open the list over
  // the results until the person clicked somewhere else.
  const typed = useRef(false)

  // Debounce query changes
  useEffect(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current)
    }

    timeoutRef.current = setTimeout(() => {
      if (localQuery !== query) {
        onQueryChange(localQuery)
      }
    }, 300)

    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current)
      }
    }
  }, [localQuery, query, onQueryChange])

  // Fetch suggestions
  useEffect(() => {
    if (!showSuggestions || !typed.current || localQuery.length < 2 || placeScope(localQuery) || supportNeeds(localQuery).length) {
      setSuggestions([])
      setShowSuggestionsList(false)
      setIsLoading(false)
      return
    }

    const controller = new AbortController()
    setIsLoading(true)
    const timeoutId = setTimeout(async () => {
      try {
        const response = await fetch(`/api/search/suggestions?q=${encodeURIComponent(localQuery)}&limit=5`, { signal: controller.signal })
        if (!response.ok) {
          throw new Error('Failed to fetch suggestions')
        }
        const sugs = await response.json()
        if (controller.signal.aborted) return
        setSuggestions(sugs)
        setShowSuggestionsList(typed.current && sugs.length > 0)
      } catch (error) {
        if (controller.signal.aborted) return
        console.error('Error fetching suggestions:', error)
        setSuggestions([])
      } finally {
        if (!controller.signal.aborted) setIsLoading(false)
      }
    }, 300)

    return () => { clearTimeout(timeoutId); controller.abort() }
  }, [localQuery, showSuggestions])

  // Sync with external query prop
  useEffect(() => {
    setLocalQuery(query)
  }, [query])

  // Close suggestions when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) {
        setShowSuggestionsList(false)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [])

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    typed.current = true
    setLocalQuery(e.target.value)
  }

  const handleClear = () => {
    typed.current = false
    setLocalQuery('')
    onQueryChange('')
    setShowSuggestionsList(false)
    inputRef.current?.focus()
  }

  const handleSuggestionClick = (suggestion: string) => {
    typed.current = false
    setLocalQuery(suggestion)
    onQueryChange(suggestion)
    setShowSuggestionsList(false)
  }

  const handleSubmit = (e: React.FormEvent) => {
    typed.current = false
    e.preventDefault()
    if (timeoutRef.current) clearTimeout(timeoutRef.current)
    ;(onSubmit || onQueryChange)(localQuery)
    setShowSuggestionsList(false)
  }

  return (
    <div ref={searchRef} className="relative min-w-0 flex-1" onKeyDown={event => {
      if (event.key === 'Escape' && showSuggestionsList) {
        event.preventDefault()
        typed.current = false
        setShowSuggestionsList(false)
        inputRef.current?.focus()
      }
    }} onBlur={event => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
        typed.current = false
        setShowSuggestionsList(false)
      }
    }}>
      <form role="search" onSubmit={handleSubmit} className="flex min-w-0 gap-2">
        <div className="relative min-w-0 flex-1">
          <input
            ref={inputRef}
            type="search"
            value={localQuery}
            onChange={handleChange}
            placeholder={placeholder ?? t('Search...')}
            className="hub-input block pr-12 [&::-webkit-search-cancel-button]:hidden"
            aria-label={label ?? t('Search resources')}
          />
          {localQuery && (
            <button
              type="button"
              onClick={handleClear}
              className="absolute inset-y-0 right-0 grid place-items-center rounded-lg text-slate-600 hover:text-slate-900"
              aria-label={t('Clear search')}
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>
        <button type="submit" className="hub-action px-3 sm:px-5">
          <Search size={18} aria-hidden="true" /><span className="max-[479px]:sr-only">{t('Search')}</span>
        </button>
      </form>

      {/* Suggestions Dropdown */}
      {showSuggestions && showSuggestionsList && (
        <div className="absolute z-40 mt-2 max-h-60 w-full overflow-auto rounded-xl border border-slate-300 bg-white p-1 shadow-lg">
          {isLoading ? (
            <div className="px-4 py-3 text-sm text-gray-500">{t('Loading suggestions...')}</div>
          ) : suggestions.length > 0 ? (
            <ul aria-label={t('Search suggestions')}>
              {suggestions.map((suggestion, index) => (
                <li key={index}>
                  <button
                    type="button"
                    onClick={() => handleSuggestionClick(suggestion)}
                    className="flex w-full items-center rounded-lg px-3 py-2 text-left text-slate-800 hover:bg-indigo-50 focus:bg-indigo-50 focus-visible:outline-offset-[-3px]"
                  >
                    <Search className="mr-2 h-4 w-4 shrink-0 text-indigo-700" aria-hidden="true" />
                    {suggestion}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="px-4 py-3 text-sm text-gray-500">{t('No suggestions found')}</div>
          )}
        </div>
      )}
    </div>
  )
}