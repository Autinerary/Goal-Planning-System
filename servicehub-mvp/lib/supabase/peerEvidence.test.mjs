// Run the production queries with synthetic account IDs and no Supabase connection.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

function load(file, deps) {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    fileName: file,
  })
  const api = {}
  new Function('exports', 'require', outputText)(api, key => deps[key] ?? {})
  return api
}

test('only distinct other accounts from the eligible ratings lookup can be peers', async () => {
  const reads = []
  let result = { data: null, error: true }
  const db = {
    rpc: async () => result,
    from(table) {
      reads.push(table)
      return { select: () => ({ eq: () => ({ single: () => ({ data: { barrier_embedding: [1] } }) }),
        data: [{user_id: 'viewer', barrier_embedding: [1]}] }) }
    },
  }
  const api = load('./vector-queries.ts', {
    './server': { createClient: () => db }, '@/lib/embeddings/generator': { cosineSimilarity: () => 1 },
    '@/lib/cache/shared': { sharedCache: () => () => assert.fail('unrelated semantic query') },
  })
  assert.deepEqual(await api.findSimilarUsers('viewer'), [])
  assert.deepEqual(reads, ['user_embeddings'], 'no fallback to private embedding rows when the eligible lookup fails')
  const other = { user_id: 'other', similarity: 0.9 }
  result = { data: [{ user_id: 'viewer', similarity: 1 }, other, other, {user_id: '', similarity: 1}] }
  assert.deepEqual(await api.findSimilarUsers('viewer'), [other])
})

test('a profile alone does not claim a match; shop instructions can still explain missing evidence', () => {
  const element = (tag, props) => ({tag, ...props})
  const banner = load('../../components/resources/detail/DiagnosticsMatchBanner.tsx', {
    'react/jsx-runtime': {jsx: element, jsxs: element},
  }).default
  const base = {profileLabels: ['ADHD'], similarUserCount: 0}
  assert.equal(banner(base), null)
  const waiting = JSON.stringify(banner({...base, note: 'Wait for ratings.'}))
  assert.match(waiting, /Wait for ratings/)
  assert.doesNotMatch(waiting, /Based on those who matched|Relevant to your/)
  assert.match(JSON.stringify(banner({...base, similarUserCount: 3, averageRating: 4.5})), /4\.5/)
})