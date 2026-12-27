'use client'

import { mapSentences, type ConversationMap } from '@/lib/stream'

export type Line = { speaker: string; time: string; text: string }

/**
 * A chat screenshot, read: the messages as text, and a map of the conversation in sentences (who seems to feel what
 * about what, with the words that suggest it and how sure it is). Tone is hard to read from text, so every reading
 * says how sure it is.
 */
export default function Conversation({ summary, transcript, map }: { summary: string; transcript: Line[]; map: ConversationMap }) {
  const sentences = mapSentences(map)
  return (
    <div className="mt-3 space-y-5">
      {summary && <p className="text-slate-900"><span className="font-semibold">In short: </span>{summary}</p>}

      <section aria-labelledby="stream-transcript">
        <h3 id="stream-transcript" className="text-lg font-bold text-slate-900">The messages</h3>
        <ol className="mt-2 space-y-2">
          {transcript.map((line, i) => (
            <li key={i} className={`max-w-[85%] rounded-2xl border px-3 py-2 ${line.speaker === 'You' ? 'ml-auto border-indigo-200 bg-indigo-50' : 'border-slate-200 bg-white'}`}>
              <span className="block text-xs font-semibold text-slate-700">
                {line.speaker}{line.time ? <span className="font-normal">, {line.time}</span> : null}
              </span>
              <span className="whitespace-pre-wrap text-slate-900" data-no-i18n="true">{line.text}</span>
            </li>
          ))}
        </ol>
      </section>

      {(map.participants.length > 0 || map.topics.length > 0) && (
        <section aria-labelledby="stream-map">
          <h3 id="stream-map" className="text-lg font-bold text-slate-900">The conversation, mapped</h3>
          {map.participants.length > 0 && (
            <p className="mt-2 text-slate-900"><span className="font-semibold">Who’s in it: </span>{map.participants.map((p) => p.label).join(', ')}</p>
          )}
          {map.topics.length > 0 && (
            <>
              <h4 className="mt-3 font-semibold text-slate-900">What they talked about</h4>
              <ul className="mt-1 list-disc space-y-1 pl-6 text-slate-900">
                {map.topics.map((t) => (
                  <li key={t.id}>{t.label}{t.description ? <span className="text-slate-700">: {t.description}</span> : null}</li>
                ))}
              </ul>
            </>
          )}
          {sentences.length > 0 && (
            <>
              <h4 className="mt-3 font-semibold text-slate-900">How people seem to feel</h4>
              <ul className="mt-1 space-y-2">
                {sentences.map((s, i) => (
                  <li key={i} className="rounded-lg border border-slate-200 bg-white p-3 text-slate-900" data-stream-reading>
                    {s.text} <span className="text-sm text-slate-700">({s.sure})</span>
                    {s.evidence && <span className="block text-sm text-slate-700">Because of: “{s.evidence}”</span>}
                  </li>
                ))}
              </ul>
            </>
          )}
          <p className="mt-2 text-xs text-slate-600">
            These are readings of the words, not facts about anyone. If something matters, ask the person what they meant.
          </p>
        </section>
      )}
    </div>
  )
}
