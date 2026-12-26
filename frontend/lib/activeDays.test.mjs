import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getWeekdayStats, recordActiveDay, recordLoginDay, STREAK_EVENT } from './streak.ts'

test('short and long breaks cost nothing; visits and ticks count once per actual date', () => {
  const events = new EventTarget()
  const data = new Map([
    ['autinerary_active_days', '["2000-01-01","2000-01-01","2000-02-31","9999-12-31",1]'],
    ['autinerary_freeze_days', '["2000-01-02"]'],
    ['autinerary_streak_meta', '{"freezesAvailable":2}'],
  ])
  const storage = { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) }
  const previous = ['window', 'localStorage'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)])
  let changes = 0
  events.addEventListener(STREAK_EVENT, () => changes++)
  try {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: Object.assign(events, { localStorage: storage }) })
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage })
    assert.equal(getWeekdayStats().totalActive, 1)
    recordLoginDay()
    recordActiveDay()
    assert.equal(getWeekdayStats().totalActive, 2)
    assert.equal(changes, 1)
    const recent = new Date()
    recent.setDate(recent.getDate() - 2)
    const day = [recent.getFullYear(), recent.getMonth() + 1, recent.getDate()].map(x => String(x).padStart(2, '0')).join('-')
    data.set('autinerary_active_days', JSON.stringify(['2000-01-01', day]))
    recordActiveDay()
    assert.equal(getWeekdayStats().counts.reduce((a, b) => a + b), 3)
    assert.equal(data.get('autinerary_freeze_days'), '["2000-01-02"]')
    assert.equal(data.get('autinerary_streak_meta'), '{"freezesAvailable":2}')
    assert.equal(changes, 2)
  } finally {
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete globalThis[key]
    }
  }
})