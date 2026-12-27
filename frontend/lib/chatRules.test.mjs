import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { withoutUnsupported } from './chatRules.ts'

const { replies } = JSON.parse(readFileSync(new URL('../../backend/tests/data/chat_rules.json', import.meta.url), 'utf8'))

test('an answer written on a device loses the same sentences as the backend’s', () => {
  for (const { reply, said, kept } of replies) assert.equal(withoutUnsupported(reply, said), kept, reply)
})
