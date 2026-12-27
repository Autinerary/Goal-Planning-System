/**
 * Stream: make sense of a message (app/stream; backend api/routes/stream.py; docs/stream-2026-12.md). From
 * "Autinerary Stream", the Humber FAST team's prototype (August 2026), brought into Autinerary.
 *
 * What the page needs that isn't drawing: the eight kinds of hard-to-read words in plain names, the text cut into
 * pieces for its marks, a task's deadline as a date and time for the calendar, and the conversation map in words.
 */

export const KINDS = [
  'Idiomatic Expression',
  'Metaphorical Language',
  'Politeness Expressions',
  'Social Cue',
  'Sarcasm/Irony',
  'Multiple Meanings',
  'Abstract Concept',
  'Emotion/Feeling',
] as const
export type Kind = typeof KINDS[number]

/** Each kind's plain name and what it is. Its colour (`tone`) is never the only sign: each mark is underlined, and
 *  what it is is written on its card. */
export const KIND_INFO: Record<Kind, { label: string; about: string; tone: string }> = {
  'Idiomatic Expression': { label: 'Saying', about: 'A fixed phrase that means something other than its words.', tone: 'bg-amber-100 decoration-amber-700' },
  'Metaphorical Language': { label: 'Word picture', about: 'Words that describe one thing as if it were another.', tone: 'bg-lime-100 decoration-lime-700' },
  'Politeness Expressions': { label: 'Polite words', about: 'Polite words that can soften a no, or a request.', tone: 'bg-sky-100 decoration-sky-700' },
  'Social Cue': { label: 'Social cue', about: 'Words or behaviour that may hint at something not said.', tone: 'bg-violet-100 decoration-violet-700' },
  'Sarcasm/Irony': { label: 'Sarcasm', about: 'Words that may mean the opposite of what they say.', tone: 'bg-rose-100 decoration-rose-700' },
  'Multiple Meanings': { label: 'More than one meaning', about: 'A word that can mean different things.', tone: 'bg-teal-100 decoration-teal-700' },
  'Abstract Concept': { label: 'Big idea', about: 'An idea that is hard to picture.', tone: 'bg-orange-100 decoration-orange-700' },
  'Emotion/Feeling': { label: 'Feeling', about: 'A word for a feeling or a mood.', tone: 'bg-pink-100 decoration-pink-700' },
}

export function isKind(value: unknown): value is Kind {
  return typeof value === 'string' && (KINDS as readonly string[]).includes(value)
}

/** One explained phrase, where it is in the text (UTF-16 units, as a JavaScript string counts). */
export type Word = { word: string; category: Kind; simple: string; in_context: string; sure: boolean; start: number; end: number }

/** The backend's words, kept only when they fit the text they're for. */
export function readWords(raw: unknown, text: string): Word[] {
  if (!Array.isArray(raw)) return []
  const out: Word[] = []
  for (const w of raw) {
    if (!w || typeof w !== 'object') continue
    const { word, category, simple, in_context, sure, start, end } = w as Record<string, unknown>
    if (!isKind(category) || typeof start !== 'number' || typeof end !== 'number') continue
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > text.length) continue
    out.push({ word: typeof word === 'string' ? word : text.slice(start, end), category, simple: String(simple || ''),
      in_context: String(in_context || ''), sure: sure !== false, start, end })
  }
  return out
}

/** A piece of the text, and the explained phrases that cover it (none for plain text). */
export type Piece = { text: string; start: number; end: number; words: number[] }

/** The text in pieces, each covered by the same phrases throughout: overlapping phrases ("went quiet" and "quiet")
 *  make more pieces, never a mark inside a mark. `words` are indexes into the list given. */
export function pieces(text: string, words: Word[]): Piece[] {
  const cuts = new Set<number>([0, text.length])
  for (const w of words) {
    cuts.add(Math.max(0, Math.min(text.length, w.start)))
    cuts.add(Math.max(0, Math.min(text.length, w.end)))
  }
  const sorted = Array.from(cuts).sort((a, b) => a - b)
  const out: Piece[] = []
  for (let i = 0; i < sorted.length - 1; i++) {
    const [start, end] = [sorted[i], sorted[i + 1]]
    if (end <= start) continue
    const covering = words.map((w, n) => (w.start <= start && w.end >= end ? n : -1)).filter((n) => n >= 0)
    const last = out[out.length - 1]
    if (last && last.words.join() === covering.join()) {
      last.end = end
      last.text = text.slice(last.start, end)
    } else {
      out.push({ text: text.slice(start, end), start, end, words: covering })
    }
  }
  return out
}

/** How many of each kind, in the kinds' order, for the key above the text. */
export function kindCounts(words: Word[]): { kind: Kind; count: number }[] {
  return KINDS.map((kind) => ({ kind, count: words.filter((w) => w.category === kind).length })).filter((k) => k.count > 0)
}

// ---- What to do -------------------------------------------------------------------------------------------------

export type Task = {
  order: number; task: string; what_to_do: string; priority: string; deadline: string; deadline_type: string
  depends_on: string; deliverable: string; contact: string; why: string; watch_out: string
}
export type Plan = {
  has_tasks: boolean; summary: string; tasks: Task[]
  hidden_meanings: { phrase: string; literal: string; meaning: string }[]; questions: string[]; reply: string
}

const str = (v: unknown) => (typeof v === 'string' ? v : '')
const list = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : []

/** The backend's plan (core/stream/plans.py has tidied it), read without trusting its shape. */
export function readPlan(raw: unknown): Plan | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const tasks: Task[] = list(r.tasks).map((t, i) => ({
    order: typeof t.order === 'number' ? t.order : i + 1, task: str(t.task), what_to_do: str(t.what_to_do),
    priority: str(t.priority) || 'unclear', deadline: str(t.deadline), deadline_type: str(t.deadline_type) || 'no_clear_deadline',
    depends_on: str(t.depends_on), deliverable: str(t.deliverable), contact: str(t.contact), why: str(t.why), watch_out: str(t.watch_out),
  })).filter((t) => t.task || t.what_to_do)
  return {
    has_tasks: tasks.length > 0,
    summary: str(r.summary),
    tasks,
    hidden_meanings: list(r.hidden_meanings).map((h) => ({ phrase: str(h.phrase), literal: str(h.literal), meaning: str(h.meaning) })).filter((h) => h.phrase && h.meaning),
    questions: (Array.isArray(r.questions) ? r.questions : []).filter((q): q is string => typeof q === 'string' && !!q.trim()),
    reply: tasks.length ? str(r.reply) : '',
  }
}

export const PRIORITY_WORDS: Record<string, string> = {
  urgent: 'Urgent', high: 'High', medium: 'Medium', low: 'Low', unclear: 'Not clear',
}

export function deadlineWords(task: Pick<Task, 'deadline' | 'deadline_type'>): string {
  const said = (task.deadline || '').trim()
  if (said && said.toLowerCase() !== 'unclear') return said
  return task.deadline_type === 'immediate' ? 'Now' : 'No clear deadline'
}

const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

const pad = (n: number) => String(n).padStart(2, '0')
export const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const plusDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)

/** A clock time in the deadline's words ("2 PM", "2:30pm", "14:00", "noon", "end of day"), as HH:MM, or null. */
export function timeIn(words: string): string | null {
  const s = (words || '').toLowerCase()
  if (/\bnoon\b|\bmidday\b/.test(s)) return '12:00'
  if (/\bmidnight\b/.test(s)) return '23:59'
  const ampm = s.match(/\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)(?![a-z])/)
  if (ampm) {
    let hour = Number(ampm[1]) % 12
    if (ampm[3].startsWith('p')) hour += 12
    const minute = Number(ampm[2] || 0)
    return hour < 24 && minute < 60 ? `${pad(hour)}:${pad(minute)}` : null
  }
  const clock = s.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/)
  if (clock) return `${pad(Number(clock[1]))}:${clock[2]}`
  if (/\b(eod|end of (the )?(work )?day|close of business|cob)\b/.test(s)) return '17:00'
  return null
}

/** A day named in the deadline's words: a weekday (the next one, today included) or a month and day (this year,
 *  or next year once it has passed). Numbers alone ("12/18") are left out: day and month can be either way round. */
export function dayIn(words: string, today: Date): Date | null {
  const s = (words || '').toLowerCase()
  const md = s.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/)
    || s.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/)
  if (md) {
    const [month, day] = /^\d/.test(md[1]) ? [MONTHS.indexOf(md[2]), Number(md[1])] : [MONTHS.indexOf(md[1]), Number(md[2])]
    let date = new Date(today.getFullYear(), month, day)
    if (date.getMonth() !== month) return null
    if (date < new Date(today.getFullYear(), today.getMonth(), today.getDate())) date = new Date(today.getFullYear() + 1, month, day)
    return date
  }
  const named = DAY_NAMES.findIndex((d) => new RegExp(`\\b${d}\\b`).test(s))
  if (named >= 0) {
    const ahead = (named - today.getDay() + 7) % 7
    return plusDays(today, /\bnext\s+\w+day\b/.test(s) && ahead === 0 ? 7 : ahead)
  }
  return null
}

/** When to put a task in the calendar: its date (today when the message gives none, so it is easy to change) and
 *  its time, if the message gives one. */
export function whenFor(task: Pick<Task, 'deadline' | 'deadline_type'>, today: Date): { date: string; time: string | null } {
  const words = task.deadline || ''
  let time = timeIn(words)
  let day: Date | null = dayIn(words, today)
  switch (task.deadline_type) {
    case 'immediate': case 'overdue': case 'today': case 'today_specific_time':
      day = today
      break
    case 'tomorrow': case 'tomorrow_morning': case 'tomorrow_afternoon':
      day = plusDays(today, 1)
      time = time ?? (task.deadline_type === 'tomorrow_morning' ? '09:00' : task.deadline_type === 'tomorrow_afternoon' ? '14:00' : null)
      break
    case 'this_weekend':
      day = day ?? ([0, 6].includes(today.getDay()) ? today : plusDays(today, 6 - today.getDay()))
      break
    case 'next_week':
      day = day ?? plusDays(today, ((8 - today.getDay()) % 7) || 7)
      break
    default:
      break
  }
  return { date: isoDate(day ?? today), time }
}

/** The calendar's "Add to Calendar" for one task, once, on its day. */
export function calendarHref(task: Pick<Task, 'task' | 'deadline' | 'deadline_type'>, today: Date): string {
  const { date, time } = whenFor(task, today)
  const q = new URLSearchParams({ suggestion: task.task, from: 'From a message, with Stream', date })
  if (time) q.set('time', time)
  return `/calendar?${q.toString()}`
}

// ---- The conversation map ---------------------------------------------------------------------------------------

export type MapLink = { evidence: string; confidence: number }
export type ConversationMap = {
  participants: { id: string; label: string }[]
  topics: { id: string; label: string; kind: string; description: string }[]
  person_topic: (MapLink & { person_id: string; topic_id: string; attitude: string })[]
  person_person: (MapLink & { from: string; to: string; attitude: string })[]
  topic_topic: (MapLink & { from_topic_id: string; to_topic_id: string; relationship: string })[]
}

// How someone seems to feel about a topic, or towards someone: said of them ("Maya seems…"); "You seem…" for the phone's
// owner. Anything else, or "unclear", is said as hard to tell. Whole sentences, so that each language can say them its
// own way (docs/languages.md): of you, about you, and of two other people.
type Feeling = (who: string, name: string) => string
const TOPIC_FEELINGS: Record<string, Feeling> = {
  positive: (who, name) => (who === 'You' ? `You seem to like ${name}` : `${who} seems to like ${name}`),
  negative: (who, name) => (who === 'You' ? `You seem not to like ${name}` : `${who} seems not to like ${name}`),
  neutral: (who, name) => (who === 'You' ? `You seem neutral about ${name}` : `${who} seems neutral about ${name}`),
  mixed: (who, name) => (who === 'You' ? `You seem to have mixed feelings about ${name}` : `${who} seems to have mixed feelings about ${name}`),
}
const TOPIC_UNCLEAR: Feeling = (who, name) => (who === 'You' ? `Hard to tell how you feel about ${name}` : `Hard to tell how ${who} feels about ${name}`)
const PERSON_FEELINGS: Record<string, Feeling> = {
  friendly: (who, name) => (who === 'You' ? `You seem friendly towards ${name}` : name === 'you' ? `${who} seems friendly towards you` : `${who} seems friendly towards ${name}`),
  supportive: (who, name) => (who === 'You' ? `You seem supportive of ${name}` : name === 'you' ? `${who} seems supportive of you` : `${who} seems supportive of ${name}`),
  playful: (who, name) => (who === 'You' ? `You seem playful with ${name}` : name === 'you' ? `${who} seems playful with you` : `${who} seems playful with ${name}`),
  neutral: (who, name) => (who === 'You' ? `You seem neutral towards ${name}` : name === 'you' ? `${who} seems neutral towards you` : `${who} seems neutral towards ${name}`),
  distant: (who, name) => (who === 'You' ? `You seem distant towards ${name}` : name === 'you' ? `${who} seems distant towards you` : `${who} seems distant towards ${name}`),
  annoyed: (who, name) => (who === 'You' ? `You seem annoyed with ${name}` : name === 'you' ? `${who} seems annoyed with you` : `${who} seems annoyed with ${name}`),
  tense: (who, name) => (who === 'You' ? `You seem tense with ${name}` : name === 'you' ? `${who} seems tense with you` : `${who} seems tense with ${name}`),
}
const PERSON_UNCLEAR: Feeling = (who, name) => (who === 'You' ? `Hard to tell how you feel towards ${name}` : name === 'you' ? `Hard to tell how ${who} feels towards you` : `Hard to tell how ${who} feels towards ${name}`)
const TOPIC_LINKS: Record<string, (name: string, other: string) => string> = {
  causes: (name, other) => `“${name}” leads to “${other}”`,
  'contrasts with': (name, other) => `“${name}” is different from “${other}”`,
  supports: (name, other) => `“${name}” helps with “${other}”`,
  'follows from': (name, other) => `“${name}” comes after “${other}”`,
  unclear: (name, other) => `“${name}” is linked to “${other}”`,
}

export type ChatReading = {
  isChat: boolean; summary: string; transcript: { speaker: string; time: string; text: string }[]; text: string; map: ConversationMap
}

/** The backend's reading of a screenshot (core/stream/conversation.py has tidied it), read without trusting its shape. */
export function readConversation(raw: unknown): ChatReading | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const m = (r.map && typeof r.map === 'object' ? r.map : {}) as Record<string, unknown>
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0.5)
  const transcript = list(r.transcript).map((l) => ({ speaker: str(l.speaker) || 'Someone', time: str(l.time), text: str(l.text) })).filter((l) => l.text)
  return {
    isChat: r.is_chat === true && transcript.length > 0,
    summary: str(r.summary),
    transcript,
    text: str(r.text),
    map: {
      participants: list(m.participants).map((p) => ({ id: str(p.id), label: str(p.label) })).filter((p) => p.id && p.label),
      topics: list(m.topics).map((t) => ({ id: str(t.id), label: str(t.label), kind: str(t.kind), description: str(t.description) })).filter((t) => t.id && t.label),
      person_topic: list(m.person_topic).map((x) => ({ person_id: str(x.person_id), topic_id: str(x.topic_id), attitude: str(x.attitude), evidence: str(x.evidence), confidence: num(x.confidence) })),
      person_person: list(m.person_person).map((x) => ({ from: str(x.from), to: str(x.to), attitude: str(x.attitude), evidence: str(x.evidence), confidence: num(x.confidence) })),
      topic_topic: list(m.topic_topic).map((x) => ({ from_topic_id: str(x.from_topic_id), to_topic_id: str(x.to_topic_id), relationship: str(x.relationship), evidence: str(x.evidence), confidence: num(x.confidence) })),
    },
  }
}

/** How sure the reading is, in words: tone is hard to read from text, so it is always said. */
export function sureWords(confidence: number): string {
  if (confidence >= 0.75) return 'fairly sure'
  if (confidence >= 0.45) return 'not sure'
  return 'a guess'
}

/** The map as sentences, one per link, with who and what by name: what the page lists. */
export function mapSentences(map: ConversationMap): { about: 'topic' | 'person' | 'link'; text: string; evidence: string; sure: string }[] {
  const person = (id: string) => map.participants.find((p) => p.id === id)?.label || 'Someone'
  const topic = (id: string) => map.topics.find((t) => t.id === id)?.label || 'something'
  const object = (id: string) => (person(id) === 'You' ? 'you' : person(id))
  return [
    ...map.person_topic.map((r) => ({ about: 'topic' as const, text: (TOPIC_FEELINGS[r.attitude] ?? TOPIC_UNCLEAR)(person(r.person_id), topic(r.topic_id)), evidence: r.evidence, sure: sureWords(r.confidence) })),
    ...map.person_person.map((r) => ({ about: 'person' as const, text: (PERSON_FEELINGS[r.attitude] ?? PERSON_UNCLEAR)(person(r.from), object(r.to)), evidence: r.evidence, sure: sureWords(r.confidence) })),
    ...map.topic_topic.map((r) => ({ about: 'link' as const, text: (TOPIC_LINKS[r.relationship] ?? TOPIC_LINKS.unclear)(topic(r.from_topic_id), topic(r.to_topic_id)), evidence: r.evidence, sure: sureWords(r.confidence) })),
  ]
}

// ---- Examples (made up for Stream: no real person's messages) ---------------------------------------------------

export const EXAMPLES: { label: string; text: string }[] = [
  {
    label: 'An email from work',
    text: 'Hi! Hope your week is going well. When you get a chance, could you send me the updated budget? No rush, but I need it before Thursday’s meeting at 10 AM. Also, let’s touch base about the launch, I’d love to hear your thoughts. Thanks a million!',
  },
  {
    label: 'A group chat',
    text: 'Maya: great, the bus is late AGAIN 🙃\nJordan: classic\nMaya: guess I’ll just walk in the rain then\nJordan: you could always call it a day and stay home\nMaya: k',
  },
  {
    label: 'A letter from a service',
    text: 'Please make sure the form is signed and returned by Friday at 3 PM. We would appreciate it if you could also bring a copy of your ID to your appointment on December 18. If you have any questions, feel free to reach out.',
  },
]
