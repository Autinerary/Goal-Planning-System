import assert from 'node:assert/strict'
import { test } from 'node:test'
import { register } from 'node:module'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { activityFacts } from './compute.ts'

register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(s, c, next) {
    if (s === '@/lib/reminderSchedule') return next('../reminderSchedule.ts', c)
    if (s === './compute') return next('./compute.ts', c)
    return next(s, c)
  }`))
const loader = await import('./loader.ts')

function fixture(fault = '') {
  // Midnight in Toronto: a morning task is already scheduled, while tomorrow's isn't.
  const now = new Date('2026-12-24T05:01:00Z')
  const rows = {
    calendar_tasks: [
      { scheduled_date: '2026-12-24', completed: true, completed_at: '2026-12-24T05:00:00Z' },
      { scheduled_date: '2026-12-25', completed: false },
      { day: 'Friday', completed: false },
    ],
    race_progress: [{ completed_at: '2026-12-24T04:50:00Z' }, { completed_at: '2026-12-24T10:00:00Z' }],
    reflections: [{ created_at: '2026-12-18T06:00:00Z' }],
    life_stats_checkins: [],
  }
  const snapshots = []
  const from = table => ({
    select(columns, options) {
      if (table !== 'life_stats_snapshots') assert.equal(options.count, 'exact')
      if (table === 'reflections') assert.equal(columns, 'created_at')
      return this
    },
    eq() { return this }, gte() { return this }, or() { return this },
    maybeSingle: async () => {
      if (fault === 'baseline-rejected') throw Error('private')
      return fault === 'baseline' ? { data: { focus: 80 }, error: Error() } : { data: null, error: null }
    },
    then(resolve) {
      const data = rows[table]
      resolve({ data, error: table === fault ? Error() : null, count: data.length + Number(fault === 'truncated') })
    },
    async upsert(value) {
      snapshots.push(value)
      if (fault === 'write-rejected') throw Error('private')
      return { error: fault === 'storage' ? Error() : null }
    },
  })
  return { run: (strict = true) => loader.loadAndComputeForUser({ from }, 'student', now, 'America/Toronto', strict), rows, snapshots }
}

test('activity is based on the local day and only explicit check-ins provide mood', async () => {
  const { run, rows, snapshots } = fixture()
  const data = await run()
  assert.deepEqual(activityFacts(data.stats), ['1 of 2 planned items done in 7 days', '1 milestone completed in 7 days', 'Activity on 3 of the last 7 days'])
  assert.equal(data.checkinPromptedToday, false)
  assert.equal(snapshots[0].mentality, null)
  assert.equal(snapshots[0].happiness, null)
  assert.equal(snapshots[0].happiness_source, null)
  rows.life_stats_checkins.push({ checkin_date: '2026-12-24', mood: 1 })
  const after = await run()
  assert.equal(after.checkinPromptedToday, true)
  assert.equal(after.stats.happiness.value, 1)
  assert.equal(snapshots[1].happiness_source, 'checkin')
})

test('an unreadable or partial source cannot replace a snapshot and a failed cron write cannot claim success', async () => {
  for (const fault of [...Object.keys(fixture().rows), 'truncated']) {
    const { run, snapshots } = fixture(fault)
    await assert.rejects(run(), /life_stats_read_unavailable/)
    assert.deepEqual(snapshots, [])
  }
  await assert.rejects(fixture('storage').run(), /life_stats_snapshot_unavailable/)
  await assert.rejects(fixture('write-rejected').run(), /life_stats_snapshot_unavailable/)
})

test('confirmed empty activity stays empty; invalid moods do not count and optional storage failures do not hide facts', async t => {
  const empty = fixture()
  Object.values(empty.rows).forEach(rows => { rows.length = 0 })
  empty.rows.life_stats_checkins.push({ checkin_date: '2026-12-25', mood: 8 })
  const state = await empty.run()
  assert.deepEqual(activityFacts(state.stats), [])
  assert.equal(state.stats.happiness, null)
  assert.equal(state.checkinPromptedToday, false)
  empty.rows.life_stats_checkins.push({ checkin_date: '2026-12-24', mood: 0 })
  await assert.rejects(empty.run(), /life_stats_read_unavailable/)
  assert.equal(empty.snapshots.length, 1)
  const warn = t.mock.method(console, 'warn', () => {})
  for (const fault of ['baseline', 'baseline-rejected', 'storage', 'write-rejected']) {
    const { stats } = await fixture(fault).run(false)
    assert.equal(stats.focus.change, null)
    assert.equal(activityFacts(stats)[2], 'Activity on 3 of the last 7 days')
  }
  assert.deepEqual(warn.mock.calls.map(c => c.arguments), [['life_stats_snapshot_unavailable'], ['life_stats_snapshot_unavailable']])
})

test('check-ins require a matching account and receipt; a failed refresh is not a failed save', async t => {
  const log = t.mock.method(console, 'error', () => {})
  const warn = t.mock.method(console, 'warn', () => {})
  let fault = ''
  let writes = 0
  const date = '2026-12-24'
  const db = {
    auth: { getUser: async () => ({ data: { user: { id: 'student' } } }) },
    from(table) {
      assert.equal(table, 'life_stats_checkins')
      return {
        upsert(value) { writes++; this.value = value; return this },
        select(columns, options) {
          assert.equal(columns, 'checkin_date, mood')
          if (!this.value) assert.equal(options.count, 'exact')
          return this
        },
        eq(key, value) { assert.deepEqual([key, value], ['user_id', 'student']); return this },
        gte() { return this }, lte() { return this },
        async order() {
          if (fault === 'rejected') throw Error('private')
          const data = fault === 'malformed' ? null : [{ checkin_date: date, mood: 1 }]
          return { data, count: fault === 'partial' ? 2 : 1 }
        },
        async single() {
          if (fault === 'rejected') throw Error('private')
          if (fault === 'error') return { error: { message: 'private' } }
          return { data: { ...this.value, mood: fault === 'mismatch' ? 3 : this.value.mood } }
        },
      }
    },
  }
  const deps = {
    'next/server': { NextResponse: Response }, '@/lib/supabase/server': { createServerSupabase: () => db },
    '@/lib/reminderSchedule': { localParts: () => ({ date }) },
    '@/lib/life-stats/loader': { ...loader, personTimeZone: () => 'UTC', loadAndComputeForUser: async () => { throw Error('private') } },
  }
  const source = readFileSync(new URL('../../app/api/me/life-stats/checkin/route.ts', import.meta.url), 'utf8')
  const route = {}
  new Function('exports', 'require', ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
  } }).outputText)(route, name => deps[name])
  const req = (owner = 'student', mood = 1) => ({ headers: new Headers({ 'x-hurtle-owner': owner }),
    json: async () => ({ mood, note: 'private' }), nextUrl: new URL('https://app.invalid/') })
  assert.equal((await route.GET(req('other'))).status, 409)
  assert.equal((await route.POST(req('other'))).status, 409)
  assert.equal((await route.POST(req('student', true))).status, 400)
  assert.equal(writes, 0)
  assert.deepEqual((await (await route.GET(req())).json()).checkins, [{ date, mood: 1 }])
  assert.deepEqual(await (await route.POST(req())).json(), { ok: true })
  assert.equal(writes, 1)
  for (fault of ['malformed', 'partial', 'rejected']) assert.equal((await route.GET(req())).status, 503)
  for (fault of ['mismatch', 'error', 'rejected']) {
    const result = await route.POST(req())
    assert.equal(result.status, 503)
    assert.doesNotMatch(await result.text(), /private/)
  }
  for (const spy of [log, warn]) assert.doesNotMatch(JSON.stringify(spy.mock.calls.map(c => c.arguments)), /private/)
})