import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { otherWords, plainKey } from './otherWords.js'
import { areas } from './areas.js'
import { placeScope } from './worldPlace.js'
import { townIndex } from './towns.js'
import { catalog } from '../language.ts'

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const data = json('./otherWords.json')
const places = json('./places.json').places
// As otherWordsHere.ts does.
const read = otherWords(data, [...places.flatMap((row) => [row[0], row[6] || row[0]]), ...areas.flatMap(([name, , names]) => [name, ...(names?.split('|') ?? [])])].map(plainKey))
const LANGS = ['es', 'fr', 'zh', 'de', 'it', 'pt']

test('both apps have the same reader and the same words', () => {
  for (const file of ['otherWords.js', 'otherWords.json', 'otherWordsHere.ts']) {
    assert.equal(readFileSync(new URL(file, import.meta.url), 'utf8'), readFileSync(new URL(`../../../frontend/lib/search/${file}`, import.meta.url), 'utf8'), file)
  }
  for (const kind of ['words', 'places', 'little', 'parts']) for (const [en, row] of Object.entries(data[kind])) assert.equal(row.length, LANGS.length, en)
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

test('a part of a town, an area or a university is the same place in each language', () => {
  const towns = townIndex(places)
  const where = (typed) => { const scope = placeScope(read(typed).text), place = scope?.city ? towns.place(scope) : undefined; return place ? towns.called(place) : scope?.region }
  for (const [place, ...rows] of [
    ['Toronto, ON', 'terapeuta en el centro de Toronto', 'thérapeute au centre-ville de Toronto', '多伦多市中心的治疗师', 'Therapeut in der Innenstadt von Toronto', 'terapeuta nel centro di Toronto', 'terapeuta no centro de Toronto'],
    ['Greater Toronto Area, ON', 'terapeuta en el área metropolitana de Toronto', 'thérapeute dans le Grand Toronto', '大多伦多地区的治疗师', 'Therapeut im Großraum Toronto', 'terapeuta nell’area metropolitana di Toronto', 'terapeuta na região metropolitana de Toronto'],
    ['Peel Region, ON', 'terapeuta en la región de Peel', 'thérapeute dans la région de Peel', '皮尔区治疗师', 'Therapeut in der Region Peel', 'terapeuta nella regione di Peel', 'terapeuta na região de Peel'],
    ['Northern Ontario', 'terapeuta en el norte de Ontario', 'thérapeute dans le nord de l’Ontario', '安大略省北部的治疗师', 'Therapeut in Nordontario', 'terapeuta nel nord dell’Ontario', 'terapeuta no norte de Ontário'],
    ['Quebec, QC', 'terapeuta en la ciudad de Quebec', 'thérapeute à Québec', '魁北克市的治疗师', 'Therapeut in der Stadt Québec', 'terapeuta nella città di Québec', 'terapeuta na cidade de Quebec'],
    ['qc', 'terapeuta en Quebec', 'thérapeute au Québec', '魁北克的治疗师', 'Therapeut in Québec', 'terapeuta in Québec', 'terapeuta no Quebec'],
    ['Vancouver Island, BC', 'terapeuta en la isla de Vancouver', 'thérapeute sur l’île de Vancouver', '温哥华岛的治疗师', 'Therapeut auf Vancouver Island', 'terapeuta sull’isola di Vancouver', 'terapeuta na ilha de Vancouver'],
    ['University of Toronto, ON', 'terapeuta cerca de la Universidad de Toronto', 'thérapeute près de l’Université de Toronto', '多伦多大学附近的治疗师', 'Therapeut in der Nähe der Universität Toronto', 'terapeuta vicino all’Università di Toronto', 'terapeuta perto da Universidade de Toronto'],
  ]) rows.forEach((typed, i) => assert.equal(where(typed), place, `${LANGS[i]}: ${typed}`))
  for (const [typed, place] of [['aide dans les Laurentides', 'Laurentides, QC'], ['aide au Lac-Saint-Jean', 'Lac-Saint-Jean, QC'], ['aide sur la Côte-Nord', 'Côte-Nord, QC'], ['aide sur la Rive-Sud', 'Rive-Sud, QC'], ['aide à Montréal, Québec', 'Montreal, QC'],
    ['aide dans la région de Québec', 'Quebec, QC'], ['aide dans la province de Québec', 'qc'], ['psychologue près de l’UQAM', 'UQAM, QC'], ['約克區家庭醫生', 'York Region, ON']]) assert.equal(where(typed), place, typed)
  // “Los” is part of the name, and “sur” is “about” when no place follows.
  assert.equal(read('terapeuta en los angeles').text, 'therapist in Los Angeles')
  assert.equal(read('groupe sur l’autisme à Toronto').text, 'group autism in Toronto')
  // “Services en…” before a language is that language; before a place it is services there.
  assert.equal(read('servicios en español en Toronto').text, 'speaks Spanish in Toronto')
  assert.equal(read('servicios en Toronto').text, 'services in Toronto')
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
