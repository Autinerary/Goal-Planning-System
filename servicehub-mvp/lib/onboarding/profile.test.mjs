import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

// Execute the production handlers without loading any server clients, models or geocoders.
function load(path, imports = {}) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  })
  const out = {}
  new Function('exports', 'require', outputText)(out, name => {
    assert.ok(Object.hasOwn(imports, name), `Unexpected module: ${name}`)
    return imports[name]
  })
  return out
}

const setup = load('./setup.ts', { '@/lib/norms/taxonomy': load('../norms/taxonomy.ts') })
const profile = load('./profile.ts', { './setup': setup })
const endpoints = {
  'me/profile': ['GET', 'PATCH'],
  'me/norms': ['POST', 'PATCH', 'DELETE'],
  'me/location': ['POST', 'DELETE'],
  'onboarding/first': ['GET'],
  'onboarding/save': ['POST'],
}

function fixture() {
  const state = { user: { id: 'current' }, error: null, writes: [] }
  const db = {
    auth: {
      getUser: async () => ({ data: { user: state.user }, error: state.error }),
      updateUser: async patch => { state.writes.push(patch); return {} },
    },
    from() { assert.fail('Unexpected database operation') },
  }
  const imports = {
    'next/server': { NextResponse: Response },
    '@/lib/supabase/server': { createClient: () => db },
    '@/lib/onboarding/setup': setup,
    '@/lib/onboarding/profile': profile,
    '@/lib/onboarding/first': {},
    '@/lib/embeddings/background-jobs': {},
    '@/lib/geocode': {},
  }
  const routes = Object.fromEntries(Object.keys(endpoints).map(name =>
    [name, load(`../../app/api/${name}/route.ts`, imports)]))
  function call(name, method, owner, body) {
    const headers = new Headers({ 'Content-Type': 'application/json' })
    if (owner !== undefined) headers.set('x-hurtle-owner', owner)
    const request = new Request(`https://resources.invalid/api/${name}`, { headers, method, body: JSON.stringify(body) })
    return routes[name][method](request)
  }
  return { state, db, call }
}

test('a changed or unverified session cannot read or edit the previous ResourceHub form', async () => {
  const { state, call } = fixture()
  for (const [owner, error] of [['previous', null], ['', null], ['current', new Error('unavailable')]]) {
    state.error = error
    for (const [path, methods] of Object.entries(endpoints)) {
      for (const method of methods) {
        const response = await call(path, method, owner)
        if (path === 'me/profile' && method === 'GET') {
          assert.deepEqual(await response.json(), { signedIn: false })
        } else assert.equal(response.status, 401, `${method} ${path}`)
      }
    }
  }
  assert.deepEqual(state.writes, [])
})

test('the current form and older callers without a header still use the signed-in account', async () => {
  const { state, db, call } = fixture()
  const reads = []
  db.from = table => ({
    select() { return this },
    eq(column, id) {
      if (column === 'status') return { data: [] }
      reads.push([table, id])
      return table === 'user_barriers' ? { data: [] } : this
    },
    maybeSingle() { return { data: { role: 'parent' } } },
  })
  for (const owner of ['current', undefined]) {
    const res = await call('me/profile', 'GET', owner)
    assert.equal((await res.json()).role, 'parent')
    assert.deepEqual(reads.splice(0), [['profiles', 'current'], ['user_barriers', 'current'], ['saved_resources', 'current']])
  }
  db.from = () => ({
    update(patch) { state.writes.push(patch.role); return this },
    eq(column, id) { assert.equal(column, 'id'); assert.equal(id, 'current'); return this },
    select() { return { data: [{ id: 'current' }] } },
  })
  const res = await call('onboarding/save', 'POST', 'current', { role: 'self_advocate' })
  assert.deepEqual(await res.json(), { ok: true })
  assert.deepEqual(state.writes, ['self_advocate', { data: { resourcehub_needs: [] } }])
})