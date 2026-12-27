// From servicehub-mvp: node --experimental-strip-types --test lib/language.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import { catalog, fill, isLanguage, LANGUAGES, storedLanguage, translate } from './language.ts'
import { unbroken } from './phrases.js'
import { homeLists } from './homeLists.ts'
import { PARENT_MORE, PARENT_NEEDS } from './parentView.ts'
import { CONDITION_GROUPS } from './search/conditions.ts'
import { LIFE_AREAS } from './search/lifeAreas.ts'

const codes = ['en', 'es', 'fr', 'zh', 'de', 'it', 'pt']
const translations = codes.slice(1)

test('only explicit supported codes select a language', () => {
  assert.deepEqual(Object.keys(LANGUAGES), codes)
  assert.deepEqual(Object.values(LANGUAGES), ['English', 'Español', 'Français', '简体中文', 'Deutsch', 'Italiano', 'Português'])
  for (const code of codes) {
    assert.equal(isLanguage(code), true)
    assert.equal(storedLanguage(code), code)
  }
  for (const value of [null, undefined, false, 0, '', 'ES', ' fr ', 'de-DE', 'CA', 'constructor', 'toString', '__proto__', ['fr'], {}]) {
    assert.equal(isLanguage(value), false)
    assert.equal(storedLanguage(value), 'en')
    assert.equal(translate(value, 'Search'), 'Search')
  }
})

test('every catalog entry resolves in each language and retains all named slots', () => {
  const slots = text => (text.match(/\{\w+\}/g) ?? []).sort()
  for (const [english, row] of Object.entries(catalog)) {
    assert.equal(translate('en', english), english)
    assert.deepEqual(Object.keys(row).sort(), [...translations].sort(), english)
    for (const code of translations) {
      const text = translate(code, english)
      assert.ok(text.trim(), `${code}: ${english}`)
      assert.equal(text, unbroken(code, row[code]), `${code}: ${english}`)
      assert.deepEqual(slots(text), slots(english), `${code}: ${english}`)
    }
  }
  assert.deepEqual(codes.map(code => translate(code, 'Search')), ['Search', 'Buscar', 'Rechercher', '搜索', 'Suchen', 'Cerca', 'Pesquisar'])
})

test('home controls, navigation, search states and footer use real catalog keys', () => {
  const keys = [
    'Language', 'Translated by AI. Listings and posts stay as written.', 'Skip to main content', 'Main navigation', 'Open menu', 'Close menu',
    'Search for places and services', 'Find help for your family', 'Job coaching near me', 'Quiet pool nearby',
    'Starter kits', 'Prepare questions anywhere or choose a local guide.', 'Welcome,', 'Browse by filter', 'Browse filters',
    'Previous section', 'Next section', 'Browse resource lists', 'More resource lists', 'Resource list', 'More lists',
    ...LIFE_AREAS.map(item => item.label), ...CONDITION_GROUPS.flatMap(group => [
      ...group.conditions ?? [], ...(group.groups ?? []).flatMap(part => part.conditions ?? []),
    ]).slice(0, 10).map(item => item.label),
    ...homeLists(true).available.map(item => item.title), ...PARENT_MORE.map(item => item.label),
    ...PARENT_NEEDS.flatMap(item => [item.label, item.hint]),
    'Find services', 'Filters', 'View results', 'Clear all filters', 'Searching…', 'Search suggestions', 'Clear search',
    'Search for services and products', 'No results found', 'Could not check matching listings. Please try again.',
    'Quick Links', 'Search Resources', 'Privacy Policy', 'Cookie settings', 'Send feedback',
  ]
  for (const key of keys) assert.ok(Object.hasOwn(catalog, key), key)
})

test('exact help and assistant literals have translations, including punctuation', () => {
  const keys = [
    'Talk to someone now', 'Help right now', 'Ask the assistant', 'Close chat', 'Send', 'Ask a question…', 'Assistant',
    'AI chat is unavailable right now. Please try again.', 'Please sign in again to use the assistant.',
    'Chat limit reached. Please try again later.', 'No-AI mode is on. Chat is off.',
    'Chat is off for accounts under 18. You can still use Search.', 'Help me plan what to ask a service',
    'Help me write a short tip from my own experience', 'What should I look for in a resource for sensory sensitivities?',
    'Autinerary’s assistant',
  ]
  for (const key of keys) {
    assert.equal(translate('en', key), key)
    for (const code of translations) assert.notEqual(translate(code, key), key, `${code}: ${key}`)
  }
})

test('fallback is verbatim, including unknown, near-match and inherited keys', () => {
  for (const key of ['', '  Search ', 'search', 'Ask a question...', 'Unlisted UI text', 'constructor', 'toString', 'hasOwnProperty', '__proto__']) {
    for (const code of codes) assert.equal(translate(code, key), key)
  }
})

test('translated templates reorder values without translating or interpreting them', () => {
  assert.equal(fill(translate('zh', 'Showing {start}–{end} of {total}'), { start: 1, end: 20, total: 35 }), '共 35 条，显示第 1–20 条')
  for (const place of ['Search', 'Send', '  $& {place} $1  ', '__proto__']) {
    assert.equal(fill(translate('es', 'Near {place}'), { place }), `Cerca de ${place}`)
  }
  assert.equal(fill('{toString} {missing}', {}), '{toString} {missing}')
})