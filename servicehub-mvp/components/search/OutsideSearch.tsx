'use client'

import { useEffect, useRef, useState } from 'react'
import { useLanguage } from '@/components/layout/Language'
import {
  MAX_HITS, NOT_OFFERED, TOPICS, isCity, isCountry, isHit, isTopic, offeredCountries, searchText, type OutsideHit,
} from '../../lib/search/outside'

const endpoint = '/api/search/outside'
const options = {
  // Preserve the same-origin POST check without exposing the search page URL.
  cache: 'no-store', mode: 'same-origin', credentials: 'same-origin', redirect: 'error', referrerPolicy: 'strict-origin',
} as const
type State = 'checking' | 'disabled' | 'unreachable' | 'ready' | 'searching' | 'failed' | 'limited'

// The parent keys this component by search, so a new search starts without consent or results.
export default function OutsideSearch(props: { city?: string; country?: string }) {
  const { lang } = useLanguage()
  const [state, setState] = useState<State>('checking')
  const [city, setCity] = useState(isCity(props.city) ? props.city : '')
  const [country, setCountry] = useState(isCountry(props.country) ? props.country : '')
  const [topic, setTopic] = useState('')
  const [consent, setConsent] = useState(false)
  const [hits, setHits] = useState<OutsideHit[] | null>(null)
  const active = useRef<AbortController | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    active.current = controller
    const { signal } = controller
    // No location, search text, query string or referring path on the eligibility check.
    void fetch(endpoint, { ...options, signal }).then(async response => {
      const body = await response.json()
      if (signal.aborted) return
      if (!response.ok || typeof body?.available !== 'boolean') setState('unreachable')
      else setState(body.available ? 'ready' : 'disabled')
    }).catch(() => { if (!signal.aborted) setState('unreachable') })
    return () => active.current?.abort()
  }, [])

  if (state === 'checking') return null
  if (state === 'disabled') return null
  if (state === 'unreachable') return <p role="status">Could not check outside search availability.</p>

  const choices = isTopic(topic) && isCity(city) && isCountry(country) ? TOPICS[topic] : null
  const regions = new Intl.DisplayNames(lang, { type: 'region' })
  const busy = state === 'searching'
  function reset() {
    active.current?.abort()
    setConsent(false)
    setHits(null)
    setState('ready')
  }

  async function search() {
    if (!choices || !consent || busy) return
    active.current?.abort()
    const controller = new AbortController()
    active.current = controller
    const { signal } = controller
    setState('searching')
    setConsent(false)
    setHits(null)
    try {
      const response = await fetch(endpoint, {
        ...options, signal, method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, city, country, consent }),
      })
      if (signal.aborted) return
      if (response.status === 403) return setState('disabled')
      if (response.status === 429) return setState('limited')
      if (!response.ok) return setState('failed')
      const { results } = await response.json()
      if (signal.aborted) return
      if (!Array.isArray(results) || results.length > MAX_HITS || !results.every(isHit)) return setState('failed')
      setHits(results)
      setState('ready')
    } catch {
      if (!signal.aborted) setState('failed')
    }
  }

  return (
    <details className="mt-4 rounded-xl border p-4 text-sm" onToggle={e => { if (!e.currentTarget.open) reset() }}>
      <summary className="cursor-pointer font-semibold">Search outside ResourceHub (optional)</summary>
      <fieldset disabled={busy} className="mt-3 grid gap-3">
        <legend>Pick a topic and enter a municipality only. Do not include an address or personal details.</legend>
        <label className="grid gap-1">Topic
          <select className="rounded border p-2" autoComplete="off" value={topic} onChange={e => { reset(); setTopic(e.target.value) }}>
            <option value="">Choose a topic</option>
            {Object.keys(TOPICS).map(label => <option key={label} value={label}>{label}</option>)}
          </select>
        </label>
        <div className="flex flex-wrap gap-2">
          <label className="grid flex-1 gap-1">City or town
            <input className="min-w-0 rounded border p-2" value={city} autoComplete="off" spellCheck={false}
              maxLength={64} onChange={e => { reset(); setCity(e.target.value) }} />
          </label>
          <label className="grid min-w-0 flex-1 gap-1">Country or territory
            <select className="min-w-0 rounded border p-2" value={country} autoComplete="off"
              onChange={e => { reset(); setCountry(e.target.value) }}>
              <option value="">Choose a country</option>
              {offeredCountries.map(code => ({ code, name: regions.of(code) || code })).sort((a, b) => a.name.localeCompare(b.name, lang)).map(({ code, name }) =>
                <option key={code} value={code}>{name}</option>)}
            </select>
          </label>
        </div>
        {!!props.country && NOT_OFFERED.includes(props.country) && <p>Google Maps search isn’t available for this country.</p>}
        {choices ? <>
          <p>Google Gemini (Vertex AI) gets the topic “{topic}” and two fixed choices: “{choices[0]}” or “{choices[1]}”. It gets no location or results.</p>
          <div>Google Maps (Places API) gets the region {country} and one of these searches:
            <ul className="list-disc pl-5">{choices.map(wording => <li key={wording} data-no-i18n="true">{searchText(wording, city, country)}</li>)}</ul>
          </div>
          <label className="flex items-start gap-2">
            <input type="checkbox" autoComplete="off" checked={consent} onChange={e => setConsent(e.target.checked)} />
            I confirm this is only a municipality and agree to share the details shown above for this search only.
          </label>
          <p className="flex flex-wrap gap-x-3">
            <a className="underline" href="https://maps.google.com/help/terms_maps/" target="_blank" rel="noopener noreferrer">Google Maps terms</a>
            <a className="underline" href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">Google’s Privacy Policy</a>
          </p>
        </> : <p>Choose a topic, city and country to preview the search. This optional search uses Google cloud services, not a model on your device.</p>}
        <button type="button" className="rounded border px-3 py-2 font-semibold disabled:opacity-50"
          disabled={!choices || !consent || busy} onClick={search}>Search Google Maps</button>
      </fieldset>
      <div role="status" className="mt-3">
        {busy && 'Searching outside ResourceHub…'}
        {state === 'failed' && 'Outside search failed. Try again later.'}
        {state === 'limited' && 'The limit for outside searches is reached. Try again in a minute, or tomorrow.'}
        {hits?.length === 0 && 'Google Maps found nothing for this. Try another topic, or a bigger town nearby.'}
        {hits && hits.length > 0 && <>
          <p>External results, not approved ResourceHub listings. Check the topic, eligibility, fees and availability with each provider.</p>
          <p className="mt-2">Google Maps gave them in this order, by how well they match. Some can be outside {city}, so look at the town beside each name.</p>
          <ul>{hits.map(hit => (
            <li key={hit.mapsUrl} className="mt-2">
              <a className="underline" href={hit.mapsUrl} target="_blank" rel="noopener noreferrer" data-no-i18n="true">{hit.name}</a> · {hit.where && <><span data-no-i18n="true">{hit.where}</span> · </>}Unchecked · <span translate="no">Google Maps</span>
            </li>
          ))}</ul>
        </>}
      </div>
    </details>
  )
}