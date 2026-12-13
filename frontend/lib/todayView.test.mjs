// The Today view (lib/todayView.ts): who gets it, the tabs, the energy choice it shares with the Calendar, which
// task is offered, "Not today", and the week's count.
//   node --experimental-strip-types lib/todayView.test.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  todayViewOn, hasAdhd, TODAY_TABS, todayTabFor, todayTabsShownOn,
  ENERGY_CHOICES, ENERGY_KEY, energyToday, energyRecord, isEnergy,
  tasksForToday, tasksThisWeek, readSetAside, setAside, offeredToday, pickTask, shorterThan,
  minutesSaid, weekProgress, areaSaid, weekOf, SET_ASIDE_KEY,
} from './todayView.ts'
import { weekKey } from './planTaskDone.ts'

// ── Who gets it ──
assert.equal(hasAdhd(['ADHD']), true)
assert.equal(hasAdhd(['adhd', 'autism']), true)
assert.equal(hasAdhd(['ADHD (inattentive)']), true)
assert.equal(hasAdhd(['Attention-deficit/hyperactivity disorder']), true)
assert.equal(hasAdhd(['Autism', 'Dyslexia']), false)
assert.equal(hasAdhd(['Prefer not to share']), false)
assert.equal(hasAdhd(['add']), false, 'the word "add" is not a norm')
assert.equal(hasAdhd(undefined), false)
assert.equal(hasAdhd('adhd'), false)

// Settings decides when set; otherwise ADHD among the norms of someone planning for themselves.
assert.equal(todayViewOn({ todayView: true }, []), true)
assert.equal(todayViewOn({ todayView: false }, ['adhd']), false)
assert.equal(todayViewOn({}, ['adhd']), true)
assert.equal(todayViewOn({ audience: 'self' }, ['ADHD']), true)
assert.equal(todayViewOn({ audience: 'unsure' }, ['ADHD']), true)
assert.equal(todayViewOn({}, ['autism']), false)
assert.equal(todayViewOn(null, null), false)
// Here for someone else: the norms are theirs.
for (const audience of ['child', 'family', 'friend', 'work']) assert.equal(todayViewOn({ audience }, ['adhd']), false, audience)
assert.equal(todayViewOn({ audience: 'child', todayView: true }, []), true, 'unless they turn it on')

// ── Tabs ──
assert.deepEqual(TODAY_TABS.map((t) => t.label), ['Today', 'My Path', 'Calendar', 'Resources'])
assert.equal(TODAY_TABS.filter((t) => t.hub).length, 1)
assert.equal(todayTabFor('/path'), 'today')
assert.equal(todayTabFor('/tasks/t1'), 'today')
assert.equal(todayTabFor('/milestones'), 'path')
assert.equal(todayTabFor('/milestones/m-1'), 'path')
assert.equal(todayTabFor('/races'), 'path')
assert.equal(todayTabFor('/calendar'), 'calendar')
assert.equal(todayTabFor('/pathfinder'), null)
assert.equal(todayTabFor('/profile/settings'), null)
assert.equal(todayTabsShownOn('/tasks'), true)
assert.equal(todayTabsShownOn('/family'), false)

// ── Energy: the Calendar's own choice ──
assert.deepEqual(ENERGY_CHOICES.map((e) => e.label), ['Low', 'Balanced', 'High'])
const calendar = fs.readFileSync(new URL('../app/calendar/page.tsx', import.meta.url), 'utf8')
assert.ok(calendar.includes(`const ENERGY_KEY = '${ENERGY_KEY}'`), 'the Calendar keeps today’s energy under the same key')
for (const { id } of ENERGY_CHOICES) assert.ok(calendar.includes(`chooseScenario('${id}')`) || calendar.includes(`'${id}'`), `the Calendar has "${id}"`)
const now = new Date(2026, 11, 14, 10, 0) // Monday 14 December 2026
assert.equal(energyToday(energyRecord('worst', now), now), 'worst')
assert.equal(energyToday(energyRecord('best', now), new Date(2026, 11, 15, 9, 0)), null, 'yesterday’s choice is not today’s')
assert.equal(energyToday('{"scenario":"huge","day":"x"}', now), null)
assert.equal(energyToday('not json', now), null)
assert.equal(energyToday(null, now), null)
assert.equal(isEnergy('average'), true)
assert.equal(isEnergy('medium'), false)
// The Calendar reads what this writes: { scenario, day } with toDateString().
assert.deepEqual(JSON.parse(energyRecord('average', now)), { scenario: 'average', day: now.toDateString() })

// ── Today's tasks ──
const planTasks = [
  { id: 'a', name: 'Read the study guide', milestoneId: 'm-1', estimatedDuration: 30 },
  { id: 'b', name: 'Complete one practice question', milestoneId: 'm-1', estimatedDuration: 5 },
  { id: 'c', name: 'Email the tutor', milestoneId: 'm-2', estimatedDuration: 10 },
]
const day = (date, ids, extra = {}) => ({ date, tasks: ids.map((id) => ({ ...planTasks.find((t) => t.id === id), milestoneId: undefined, ...extra })) })
const src = {
  planTasks,
  scenarios: {
    worst_case: { days: [day('2026-12-14', ['b']), day('2026-12-15', ['c'])] },
    average_case: { days: [day('2026-12-14', ['a', 'b']), day('2026-12-15', ['c'])] },
    best_case: { days: [day('2026-12-14', ['a', 'b', 'c'], { adjustedDuration: 20 })] },
  },
}
assert.deepEqual(tasksForToday(src, 'average', now).map((t) => t.id), ['a', 'b'])
assert.deepEqual(tasksForToday(src, 'worst', now).map((t) => t.id), ['b'])
// The step each belongs to comes from the plan's own tasks, and the adjusted length wins.
assert.deepEqual(tasksForToday(src, 'average', now)[1], { id: 'b', name: 'Complete one practice question', minutes: 5, milestoneId: 'm-1' })
assert.equal(tasksForToday(src, 'best', now)[0].minutes, 20)
// Tuesday is Tuesday's; a weekday the week doesn't have falls back to its first day.
assert.deepEqual(tasksForToday(src, 'average', new Date(2026, 11, 15)).map((t) => t.id), ['c'])
assert.deepEqual(tasksForToday(src, 'average', new Date(2026, 11, 19)).map((t) => t.id), ['a', 'b'])
// No scenarios: the plan's week; no week either: the plan's first tasks; nothing: nothing.
assert.deepEqual(tasksForToday({ planTasks, schedule: [day('2026-12-14', ['c'])] }, 'worst', now).map((t) => t.id), ['c'])
assert.deepEqual(tasksForToday({ planTasks }, 'average', now).map((t) => t.id), ['a', 'b', 'c'])
assert.deepEqual(tasksForToday({}, 'average', now), [])
assert.deepEqual(tasksForToday({ scenarios: { average_case: { days: [{ date: '2026-12-14', tasks: [{ id: 'x' }, { name: '  ' }, { title: 'Only a title' }] }] } } }, 'average', now).map((t) => t.name), ['Only a title'])
assert.deepEqual(tasksThisWeek(src, 'average').map((t) => t.id), ['a', 'b', 'c'])
assert.deepEqual(tasksThisWeek(src, 'worst').map((t) => t.id), ['b', 'c'])
assert.deepEqual(tasksThisWeek({ planTasks }, 'average'), [], 'no week planned: no weekly count')

// ── Which one is offered ──
const today = tasksForToday(src, 'average', now)
const none = readSetAside(null, now)
assert.equal(pickTask(offeredToday(today, none, new Set(), now), 'average').id, 'a', 'the next in the plan’s order')
assert.equal(pickTask(offeredToday(today, none, new Set(), now), 'best').id, 'a')
assert.equal(pickTask(offeredToday(today, none, new Set(), now), 'worst').id, 'b', 'low energy: the shortest')
assert.equal(pickTask(offeredToday(today, none, new Set(['a']), now), 'average').id, 'b', 'done ones are not offered')
assert.equal(pickTask(offeredToday(today, none, new Set(['a', 'b']), now), 'average'), null)
assert.equal(pickTask([], 'worst'), null)
// A task with no length counts as long, and ties keep the plan's order.
assert.equal(pickTask([{ id: 'x', name: 'x', minutes: null, milestoneId: null }, { id: 'y', name: 'y', minutes: 15, milestoneId: null }, { id: 'z', name: 'z', minutes: 15, milestoneId: null }], 'worst').id, 'y')
assert.equal(shorterThan(today, today[0]).id, 'b')
assert.equal(shorterThan(today, today[1]), null)
assert.equal(shorterThan([{ id: 'x', name: 'x', minutes: null, milestoneId: null }, today[1]], { id: 'x', name: 'x', minutes: null, milestoneId: null }).id, 'b')

// ── Not today: gone for today, back later this week, never lost ──
const aside = setAside(none, today[0], now)
assert.deepEqual(offeredToday(today, aside, new Set(), now).map((t) => t.id), ['b'], 'set aside today: not offered again today')
const tuesday = new Date(2026, 11, 15, 9, 0)
const tuesdayTasks = tasksForToday(src, 'average', tuesday)
const kept = readSetAside(JSON.stringify(aside), tuesday)
assert.deepEqual(offeredToday(tuesdayTasks, kept, new Set(), tuesday).map((t) => t.id), ['c', 'a'], 'the next day it comes back, after that day’s own')
assert.deepEqual(offeredToday(tuesdayTasks, kept, new Set(['a']), tuesday).map((t) => t.id), ['c'], 'unless it was done meanwhile')
assert.equal(offeredToday(tuesdayTasks, kept, new Set(), tuesday)[1].milestoneId, 'm-1', 'it keeps its step')
// A new week starts clean; a broken or foreign record is ignored.
assert.deepEqual(readSetAside(JSON.stringify(aside), new Date(2026, 11, 21)).items, {})
assert.deepEqual(readSetAside('{"week":"2026-12-14","items":{"q":{"name":5}}}', now).items, {})
assert.deepEqual(readSetAside('nope', now).items, {})
assert.equal(weekOf(now), '2026-12-14')
assert.equal(weekOf(new Date(2026, 11, 20)), '2026-12-14', 'Sunday belongs to the week that began on Monday')
assert.equal(weekOf(now), weekKey(now), 'the same weeks as the ticks (lib/planTaskDone.ts)')
assert.equal(weekOf(new Date(2026, 11, 20)), weekKey(new Date(2026, 11, 20)))
assert.equal(typeof SET_ASIDE_KEY, 'string')

// ── Said in words ──
assert.equal(minutesSaid(5), '5 minutes')
assert.equal(minutesSaid(1), '1 minute')
assert.equal(minutesSaid(60), '1 hour')
assert.equal(minutesSaid(90), '1 hour 30 minutes')
assert.equal(minutesSaid(121), '2 hours 1 minute')
assert.equal(minutesSaid(null), null)
assert.equal(minutesSaid(0), null)
assert.deepEqual(weekProgress(tasksThisWeek(src, 'average'), new Set(['a', 'zzz'])), { done: 1, total: 3, percent: 33 })
assert.deepEqual(weekProgress([], new Set(['a'])), { done: 0, total: 0, percent: 0 })
assert.equal(areaSaid({ dimension: 'education' }), 'Education')
assert.equal(areaSaid({ category: 'daily_living' }), 'Daily living')
assert.equal(areaSaid({}), '')
assert.equal(areaSaid(null), '')

console.log('todayView: all checks passed')
