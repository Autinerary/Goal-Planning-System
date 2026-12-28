'use client'

import { useEffect, useRef, useState } from 'react'
import { privateChoices, privateLabel, privateMatches, type NormChoice } from '@/lib/norms/private'

const connections = [
  ['lived', 'Lived experience'], ['family', 'Family'], ['professional', 'Professional'], ['ally', 'Ally'],
] as const
const field = 'mt-1 block w-full min-w-0 rounded-lg border border-gray-300 bg-white p-2 text-gray-900 focus:ring-2 focus:ring-blue-500'
const action = 'rounded-lg px-3 py-2 font-medium text-blue-800 underline focus:ring-2 focus:ring-blue-500'
type Status = 'idle' | 'loading' | 'load-error' | 'ready' | 'edited' | 'saving' | 'save-error' | 'saved'

// Both lists have already passed the unique-ID check. Storage order is immaterial.
function sameChoices(sent: NormChoice[], received: NormChoice[]) {
  return sent.length === received.length && sent.every(({ id, connection, impact }) =>
    received.some(c => c.id === id && c.connection === connection && c.impact === impact))
}

export default function PrivateNorms({ owner, query = '' }: { owner: string; query?: string }) {
  return owner ? <Chooser key={owner} owner={owner} query={query} /> : null
}

function Chooser({ owner, query }: { owner: string; query: string }) {
  const [status, setStatus] = useState<Status>('idle')
  // null is unread, never an empty list to save over an existing account.
  const [choices, setChoices] = useState<NormChoice[] | null>(null)
  const request = useRef<AbortController | null>(null)
  const [search, setSearch] = useState(query)
  const [pick, setPick] = useState('')
  const canSave = choices !== null && (status === 'edited' || status === 'save-error')

  useEffect(() => () => request.current?.abort(), [])
  // Topic search feeds the catalogue one way. Never preview saved answers in the summary.
  useEffect(() => { setSearch(query); setPick('') }, [query])
  const preview = query.trim().length >= 2 ? privateMatches(query) : []
  const matches = choices ? privateMatches(search).filter(n => !choices.some(c => c.id === n.id)) : []

  async function sync(method: 'GET' | 'PUT') {
    const write = method === 'PUT'
    if (request.current || (write ? !canSave : choices !== null)) return
    const controller = new AbortController()
    request.current = controller
    setStatus(write ? 'saving' : 'loading')
    try {
      const response = await fetch('/api/me/private-norms', {
        method, signal: controller.signal, credentials: 'include', cache: 'no-store', redirect: 'error',
        headers: { 'x-hurtle-owner': owner, ...(write && { 'Content-Type': 'application/json' }) },
        ...(write && { body: JSON.stringify({ owner, choices, consent: true }) }),
      })
      if (!response.ok) throw Error()
      const data = await response.json()
      if (data?.owner !== owner || Object.keys(data).length !== 2) throw Error()
      const receipt = privateChoices(data.choices)
      if (!receipt || (write && (!choices || !sameChoices(choices, receipt)))) throw Error()
      if (controller.signal.aborted) return
      setChoices(receipt)
      setStatus(write ? 'saved' : 'ready')
    } catch {
      if (!controller.signal.aborted) setStatus(write ? 'save-error' : 'load-error')
    } finally {
      request.current = null
    }
  }

  function edit(next: NormChoice[]) {
    const valid = privateChoices(next)
    if (!valid || !choices || request.current) return
    setChoices(valid)
    setPick('')
    setStatus('edited')
  }

  return (
    <details data-private-panel data-no-i18n="true" data-phrases className="mt-3 min-w-0 rounded-xl border border-gray-200 bg-white p-3 text-sm text-gray-800 [overflow-wrap:anywhere]"
      onToggle={e => { if (e.currentTarget.open && status === 'idle') void sync('GET') }}>
      <summary className="cursor-pointer rounded font-semibold text-blue-800 focus:ring-2 focus:ring-blue-500">
        Private norms (optional)
        <span aria-live="polite" className="block font-normal text-gray-700">
          {preview.length > 0 && `Private matches: ${preview.slice(0, 3).map(n => n.label).join(', ')}${preview.length > 3 ? ` +${preview.length - 3} more` : ''}`}
        </span>
      </summary>
      <p className="mt-2">
        No need to share anything. Adults can save private details to see what helped people who share them, on their Path and in Path Market.
        They’re not automatically published, shared or sent to AI. Save them separately here to keep them on your account.
      </p>
      {status === 'loading' && <p role="status">Loading private choices…</p>}
      {status === 'load-error' && (
        <p role="alert" className="mt-2 text-red-800">
          Could not load your private choices. Saving is disabled.
          <button type="button" className={action} onClick={() => sync('GET')}>Try again</button>
        </p>
      )}
      {choices && (
        <fieldset disabled={status === 'saving'} className="mt-3 min-w-0 space-y-3">
          <legend className="font-semibold">Private choices ({choices.length}/30)</legend>
          {choices.length < 30 ? (
            <>
              <label className="block">Search private choices
                <input type="search" autoComplete="off" spellCheck={false} maxLength={100} className={field}
                  placeholder="Try language, faith or income" value={search}
                  onKeyDown={e => { if (e.key === 'Enter') e.preventDefault() }}
                  onChange={e => { setSearch(e.target.value); setPick('') }} />
              </label>
              {matches.length ? (
                <label className="block">Pick a match, then choose your connection to add it.
                  <select className={field} value={pick} size={Math.min(5, matches.length + 1)} onChange={e => setPick(e.target.value)}>
                    <option value="">No new choice</option>
                    {matches.map(n => <option key={n.id} value={n.id}>{n.label}</option>)}
                  </select>
                </label>
              ) : <p role="status">No new matches. Try another word or clear the search.</p>}
              {pick && (
                <fieldset className="min-w-0">
                  <legend className="font-semibold">Add {privateLabel(pick)} as:</legend>
                  <div className="mt-1 flex flex-wrap gap-2">
                    {connections.map(([connection, label]) => (
                      <button key={connection} type="button" className="rounded-lg border border-gray-300 px-3 py-2 hover:bg-blue-50 focus:ring-2 focus:ring-blue-500"
                        onClick={() => edit([...choices, { id: pick, connection }])}>{label}</button>
                    ))}
                  </div>
                </fieldset>
              )}
            </>
          ) : <p role="status">Remove a choice to add another.</p>}
          {choices.map(choice => {
            const { id, connection } = choice
            const label = privateLabel(id)
            const replace = (next: NormChoice) => edit(choices.map(c => c.id === id ? next : c))
            // Ask the catalogue, not a second list of identities, whether impact applies.
            const canSetImpact = privateChoices([{ ...choice, impact: 'some' }]) !== null
            return (
              <fieldset key={id} className="min-w-0 rounded-lg border border-gray-200 px-3 pb-2">
                <legend className="font-semibold">{label}</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label>Connection<span className="sr-only"> for {label}</span>
                    <select className={field} value={connection} onChange={e => replace({ ...choice, connection: e.target.value as NormChoice['connection'] })}>
                      {connections.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                    </select>
                  </label>
                  {canSetImpact && (
                    <label>Daily impact (optional)<span className="sr-only"> for {label}</span>
                      <select className={field} value={choice.impact ?? ''} onChange={e => {
                        const impact = e.target.value as NormChoice['impact']
                        replace(impact ? { id, connection, impact } : { id, connection })
                      }}>
                        <option value="">Not specified</option>
                        <option value="little">A little</option>
                        <option value="some">Some</option>
                        <option value="a_lot">A lot</option>
                      </select>
                    </label>
                  )}
                </div>
                <button type="button" className={action} aria-label={`Remove this choice: ${label}`} onClick={() => edit(choices.filter(c => c.id !== id))}>Remove</button>
              </fieldset>
            )
          })}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!canSave} onClick={() => sync('PUT')}
              className="rounded-lg bg-blue-700 px-3 py-2 font-semibold text-white focus:ring-2 focus:ring-blue-500 disabled:opacity-50">
              {status === 'saving' ? 'Saving…' : canSave && !choices.length ? 'Delete saved choices' : 'Save private choices'}
            </button>
            {choices.length > 0 && <button type="button" className={action} onClick={() => edit([])}>Clear all</button>}
          </div>
          {status === 'edited' && <p role="status">{choices.length ? 'Private changes not yet saved.' : 'Delete saved choices to remove them from your account.'}</p>}
          {status === 'save-error' && <p role="alert" className="text-red-800">Could not confirm the save. Check that your independent adult account has a birth date in Hurtle, then try again.</p>}
          {status === 'saved' && <p role="status">{choices.length ? 'Private choices saved.' : 'Private choices deleted.'}</p>}
        </fieldset>
      )}
    </details>
  )
}