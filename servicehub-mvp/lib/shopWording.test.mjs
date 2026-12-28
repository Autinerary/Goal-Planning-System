/**
 * The shop has no ratings behind its list yet, so nothing says people
 * recommend what is on it (27 December 2026).
 *
 * Run: node --experimental-strip-types lib/shopWording.test.mjs
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const CLAIM = /(recommended by|people recommend|famil(y|ies) recommend)/i

test('the shop, its menu line and the assistant claim no recommendations', () => {
  for (const path of ['app/shop/page.tsx', 'app/shop/[id]/page.tsx', 'lib/language.ts']) {
    const claims = read(path).split('\n').filter((line) => CLAIM.test(line) && !/^\s*\*/.test(line))
    assert.deepEqual(claims, [], path)
  }
  const info = /href: '\/shop'[^}]*info: '([^']+)'/.exec(read('components/layout/Navbar.tsx'))[1]
  assert.doesNotMatch(info, CLAIM)
  const help = read('../frontend/lib/helpKnowledge.ts').split('\nSHOP\n')[1].split('\n\n')[0]
  assert.doesNotMatch(help, CLAIM)
  assert.match(help, /Being listed is not a recommendation/)
})

test('the menu line is in all seven languages', () => {
  const info = /href: '\/shop'[^}]*info: '([^']+)'/.exec(read('components/layout/Navbar.tsx'))[1]
  const entry = read('lib/language.ts').split(`'${info}': {`)[1].split('},')[0]
  for (const lang of ['es', 'fr', 'zh', 'de', 'it', 'pt']) assert.match(entry, new RegExp(`\\b${lang}: '`), lang)
})
