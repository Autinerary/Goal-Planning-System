import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import ts from 'typescript'
import * as postColumns from './postColumns.ts'
import * as discovery from './discovery.ts'
import * as tidbits from './tidbits.ts'

const visibility = ['kind', 'status', 'is_anonymous']
const rows = [
  { id: 'article', status: 'published', kind: 'tidbit', is_anonymous: false, barrier_tags: ['race'], category_tags: ['school'] },
  { id: 'draft', status: 'draft', kind: 'tidbit', is_anonymous: false, barrier_tags: ['draft-only'] },
  { id: 'anonymous', status: 'published', kind: 'tidbit', is_anonymous: true, barrier_tags: ['adhd'] },
  { id: 'deleted', status: 'published', kind: 'tidbit', is_deleted: true, barrier_tags: ['deleted-only'] },
].map(r => ({ is_deleted: false, author_id: 'author', group_id: 7, source: 'internal', ...r }))

function fixture({ absent = [], code = '42703', error, records = rows, badTopics = false, groupsAvailable = true } = {}) {
  const reads = []
  const client = { from(table) {
    assert.equal(table, 'community_posts')
    const read = { eq: {}, overlaps: {} }
    reads.push(read)
    return {
      select(text) { read.columns = text.split(/,\s*/); return this },
      eq(k, v) { read.eq[k] = v; return this },
      overlaps(k, vs) { read.overlaps[k] = vs; return this },
      order() { return this }, range() { return this }, limit() { return this }, returns() { return this },
      gte() { read.pick = true; return this }, maybeSingle() { read.single = true; return this },
      then(resolve) {
        if (error) return resolve({ error })
        const missing = read.columns.find(c => absent.includes(c))
        if (missing) return resolve({ error: { code, message: code === '42703'
          ? `column community_posts.${missing} does not exist`
          : `Could not find the '${missing}' column of 'community_posts' in the schema cache` } })
        if (read.pick) return resolve({ data: [] })
        if (badTopics && read.columns[0] === 'barrier_tags') return resolve({ data: [{ barrier_tags: 1 }] })
        const matches = records.filter(row => Object.entries(read.eq).every(([k, v]) => row[k] === v)
          && Object.entries(read.overlaps).every(([k, vs]) => vs.some(v => row[k]?.includes(v))))
          .map(row => Object.fromEntries(read.columns.map(k => [k, row[k]])))
        resolve({ data: read.single ? matches[0] : matches, error: null })
      },
    }
  } }
  const deps = {
    'next/server': { NextResponse: Response }, '@/lib/community/postColumns': postColumns,
    '@/lib/community/tidbits': tidbits, '@/lib/community/discovery': discovery,
    '@/lib/community/client': { getCommunityViewer: async () => null, getCommunityServiceClient: () => client },
    '@/lib/community/hydrate': { loadAuthorMap: () => new Map(), loadViewerVotes: () => new Map() },
    '@/lib/community/tidbitsServer': {
      loadGroups: () => ({ available: groupsAvailable, byId: new Map(), bySlug: new Map([['students', { id: 7 }]]) }),
      summarize: r => ({ id: r.id }),
    },
  }
  const get = (query = '', detail = false) => {
    const file = new URL(`../../app/api/community/posts/${detail ? '[id]/' : ''}route.ts`, import.meta.url)
    const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    })
    const route = {}
    new Function('exports', 'require', outputText)(route, id => deps[id] ?? {})
    return route.GET(new Request(`https://community.invalid/?${query}`), { params: { id: 'draft' } })
  }
  return { get, reads }
}

test('a missing note never drops publication, anonymity or feed filters, including on topic reads', async () => {
  for (const code of ['42703', 'PGRST204']) {
    const { get, reads } = fixture({ absent: ['content_note'], code })
    const query = 'kind=tidbit&source=internal&group=students&barrier=race&category=school'
    const data = await (await get(query)).json()
    assert.deepEqual(data.posts, [{ id: 'article' }])
    assert.deepEqual(data.topics, { norms: ['race', 'adhd'], areas: ['school'] })
    assert.equal(reads.length, 3)
    for (const read of reads) assert.deepEqual(read.eq, { is_deleted: false, status: 'published', kind: 'tidbit', source: 'internal', group_id: 7 })
    assert.deepEqual(reads[1].overlaps, { barrier_tags: ['race'], category_tags: ['school'] })
    assert.deepEqual(reads[2].overlaps, {})
    const author = await (await get('author=author')).json()
    assert.deepEqual(author.posts, [{ id: 'article' }])
    assert.equal(author.topics, null)
    assert.equal(reads.at(-1).eq.is_anonymous, false)
    assert.equal((await get('', true)).status, 404, 'a draft stays private on the detail route too')
  }
})

test('only a confirmed questions-only schema can serve legacy questions; incompatible filters stay empty', async () => {
  for (const absent of [visibility, [...visibility, 'content_note']]) {
    const { get } = fixture({ absent, records: [{ id: 'question', author_id: 'author', is_deleted: false }] })
    const data = await (await get('kind=question')).json()
    assert.equal(data.tidbits, false)
    assert.deepEqual(data.posts, [{ id: 'question' }])
    for (const query of ['kind=tidbit', 'kind=question&source=external']) {
      assert.deepEqual((await (await get(query)).json()).posts, [])
    }
  }
})

test('unknown or partial schema is unavailable, not an unfiltered feed', async t => {
  const log = t.mock.method(console, 'error', () => {})
  for (const options of [{ error: { code: '42703', message: 'unrelated' } }, { absent: ['byline'] },
    { absent: ['kind'] }, { absent: ['status', 'is_anonymous'] }, { error: { code: '42P01' } }]) {
    const { get, reads } = fixture(options)
    const res = await get()
    assert.equal(res.status, 503)
    assert.equal((await res.json()).posts, undefined)
    assert.ok(reads.every(r => r.columns.length === 1 || r.eq.status === 'published'))
  }
  assert.doesNotMatch(JSON.stringify(log.mock.calls.map(c => c.arguments)), /unrelated/)
})

test('separate verified empty feeds, no matches, and unavailable topic evidence', async () => {
  const empty = await (await fixture({ records: [] }).get()).json()
  assert.deepEqual(empty.posts, [])
  assert.deepEqual(empty.topics, { norms: [], areas: [] })
  const filtered = await (await fixture().get('barrier=missing')).json()
  assert.deepEqual(filtered.posts, [])
  assert.ok(filtered.topics.norms.includes('race'))
  const unknown = await (await fixture({ badTopics: true }).get()).json()
  assert.equal(unknown.topics, null)
  assert.equal(unknown.posts.length, 2)
  const unavailable = fixture({ groupsAvailable: false })
  assert.equal((await unavailable.get('group=students')).status, 503)
  assert.equal(unavailable.reads.length, 0, 'never replace a group search with a wider feed')
  assert.equal((await unavailable.get()).status, 200, 'the ordinary feed does not depend on group names')
  assert.deepEqual((await (await fixture().get('group=missing')).json()).posts, [])
})