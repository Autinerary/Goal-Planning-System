// Run from frontend/: node --experimental-strip-types lib/achievements.test.mjs
//
// Achievements (lib/achievements.ts, pull request #3, STEP 104): each has what the page needs, the friend tiers go up,
// Halloween is the person's own 31 October, not the server's (UTC), and the first step, message and story are recorded
// from what is saved and when it happens. Stories are for adults only.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { register } from 'node:module'
import ts from 'typescript'
import { ACHIEVEMENTS, DEFAULT_TIME_ZONE, isHalloween, knownTimeZone } from './achievements.ts'
import * as age from './age.ts'
import * as child from './childAccount.ts'
import * as stories from './stories.ts'

// What the page shows for each one.
const ids = ACHIEVEMENTS.map((a) => a.id)
assert.equal(new Set(ids).size, ids.length, 'achievement ids are unique')
for (const a of ACHIEVEMENTS) {
  assert.ok(a.title && a.description && a.icon, `${a.id} has a title, a description and an icon`)
  assert.ok(['first', 'social', 'seasonal'].includes(a.category), `${a.id} has a known category`)
  // Each one not yet earned says how to earn it: a count, a page to go to, or when.
  assert.ok(a.threshold || a.go || a.when, `${a.id} says how to earn it`)
  if (a.go) assert.ok(existsSync(new URL(`../app${a.go.href.split('?')[0]}/page.tsx`, import.meta.url)), `${a.go.href} is a page`)
}
assert.deepEqual(ACHIEVEMENTS.filter((a) => a.category === 'first').map((a) => a.id), ['first_step', 'first_message', 'first_story'])
assert.deepEqual(ACHIEVEMENTS.filter((a) => a.adults).map((a) => a.id), ['first_story'])
// The server's friend milestones (lib/server/achievements.ts) are these ids, at these thresholds.
const friends = ACHIEVEMENTS.filter((a) => a.threshold).map((a) => [a.id, a.threshold])
assert.deepEqual(friends, [['friends_1', 1], ['friends_5', 5], ['friends_10', 10]])
assert.ok(ids.includes('halloween_login'))

// Time zones: a real one is kept; anything else is Toronto's.
assert.equal(knownTimeZone('America/Vancouver'), 'America/Vancouver')
for (const bad of [undefined, null, '', 'Not/AZone', 42, 'x'.repeat(80)]) assert.equal(knownTimeZone(bad), DEFAULT_TIME_ZONE)

// Halloween evening in Toronto is already 1 November in UTC: it counts in Toronto, as the person sees it.
const torontoEvening = new Date('2026-10-31T21:30:00-04:00')
assert.equal(isHalloween('America/Toronto', torontoEvening), true)
assert.equal(isHalloween('UTC', torontoEvening), false)
// The evening before, in Toronto, is 31 October in UTC: it doesn't count in Toronto.
assert.equal(isHalloween('America/Toronto', new Date('2026-10-30T21:00:00-04:00')), false)
// The far side of the world: early on the 31st in Tokyo is still the 30th in UTC.
assert.equal(isHalloween('Asia/Tokyo', new Date('2026-10-30T16:30:00Z')), true)
// No time zone, or a made-up one, is Toronto's.
assert.equal(isHalloween(undefined, torontoEvening), true)
assert.equal(isHalloween('Not/AZone', torontoEvening), true)
// Any other day.
assert.equal(isHalloween('America/Toronto', new Date('2026-11-14T12:00:00-05:00')), false)
assert.equal(isHalloween('America/Toronto', new Date('2027-10-31T09:00:00-04:00')), true)

// --- The server: what is saved earns them. ---
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s, c, next) {
  if (s === 'server-only') return { url: 'data:text/javascript,', shortCircuit: true }
  if (s === '@/lib/supabase/admin') return { url: 'data:text/javascript,export const createAdminClient = () => globalThis.__admin', shortCircuit: true }
  if (s === '@/lib/achievements') return next(new URL('../achievements.ts', c.parentURL).href, c)
  return next(s, c)
}`))
const server = await import('./server/achievements.ts')

function database(rows, broken = []) {
  return {
    saved: [],
    from(table) {
      const filters = []
      const db = this
      return {
        select() { return this }, eq(k, v) { filters.push([k, v]); return this }, not() { return this }, order() { return this }, limit() { return this },
        upsert(value) {
          if (broken.includes('achievement_unlocks')) return Promise.resolve({ error: { message: 'down' } })
          for (const one of [value].flat()) if (!db.saved.some((r) => r.user_id === one.user_id && r.achievement_id === one.achievement_id)) db.saved.push(one)
          return Promise.resolve({ error: null })
        },
        then(resolve) {
          resolve(broken.includes(table) ? { data: null, error: { message: 'down' } }
            : { data: (rows[table] || []).filter((r) => filters.every(([k, v]) => r[k] === v)), error: null })
        },
      }
    },
  }
}
const earned = async (rows, broken) => {
  globalThis.__admin = database(rows, broken)
  await server.evaluateFirstAchievements('ada')
  return globalThis.__admin.saved.map((r) => r.achievement_id)
}
assert.deepEqual(await earned({}), [])
// Someone else's step, message and story, and a step only hearted: nothing.
assert.deepEqual(await earned({ race_progress: [{ user_id: 'bob', kind: 'completed' }, { user_id: 'ada', kind: 'hearted' }],
  messages: [{ sender_id: 'bob', receiver_id: 'ada' }], path_experiences: [{ user_id: 'bob' }], stories: [{ user_id: 'bob' }] }), [])
assert.deepEqual(await earned({ race_progress: [{ user_id: 'ada', kind: 'completed' }], messages: [{ sender_id: 'ada' }] }), ['first_step', 'first_message'])
// Either kind of story.
assert.deepEqual(await earned({ path_experiences: [{ user_id: 'ada' }] }), ['first_story'])
assert.deepEqual(await earned({ stories: [{ user_id: 'ada' }] }), ['first_story'])
// One lookup failing (a table not there yet) leaves the others, and a failed save never throws.
assert.deepEqual(await earned({ race_progress: [{ user_id: 'ada', kind: 'completed' }], messages: [{ sender_id: 'ada' }] }, ['messages']), ['first_step'])
const quiet = console.error
console.error = () => {}
globalThis.__admin = database({}, ['achievement_unlocks'])
assert.equal(await server.recordAchievement('ada', 'first_step'), false)
console.error = quiet

// --- The routes. ---
function route(path, deps) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
  const result = {}
  new Function('exports', 'require', outputText)(result, (id) => { assert.ok(Object.hasOwn(deps, id), id); return deps[id] })
  return result
}
let user = null
const recorded = []
const saved = []
const session = { createServerSupabase: () => ({ auth: { getUser: async () => ({ data: { user } }) } }) }
const next = { NextResponse: Response, NextRequest: Request }
const adultNow = { id: 'ada', app_metadata: { date_of_birth: '1990-02-03' } }
const childNow = { id: 'kid', app_metadata: { date_of_birth: `${new Date().getFullYear() - 12}-01-01` } }
const managed = { id: 'kid', user_metadata: { managed_by_guardian: true } }

const page = route('../app/api/achievements/route.ts', { 'next/server': next, '@/lib/supabase/server': session,
  '@/lib/server/achievements': { evaluateFirstAchievements: async () => {}, evaluateFriendAchievements: async () => 0, listAchievementUnlocks: async () => [] },
  '@/lib/age': age, '@/lib/childAccount': child })
for (const [who, adult] of [[adultNow, true], [childNow, false], [managed, false], [{ id: 'x' }, false], [{ id: 'x', user_metadata: { date_of_birth: '1990-02-03' } }, false]]) {
  user = who
  const body = await (await page.GET(new Request('https://site.test/api/achievements'))).json()
  assert.equal(body.adult, adult, JSON.stringify(who))
}

const share = route('../app/api/stories/route.ts', { 'next/server': next, '@/lib/supabase/server': session, '@/lib/stories': stories, '@/lib/childAccount': child,
  '@/lib/server/achievements': { recordAchievement: async (...args) => recorded.push(args) },
  '@/lib/supabase/admin': { createAdminClient: () => ({ from: () => ({
    select() { return this }, eq() { return this }, in() { return Promise.resolve({ count: 0 }) },
    insert(row) { saved.push(row); return { select: () => ({ single: async () => ({ data: { id: 'one' }, error: null }) }) } },
  }) }) } })
const send = () => share.POST(new Request('https://site.test/api/stories', { method: 'POST', body: JSON.stringify({ story: 'Writing one page a night got me started.', adult: true, nameDisplay: 'none' }) }))
// A child's account can't send one, whatever the tick says.
for (const who of [childNow, managed]) {
  user = who
  assert.equal((await send()).status, 403)
}
assert.deepEqual([saved, recorded], [[], []])
user = adultNow
assert.equal((await send()).status, 200)
assert.equal(saved.length, 1)
assert.deepEqual(recorded, [['ada', 'first_story']])

console.log('achievements: ok')
