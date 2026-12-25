import { test } from 'node:test'
import assert from 'node:assert/strict'
import { activityFacts, computeEnergy, computeFocus, computeHappiness } from './compute.ts'

const now = new Date('2026-12-24T18:00:00Z')
const days = (...dates) => dates.map(d => ({ occurredAt: new Date(`2026-12-${d}T11:00:00Z`) }))

test('a day off never changes the weight of an active day', () => {
  const regular = computeEnergy(days(22, 23, 24), now)
  const spaced = computeEnergy(days(18, 20, 20, 24), now)
  assert.deepEqual(regular, spaced)
  assert.deepEqual(activityFacts({ energy: spaced }), ['Activity on 3 of the last 7 days'])
  assert.deepEqual(activityFacts({}), [])
  assert.equal(computeEnergy(days(15, 25), now).hasData, false)
})

test('mood is optional and does not come from activity', () => {
  assert.equal(computeHappiness([], now), null)
  assert.equal(computeHappiness([{ checkinDate: now, mood: 1 }], now).score, 10)
  const focus = computeFocus([], [{ completedAt: now }], now)
  assert.ok(activityFacts({ focus }).includes('1 milestone completed in 7 days'))
  assert.doesNotMatch(activityFacts({ focus }).join(' '), /strength|wellbeing|attention|streak|mood/i)
})