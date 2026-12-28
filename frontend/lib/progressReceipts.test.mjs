// Run the real route handlers, serialization queue and receipt readers against
// synthetic rows. Neither Next configuration nor a real Supabase client loads.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'
import * as util from 'node:util'
import ts from 'typescript'
import * as ticks from './planTaskDone.ts'
import * as tasks from './taskDay.ts'
import { confirmedMilestone, readCompletedProgress } from './raceProgress.ts'

register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(s, c, next) {
    try { return await next(s, c) } catch (e) {
      if (s.startsWith('.') && !/\\.[a-z]+$/.test(s)) return next(s + '.ts', c)
      throw e
    }
  }`))
const activePath = await import('./activePath.ts')
const { saveDraft } = await import('./crewActions.ts')
const { readCalendarTask, setCalendarCompletion, syncCalendarChange, CALENDAR_PROGRESS_CHANGED } = await import('./calendarHistory.ts')
const owner = 'student'
const call = (body, account = owner, query = '') => ({
  headers: new Headers({ 'x-hurtle-owner': account }), json: async () => structuredClone(body),
  nextUrl: new URL('https://example.invalid/' + query),
})

// Select, filter and mutate the actual rows. In particular the version check
// must be on the UPDATE, not just the initial preference read.
function database(state) {
  return {
    auth: { getUser: async () => ({ data: { user: { id: owner } } }) },
    from(table) {
      const rows = state.tables[table]
      assert.ok(rows, table)
      let op = 'read', values, conflict, limit = Infinity
      const filters = []
      const run = single => {
        if (state.unavailable === table) return { data: null, error: { message: 'synthetic' } }
        if (op === 'update' && state.concurrent) { state.concurrent(); state.concurrent = null }
        const selected = rows.filter(r => filters.every(([key, value]) =>
          (key === 'preferences->>planTaskVersion' ? r.preferences?.planTaskVersion ?? null : r[key]) === value)).slice(0, limit)
        let data = selected
        if (op === 'upsert') {
          const stored = rows.find(r => conflict.onConflict.split(',').every(k => r[k] === values[k]))
          if (stored) data = conflict.ignoreDuplicates ? [] : [Object.assign(stored, values)]
          else { rows.push(values); data = [values] }
        } else if (op === 'insert') { rows.push(values); data = [values] }
        else if (op === 'update') for (const r of selected) Object.assign(r, values)
        else if (op === 'delete') state.tables[table] = rows.filter(r => !selected.includes(r))
        const result = structuredClone(single ? data[0] ?? null : data)
        if (op !== 'read' && state.corrupt) state.corrupt(result)
        return { data: result, error: null, count: data.length + (state.truncated ? 1 : 0) }
      }
      return {
        select() { return this }, order() { return this }, limit(n) { limit = n; return this },
        eq(key, value) { filters.push([key, value]); return this }, is(key, value) { return this.eq(key, value) },
        delete() { op = 'delete'; return this }, update(v) { op = 'update'; values = v; return this },
        insert(v) { op = 'insert'; values = v; return this }, upsert(v, options) { op = 'upsert'; values = v; conflict = options; return this },
        maybeSingle: () => run(true), single: () => run(true), then: resolve => resolve(run(false)),
      }
    },
  }
}

function fixture(t) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const events = new EventTarget()
  Object.defineProperty(globalThis, 'window', { configurable: true, value: events })
  t.after(() => { if (original) Object.defineProperty(globalThis, 'window', original); else delete globalThis.window })
  const payload = {
    races: [{ milestones: [{ id: 'step', tasks: [{ id: 'first', name: 'Find a contact' }] }] }],
    agentResponses: [{ agentId: 'calendar_optimization', result: { scenarios: { average_case: { days: [
      { tasks: [{ id: 'second', title: 'Write a question' }] },
    ] } } } }],
  }
  const state = { events, saves: [], notices: [], tables: {
    profiles: [{ id: owner, preferences: { layout: { accent: 'rose' } } }],
    user_paths: [{ user_id: 'other', payload: { milestones: [{ id: 'foreign' }] } }, { user_id: owner, path_id: 'plan', payload }],
    race_progress: [], calendar_tasks: [],
  } }
  const dependencies = {
    'node:util': util, 'next/server': { NextResponse: Response }, react: {},
    '@/lib/planTaskDone': ticks, '@/lib/taskDay': tasks, '@/lib/activePath': activePath,
    '@/lib/supabase/server': { createServerSupabase: () => database(state) }, '@/lib/supabase/admin': {},
    '@/lib/noAi': { NO_AI_KEY: 'noAi' }, '@/lib/noAiServer': { childWithoutAi: () => state.child === true },
    '@/lib/personalData': { PERSONAL_CLEARED_EVENT: 'account-cleared' },
    '@/lib/preferences': { savePreferences: p => state.saves.push(p) },
    '@/lib/watchers': { notifyWatchers: async id => state.notices.push(id) },
    '@/lib/server/achievements': { recordAchievement: async (id, name) => (state.earned ||= []).push([id, name]) },
  }
  const load = name => {
    const src = readFileSync(new URL('../app/' + name + '.ts', import.meta.url), 'utf8')
    const { outputText } = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } })
    const result = {}
    new Function('require', 'exports', outputText)(id => { assert.ok(Object.hasOwn(dependencies, id), id); return dependencies[id] }, result)
    return result
  }
  return Object.assign(state, {
    prefs: load('api/me/preferences/route'), progress: load('api/me/progress/route'),
    calendar: load('api/me/calendar/route'), detail: load('api/me/calendar/[id]/route'),
    ...load('context/usePreferences'),
  })
}

test('only saved tasks, complete reads and current-version preference writes can change progress', async t => {
  const f = fixture(t)
  const task = { planTaskChange: ticks.taskChange('first', true) }
  const send = (body, account) => f.prefs.POST(call(body, account))
  const row = f.tables.profiles[0]
  for (const patch of [{ planTaskDone: {} }, { planTaskAt: {} }, { doneHours: {} }, { ...task, noAi: false },
    { planTaskChange: ticks.taskChange('not-in-plan', true) }]) assert.equal((await send(patch)).status, 409)
  assert.equal((await send(task, 'other')).status, 409)
  f.unavailable = 'profiles'
  assert.equal((await send(task)).status, 503)
  assert.equal((await (await f.prefs.GET()).json()).owner, undefined)
  f.unavailable = null
  f.concurrent = () => { row.preferences = { noAi: true, planTaskVersion: 'newer' } }
  assert.equal((await send(task)).status, 503)
  assert.deepEqual(row.preferences, { noAi: true, planTaskVersion: 'newer' })
  const saved = await (await send(task)).json()
  assert.ok(ticks.taskReceipt(saved, owner, task.planTaskChange).changed)
  assert.equal(row.preferences.noAi, true)
  assert.notEqual(row.preferences.planTaskVersion, 'newer')
  f.concurrent = () => { row.preferences.planTaskVersion = 'another-tick' }
  assert.equal((await send({ layout: { accent: 'sky' } })).status, 503)
  assert.equal(row.preferences.planTaskVersion, 'another-tick')
  f.corrupt = result => { result.preferences.doneHours = {} }
  assert.equal((await send({ planTaskChange: ticks.taskChange('second', true) })).status, 503)
  f.corrupt = null
  f.child = true
  assert.equal((await (await f.prefs.GET()).json()).childAccount, true)
  f.child = false
  assert.equal('childAccount' in await (await f.prefs.GET()).json(), false)
  f.tables.profiles = []
  assert.deepEqual(await (await f.prefs.GET()).json(), { owner, preferences: null, noSavedPreferences: true })
  assert.equal((await send(task)).status, 200)
  assert.equal(f.tables.profiles[0].id, owner)
})

test('rapid writes retain both ticks, duplicate delivery does not toggle, stale answers never publish', async t => {
  const f = fixture(t)
  const published = []
  f.events.addEventListener('hurtle:tasks-saved', e => published.push(e.detail))
  let active = 0, max = 0, calls = 0, response
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls++
    assert.equal(url, '/api/me/preferences')
    assert.equal(init.headers['x-hurtle-owner'], owner)
    max = Math.max(max, ++active)
    try { return response ? await response() : await f.prefs.POST(call(JSON.parse(init.body))) } finally { active-- }
  })
  const tick = id => f.saveTaskChange(owner, ticks.taskChange(id, true))
  assert.deepEqual(await Promise.all([tick('first'), tick('second'), tick('first')]), ['saved', 'saved', 'unchanged'])
  assert.equal(max, 1)
  const last = published.at(-1)
  assert.equal(last.owner, owner)
  assert.deepEqual([...ticks.doneThisWeek(last.progress.planTaskDone)].sort(), ['first', 'second'])
  assert.equal(Object.values(last.progress.doneHours).flatMap(Object.values).reduce((a, b) => a + b), 2)
  assert.equal(await f.saveTaskChange(owner, { reset: true }), 'saved')
  assert.deepEqual(published.at(-1).progress, ticks.weeklyProgress({}))
  const before = published.length
  response = () => Response.json({}, { status: 503 })
  assert.equal(await tick('first'), 'failed')
  response = () => Response.json({ owner: 'wrong', taskChanged: true })
  assert.equal(await tick('second'), 'failed')
  const previous = calls
  assert.equal(await f.saveTaskChange(owner, { ...ticks.taskChange('first', true), week: '2000-01-03' }), 'failed')
  assert.equal(calls, previous)
  response = async () => {
    const result = await f.prefs.POST(call({ planTaskChange: ticks.taskChange('first', true) }))
    f.events.dispatchEvent(new Event('account-cleared'))
    return result
  }
  assert.deepEqual(await Promise.all([tick('first'), tick('second')]), ['failed', 'failed'])
  assert.equal(calls, previous + 1)
  assert.equal(f.saves.length, before)
  assert.equal(published.length, before)
})

test('milestone receipts, real membership, repeated requests, favourites and notifications stay distinct', async t => {
  const f = fixture(t)
  const step = { milestone_id: 'step', kind: 'completed' }
  for (const id of ['foreign', 'route-key', ' step']) assert.ok(!(await f.progress.POST(call({ ...step, milestone_id: id }))).ok)
  assert.equal((await f.progress.POST(call(step, 'wrong'))).status, 409)
  const first = await (await f.progress.POST(call(step))).json()
  assert.ok(first.changed && confirmedMilestone(first, owner, 'step'))
  for (const altered of [{ owner: 'other' }, { kind: 'hearted' }, { milestone_id: 'other' }, { changed: null }]) {
    assert.ok(!confirmedMilestone({ ...first, ...altered }, owner, 'step'))
  }
  assert.equal((await (await f.progress.POST(call(step))).json()).changed, false)
  assert.equal((await (await f.progress.POST(call({ ...step, kind: 'hearted' }))).json()).changed, true)
  assert.deepEqual(f.notices, [owner])
  // Marking a step done earns "First Step", once: not the repeat, and not a heart.
  assert.deepEqual(f.earned, [[owner, 'first_step']])
  t.mock.method(globalThis, 'fetch', async url => f.progress.GET(call(null, owner, new URL(url, 'https://example.invalid').search)))
  assert.deepEqual([...(await readCompletedProgress(owner)).ids], ['step'])
  await assert.rejects(readCompletedProgress('other'))
  f.truncated = true
  await assert.rejects(readCompletedProgress(owner))
  f.truncated = false
  const undo = () => f.progress.DELETE(call(null, owner, '?milestone_id=step&kind=completed'))
  assert.equal((await (await undo()).json()).changed, true)
  assert.equal((await (await undo()).json()).changed, false)
  assert.equal((await readCompletedProgress(owner)).ids.size, 0)
  assert.equal(f.tables.race_progress[0].kind, 'hearted')
})

test('a lost Calendar response reconciles exactly once without changing the original time', async t => {
  const f = fixture(t)
  const id = '26226cb2-c1cb-48f2-9917-1a349aaa5b66'
  const row = { id: 'stored', client_id: id, user_id: owner, completed: false, name: 'My appointment' }
  const other = { ...row, user_id: 'other' }
  f.tables.calendar_tasks.push(other, row)
  let notifications = 0
  f.events.addEventListener(CALENDAR_PROGRESS_CHANGED, () => notifications++)
  let loseFirst = true, mismatch = false
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (init.method !== 'PATCH') return f.calendar.GET(call(null, owner, new URL(url, 'https://example.invalid').search))
    assert.equal(init.headers['x-hurtle-owner'], owner)
    const response = await f.detail.PATCH(call(JSON.parse(init.body)), { params: { id: decodeURIComponent(url.split('/').at(-1)) } })
    if (loseFirst) { loseFirst = false; throw Error('reply lost') }
    if (mismatch) return Response.json({ ...await response.json(), owner: 'other' })
    return response
  })
  assert.deepEqual(await readCalendarTask(owner, id), { name: row.name, completed: false })
  assert.equal(await readCalendarTask(owner, 'absent'), null)
  await assert.rejects(readCalendarTask('other', id))
  f.truncated = true
  await assert.rejects(readCalendarTask(owner, 'absent'))
  f.truncated = false
  await assert.rejects(setCalendarCompletion(owner, id, true), /reply lost/)
  assert.ok(row.completed && row.completed_at && !other.completed)
  assert.equal(notifications, 0)
  row.completed_at = '2026-12-24T15:15:00Z'
  assert.equal(await setCalendarCompletion(owner, id, true), false)
  assert.equal(row.completed_at, '2026-12-24T15:15:00Z')
  assert.equal(notifications, 1)
  assert.deepEqual(await (await f.calendar.GET(call(null, owner, '?completed=1'))).json(), { owner, ids: [id] })
  assert.equal(await setCalendarCompletion(owner, id, false), true)
  assert.equal(row.completed_at, null)
  mismatch = true
  await assert.rejects(setCalendarCompletion(owner, id, false))
  mismatch = false
  await assert.rejects(setCalendarCompletion(owner, 'absent', true))
  f.unavailable = 'calendar_tasks'
  await assert.rejects(readCalendarTask(owner, id))
  await assert.rejects(setCalendarCompletion(owner, id, true))
  assert.equal(notifications, 2)
})

test('Calendar ticks and history use the actual row, never upsert, even after an ambiguous save', async t => {
  const f = fixture(t)
  const id = 'visit/one'
  const before = [{ id, name: 'Visit', day: 'Monday', time: '15:00' }]
  const after = [{ ...before[0], completed: true, completedAt: null }]
  const row = { client_id: id, user_id: owner, completed: false, day: 'Tuesday', time: '18:00' }
  f.tables.calendar_tasks.push(row)
  let lost = true
  const request = async (url, init) => {
    assert.equal(url, '/api/me/calendar/visit%2Fone')
    assert.equal(init.method, 'PATCH')
    assert.equal(init.headers['x-hurtle-owner'], owner)
    const body = JSON.parse(init.body)
    assert.deepEqual(Object.keys(body), ['completed'])
    const reply = await f.detail.PATCH(call(body), { params: { id } })
    if (lost) { lost = false; throw Error('lost') }
    return reply
  }
  const tick = () => syncCalendarChange(before, after, request, owner)
  await assert.rejects(tick(), /lost/)
  const at = row.completed_at
  assert.ok(at)
  assert.deepEqual(await tick(), { id, changed: false, completed: true, completedAt: at })
  assert.deepEqual(await syncCalendarChange(after, before, request, owner), { id, changed: true, completed: false, completedAt: null })
  assert.equal((await tick()).changed, true)
  assert.equal(row.time, '18:00')
  assert.equal(row.day, 'Tuesday')
  f.tables.calendar_tasks.length = 0
  await assert.rejects(tick(), /not confirmed/)
  assert.equal(f.tables.calendar_tasks.length, 0)
  for (const at of [null, '', 'not a date', 5]) {
    const bad = async () => Response.json({ owner, changed: true, ok: true, task: { client_id: id, completed: true, completed_at: at } })
    await assert.rejects(syncCalendarChange(before, after, bad, owner), /not confirmed/)
  }
})

test('Calendar history confirms the correct row, rolls back earlier operations and reports an uncertain rollback', async t => {
  const f = fixture(t)
  const first = { id: 'one', name: 'Visit', day: 'Friday', time: '15:00', completed: false }
  const second = { ...first, id: 'two' }
  let badDelete = false
  const request = async (url, init) => {
    assert.equal(init.headers['x-hurtle-owner'], owner)
    if (init.method === 'DELETE') {
      if (badDelete) return Response.json({ owner, deleted: true, client_id: 'wrong' })
      return f.calendar.DELETE(call(null, owner, new URL(url, 'https://example.invalid').search))
    }
    const body = JSON.parse(init.body)
    if (body.client_id === 'two') return Response.json({ owner, task: { ...body, time: '12:00' } })
    return f.calendar.POST(call(body))
  }
  const sync = (before, after) => syncCalendarChange(before, after, request, owner)
  await assert.rejects(sync([], [first, second]), /not confirmed/)
  assert.equal(f.tables.calendar_tasks.length, 0)
  await sync([], [first])
  await sync([first], [])
  assert.equal(f.tables.calendar_tasks.length, 0)
  badDelete = true
  await assert.rejects(sync([], [first, second]), /may have been saved/)
})

test('crew only acknowledges matching milestone and Calendar receipts, never HTTP success alone', async t => {
  const step = { id: 'step', name: 'Draft an email' }
  const visit = { kind: 'schedule', name: 'Call', id: 'call', date: '2027-02-01', time: '15:00', minutes: '20' }
  let user = 'other'
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(init.headers['x-hurtle-owner'], owner)
    const data = JSON.parse(init.body)
    return Response.json(url.includes('calendar') ? { owner: user, task: data } : { ...data, ok: true, owner: user, changed: false })
  })
  const finish = () => saveDraft({ kind: 'finish', step }, undefined, owner)
  await assert.rejects(finish(), /unconfirmed/)
  await assert.rejects(saveDraft(visit, undefined, owner), /unconfirmed/)
  user = owner
  assert.match((await finish()).message, /Already done/)
  assert.equal((await saveDraft(visit, undefined, owner)).calendar.id, 'call')
})