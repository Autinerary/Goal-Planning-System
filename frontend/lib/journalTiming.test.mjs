import { test } from 'node:test'
import assert from 'node:assert/strict'
import { entryWords, journalSignals, AFTERNOON_REVIEW } from './journalSignals.ts'
import { buildMotivationReport } from './motivation.ts'
import { bucketsFrom, suggestedStartHour } from './patterns.ts'
import { occurrencesInRange, planTiming, planBreak, startHour, toISODate } from './calendarModel.ts'
import { tasksForToday } from './todayView.ts'

test('one saved entry, five answers, no duplicated preview or prompt, no text in the link', () => {
  const answers = ['Mornings are hard.', 'I freeze up.', 'I am exhausted.', 'I can’t afford an assessment.', 'My goal is to study.']
  const freeFormText = answers.join('\n')
  const texts = [{ summary: freeFormText.slice(0, 16), freeFormText, questions: answers.map(a => ({ q: 'irrelevant prompt', a })) }].map(entryWords)
  assert.deepEqual(texts, [freeFormText])
  assert.equal(buildMotivationReport(texts).entryCount, 1)
  const hint = journalSignals(texts[0])
  assert.ok(hint.later && hint.tired && hint.stuck && hint.cost)
  assert.match(hint.observation, /free way to start in the afternoon/)
  assert.equal(AFTERNOON_REVIEW, '/calendar?review=afternoon')
  assert.equal(journalSignals(entryWords({ summary: 'Reflection recorded', questions: [{ q: 'Mornings are hard?' }] })).hasClue, false)
  assert.equal(journalSignals('Mornings are not hard, I am not exhausted.').hasClue, false)
  assert.equal(journalSignals('Mornings are hard but I cannot do afternoons.').later, false)
  assert.ok(journalSignals(entryWords({ freeFormText: 'A long day. '.repeat(20) + 'I prefer afternoons.' })).later)
})

test('cost hints need an obstacle, not a neutral price mention or a resolved fee', () => {
  for (const text of ['What does it cost?', 'The fee was waived.', 'Cost isn’t a problem.',
    'I am not worried about the cost.', 'It was not too expensive.', 'I have no money worries.']) {
    assert.equal(journalSignals(text).cost, false)
  }
  for (const text of ['I have no money for an assessment.', 'The fees are too high.',
    'The first fee was waived but I can’t afford the next one.', 'I need help with the cost.']) {
    assert.equal(journalSignals(text).cost, true)
  }
})

const today = new Date(2026, 11, 24, 13)
test('low energy uses an afternoon default, repeated night completions suggest evening and explicit choice wins', () => {
  const sparse = bucketsFrom({ doneHours: { '2026-12-23': { 22: 6 }, '2026-12-25': { 10: 5 } } })
  assert.equal(suggestedStartHour(sparse, true, today).hour, 14)
  assert.deepEqual(suggestedStartHour(sparse, false, today), { hour:14, peak:null, count:6 })
  const split = bucketsFrom({doneHours:{'2026-12-20':{14:3},'2026-12-21':{18:3}}})
  assert.deepEqual(suggestedStartHour(split, false, today), {hour:14,peak:null,count:6})
  assert.equal(startHour('morning', suggestedStartHour(split, false, today).hour),10)
  const observed = bucketsFrom({ doneHours: { '2026-12-21': { 22: 3 } }, ownDone: [new Date(2026, 11, 23, 21)], milestonesDone: [new Date(2026, 11, 22, 23)] })
  const suggestion = suggestedStartHour(observed, true, today)
  assert.deepEqual(suggestion, { hour: 19, peak: 'Night', count: 5 })
  assert.equal(startHour('afternoon', suggestion.hour), 14)
  assert.equal(startHour('auto', suggestion.hour), 19)
  assert.equal(suggestedStartHour([...observed, { date: '2026-12-21', hour: 10, count: 5 }], true, today).peak, null)
  assert.equal(suggestedStartHour([{ date: '2026-11-31', hour: 14, count: 10 }, { date: '2026-12-24', hour: 19, count: 3 }], false, today).count, 0)
})

test('no automatic holidays by default in Calendar or Today; stored regional choices are opt-in', () => {
  assert.deepEqual(planTiming(), { start: 'auto', breaks: 'none' })
  assert.deepEqual(planTiming({ start: 'evening', breaks: 'unknown' }), { start: 'evening', breaks: 'none' })
  const flexible = { hour: 14, breaks: planTiming().breaks }
  for (const date of [new Date(2026, 11, 25), new Date(2027, 0, 1)]) {
    const step = { id: 'step', name: 'Study', priority: 'medium', day: 'Friday', scheduledDate: null, time: null, durationMinutes: 30, flexible }
    assert.equal(occurrencesInRange([step], date, date)[0]?.task.time, '14:00')
    const schedule = [{ date: toISODate(date), tasks: [{ id: 's', name: 'Study' }] }]
    assert.deepEqual(tasksForToday({ schedule }, 'worst', date, planBreak(date, flexible.breaks)).map(t => t.id), ['s'])
    for (const breaks of ['ontario', 'winter']) assert.ok(planBreak(date, planTiming({ breaks }).breaks))
  }
  assert.equal(planBreak(new Date(2027, 6, 1), planTiming({ breaks: 'winter' }).breaks), false)
})

test('preview respects fixed times, holidays, individual moves, buffers and task identity across weeks', () => {
  const flexible = { hour: 14, breaks: planTiming({ start: 'auto', breaks: 'winter' }).breaks }
  const step = { id: 'step', name: 'Study', priority: 'medium', day: 'Thursday', scheduledDate: null, time: '09:00', durationMinutes: 30, flexible }
  const visit = { ...step, id: 'visit', flexible: undefined, scheduledDate: '2026-12-24', time: '14:00' }
  const tasks = [step, { ...step, id: 'other' }, visit]
  const before = JSON.stringify(tasks)
  const visible = occurrencesInRange(tasks, today, today)
  assert.deepEqual(visible.map(o => [o.task.id, o.task.time]), [['visit', '14:00'], ['step', '14:45'], ['other', '15:30']])
  assert.equal(JSON.stringify(tasks), before)
  const crowded = occurrencesInRange([step, { ...visit, time: '07:00', durationMinutes: 960 }], today, today)
  assert.ok(crowded[1].needsReview && crowded[1].conflict)
  assert.deepEqual(occurrencesInRange([{ ...step, completed: true, completedWeek: '2026-12-21' }], today, new Date(2026, 11, 31)).map(o => o.task.completed), [true, false])
  const off = new Date(2026, 11, 25)
  const fri = { ...step, day: 'Friday' }
  const weekly = { ...visit, scheduledDate: null, day: 'Friday' }
  const required = { ...fri, id: 'must', priority: 'essential' }
  assert.deepEqual(occurrencesInRange([fri, weekly, required], off, off).map(o => o.task.id), ['visit', 'must'])
  const move = { ...visit, id: 'step~2026-12-24', scheduledDate: '2026-12-25', time: '12:30' }
  assert.deepEqual(occurrencesInRange([step, move], today, new Date(2026, 11, 31)).map(o => [o.task.id, toISODate(o.date)]), [['step~2026-12-24', '2026-12-25'], ['step', '2026-12-31']])
  assert.equal(planBreak(new Date(2027, 0, 1), 'winter'), true)
  assert.equal(planBreak(off, 'none'), false)
  assert.equal(planBreak(new Date(2027, 6, 1), 'ontario'), true)
  const day = { date: '2026-12-25', tasks: [{ id: 's', name: 'Study' }, { id: 'v', name: 'Visit', time: '13:00' }] }
  assert.deepEqual(tasksForToday({ schedule: [day] }, 'worst', off, true).map(t => t.id), ['v'])
})