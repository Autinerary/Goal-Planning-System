/**
 * What the Explorer (and the other chats) answer when somebody asks what worked for other people (the team,
 * 27 December 2026). The same matched stories as “People with your mix” on the Path: three or more real stories, or
 * one plain sentence that there are none, one small step for what they described, and one free peer group.
 *
 * All of it is written by rule, with no AI. Server only. The group is chosen from what they wrote here, never from
 * their private norms: somebody may be looking over their shoulder.
 */
import { topicOf, type Topic } from './directoryAnswer'
import { FEWEST, NONE_YET, NOT_CHECKED, sharedLine } from './mix'
import { nearOf, type Mix } from './mixStories'
import { nextSteps } from './search/nextSteps'
import { readTyped } from './search/otherWordsHere'
import type { Need } from './search/support'
import { firstMove } from './stepStart'

export type OthersAnswer = {
  reply: string
  /** Real stories, as their authors wrote them: never translated or sent to an AI. */
  stories?: { goal: string; helped: string; near: string | null }[]
  step?: string
  group?: { name: string; url: string; note: string }
}
/** What we could look at: the matched stories, or why there was nothing to look at. */
export type Looked = Mix | 'visitor' | 'no-birth-date' | 'not-adult' | 'unavailable'

const SAID: Record<Exclude<Looked, Mix>, string> = {
  visitor: 'Stories other people shared are only for signed-in adults, so there are none to show here.',
  'no-birth-date': 'Stories other people shared are for adults, so add your date of birth in Settings to see them.',
  'not-adult': 'Stories other people shared are only for adults whose age we can confirm, so there are none to show here.',
  unavailable: NOT_CHECKED,
}
export const NO_NORMS = 'There are no stories to match yet, because you haven’t saved any private norms.'

/** For when nothing has a matching group. Opened and read on 27 December 2026: free, 18 and over, moderated daily. */
const ANYONE = { name: 'Side by Side (Mind)', url: 'https://sidebyside.mind.org.uk/',
  note: 'A free online community from the mental health charity Mind, for adults. It is made for England and Wales, and people elsewhere can join.' }

const about = (pattern: RegExp) => (text: string) => pattern.test(text)
const needs = (...of: Need[]) => (_: string, topic: Topic) => of.some((id) => topic.needs.includes(id))
/** One small thing to do, for what somebody describes. The first that fits their latest words wins. */
const STEPS: [fits: (text: string, topic: Topic) => boolean, step: string][] = [
  [(_, topic) => topic.kinds.includes('diagnosis'), 'Write down three things that are hard for you, and when they happen. Bring them when you ask about an assessment.'],
  [needs('therapy', 'speech', 'occupational'), 'Write one message to one therapist, asking the price and how long the wait is. You don’t have to send it today.'],
  [needs('doctor', 'walkin'), 'Write down the one thing you most want to ask a doctor, so it is ready when you book.'],
  [about(/\b(?:free|afford\w*|low[- ]cost|cheap\w*|money|prices?|fees?|uninsured|insurance)\b/i), 'Ask one place what it costs and whether there is a lower price. One message is enough.'],
  [about(/\b(?:jobs?|work|workplace|hiring|hired|r[eé]sum[eé]s?|interviews?|apply|applying|applications?|career)\b/i), 'Pick one job or form and write down the first thing it asks for. Leave the rest for later.'],
  [about(/\b(?:study|studying|essays?|exams?|class(?:es)?|courses?|homework|assignments?|school|college|universit\w+|marks|grades)\b/i), 'Open the work and write down one question it asks you. Stop before answering it.'],
  [about(/\b(?:friends?|lonely|loneliness|alone|isolat\w+|socialis\w+|socializ\w+|meet(?:ing)? people)\b/i), 'Pick one group and read what it is about. Joining can wait.'],
  [about(/\b(?:start\w*|begin\w*|motivat\w+|procrastinat\w+|overwhelm\w*|focus\w*|concentrat\w+|stuck|routine|finish\w*)\b/i), 'Set a timer for 10 minutes and do only the first small part. You can stop when it rings.'],
]
const ANY_STEP = 'Write one sentence that starts “The first thing I need is”. Then find only that.'

export function othersAnswer(looked: Looked, words: string, earlier: readonly string[] = [], step?: string): OthersAnswer {
  if (typeof looked !== 'string' && looked.stories.length) return {
    reply: `Here’s what helped people with your mix. ${sharedLine(looked.shared)}`,
    stories: looked.stories.slice(0, FEWEST).map((story) => ({ goal: story.goal, helped: story.helped, near: nearOf(story) })),
  }
  // Their words now, then what they said before, newest first. Read as English for the rules.
  const texts = [words, ...[...earlier].reverse()].map((text) => readTyped(text).text)
  const topics = texts.map((text) => topicOf(text))
  const found = texts.flatMap((text, i) => STEPS.filter(([fits]) => fits(text, topics[i])))[0]
  const [group] = nextSteps([...new Set(topics.flatMap((topic) => topic.needs))]).groups
  return {
    reply: typeof looked === 'string' ? SAID[looked] : looked.needsChoices ? NO_NORMS : NONE_YET,
    step: found?.[1] ?? (step ? firstMove({ name: step, tasks: [] }).description : ANY_STEP),
    group: group ? { name: group.name, url: group.url, note: group.note } : ANYONE,
  }
}
