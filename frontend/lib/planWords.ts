/**
 * The steps of somebody's plan in the language they chose. A plan is written, and worked on, in English: its rules
 * read English. A page finds each of its texts here by the whole text, wherever it stands (lib/pageWords.ts):
 * - our own words, as in a plan made without AI, are in lib/phrases/<language>.json like any others;
 * - what the AI wrote, Google's Gemini translates once (POST /api/me/plan-words). The translation is kept in this
 *   browser until the person signs out (lib/personalData.ts).
 * With AI turned off, on an account for someone under 18, or with a model of their own, nothing is sent, and what the
 * AI wrote stays in English. So do their goals, which are their own words, and the services beside a step.
 */
import type { Find, Own } from './phrases.js'
import { plain } from './phrases.js'
import { loadOwnModel } from './localModel'
import { noAiOn } from './noAi'
import { loadPreferences } from './preferences'

/** What of a plan is text for people. Its ids, goals, norms and settings aren't. */
const TEXT = /^(name|title|description|explanation|insight|reason|motivation|theme|helperTricks|tips|avoid|adjustments|recommendations?)$/

/** Every text of a plan that a page can show, the steps' names first. */
export function planTexts(plan: unknown): string[] {
  const names = new Set<string>(), found = new Set<string>(), theirs = new Set<string>()
  const read = (value: unknown, key: string) => {
    if (typeof value === 'string') { if (TEXT.test(key) && /\p{L}{2}/u.test(value)) found.add(value.trim()) }
    else if (Array.isArray(value)) value.forEach((v) => read(v, key))
    else if (value && typeof value === 'object') {
      const part = value as Record<string, unknown>
      // A service or a product: it keeps its own words.
      if ('resourceId' in part || 'url' in part) return
      const isGoal = Array.isArray(part.milestones)
      if (typeof part.goal === 'string') theirs.add(part.goal.trim())
      if (isGoal) for (const m of part.milestones as { name?: unknown }[]) if (typeof m?.name === 'string') names.add(m.name.trim())
      for (const [k, v] of Object.entries(part)) if (k !== 'userProfile' && !(isGoal && /^(name|title|description)$/.test(k))) read(v, k)
    }
  }
  read(plan, '')
  const goals = (plan as { userProfile?: { goals?: unknown } } | null)?.userProfile?.goals
  if (Array.isArray(goals)) for (const goal of goals) theirs.add(String(goal).trim())
  return [...new Set([...names, ...found])].filter((text) => found.has(text) && !theirs.has(text))
}

export type Words = Record<string, string>

/** What we can say of a plan, as a page looks it up, and the texts that have no translation yet. */
export function planBook(texts: string[], words: Words, find: Find): { own: Own; missing: string[] } {
  const said = new Map<string, string>(), missing: string[] = []
  for (const text of texts) {
    const found = find(text) ?? words[text]
    if (found === undefined) missing.push(text)
    else said.set(plain(text), found)
  }
  return { own: (text) => said.get(plain(text)), missing }
}

/** As many texts as go in one request, in order. */
export function parts(texts: string[], most = 80, letters = 12_000): string[][] {
  const out: string[][] = []
  let size = 0
  for (const text of texts) {
    if (!out.length || out.at(-1)!.length >= most || size + text.length > letters) { out.push([]); size = 0 }
    out.at(-1)!.push(text)
    size += text.length
  }
  return out
}

// ------------------------------------------------------------------ in the browser
const KEY = 'autinerary_plan_words'
type Kept = { user: string; lang: string; words: Words }

/** The translations this browser has for this person, in this language. */
export function keptWords(user: string, lang: string): Words {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) || 'null') as Kept | null
    return kept?.user === user && kept.lang === lang && kept.words && typeof kept.words === 'object' ? kept.words : {}
  } catch {
    return {}
  }
}
/** Adds new ones, and lets go of what isn't in the plan any more. */
function keep(user: string, lang: string, texts: string[], more: Words): Words {
  const now = { ...keptWords(user, lang), ...more }
  const words = Object.fromEntries(texts.filter((text) => Object.hasOwn(now, text)).map((text) => [text, now[text]]))
  try { localStorage.setItem(KEY, JSON.stringify({ user, lang, words } satisfies Kept)) } catch { /* full or blocked: for this visit only */ }
  return words
}

const asked = new Set<string>()
let refused = false

/** Has the missing texts translated, some at a time, each once a visit. `show` gets every translation there is so far. */
export async function translatePlan(user: string, lang: string, texts: string[], missing: string[], show: (words: Words) => void, wanted: () => boolean): Promise<void> {
  if (refused || noAiOn(loadPreferences()) || loadOwnModel().enabled) return
  for (const part of parts(missing.filter((text) => !asked.has(`${lang} ${text}`)))) {
    if (!wanted()) return
    for (const text of part) asked.add(`${lang} ${text}`)
    try {
      const res = await fetch('/api/me/plan-words', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lang, texts: part }),
      })
      if (res.status === 403) refused = true
      if (!res.ok) return
      const { words } = (await res.json()) as { words?: Words }
      const all = keep(user, lang, texts, words ?? {})
      if (wanted()) show(all)
    } catch {
      return // offline: the next visit asks again
    }
  }
}
