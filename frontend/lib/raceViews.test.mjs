// Run from frontend/: node --experimental-strip-types lib/raceViews.test.mjs
//
// Stepping Stones and Track View showed the same route, so there is one view with four ways of laying it out, and an
// old choice or link to Track View still opens it.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ROUTE_SHAPES, VIEW_ORDER, viewNamed } from './raceViews.ts'

assert.deepEqual(VIEW_ORDER, ['island', 'stones', 'list'])
for (const view of VIEW_ORDER) assert.equal(viewNamed(view), view)
assert.equal(viewNamed('track'), 'stones')
for (const other of [undefined, null, '', 'trail', 'Stones', 42]) assert.equal(viewNamed(other), null)

// By area first. The Trail Map, the same route again, is gone.
assert.deepEqual(ROUTE_SHAPES.map((s) => s.label), ['By area', 'Any order', 'As One', 'Separate'])

const page = readFileSync(new URL('../app/races/page.tsx', import.meta.url), 'utf8')
assert.doesNotMatch(page, /Track View|Trail Map|kind="trail"|'trail'/)
// The pages that describe the views don't name the one that's gone.
assert.doesNotMatch(readFileSync(new URL('./pageGuides.ts', import.meta.url), 'utf8'), /Track View/)

console.log('raceViews: ok')
