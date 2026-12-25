// Run offline with Node's type stripping. No model, browser storage or account.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { applyTaskChange, doneThisWeek, taskChange, taskReceipt, weeklyProgress, weekKey } from './planTaskDone.ts'
import { DEFAULT_PREFERENCES, taskPresentation } from './preferences.ts'
import { planTaskLists, savedPlanTasks, validTaskId } from './taskDay.ts'
import { offeredToday, readSetAside, tasksForToday, tasksThisWeek } from './todayView.ts'
import { gardenBeds } from './island/garden.js'

register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(s, c, next) {
    try { return await next(s, c) } catch (e) {
      if (s.startsWith('.') && !/\\.[a-z]+$/.test(s)) return next(s + '.ts', c)
      throw e
    }
  }`))
const { earned, gardenTasks } = await import('./islandPlan.ts')
const now = new Date(2026, 11, 24, 14)
const week = '2026-12-21'
const empty = { planTaskDone: {}, planTaskAt: {}, doneHours: {} }
const change = taskChange('bus', true, now)

test('desired weekly state is idempotent and undo removes the original hour, not the undo hour', () => {
  assert.deepEqual(change, { id: 'bus', done: true, week, offset: now.getTimezoneOffset() })
  const first = applyTaskChange({}, change, now)
  assert.deepEqual(first, { changed: true, progress: {
    planTaskDone: { bus: week }, planTaskAt: { bus: '2026-12-24@14' }, doneHours: { '2026-12-24': { 14: 1 } },
  } })
  const later = new Date(2026, 11, 26, 17)
  assert.deepEqual(applyTaskChange(first.progress, change, later), { ...first, changed: false })
  const second = applyTaskChange(first.progress, { ...change, id: 'train' }, now)
  assert.equal(second.progress.doneHours['2026-12-24'][14], 2)
  const undo = applyTaskChange(second.progress, { ...change, done: false }, later)
  assert.deepEqual(undo.progress.doneHours, first.progress.doneHours)
  assert.deepEqual(undo.progress.planTaskDone, { train: week })
  assert.deepEqual(applyTaskChange(undo.progress, { ...change, id: 'train', done: false }, later).progress, empty)
  assert.deepEqual(applyTaskChange(second.progress, { reset: true }).progress, empty)
  assert.deepEqual(first.progress.planTaskDone, { bus: week })
})

test('week boundary is local to the device, not the server; stale or fabricated edits fail', () => {
  const sunday = new Date('2026-12-28T04:59:00Z')
  const monday = new Date('2026-12-28T05:00:00Z')
  const toronto = { ...change, offset: 300 }
  const first = applyTaskChange(empty, toronto, sunday)
  assert.equal(first.progress.planTaskAt.bus, '2026-12-27@23')
  assert.equal(applyTaskChange(first.progress, toronto, monday), null)
  assert.equal(doneThisWeek(first.progress.planTaskDone, new Date(2026, 11, 28)).size, 0)
  assert.ok(applyTaskChange(first.progress, { ...toronto, week: '2026-12-28' }, monday).changed)
  for (const id of [null, 3, '', ' bus', 'bus ', 'constructor', '__proto__', 'toString', 'x'.repeat(121)]) {
    assert.equal(validTaskId(id), false)
    assert.equal(applyTaskChange({}, { ...change, id }, now), null)
  }
  for (const bad of [{ offset: -841 }, { offset: 11.5 }, { done: 1 }, { week: '2025-01-01' }, { reset: true }]) {
    assert.equal(applyTaskChange({}, { ...change, ...bad }, now), null)
  }
})

test('legacy empty reads are valid, but incomplete, wrong-account and inconsistent write receipts are not', () => {
  assert.deepEqual(weeklyProgress({}), empty)
  for (const source of [null, { planTaskDone: [] }, { planTaskDone: { x: '2026-02-31' } }, { planTaskDone: { x: '2026-12-22' } },
    { planTaskAt: { x: 'bad' } }, { doneHours: { '2026-12-24': { 24: 1 } } }, { doneHours: { '2026-12-24': { 15: -2 } } }]) {
    assert.equal(weeklyProgress(source), null)
  }
  const saved = applyTaskChange({}, change, now)
  const body = { owner: 'one', taskId: change.id, taskChanged: true, week, preferences: saved.progress }
  assert.deepEqual(taskReceipt(body, 'one', change), saved)
  for (const patch of [{ owner: 'two' }, { taskId: 'train' }, { week: '2026-12-14' }, { taskChanged: 'true' }, { preferences: empty },
    { preferences: { planTaskDone: saved.progress.planTaskDone } }, { preferences: { ...saved.progress, doneHours: {} } }]) {
    assert.equal(taskReceipt({ ...body, ...patch }, 'one', change), null)
  }
  assert.equal(taskReceipt(body, 'one', { reset: true }), null)
  assert.deepEqual(taskReceipt({ ...body, preferences: empty }, 'one', { reset: true }).progress, empty)
})

test('saved plan identities, not route positions or an older generation, determine weekly flowers', () => {
  const task = (id, name = id) => ({ id, name })
  const known = savedPlanTasks([{ tasks: [task('day'), task('flat', 'Lower priority'), { name: 'Missing ID' }] }],
    [task('flat'), task('task_milestone_g1_health_0_pnew_0'), task('bad '), task('blank', ' ')],
    { worst_case: { days: [{ tasks: [task('energy')] }] } }, [{ id: 'step', tasks: [task('nested'), task('flat')] }])
  assert.deepEqual([...known.keys()], ['flat', 'task_milestone_g1_health_0_pnew_0', 'nested', 'day', 'energy'])
  assert.equal(known.get('flat').name, 'flat')
  assert.equal(known.get('nested').milestoneId, 'step')
  const weekly = weeklyProgress({ planTaskDone: { flat: week, day: '2026-12-14', arbitrary: week, task_milestone_g1_health_0_pold_0: week } })
  assert.equal(gardenTasks(known, weekly, null, now), null)
  assert.equal(gardenTasks(known, null, new Set(), now), null)
  const calendar = new Set(['flat~2026-12-24', 'appointment', 'appointment~2026-12-23', 'flat~2026-12-17'])
  assert.equal(gardenTasks(known, weekly, calendar, now), 3)
  calendar.delete('flat~2026-12-17')
  assert.equal(gardenTasks(known, weekly, calendar, now), 2)
  calendar.add('flat~2026-12-17')
  assert.equal(gardenTasks(known, weekly, calendar, now), 3)
  assert.equal(gardenTasks(known, weekly, new Set(), now), 1)
  assert.equal(gardenTasks(known, weekly, new Set(), new Date(2026, 11, 28)), 0)
})

test('task art is independent from each real milestone and the three permanent landmarks', () => {
  const steps = Array.from({ length: 64 }, (_, i) => ({ id: 'step-' + i }))
  const goal = { steps, later: 0 }
  const done = new Set(['favourite', 'weekly-task'])
  assert.equal(earned(goal, null), null)
  assert.equal(earned(goal, done).count, 0)
  for (const [i, step] of steps.entries()) {
    done.add(step.id)
    const result = earned(goal, done)
    assert.equal(result.count, i + 1)
    assert.notDeepEqual(gardenBeds(result.count), gardenBeds(i))
    assert.deepEqual(result.buildings, { start: 'library', route: i >= 31 ? 'desk' : '', question: i === 63 ? 'break' : '' })
  }
  assert.equal(earned({ steps: steps.slice(0, 4), later: 60 }, done).buildings.route, '')
  assert.deepEqual(earned({ steps: steps.slice(0, 1), later: 0 }, done).buildings, earned(goal, done).buildings)
})

test('a break keeps only genuine fixed or essential work and Today cannot invent a tickable ID', () => {
  const tasks = [{ title: 'Only a title' }, { id: 'a', name: 'Flexible', time: 'later' },
    { id: 'b', name: 'Appointment', time: '11:15' }, { id: 'c', name: 'Essential', priority: 'essential' }]
  const schedule = [{ day: 'Thursday', tasks }]
  const today = tasksForToday({ schedule }, 'average', now)
  assert.deepEqual(offeredToday(today, readSetAside(null, now), new Set(), now).map(t => t.id), ['a', 'b', 'c'])
  assert.equal(tasksThisWeek({ schedule }, 'average').length, 3)
  assert.deepEqual(tasksForToday({ schedule }, 'average', now, true).map(t => t.id), ['b', 'c'])
  assert.deepEqual(planTaskLists([{ day: 'Not today', tasks }], tasks, [], undefined, true).today, [])
  assert.equal(weekKey(now), week)
})

test('the companion respects readiness, explicit opt-out, simple view and both motion preferences', () => {
  const prefs = { ...DEFAULT_PREFERENCES, viewPreference: 'fun', accessibility: { reduceMotion: false } }
  assert.equal(taskPresentation(prefs, true, false, false).companionOn, true)
  assert.equal(taskPresentation({ ...prefs, taskCompanion: false }, true, false, false).companionOn, false)
  assert.equal(taskPresentation({ ...prefs, taskCompanion: true }, false, false, false).companionOn, false)
  for (const [patch, simple, reduced] of [[{}, true, false], [{ viewPreference: 'plain' }, false, false],
    [{ accessibility: { reduceMotion: true } }, false, false], [{}, false, true]]) {
    const current = { ...prefs, ...patch }
    assert.equal(taskPresentation(current, true, simple, reduced).companionOn, false)
    const still = taskPresentation({ ...current, taskCompanion: true }, true, simple, reduced)
    assert.ok(still.quiet && still.companionOn)
  }
})