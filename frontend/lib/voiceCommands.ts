/**
 * What someone said, as a command (Odosa, October 2026: "give anyone who
 * selects 'blind' or something similar [a way] to 'voice command' & 'talk'
 * with the app to navigate it"). Plain words, forgiving about "please",
 * "the", "my" and the order people say things in: in English, and in the
 * language someone reads the app in (lib/voiceWords.ts). Pure, so it is
 * tested on its own (lib/voiceCommands.test.mjs); the microphone is in
 * app/components/VoiceNavigation.tsx.
 */
import { SPOKEN } from './voiceWords.js'

export type VoiceCommand =
  | { kind: 'go'; to: string; label: string }
  | { kind: 'back' }
  | { kind: 'scroll'; dir: 'up' | 'down' | 'top' | 'bottom' }
  | { kind: 'read' }
  | { kind: 'stop' }
  | { kind: 'help' }
  | { kind: 'where' }
  | { kind: 'click'; name: string }
  | { kind: 'search'; query: string }
  | { kind: 'ask'; question: string }
  | { kind: 'unknown'; heard: string }

/** Places someone can ask for by name, and the words that mean them. */
export const DESTINATIONS: { to: string; label: string; words: string[] }[] = [
  { to: '/path', label: 'your Path', words: ['path', 'home', 'my plan', 'plan', 'dashboard'] },
  { to: 'next-step', label: 'your next step', words: ['next step', 'my next step', 'next milestone'] },
  { to: '/calendar', label: 'the Calendar', words: ['calendar', 'schedule', 'today'] },
  { to: '/races', label: 'Races', words: ['races', 'race', 'goals'] },
  { to: '/pit-stop', label: 'Pit Stop', words: ['pit stop', 'tools'] },
  { to: '/hare-world', label: 'Hare World', words: ['hare world', 'people', 'friends', 'messages'] },
  { to: '/reflection', label: 'your Journal', words: ['journal', 'reflection', 'diary'] },
  { to: '/assistant', label: 'the Assistant', words: ['assistant', 'chat'] },
  { to: '/stream', label: 'Stream', words: ['stream', 'explain a message', 'make sense of a message'] },
  { to: '/agents', label: 'My agents', words: ['my agents', 'agents'] },
  { to: '/help', label: 'Help', words: ['help page', 'help center'] },
  { to: '/profile', label: 'your profile', words: ['profile', 'my profile', 'account'] },
  { to: '/profile/settings', label: 'Settings', words: ['settings'] },
  { to: '/profile/accessibility', label: 'Accessibility settings', words: ['accessibility', 'accessibility settings'] },
  { to: 'hub:/', label: 'ResourceHub', words: ['resourcehub', 'resource hub', 'resources', 'services', 'find resources'] },
  { to: 'hub:/community', label: 'Tidbits', words: ['tidbits', 'tidbit', 'community'] },
  { to: 'hub:/shop', label: 'the shop', words: ['shop', 'store', 'products'] },
]

/** Without capitals, accents or marks, so that “Dónde estoy?” is “donde estoy”. */
const plain = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").normalize('NFD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss').replace(/[^\p{L}\p{N}\s']/gu, ' ').replace(/\s+/g, ' ').trim()

const clean = (s: string) =>
  plain(s)
    .replace(/\b(please|can you|could you|would you|i want to|i'd like to|let's|now|thanks|thank you)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** `lang` is the language the person reads the app in. */
export function parseVoiceCommand(said: string, lang = 'en'): VoiceCommand {
  return (Object.hasOwn(SPOKEN, lang) && inTheirWords(said, SPOKEN[lang], lang === 'zh')) || inEnglish(said)
}

function inEnglish(said: string): VoiceCommand {
  const t = clean(said)
  if (!t) return { kind: 'unknown', heard: said }
  if (/^(stop|quiet|be quiet|stop reading|stop talking|pause|cancel)$/.test(t)) return { kind: 'stop' }
  if (/^(help|what can i say|commands|what are the commands|list commands)$/.test(t)) return { kind: 'help' }
  if (/^(where am i|what page is this|what is this page)$/.test(t)) return { kind: 'where' }
  if (/^(go back|back|previous page)$/.test(t)) return { kind: 'back' }
  if (/^(read( this| the)?( page)?|read it|read aloud|read to me)$/.test(t)) return { kind: 'read' }
  const scroll = t.match(/^(scroll|go|page) (up|down)$|^(scroll )?(to )?(the )?(top|bottom)$/)
  if (scroll) return { kind: 'scroll', dir: (scroll[2] || scroll[6]) as 'up' | 'down' | 'top' | 'bottom' }
  const search = t.match(/^(search|look|find|search resourcehub)( for)? (.+)$/)
  if (search && search[3] && !DESTINATIONS.some((d) => d.words.includes(search[3]))) return { kind: 'search', query: search[3].slice(0, 200) }
  const ask = t.match(/^(ask|ask the assistant|question)( about)? (.+)$/)
  if (ask) return { kind: 'ask', question: said.replace(/^\s*(please\s+)?(ask( the assistant)?|question)(\s+about)?\s+/i, '').trim().slice(0, 500) }
  const click = t.match(/^(click|press|tap|select|choose|push)( on)?( the)? (.+?)( button| link)?$/)
  if (click) return { kind: 'click', name: click[4] }
  const go = t.match(/^(go to|open|show( me)?|take me to|show)( the| my)? (.+)$/)
  const place = (go ? go[4] : t).replace(/^(the|my) /, '')
  const dest = DESTINATIONS.find((d) => d.words.includes(place))
  if (dest) return { kind: 'go', to: dest.to, label: dest.label }
  return { kind: 'unknown', heard: said }
}

/** A command in another language, or null when it isn't one. What follows a verb is given back as it was said. */
function inTheirWords(said: string, words: (typeof SPOKEN)[string], chinese: boolean): VoiceCommand | null {
  // Word by word (in Chinese, sign by sign), so that the plain form and what was said can be cut in the same place.
  const space = chinese ? '' : ' '
  let heard = (chinese ? [...said.replace(/[^\p{L}\p{N}]/gu, '')] : said.replace(/(['’-])/g, '$1 ').split(/\s+/)).filter((word) => plain(word).replace(/'/g, ''))
  const text = () => heard.map((word) => plain(word).replace(/'/g, '')).join(space)
  const size = (part: string) => (chinese ? part.length : part.trim().split(' ').length)
  const starts = (list: string) => new RegExp(`^(?:${list})(?=${chinese ? '.' : ' '})`).exec(text())?.[0]
  const ends = (list: string) => new RegExp(`${space}(?:${list})$`).exec(text())?.[0]
  const without = (begin: string | undefined, end?: string) => heard.slice(begin ? size(begin) : 0, end ? -size(end) : undefined)
  const isAll = (list: string) => new RegExp(`^(?:${list})$`).test(text())
  const asSaid = (part: string[]) => part.join(space).replace(/(['’-]) /g, '$1').replace(/^[\s"“”«»„¿¡]+|[\s"“”«»,.!]+$/g, '')

  for (let part = starts(words.polite); part; part = starts(words.polite)) heard = without(part)
  for (let part = ends(words.polite); part; part = ends(words.polite)) heard = without(undefined, part)
  if (!heard.length) return null
  for (const kind of ['stop', 'help', 'where', 'back', 'read'] as const) if (isAll(words[kind])) return { kind }
  for (const dir of ['top', 'bottom', 'up', 'down'] as const) if (isAll(words[dir])) return { kind: 'scroll', dir }

  const whole = heard
  /** A page by one of its names, with or without the small words before it: “meine Assistenten” isn't “den Assistenten”. */
  const place = (part: string[]): VoiceCommand | null => {
    heard = part
    while (heard.length) {
      const at = words.places.findIndex((names) => isAll(chinese ? `(?:${names})(?:${words.button})?` : names))
      if (at >= 0) return { kind: 'go', to: DESTINATIONS[at].to, label: DESTINATIONS[at].label }
      const small = starts(words.small)
      if (!small) return null
      heard = without(small)
    }
    return null
  }
  /** What comes after (or in German also before) one of these verbs. */
  const after = (first: string, last?: string) => {
    heard = whole
    const begin = starts(first)
    if (begin) return without(begin)
    const end = last && ends(last)
    return end ? without(undefined, end) : null
  }

  const search = after(words.search)
  if (search) return place(search) || { kind: 'search', query: asSaid(search).slice(0, 200) }
  const ask = after(words.ask)
  if (ask) return { kind: 'ask', question: asSaid(ask).slice(0, 500) }
  const click = after(words.click, words.clickLast)
  if (click) {
    heard = click
    for (let part = starts(words.small); part; part = starts(words.small)) heard = without(part)
    const button = ends(words.button)
    if (button && button !== text()) heard = without(undefined, button)
    return { kind: 'click', name: asSaid(heard) }
  }
  return place(after(words.go, words.goLast) || whole)
}

/** In the voice-guided intro: on, back or out of it. */
export function introCommand(said: string, lang = 'en'): 'next' | 'back' | 'skip' | null {
  const text = plain(said).replace(/'/g, ' ')
  const theirs = Object.hasOwn(SPOKEN, lang) ? SPOKEN[lang].intro : null
  const says = (list: string) => new RegExp(lang === 'zh' ? list : `\\b(?:${list})\\b`).test(text)
  if (theirs) for (const kind of ['skip', 'back', 'next'] as const) if (says(theirs[kind])) return kind
  if (/\b(next|continue|forward|go on|okay|ok)\b/.test(text)) return 'next'
  if (/\b(back|previous)\b/.test(text)) return 'back'
  if (/\b(skip|close|exit|stop|done|finish|start|got it|let s go|explore)\b/.test(text)) return 'skip'
  return null
}

/** Which kind of a language the browser should listen for: its own, when it is set to one. */
export function listenFor(lang: string, browser: readonly string[] = []): string {
  if (!Object.hasOwn(SPOKEN, lang)) return 'en-US'
  return browser.find((one) => one.toLowerCase().startsWith(`${lang}-`)) || SPOKEN[lang].locale
}

/** What to say for "help". */
export const VOICE_HELP =
  'You can say: go to calendar, go to my next step, open ResourceHub, go back, scroll down, read this page, stop, where am I, click and a button\'s name, search for and what you need, or ask and a question for the assistant.'

/**
 * The control a spoken name means: an exact name first, then one that starts
 * with it, then one that contains it. Names are what a screen reader would
 * read: aria-label, the label, or the visible text.
 */
export function bestMatch<T extends { name: string }>(spoken: string, options: T[]): T | null {
  // Without spaces: Chinese is heard without them, and written with them around a name.
  const bare = (text: string) => clean(text).replace(/[ ']/g, '')
  const s = bare(spoken)
  if (!s) return null
  const named = options.map((o) => ({ o, n: bare(o.name) })).filter((x) => x.n)
  return (
    named.find((x) => x.n === s)?.o ||
    named.find((x) => x.n.startsWith(s))?.o ||
    named.find((x) => x.n.includes(s))?.o ||
    null
  )
}
