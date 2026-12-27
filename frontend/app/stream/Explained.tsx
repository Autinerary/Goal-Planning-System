'use client'

import { useMemo, useRef, useState } from 'react'
import { Volume2 } from 'lucide-react'
import { KIND_INFO, kindCounts, pieces, type Word } from '@/lib/stream'
import { speak } from '@/lib/speech'

/**
 * The passage with its marked words, and what each one means (Stream: lib/stream.ts). A mark is a button: it opens
 * its explanation in the list under the passage, which holds every explanation once, in reading order, for anyone who
 * would rather read the list.
 */
export default function Explained({ text, words }: { text: string; words: Word[] }) {
  const [open, setOpen] = useState<number | null>(null)
  const cardRefs = useRef<(HTMLLIElement | null)[]>([])

  // One card per explanation: a phrase found three times is explained once, and each of its marks opens that card.
  const { cards, cardOf } = useMemo(() => {
    const cards: Word[] = []
    const keys = new Map<string, number>()
    const cardOf = words.map((w) => {
      const key = `${w.word.toLowerCase()}|${w.category}|${w.simple}`
      if (!keys.has(key)) {
        keys.set(key, cards.length)
        cards.push(w)
      }
      return keys.get(key) as number
    })
    return { cards, cardOf }
  }, [words])
  const parts = useMemo(() => pieces(text, words), [text, words])
  const counts = kindCounts(words)

  const show = (card: number) => {
    setOpen(card)
    const el = cardRefs.current[card]
    if (el) {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      el.focus({ preventScroll: true })
    }
  }

  if (!words.length) {
    return <p className="mt-3 text-slate-800">Nothing here seems to need explaining: the words look like they mean what they say.</p>
  }

  return (
    <div className="mt-3">
      <p className="text-sm text-slate-700">
        {cards.length === 1 ? 'One part is marked.' : `${cards.length} parts are marked.`} Choose a marked part to see what
        it means, or read them all in the list below.
      </p>
      <ul className="mt-2 flex flex-wrap gap-2" aria-label="Kinds of words marked">
        {counts.map(({ kind, count }) => (
          <li key={kind} className={`inline-flex items-center gap-1.5 rounded-full border border-slate-300 px-2.5 py-0.5 text-xs font-medium text-slate-900 ${KIND_INFO[kind].tone}`}>
            {KIND_INFO[kind].label}: {count}
          </li>
        ))}
      </ul>

      <div className="mt-3 whitespace-pre-wrap break-words rounded-xl border border-slate-200 bg-white p-4 text-base leading-8 text-slate-900" data-stream-passage>
        {parts.map((p) => {
          if (!p.words.length) return <span data-no-i18n="true" key={p.start}>{p.text}</span>
          // Where marks overlap, the shortest one is this piece's: the most specific.
          const n = [...p.words].sort((a, b) => (words[a].end - words[a].start) - (words[b].end - words[b].start))[0]
          const w = words[n]
          const card = cardOf[n]
          return (
            <button
              key={p.start}
              type="button"
              onClick={() => show(card)}
              aria-expanded={open === card}
              aria-controls={`stream-card-${card}`}
              className={`rounded px-0.5 text-left underline decoration-2 underline-offset-4 hover:brightness-95 ${KIND_INFO[w.category].tone} ${open === card ? 'ring-2 ring-indigo-600' : ''}`}
              data-stream-mark={w.category}
            >
              {p.text}
              <span className="sr-only">{`, ${KIND_INFO[w.category].label}: show what it means`}</span>
            </button>
          )
        })}
      </div>

      <h3 className="mt-5 text-lg font-bold text-slate-900">What each one means</h3>
      <ol className="mt-2 space-y-3">
        {cards.map((w, i) => (
          <li
            key={`${w.start}-${w.category}`}
            id={`stream-card-${i}`}
            ref={(el) => { cardRefs.current[i] = el }}
            tabIndex={-1}
            className={`rounded-xl border p-4 outline-none ${open === i ? 'border-indigo-600 ring-2 ring-indigo-600' : 'border-slate-200'} bg-white`}
            data-stream-card
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-base font-bold text-slate-900">“{w.word}”</span>
              <span className={`rounded-full border border-slate-300 px-2 py-0.5 text-xs font-medium text-slate-900 ${KIND_INFO[w.category].tone}`}>
                {KIND_INFO[w.category].label}
              </span>
              {!w.sure && (
                <span className="rounded-full border border-slate-400 bg-white px-2 py-0.5 text-xs font-medium text-slate-800">Not certain</span>
              )}
            </div>
            {w.simple && <p className="mt-2 text-slate-900"><span className="font-semibold">What it means: </span>{w.simple}</p>}
            {w.in_context && <p className="mt-1 text-slate-800"><span className="font-semibold">Here: </span>{w.in_context}</p>}
            <p className="mt-1 text-xs text-slate-600">{KIND_INFO[w.category].about}</p>
            <button
              type="button"
              onClick={() => speak(`${w.word}. ${w.simple} ${w.in_context}`)}
              className="mt-2 inline-flex min-h-[2.75rem] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 hover:bg-slate-50"
            >
              <Volume2 className="h-4 w-4" aria-hidden="true" />
              Read aloud<span className="sr-only">{`: ${w.word}`}</span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  )
}
