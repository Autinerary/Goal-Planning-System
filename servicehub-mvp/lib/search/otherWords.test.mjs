import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { otherWords, plainKey } from './otherWords.js'
import { catalog } from '../language.ts'

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const data = json('./otherWords.json')
const read = otherWords(data, json('./places.json').places.map(([name]) => plainKey(name)))
const LANGS = ['es', 'fr', 'zh', 'de', 'it', 'pt']

test('both apps have the same reader and the same words', () => {
  for (const file of ['otherWords.js', 'otherWords.json', 'otherWordsHere.ts']) {
    assert.equal(readFileSync(new URL(file, import.meta.url), 'utf8'), readFileSync(new URL(`../../../frontend/lib/search/${file}`, import.meta.url), 'utf8'), file)
  }
  for (const kind of ['words', 'places', 'little']) for (const [en, row] of Object.entries(data[kind])) assert.equal(row.length, LANGS.length, en)
})

test('a search in each language is read as the English one', () => {
  for (const [english, ...rows] of [
    ['therapist in Toronto', 'terapeuta en Toronto', 'thérapeute à Toronto', '多伦多 治疗师', 'Therapeut in Toronto', 'terapeuta a Toronto', 'terapeuta em Toronto'],
    ['food bank in Ottawa', 'banco de alimentos en Ottawa', 'banque alimentaire à Ottawa', '渥太华食物银行', 'Tafel in Ottawa', 'banco alimentare a Ottawa', 'banco de alimentos em Ottawa'],
    ['library near me', 'biblioteca cerca de mí', 'bibliothèque près de chez moi', '我附近的图书馆', 'Bibliothek in meiner Nähe', 'biblioteca vicino a me', 'biblioteca perto de mim'],
    ['therapist in Lagos, Nigeria', 'terapeuta en Lagos, Nigeria', 'thérapeute à Lagos, au Nigéria', '尼日利亚拉各斯的治疗师', 'Therapeut in Lagos, Nigeria', 'terapeuta a Lagos, Nigeria', 'terapeuta em Lagos, Nigéria'],
  ]) rows.forEach((typed, i) => {
    const { text, lang, sure } = read(typed)
    assert.deepEqual([text, sure], [english, true], typed)
    // Spanish, Italian and Portuguese share words.
    assert.equal(lang === LANGS[i] || ['es', 'it', 'pt'].includes(LANGS[i]), true, typed)
  })
  // Typed without accents, with a German compound, or in the other Chinese script.
  for (const [typed, english] of [['medico cerca de mi', 'doctor near me'], ['bibliotheque a Montreal', 'library in Montreal'], ['deutschsprachige Therapeutin', 'German speaking therapist'], ['附近的圖書館', 'library near me'], ['Kindertherapie', 'children therapy']]) {
    assert.equal(read(typed).text, english, typed)
  }
})

test('the examples in the search boxes can be searched for as they are shown', () => {
  for (const [example, kind] of [['Job coaching near me', /job|career|employment/], ['Quiet pool nearby', /quiet.*pool|pool.*quiet/]]) for (const lang of LANGS) {
    const shown = catalog[example][lang], { text } = read(shown, lang)
    assert.match(text, kind, `${lang}: ${shown}`)
    assert.match(text, /near me$/, `${lang}: ${shown}`)
  }
})

test('English stays as it was typed, and so does what isn’t one of the six languages', () => {
  for (const text of ['therapist in Toronto', 'walk-in clinic', 'Kind of place', 'comment on a service', 'pain clinic', 'die cast cars', 'noise reduction headphones', 'families in the Niagara Region',
    'My son was at the school and he is still quiet in class', 'Autism and therapy services for families in the Philippines', 'Find support in your country at findahelpline.com', 'soy free restaurant', 'support group',
    'डॉक्टर टोरंटो', 'طبيب في تورونتو', '치료사', '123', '', '   ', '?!']) assert.deepEqual(read(text), { text, sure: true, said: {} }, text)
})

test('a word on its own could be a name, except on a page in that language', () => {
  for (const [typed, page] of [['La Casa', 'es'], ['Chien noir', 'fr'], ['Fratelli', 'it']]) {
    assert.equal(read(typed).sure, false, typed)
    assert.equal(read(typed, page).sure, true, typed)
  }
  // “Taller” is a workshop on a Spanish page; on another it is English.
  assert.deepEqual([read('taller').text, read('taller', 'fr').text, read('taller', 'es').text], ['taller', 'taller', 'workshop'])
  assert.equal(read('taller chairs', 'es').text, 'taller chairs')
  // What was said for each English word, to say back what a listing doesn't mention.
  assert.equal(read('terapeuta negra en Toronto').said.Black, 'negra')
})
