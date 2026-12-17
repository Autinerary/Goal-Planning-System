import assert from 'node:assert/strict'
import { homeLists } from './homeLists.ts'
import { showsMatchPercent } from './agents/recommendation-agent/match.ts'

assert.equal(homeLists(false).active.id, 'recent')
assert.equal(homeLists(true).active.id, 'matches')
assert.equal(homeLists(true, 'nearby').active.id, 'nearby')
assert.equal(homeLists(false, 'matches').active.id, 'recent')
assert.equal(homeLists(false, 'nearby').active.id, 'recent')
assert.equal(homeLists(false, ['ratings', 'helpful']).active.id, 'recent')
assert.equal(homeLists(true, 'unknown').active.id, 'matches')
for (const item of homeLists(false).available) {
  assert.equal(homeLists(false, item.id).active, item)
  assert.equal(homeLists(true, item.id).active, item)
}
for (const score of [undefined, null, NaN, Infinity, '70', 49, 101]) {
  assert.equal(showsMatchPercent({ basis: 'similar_people', score }), false)
}
assert.equal(showsMatchPercent({ basis: 'ratings', score: 99 }), false)
assert.equal(showsMatchPercent({ basis: 'similar_people', score: 50 }), true)
assert.equal(showsMatchPercent({ basis: 'similar_people', score: 100 }), true)
console.log('home lists: ok')