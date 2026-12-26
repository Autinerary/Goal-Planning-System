'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Loader2, ScanText, Square, Volume2, Waves } from 'lucide-react'
import AiNote from '../components/AiNote'
import CrisisLines from '../components/CrisisLines'
import { useGroupLines } from '../components/useGroupLines'
import Explained from './Explained'
import TaskPlan from './TaskPlan'
import Conversation from './Conversation'
import { EXAMPLES, readConversation, readPlan, readWords, type ChatReading, type Plan, type Word } from '@/lib/stream'
import { readSafety, type Safety } from '@/lib/aiSafety'
import { backendAuthHeaders } from '@/lib/backendAuth'
import { fetchWithTimeout, isTimeout, TAKING_LONGER } from '@/lib/backendTimeout'
import { toLlmConfig } from '@/lib/modelPrefs'
import { saidByServer, withOwnModel, wordsFor } from '@/lib/ownModelRoute'
import { photoToSend } from '@/lib/photoToSend'
import { speakAll, speechChunks, speechSupported, stopSpeaking } from '@/lib/speech'
import { wakeBackend } from '@/lib/wakeBackend'

/**
 * Stream: make sense of a message. From "Autinerary Stream", the Humber FAST team's prototype (August 2026), brought
 * into the app (backend api/routes/stream.py; docs/stream-2026-12.md). Paste a message or add a chat screenshot: the
 * words that may not mean what they say are marked and explained, the message's requests become a list of steps for
 * the calendar, and a screenshot becomes a map of who seems to feel what. No Stream history is saved to the account.
 */

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000'
const MAX_TEXT = 6000
const UNAVAILABLE = 'Stream couldn’t read that just now. Please try again in a minute.'
const OWN_MODEL_NO_PICTURES = 'Your own model reads words only, so it can’t read a screenshot, and Stream won’t send the picture to a cloud model instead. Copy the messages and paste them as text, or turn off “Use my own model” in Settings.'

type Outcome<T> =
  | { kind: 'done'; value: T; model: string | null; onDevice: boolean; safety: Safety | null }
  | { kind: 'said'; message: string; safety: Safety | null }

/** What the backend answered, as the page shows it: the result with its AI label, or what to say instead. */
function outcome<T>(json: any, onDevice: boolean, pick: (j: any) => T | null): Outcome<T> {
  const safety = readSafety(json?.safety)
  const message = typeof json?.message === 'string' ? json.message : typeof json?.error === 'string' ? json.error : null
  const usable = json && json.configured !== false && !json.dropped && !json.error && json.readsImages !== false
  const value = usable ? pick(json) : null
  if (value == null) return { kind: 'said', message: message || UNAVAILABLE, safety }
  const model = typeof json.modelLabel === 'string' ? json.modelLabel : typeof json.model === 'string' ? json.model : null
  return { kind: 'done', value, model, onDevice: onDevice || json.model === 'device', safety }
}

async function post(path: 'explain' | 'tasks' | 'screenshot', body: Record<string, unknown>): Promise<any> {
  const res = await fetchWithTimeout(`${API_URL}/api/stream/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(await backendAuthHeaders()) },
    body: JSON.stringify({ ...body, llm_config: toLlmConfig() }),
  })
  const out = await res.json().catch(() => null)
  if (!res.ok) {
    throw saidByServer(typeof out?.detail === 'string' ? out.detail : res.status === 401 ? 'Sign in again to use Stream.' : UNAVAILABLE)
  }
  return out
}

function Said({ message }: { message: string }) {
  return <p role="status" className="mt-3 rounded-lg border border-slate-300 bg-slate-50 p-3 text-slate-900">{message}</p>
}

export default function StreamPage() {
  const router = useRouter()
  const groupLines = useGroupLines()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<'explain' | 'tasks' | 'screenshot' | null>(null)
  const [warming, setWarming] = useState(false)
  const [onDevice, setOnDevice] = useState(false)
  const [reading, setReading] = useState(false)
  const [explained, setExplained] = useState<Outcome<{ text: string; words: Word[] }> | null>(null)
  const [plan, setPlan] = useState<Outcome<Plan> | null>(null)
  const [chat, setChat] = useState<Outcome<ChatReading> | null>(null)
  const [canSpeak, setCanSpeak] = useState(false)

  useEffect(() => {
    // The backend sleeps when idle: start waking it while they paste.
    wakeBackend()
    setCanSpeak(speechSupported())
    return () => stopSpeaking()
  }, [])

  const tooLong = text.length > MAX_TEXT

  const run = async (what: 'explain' | 'tasks', given?: string) => {
    const words = (given ?? text).trim()
    if (busy || words.length < 2 || words.length > MAX_TEXT) return
    setBusy(what)
    const timer = setTimeout(() => setWarming(true), 7000)
    let device = false
    try {
      // On the person's own model when "Use my own model" is on (lib/ownModelRoute.ts); asked first if it isn't ready.
      const json = await withOwnModel(what === 'explain' ? 'stream-explain' : 'stream-tasks', { text: words },
        () => post(what, { text: words }), { ask: true, onDevice: () => { device = true; setOnDevice(true) } })
      if (what === 'explain') {
        setExplained(outcome(json, device, (j) => (typeof j.text === 'string' ? { text: j.text, words: readWords(j.words, j.text) } : null)))
      } else {
        setPlan(outcome(json, device, (j) => readPlan(j.plan)))
      }
    } catch (e) {
      const said = { kind: 'said' as const, message: isTimeout(e) ? TAKING_LONGER : wordsFor(e, UNAVAILABLE), safety: null }
      if (what === 'explain') setExplained(said)
      else setPlan(said)
    } finally {
      clearTimeout(timer)
      setWarming(false)
      setOnDevice(false)
      setBusy(null)
    }
  }

  const readScreenshot = async (file: File | undefined) => {
    if (!file || busy) return
    if (!file.type.startsWith('image/')) {
      setChat({ kind: 'said', message: 'Choose a picture: a screenshot of the messages.', safety: null })
      return
    }
    const { loadOwnModel } = await import('@/lib/localModel')
    if (loadOwnModel().enabled) {
      setChat({ kind: 'said', message: OWN_MODEL_NO_PICTURES, safety: null })
      return
    }
    setBusy('screenshot')
    const timer = setTimeout(() => setWarming(true), 7000)
    try {
      const image = await photoToSend(file)
      if (!image) {
        setChat({ kind: 'said', message: 'That picture is too large to read, even made smaller. Try a screenshot of one screen of messages.', safety: null })
        return
      }
      const json = await post('screenshot', { image })
      setChat(outcome(json, false, (j) => readConversation(j)))
    } catch (e) {
      setChat({ kind: 'said', message: isTimeout(e) ? TAKING_LONGER : wordsFor(e, UNAVAILABLE), safety: null })
    } finally {
      clearTimeout(timer)
      setWarming(false)
      setBusy(null)
    }
  }

  const readAloud = () => {
    if (reading) {
      stopSpeaking()
      setReading(false)
      return
    }
    setReading(true)
    speakAll(speechChunks(text), () => setReading(false))
  }

  const clearAll = () => {
    stopSpeaking()
    setReading(false)
    setText('')
    setExplained(null)
    setPlan(null)
    setChat(null)
  }

  const care = [explained, plan, chat].some((o) => o?.safety?.care)

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-white">
      <div className="sticky z-10 border-b border-slate-200 surface-chrome" style={{ top: 'var(--nav-h, 0px)' }}>
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
          <button onClick={() => router.back()} className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100" aria-label="Back">
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-sky-400 to-indigo-600">
              <Waves className="h-4 w-4 text-white" aria-hidden="true" />
            </div>
            <div>
              <h1 className="font-bold leading-tight text-slate-900">Stream</h1>
              <p className="text-[0.6875rem] leading-tight text-slate-600">Make sense of a message</p>
            </div>
          </div>
        </div>
      </div>

      <main className="mx-auto max-w-3xl space-y-6 px-4 py-6">
        <section aria-labelledby="stream-start" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 id="stream-start" className="text-xl font-bold text-slate-900">What does this message mean?</h2>
          <p className="mt-2 text-slate-800">
            Paste a message, an email, a post or a letter. Stream marks the words that may not mean what they say, explains
            each one, and lists what the message asks you to do. Or add a screenshot of a chat.
          </p>
          <p className="mt-2 text-sm text-slate-700">
            Stream can be wrong. Check important details. What you paste goes to your chosen model. Remove private details
            first and crop screenshots before sending. Stream doesn’t save a history to your account. Cloud providers may
            retain requests under their terms. <Link href="/help#stream" className="font-medium text-indigo-800 underline underline-offset-2">About Stream</Link>
          </p>

          <label htmlFor="stream-text" className="mt-4 block font-semibold text-slate-900">The message</label>
          <textarea
            id="stream-text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={7}
            aria-describedby="stream-count"
            className="mt-1 w-full rounded-lg border border-slate-400 bg-white p-3 text-base text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600"
            placeholder="Paste or type it here"
          />
          <p id="stream-count" className={`mt-1 text-xs ${tooLong ? 'font-semibold text-red-700' : 'text-slate-600'}`}>
            {tooLong ? `That’s ${text.length.toLocaleString()} characters. Stream reads up to ${MAX_TEXT.toLocaleString()} at once: try one part of it.` : `${text.length.toLocaleString()} of ${MAX_TEXT.toLocaleString()} characters`}
          </p>

          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-slate-700">Try an example:</span>
            {EXAMPLES.map((e) => (
              <button key={e.label} type="button" onClick={() => setText(e.text)}
                className="min-h-[2.75rem] rounded-full border border-slate-300 bg-white px-3 font-medium text-slate-900 hover:bg-slate-50">
                {e.label}
              </button>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap gap-3">
            <button type="button" onClick={() => run('explain')} disabled={!!busy || text.trim().length < 2 || tooLong}
              className="inline-flex min-h-[2.75rem] items-center gap-2 rounded-lg bg-indigo-700 px-4 font-semibold text-white hover:bg-indigo-800 disabled:opacity-50">
              {busy === 'explain' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              Explain the words
            </button>
            <button type="button" onClick={() => run('tasks')} disabled={!!busy || text.trim().length < 2 || tooLong}
              className="inline-flex min-h-[2.75rem] items-center gap-2 rounded-lg border border-indigo-700 bg-white px-4 font-semibold text-indigo-900 hover:bg-indigo-50 disabled:opacity-50">
              {busy === 'tasks' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              What do I need to do?
            </button>
            {canSpeak && text.trim() && (
              <button type="button" onClick={readAloud}
                className="inline-flex min-h-[2.75rem] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 font-medium text-slate-900 hover:bg-slate-50">
                {reading ? <Square className="h-4 w-4" aria-hidden="true" /> : <Volume2 className="h-4 w-4" aria-hidden="true" />}
                {reading ? 'Stop reading' : 'Read it aloud'}
              </button>
            )}
            {(text || explained || plan || chat) && (
              <button type="button" onClick={clearAll}
                className="inline-flex min-h-[2.75rem] items-center rounded-lg px-3 font-medium text-slate-800 underline underline-offset-2 hover:text-slate-950">
                Clear
              </button>
            )}
          </div>

          <div className="mt-5 border-t border-slate-200 pt-4">
            <label htmlFor="stream-shot" className="flex items-center gap-2 font-semibold text-slate-900">
              <ScanText className="h-4 w-4" aria-hidden="true" />
              Or add a screenshot of a chat
            </label>
            <p id="stream-shot-hint" className="mt-1 text-sm text-slate-700">One screen of messages at a time reads best.</p>
            <input
              id="stream-shot"
              type="file"
              accept="image/*"
              aria-describedby="stream-shot-hint"
              disabled={!!busy}
              onChange={(e) => { void readScreenshot(e.target.files?.[0]); e.target.value = '' }}
              className="mt-2 block w-full text-sm text-slate-800 file:mr-3 file:min-h-[2.75rem] file:rounded-lg file:border-0 file:bg-slate-800 file:px-4 file:font-semibold file:text-white hover:file:bg-slate-900"
            />
          </div>

          <div role="status" aria-live="polite" className="mt-3 text-sm text-slate-700">
            {busy && (onDevice ? 'Reading it on your own device…' : warming ? 'Still reading: Stream can take up to a minute when it has been asleep.' : 'Reading…')}
          </div>
        </section>

        {care && <CrisisLines heading="Talk to someone now" headingLevel={2} groups={groupLines} reachOut />}

        {chat && (
          <section aria-labelledby="stream-chat" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" data-stream-section="chat">
            <h2 id="stream-chat" className="text-xl font-bold text-slate-900">The conversation</h2>
            {chat.kind === 'said' ? <Said message={chat.message} /> : !chat.value.isChat ? (
              <Said message="That doesn’t look like a chat. Try a screenshot of the messages themselves." />
            ) : (
              <>
                <Conversation summary={chat.value.summary} transcript={chat.value.transcript} map={chat.value.map} />
                <button type="button" disabled={!!busy || chat.value.text.length > MAX_TEXT}
                  onClick={() => { setText(chat.value.text); void run('explain', chat.value.text) }}
                  className="mt-4 inline-flex min-h-[2.75rem] items-center gap-2 rounded-lg bg-indigo-700 px-4 font-semibold text-white hover:bg-indigo-800 disabled:opacity-50">
                  Explain the words in these messages
                </button>
                <AiNote source={{ model: chat.model, onDevice: chat.onDevice }} safety={chat.safety} className="mt-3" />
              </>
            )}
          </section>
        )}

        {explained && (
          <section aria-labelledby="stream-words" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" data-stream-section="words">
            <h2 id="stream-words" className="text-xl font-bold text-slate-900">What the words mean</h2>
            {explained.kind === 'said' ? <Said message={explained.message} /> : (
              <>
                <Explained text={explained.value.text} words={explained.value.words} />
                <AiNote source={{ model: explained.model, onDevice: explained.onDevice }} safety={explained.safety} className="mt-3" />
              </>
            )}
          </section>
        )}

        {plan && (
          <section aria-labelledby="stream-plan" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" data-stream-section="plan">
            <h2 id="stream-plan" className="text-xl font-bold text-slate-900">What to do</h2>
            {plan.kind === 'said' ? <Said message={plan.message} /> : (
              <>
                <TaskPlan plan={plan.value} />
                <AiNote source={{ model: plan.model, onDevice: plan.onDevice }} safety={plan.safety} className="mt-3" />
              </>
            )}
          </section>
        )}

        <p className="text-xs text-slate-600">
          Stream began as a prototype by the Humber FAST team, and is part of Autinerary now.
        </p>
      </main>
    </div>
  )
}
