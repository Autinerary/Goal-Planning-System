// Where a story's teller lives: Canada's provinces and territories, the US states, or elsewhere.
// Run: node --experimental-strip-types lib/stories.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'

register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,next) { try { return await next(s,c) } catch (e) { if (s.startsWith('.') && !/\\.[a-z]+$/.test(s)) return next(s+'.ts',c); throw e } }`))
const { CANADA, ELSEWHERE, PROVINCES, UNITED_STATES, cleanStory, publicStory } = await import('./stories.ts')

const story = (province) => ({ story: 'TEST: it got easier once I wrote things down.', adult: true, shareSite: true, nameDisplay: 'none', province, showProvince: true })

test('a US state can be picked, saved and shown', () => {
  assert.equal(CANADA.length, 13)
  assert.equal(UNITED_STATES.length, 52) // 50 states, the District of Columbia and Puerto Rico
  for (const name of ['Texas', 'New York', 'District of Columbia', 'Puerto Rico']) assert.ok(UNITED_STATES.includes(name), name)
  assert.ok(PROVINCES.includes(ELSEWHERE))
  assert.ok(PROVINCES.every((p) => p.length <= 40), 'the column takes 40 characters')
  assert.equal(new Set(PROVINCES).size, PROVINCES.length)
  const { row } = cleanStory(story('Texas'))
  assert.deepEqual([row.province, row.show_province], ['Texas', true])
  assert.equal(publicStory({ ...row, id: '1' }).byline, 'Texas')
  for (const made of ['Narnia', 'tx', 42]) assert.equal(cleanStory(story(made)).row.province, null)
})
