import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { checkedTopics, discoverableGroup, feedTopics, offeredTopics, restrictsPosts } from './discovery.ts'

test('a member can still manage a group with a stale zero count', () => {
  assert.equal(discoverableGroup({ member_count: 0 }), false)
  assert.equal(discoverableGroup({ member_count: 1 }), true)
  assert.equal(discoverableGroup({ member_count: 0, joined: true }), true)
  for (const n of [null, -1, 0.5, '2', true, NaN, Infinity]) assert.equal(discoverableGroup({ member_count: n }), false)
})

test('unknown memberships do not look unjoined and the writer receives the full directory', async () => {
  const source = new URL('../../app/api/community/groups/route.ts', import.meta.url)
  const { outputText } = ts.transpileModule(readFileSync(source, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  })
  const rows = ['joined', 'empty'].map(slug => ({ id: slug, slug, name: slug, member_count: 0 }))
  let memberships = { data: [{ group_id: 'joined' }] }
  const client = {
    auth: { getUser: () => ({ data: { user: { id: 'reader' } } }) },
    from(table) {
      return { select() { return this },
        order() { assert.equal(table, 'community_groups'); return { data: rows } },
        eq(key, id) {
          assert.deepEqual([table, key, id], ['community_group_members', 'user_id', 'reader'])
          return memberships
        },
      }
    },
  }
  const deps = { 'next/server': { NextResponse: Response }, '@/lib/supabase/server': { createClient: () => client },
    '@/lib/community/client': { getCommunityServiceClient: () => client } }
  const route = {}
  new Function('exports', 'require', outputText)(route, id => deps[id] ?? {})
  const { groups } = await (await route.GET()).json()
  assert.equal(groups.length, 2)
  assert.deepEqual(groups.filter(discoverableGroup).map(g => g.slug), ['joined'])
  for (memberships of [{ data: null }, { data: [{}] }, { data: [], error: { message: 'unavailable' } }]) {
    assert.equal((await route.GET()).status, 503)
  }
})

test('the feed treats restricting sort controls as filters, and validates both topic lists', () => {
  for (const sort of ['recent', 'top', 'best']) assert.equal(restrictsPosts(sort), false)
  for (const sort of ['solved', 'unanswered', 'solutions']) assert.equal(restrictsPosts(sort), true)
  for (const t of [null, {}, { norms: 'race', areas: [] }, { norms: [''], areas: [] }, { norms: [], areas: [1] }]) assert.equal(checkedTopics(t), null)
  const available = { norms: ['race_visible_minority'], areas: ['afterschool'] }
  assert.deepEqual(checkedTopics(available), available)
})

test('availability covers later pages without presenting a failed read as zero', async () => {
  const topics = await feedTopics(async from => ({ error: null, data: from === 0
    ? Array(1000).fill({ barrier_tags: ['adhd'] })
    : [{ barrier_tags: ['race'], category_tags: ['school'] }] }))
  assert.deepEqual(topics, { norms: ['adhd', 'race'], areas: ['school'] })
  assert.equal(await feedTopics(async () => ({ data: [], error: Error() })), null)
  assert.equal(await feedTopics(async () => ({ data: [{ barrier_tags: 'race' }], error: null })), null)
  assert.deepEqual(await feedTopics(async () => ({ data: [], error: null })), { norms: [], areas: [] })
})

test('unavailable topics offer only applied filters; writing a post does not use these browse options', () => {
  assert.deepEqual(offeredTopics(null, [], [], []), { norms: [], areas: [] })
  assert.deepEqual(offeredTopics(null, ['race'], ['adhd:2'], ['school']), { norms: ['race', 'adhd'], areas: ['school'] })
  const actual = { norms: ['adhd'], areas: ['school'] }
  assert.deepEqual(offeredTopics(actual, ['adhd'], [], ['school']), actual)
})