/**
 * Server only: the one way the two web apps ask a cloud model something. Here, the help chat, a pasted list, a photo
 * of a schedule and a contact form's labels; in ResourceHub, everything in its lib/llm.ts. Plans, the journal and
 * the assistant go through the backend (backend/core/llm.py). docs/gemini.md.
 *
 * With GOOGLE_VERTEX_API_KEY set, Google's Gemini answers, on our Google Cloud project; without it, OpenAI, as
 * before. The US endpoint alone does not establish processing or retention terms. The key goes in a header of its
 * own: Google refuses a request that also has an Authorization header.
 *
 * Whoever calls this asks lib/noAiServer.ts first whether the person's words may go to a model (lib/noAi.test.mjs
 * lists every caller). Nothing here logs what was sent or what came back. The same file in both apps
 * (scripts/qa/check-sponsored.mjs).
 */

const GOOGLE_URL = 'https://aiplatform.us.rep.googleapis.com/v1/projects/autinerary-ai/locations/us/endpoints/openapi'
const GEMINI = 'google/gemini-3.5-flash-lite'

type Part = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }
export type AiMessage = { role: 'system' | 'user' | 'assistant'; content: string | Part[] }

export interface AskOptions {
  maxTokens: number
  temperature?: number
  /** For each of the two tries, with Gemini; OpenAI's models write more slowly, and get twice this. */
  timeoutMs?: number
  /** An OpenAI model to try before the usual ones (an environment variable). Not used with Gemini. */
  openaiModel?: string
}

/** Whether Google's model answers. Our app keeps it off for under-18 accounts (lib/childAccount.ts). */
export const usesGoogle = () => !!process.env.GOOGLE_VERTEX_API_KEY
export const cloudAiReady = () => usesGoogle() || !!process.env.OPENAI_API_KEY

function company(openaiModel?: string) {
  const base = (url: string) => url.replace(/\/$/, '')
  // The two *_BASE_URL are for stand-ins in local tests.
  if (process.env.GOOGLE_VERTEX_API_KEY) {
    return {
      url: `${base(process.env.GOOGLE_VERTEX_BASE_URL || GOOGLE_URL)}/chat/completions`,
      headers: { 'x-goog-api-key': process.env.GOOGLE_VERTEX_API_KEY } as Record<string, string>,
      models: [GEMINI],
      jsonLists: true,
      slower: 1,
    }
  }
  return {
    url: `${base(process.env.OPENAI_BASE_URL || 'https://api.openai.com')}/v1/chat/completions`,
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY || ''}` } as Record<string, string>,
    // The next one only when a model has been retired.
    models: [openaiModel, 'gpt-4o-mini', 'gpt-4o'].filter((m): m is string => !!m),
    // Its JSON mode writes an object, never a list.
    jsonLists: false,
    slower: 2,
  }
}

async function ask(messages: AiMessage[], o: AskOptions, json?: 'object' | 'list') {
  const to = company(o.openaiModel)
  const post = (model: string) => fetch(to.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...to.headers },
    body: JSON.stringify({
      model,
      messages,
      max_tokens: o.maxTokens,
      ...(o.temperature === undefined ? {} : { temperature: o.temperature }),
      ...(json === 'object' || (json === 'list' && to.jsonLists) ? { response_format: { type: 'json_object' } } : {}),
    }),
    signal: AbortSignal.timeout((o.timeoutMs ?? 15_000) * to.slower),
    cache: 'no-store',
  })
  let failed = 'not set up'
  for (const model of to.models) {
    let res = await post(model).catch(() => null)
    if (!res || res.status === 429 || res.status >= 500) {
      // Stalled, busy, or down for a moment: once more, a second later.
      await new Promise((r) => setTimeout(r, 1000))
      res = await post(model)
    }
    if (res.ok) {
      const choice = (await res.json())?.choices?.[0]
      // Gemini can send a choice with no message in it (cut off before any words): no words, not an error.
      return { text: String(choice?.message?.content ?? '').trim(), cutOff: choice?.finish_reason === 'length' }
    }
    failed = `${res.status}`
    if (!/does not exist|not found|unknown model/i.test(await res.text())) break
  }
  throw new Error(`the model answered ${failed}`)
}

/**
 * Without Markdown's marks: the pages show an answer's words as they are, and Gemini writes ** and * in most of its chat
 * answers. The backend's version: core/llm.py, without_markdown.
 */
export function plain(text: string): string {
  const once = (t: string) => t
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    .replace(/^([ \t]*)\*[ \t]+/gm, '$1- ')
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1 ($2)')
    // Bold and italics, not f**k.
    .replace(/(?<![\w*])(\*{1,3})(?=[^\s*])([^*\n]*[^\s*])\1(?![\w*])/g, '$2')
  return once(once(text))   // twice: italics inside bold
}

/** The model's words, or '' when it had none. Throws when it couldn't be reached. */
export const askCloud = async (messages: AiMessage[], o: AskOptions): Promise<string> => plain((await ask(messages, o)).text)

/**
 * The model's JSON, read. Asked once more when it can't be read (1 in 120 of Gemini's answers on 25 December 2026
 * left a quotation mark as it was), with twice the room when the answer was cut off. Null when it still can't be;
 * throws when the model couldn't be reached.
 */
export async function askCloudForJson(messages: AiMessage[], shape: 'object' | 'list', o: AskOptions): Promise<unknown> {
  for (let tries = 0, maxTokens = o.maxTokens; tries < 2; tries++) {
    const { text, cutOff } = await ask(messages, { ...o, maxTokens }, shape)
    try {
      // Some models put a ``` fence around it.
      const read = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''))
      if (shape === 'list' ? Array.isArray(read) : read && typeof read === 'object' && !Array.isArray(read)) return read
    } catch { /* asked again */ }
    if (cutOff) maxTokens *= 2
  }
  return null
}
