// Run from frontend/: node --experimental-strip-types lib/stream.test.mjs
//
// Stream (lib/stream.ts): the marks in the text never nest, a task's deadline becomes a date and time for the calendar,
// and the conversation map is said in words, with how sure it is.
import assert from 'node:assert/strict'
import { register } from 'node:module'

register('data:text/javascript,' + encodeURIComponent(
  'export async function resolve(s, c, next) { try { return await next(s, c) } catch (e) { ' +
  'if (s.startsWith(".") && !/\\.[a-z]+$/.test(s)) return next(s + ".ts", c); throw e } }'))
const S = await import('./stream.ts')

const word = (text, phrase, category = 'Social Cue', from = 0) => {
  const start = text.indexOf(phrase, from)
  return { word: phrase, category, simple: 's', in_context: 'c', sure: true, start, end: start + phrase.length }
}

// ---- The words --------------------------------------------------------------------------------------------------

{
  const text = 'She went quiet 🙃 and said fine.'
  const words = S.readWords([
    word(text, 'went quiet'), word(text, 'quiet', 'Emotion/Feeling'), word(text, 'fine', 'Sarcasm/Irony'),
    { ...word(text, 'said'), category: 'Made up' }, { ...word(text, 'and'), end: 999 }, null, 'x',
  ], text)
  assert.deepEqual(words.map((w) => w.word), ['went quiet', 'quiet', 'fine'], 'only words that fit the text and a known kind')

  const ps = S.pieces(text, words)
  assert.equal(ps.map((p) => p.text).join(''), text, 'the pieces are the whole text, in order')
  assert.deepEqual(ps.map((p) => [p.text, p.words]), [
    ['She ', []], ['went ', [0]], ['quiet', [0, 1]], [' 🙃 and said ', []], ['fine', [2]], ['.', []],
  ], 'an overlap makes more pieces, never a mark inside a mark')
  // An emoji is two units in JavaScript: the backend counts the same way (core/stream/spans.py).
  assert.equal(text.slice(words[2].start, words[2].end), 'fine')

  assert.deepEqual(S.kindCounts(words), [{ kind: 'Social Cue', count: 1 }, { kind: 'Sarcasm/Irony', count: 1 }, { kind: 'Emotion/Feeling', count: 1 }])
  assert.deepEqual(S.pieces('', []), [])
  assert.deepEqual(S.pieces('plain', []).map((p) => p.text), ['plain'])
}

for (const kind of S.KINDS) {
  assert.ok(S.KIND_INFO[kind].label && S.KIND_INFO[kind].about, kind)
  assert.match(S.KIND_INFO[kind].tone, /decoration-/, `${kind}: underlined too, so colour is never the only sign`)
}

// ---- Deadlines ----------------------------------------------------------------------------------------------------

const wed = new Date(2026, 11, 16)   // Wednesday 16 December 2026
const when = (deadline, deadline_type) => S.whenFor({ deadline, deadline_type }, wed)

assert.deepEqual(when('2 PM today', 'today_specific_time'), { date: '2026-12-16', time: '14:00' })
assert.deepEqual(when('before tomorrow morning', 'tomorrow_morning'), { date: '2026-12-17', time: '09:00' })
assert.deepEqual(when('tomorrow at 4:30pm', 'tomorrow'), { date: '2026-12-17', time: '16:30' })
assert.deepEqual(when('Friday at 3 PM', 'specific_day'), { date: '2026-12-18', time: '15:00' })
assert.deepEqual(when('Wednesday', 'specific_day'), { date: '2026-12-16', time: null }, 'the named day is today')
assert.deepEqual(when('next Wednesday', 'specific_day'), { date: '2026-12-23', time: null })
assert.deepEqual(when('December 18', 'specific_day'), { date: '2026-12-18', time: null })
assert.deepEqual(when('the 4th of January', 'specific_day'), { date: '2027-01-04', time: null }, 'a date that has passed is next year')
assert.deepEqual(when('Jan 4 by noon', 'specific_day'), { date: '2027-01-04', time: '12:00' })
assert.deepEqual(when('12/18', 'specific_day'), { date: '2026-12-16', time: null }, 'numbers alone could be either way round')
assert.deepEqual(when('February 30', 'specific_day'), { date: '2026-12-16', time: null }, 'no such day')
assert.deepEqual(when('this weekend', 'this_weekend'), { date: '2026-12-19', time: null })
assert.deepEqual(when('next week', 'next_week'), { date: '2026-12-21', time: null })
assert.deepEqual(when('by EOD', 'today'), { date: '2026-12-16', time: '17:00' })
assert.deepEqual(when('ASAP', 'immediate'), { date: '2026-12-16', time: null })
assert.deepEqual(when('unclear', 'no_clear_deadline'), { date: '2026-12-16', time: null })
assert.deepEqual(when('14:15 on Monday', 'specific_day'), { date: '2026-12-21', time: '14:15' })
assert.equal(S.timeIn('12 am'), '00:00')
assert.equal(S.timeIn('at 12pm'), '12:00')
assert.equal(S.timeIn('room 214, then 7 apples'), null)

const href = new URL(S.calendarHref({ task: 'Send the budget', deadline: 'Thursday at 10 AM', deadline_type: 'specific_day' }, wed), 'https://x')
assert.equal(href.pathname, '/calendar')
assert.deepEqual(Object.fromEntries(href.searchParams), { suggestion: 'Send the budget', from: 'From a message, with Stream', date: '2026-12-17', time: '10:00' })
assert.equal(new URL(S.calendarHref({ task: 'Think about it', deadline: 'unclear', deadline_type: 'no_clear_deadline' }, wed), 'https://x').searchParams.has('time'), false)

assert.equal(S.deadlineWords({ deadline: 'unclear', deadline_type: 'no_clear_deadline' }), 'No clear deadline')
assert.equal(S.deadlineWords({ deadline: '', deadline_type: 'immediate' }), 'Now')
assert.equal(S.deadlineWords({ deadline: 'Friday', deadline_type: 'specific_day' }), 'Friday')
assert.equal(S.PRIORITY_WORDS.unclear, 'Not clear')

// ---- The map ------------------------------------------------------------------------------------------------------

const map = {
  participants: [{ id: 'p1', label: 'You' }, { id: 'p2', label: 'Maya' }],
  topics: [{ id: 't1', label: 'The bus', kind: 'event', description: '' }, { id: 't2', label: 'Walking', kind: 'plan', description: '' }],
  person_topic: [{ person_id: 'p2', topic_id: 't1', attitude: 'negative', evidence: 'late AGAIN 🙃', confidence: 0.9 }],
  person_person: [{ from: 'p2', to: 'p1', attitude: 'distant', evidence: 'k', confidence: 0.3 }],
  topic_topic: [{ from_topic_id: 't1', to_topic_id: 't2', relationship: 'causes', evidence: '', confidence: 0.5 }],
}
assert.deepEqual(S.mapSentences(map).map((s) => [s.text, s.sure]), [
  ['Maya seems not to like The bus', 'fairly sure'],
  ['Maya seems distant towards you', 'a guess'],
  ['“The bus” leads to “Walking”', 'not sure'],
])
const yours = { ...map, person_topic: [{ person_id: 'p1', topic_id: 't2', attitude: 'positive', evidence: '', confidence: 0.8 }, { person_id: 'p2', topic_id: 't2', attitude: 'unclear', evidence: '', confidence: 0.2 }, { person_id: 'p1', topic_id: 't1', attitude: 'made up', evidence: '', confidence: 0.2 }],
  person_person: [{ from: 'p1', to: 'p2', attitude: 'annoyed', evidence: 'k', confidence: 0.4 }], topic_topic: [] }
assert.deepEqual(S.mapSentences(yours).map((s) => s.text), [
  'You seem to like Walking', 'Hard to tell how Maya feels about Walking', 'Hard to tell how you feel about The bus',
  'You seem annoyed with Maya',
])

for (const e of S.EXAMPLES) assert.ok(e.label && e.text.length > 40 && e.text.length < 6000, e.label)

// What the backend sent, read without trusting its shape.
{
  const plan = S.readPlan({ summary: 'S', tasks: [{ order: 1, task: 'T' }, { task: '' }, 'x', null], hidden_meanings: [{ phrase: 'p' }, { phrase: 'p', meaning: 'm' }], questions: ['q', 3, ' '], reply: 'R' })
  assert.deepEqual([plan.has_tasks, plan.tasks.length, plan.tasks[0].priority, plan.tasks[0].deadline_type, plan.hidden_meanings.length, plan.questions, plan.reply],
    [true, 1, 'unclear', 'no_clear_deadline', 1, ['q'], 'R'])
  assert.equal(S.readPlan({ tasks: [], reply: 'R' }).reply, '', 'no reply with nothing to do')
  assert.equal(S.readPlan(null), null)

  const chat = S.readConversation({ is_chat: true, summary: 's', text: 'Maya: hi', transcript: [{ speaker: 'Maya', text: 'hi' }, { speaker: 'x' }],
    map: { participants: [{ id: 'p1', label: 'Maya' }, { id: '' }], person_topic: [{ person_id: 'p1', topic_id: 't1', attitude: 'positive', confidence: 'high' }] } })
  assert.deepEqual([chat.isChat, chat.transcript.length, chat.map.participants.length, chat.map.person_topic[0].confidence, chat.map.topics], [true, 1, 1, 0.5, []])
  assert.equal(S.readConversation({ is_chat: true, transcript: [] }).isChat, false, 'a chat with no messages is not one')
}

console.log('stream: ok')
