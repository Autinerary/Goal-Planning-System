// Run from servicehub-mvp/: node --experimental-strip-types lib/parentView.test.mjs
// ResourceHub's parent view (lib/parentView.ts): who gets it, the cookie, and that its searches use real tags.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parentViewWanted, viewFor, cleanView, viewNeedsReload, VIEW_SCRIPT, VIEW_COOKIE, PARENT_NEEDS, PARENT_MORE } from './parentView.ts'

// The app's Settings switch decides when it is set.
assert.equal(parentViewWanted('self_advocate', { parentView: true }), true)
assert.equal(parentViewWanted('parent', { parentView: false, audience: 'child' }), false)
// Otherwise "My child" in the app.
assert.equal(parentViewWanted(null, { audience: 'child' }), true)
assert.equal(parentViewWanted('parent', { audience: 'family' }), false)
assert.equal(parentViewWanted('parent', { audience: 'self' }), false)
// Before the app has asked: the role chosen in ResourceHub's setup.
assert.equal(parentViewWanted('parent', {}), true)
assert.equal(parentViewWanted('parent', null), true)
assert.equal(parentViewWanted('caregiver', null), false)
assert.equal(parentViewWanted(null, undefined), false)
assert.equal(parentViewWanted('parent', { parentView: 'true' }), true, 'only real booleans switch it; the role still counts')
assert.equal(parentViewWanted('self_advocate', 'child'), false)

// The same rule as the app's for what the app knows (frontend/lib/parentView.ts).
const app = await import('../../frontend/lib/parentView.ts')
for (const prefs of [{ parentView: true }, { parentView: false, audience: 'child' }, { audience: 'child' }, { audience: 'self' }, { audience: 'family' }]) {
  assert.equal(parentViewWanted(null, prefs), app.parentViewOn(prefs), JSON.stringify(prefs))
}

// The cookie: a parent keeps "Show all"; nobody else has one.
assert.equal(viewFor(true, undefined), 'parent')
assert.equal(viewFor(true, 'parent'), 'parent')
assert.equal(viewFor(true, 'all'), 'all')
assert.equal(viewFor(true, 'nonsense'), 'parent')
assert.equal(viewFor(false, 'all'), null)
assert.equal(viewFor(false, 'parent'), null)
assert.equal(cleanView('parent'), 'parent')
assert.equal(cleanView('all'), 'all')
assert.equal(cleanView('admin'), null)
assert.equal(cleanView(undefined), null)

// Only the home page fetches itself again when the view changes: anywhere else that loses what was typed.
assert.equal(viewNeedsReload('/'), true)
assert.equal(viewNeedsReload('/onboarding'), false)
assert.equal(viewNeedsReload('/search'), false)
assert.equal(viewNeedsReload('/resources/new'), false)

// Before the first paint: only the two values, and only while a sign-in cookie is there.
const run = (cookie) => {
  const document = { cookie, documentElement: { dataset: {} } }
  new Function('document', VIEW_SCRIPT)(document)
  return document.documentElement.dataset.view
}
assert.equal(run(`${VIEW_COOKIE}=parent; sb-abc-auth-token.0=x`), 'parent')
assert.equal(run(`a=1; ${VIEW_COOKIE}=all; sb-abc-auth-token=x`), 'all')
assert.equal(run(`${VIEW_COOKIE}=parent`), undefined, 'signed out: no view')
assert.equal(run(`${VIEW_COOKIE}=parental; sb-abc-auth-token=x`), undefined)
assert.equal(run(`x${VIEW_COOKIE}=parent; sb-abc-auth-token=x`), undefined)
assert.equal(run('sb-abc-auth-token=x'), undefined)

// Every search on the parent home uses a tag or a category that exists.
const tags = readFileSync(new URL('./filters/tags.ts', import.meta.url), 'utf8')
const setup = readFileSync(new URL('./onboarding/setup.ts', import.meta.url), 'utf8')
for (const { href, label } of [...PARENT_NEEDS, ...PARENT_MORE]) {
  const url = new URL(href, 'https://hub.example')
  assert.equal(url.pathname, '/search', label)
  for (const tag of (url.searchParams.get('tags') || '').split(',').filter(Boolean)) {
    assert.ok(tags.includes(`id: '${tag}'`), `${label}: the tag "${tag}" is in lib/filters/tags.ts`)
  }
  for (const category of (url.searchParams.get('categories') || '').split(',').filter(Boolean)) {
    assert.ok(setup.includes(category), `${label}: the category "${category}" is one setup searches`)
  }
}
assert.equal(new Set(PARENT_NEEDS.map((n) => n.id)).size, PARENT_NEEDS.length)
assert.equal(PARENT_NEEDS.length, 6)

console.log('parentView: all passed')
