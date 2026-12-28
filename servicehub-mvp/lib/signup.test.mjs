// Run from servicehub-mvp/: node --experimental-strip-types lib/signup.test.mjs
// ResourceHub's list of places (no Sign me up or request) must be the app's own.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'
const places = (file) => {
  const m = readFileSync(new URL(file, import.meta.url), 'utf8').match(/const PLACES = new Set\(\s*\[([^\]]*)\]/)
  assert.ok(m, `no PLACES list in ${file}`)
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]).sort()
}
assert.deepEqual(places('./signup.ts'), places('../../frontend/lib/requests.ts'), 'the same places as the app (frontend/lib/requests.ts)')
// The list a clinic was imported from isn't its website, so there is nothing to send a request to.
register('data:text/javascript,' + encodeURIComponent(`
  export const resolve = (s, c, next) => next(s.startsWith('.') && !/\\.[a-z]+$/.test(s) ? s + '.ts' : s, c)`))
const { canRequest } = await import('./signup.ts')
const listed = { category: 'Doctor', status: 'approved', contact_info: { phone: '773-366-7704' }, source_type: 'open_data', source_url: 'https://data.hrsa.gov/data/download' }
assert.equal(canRequest(listed), false)
assert.equal(canRequest({ ...listed, contact_info: { website: 'https://tap360health.org/' } }), true)
console.log('signup: all passed')
