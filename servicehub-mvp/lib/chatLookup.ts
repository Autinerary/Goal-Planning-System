/** What the chats show from ResourceHub, and what the browser sends so a
 * lookup can follow the conversation. Kept identical in both apps. */
export type SourceCard = { id: string; name: string; cost: string; from: 'This step' | 'This goal' | 'Directory'; note?: string }
/** Something to do when few or no listings fit: a message to send, and other places to look. */
export type NextMove = { message?: string; links: { name: string; url: string; note: string }[]; groupSearch?: string }
export type DirectoryResult = { reply: string; sources: SourceCard[]; next?: NextMove }

type Turn = { role: string; content: string; care?: boolean; sources?: unknown }

/** “Who can help me there?” is about what was said before it. Our own server
 * reads the kind of help and the place from these words, by rule. They are not
 * passed on to a model, and nothing from an urgent message is included. */
export function lookupContext(history: Turn[]) {
  const last = history.at(-1)
  return {
    // The whole chat: a need said once stays.
    earlier: history.filter((t) => t.role === 'user' && !t.care && t.content).slice(-50).map((t) => t.content.slice(0, 500)),
    afterLookup: last?.role === 'assistant' && Array.isArray(last.sources) && !last.care,
  }
}
