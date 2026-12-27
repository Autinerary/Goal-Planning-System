// From frontend: node lib/phrases.test.mjs. The words of both apps in six languages (docs/languages.md).
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { phraseBook, unbroken } from './phrases.js'
import { fault } from '../../scripts/phrases/check.mjs'

const es = phraseBook('es', {
  'Save': 'Guardar', 'Autism': 'Autismo', 'Dyslexia': 'Dislexia', 'I couldn’t find it.': 'No lo encontré.',
  'Open {0}': 'Abrir {0}', '{0} of {1} steps done': '{0} de {1} pasos hechos', '“{0}” isn’t in ResourceHub yet.': '«{0}» aún no está en ResourceHub.',
  'Sent {0}{1}.': 'Enviado {0}{1}.', 'ResourceHub has {0} matches for {1}.': 'ResourceHub tiene {0} resultados para {1}.',
  'The others below come close.': 'Los demás se acercan.', 'Doesn’t mention: {0}': 'No menciona: {0}', 'Not done after all': 'Al final no',
  'Goal {0} of {1}: {2}': 'Meta {0} de {1}: {2}', '{0} away': 'a {0}', 'Under 1 km': 'menos de 1 km', '{0} km': '{0} km', 'Charity': 'Organización benéfica',
  '{0} of {1}': '{0} de {1}', '{0} added “{1}”.': '{0} añadió «{1}».', '{0} added {1}': '{0} añadió {1}', '{0} added {1} with {2}': '{0} añadió {1} con {2}',
  'friend': 'amigo', 'ADHD': 'TDAH', 'Go to {0}': 'Ir a {0}', 'You joined {0}.': 'Te uniste a {0}.',
  'From {0}, {1}': 'De {=0}, {1}', 'Shared by {0}.': 'Compartido por {=0}.', 'Made by {0}{1}': 'Hecho por {=0}{1}',
})

// A phrase, whatever its spaces, apostrophes and capitals. A small letter stays small, except in German.
for (const text of ['Save', ' Save ', 'SAVE']) assert.equal(es(text), 'Guardar', text)
assert.deepEqual([es('save'), es('Friend'), es('adhd')], ['guardar', 'Amigo', 'TDAH'])
assert.equal(phraseBook('de', { Friend: 'Freund' })('friend'), 'Freund')
assert.equal(es("I couldn't find it."), 'No lo encontré.')
assert.equal(es('Not  done\n after all'), 'Al final no')

// Values: ours are translated, anything else stays, and what is in quotation marks is somebody's.
assert.equal(es('3 of 5 steps done'), '3 de 5 pasos hechos')
assert.equal(es('“Save” isn’t in ResourceHub yet.'), '«Save» aún no está en ResourceHub.')
assert.equal(es('Goal 1 of 3: Learn to swim'), 'Meta 1 de 3: Learn to swim')
assert.equal(es('Doesn’t mention: Autism, Dyslexia'), 'No menciona: Autismo, Dislexia')
// A value can hold signs that mean something to a pattern or a replacement.
assert.equal(es('ResourceHub has 2 matches for $& (a+b) [x].'), 'ResourceHub tiene 2 resultados para $& (a+b) [x].')

// One word and a value could begin somebody's own note: only a number, our own words, or a button's spoken label.
assert.equal(es('Open the letter from school'), undefined)
assert.equal(es('Open 3'), 'Abrir 3')
assert.equal(es('Open the letter from school', true), 'Abrir the letter from school')

// Pieces that stand side by side on the page are one phrase, with the words in the order the language needs.
assert.equal(es(['3', ' of ', '5', ' steps done']), '3 de 5 pasos hechos')
assert.equal(phraseBook('zh', { '{0} of {1} steps done': '共 {1} 步，已完成 {0} 步' })([' 3', ' of ', '5', ' steps', ' done']), '共 5 步，已完成 3 步')
assert.equal(es(['Not done', ' ', 'after all']), 'Al final no')
// Between pieces it is clear which words are the app's, so one word is enough, and a value is always whole pieces.
assert.equal(es(['Open ', 'the letter from school']), 'Abrir the letter from school')
assert.equal(es(['Open the letter', ' ', 'from school']), undefined)
assert.equal(es(['Ada', ' added ', 'a walk with Sam']), 'Ada añadió a walk with Sam')
assert.equal(es(['Ada', ' added “', 'Save', '”.']), 'Ada añadió «Save».')
assert.equal(es(['Museum of ', 'Toronto', ' of ', 'Art']), 'Museum of Toronto de Art')
// A task somebody wrote (“Go to the dentist”) isn't ours, though a button says “Go to {0}”.
assert.deepEqual([es('Go to the dentist'), es('Go to Save'), es('Go to the dentist', true), es('You joined the choir.')], [undefined, 'Ir a Guardar', 'Ir a the dentist', 'Te uniste a the choir.'])
// A name stays a name, also when we have that word (“{=0}”): a friend called April, or Save.
assert.deepEqual([es(['From ', 'April', ', ', 'Dec 3']), es('Shared by Save.'), es(['Shared by ', 'Save', '.'])], ['De April, 3 dic', 'Compartido por Save.', 'Compartido por Save.'])
assert.equal(es(['Made by ', 'Ap', 'ril']), 'Hecho por April')
// “{0} of {1}” says too little to know that one text is ours, also in a label.
assert.deepEqual([es('Lord of the Rings'), es('Lord of the Rings', true), es('2 of 7')], [undefined, undefined, '2 de 7'])

// Several of our sentences together, the shortest that fits first.
assert.equal(es('ResourceHub has 4 matches for St. John’s, NL. The others below come close.'), 'ResourceHub tiene 4 resultados para St. John’s, NL. Los demás se acercan.')

// Things the app shows side by side: each alone, so a town keeps its name.
assert.equal(es('Toronto · Under 1 km away'), 'Toronto · a menos de 1 km')
assert.equal(es('Autism · Charity'), 'Autismo · Organización benéfica')
assert.equal(es('Toronto · 2.4 km away'), 'Toronto · a 2.4 km')
assert.equal(es('Toronto · Ontario'), undefined)

// A line in a list to choose from keeps its number.
assert.deepEqual([es('2. Save'), es('12. 3 of 5 steps done'), es('2. Save the date'), es('2. ')], ['2. Guardar', '12. 3 de 5 pasos hechos', undefined, undefined])

// What people write stays as they wrote it, even when some of it is ours.
for (const text of ['Save the date', 'I will save it later', 'Autism, and my son', 'The others below come close. Thank you!', 'Sent Monday, to Ada.', 'Thanks!', '', '12', '…',
  'constructor', '__proto__', 'toString', 'x'.repeat(3000)]) assert.equal(es(text), undefined, text.slice(0, 40))
for (const text of [null, [null, 'Save'], [], ['', '']]) assert.equal(es(text), undefined)
// A full stop alone after Chinese words. In a sentence it is part of the phrase.
const zh = phraseBook('zh', { Save: '保存' })
assert.deepEqual([zh('.', true), zh('.'), es('.', true)], ['。', undefined, undefined])

// Dates and times as each language writes them. A number alone is the same everywhere.
const date = (lang, text) => phraseBook(lang, {})(text)
assert.equal(date('es', 'Monday, December 28, 2026'), 'lunes, 28 de diciembre de 2026')
assert.equal(date('fr', '2:30 p.m.'), '14 h 30')
assert.equal(date('zh', 'Monday'), '星期一')
assert.equal(date('de', 'December 2026'), 'Dezember 2026')
assert.equal(date('it', 'December 28 at 2:30 p.m.'), '28 dicembre alle ore 14:30')
assert.equal(date('es', '9:00 a.m. – 10:30 a.m.'), '9:00 – 10:30')
for (const text of ['28', '2026', '14:30', 'Marching on', 'Sat down', 'Monday morning', 'Second try']) assert.equal(date('de', text), undefined, text)

// The files themselves: the same phrases in all six, each one usable, and really translated.
// Two capitals are a province, a state or an abbreviation of ours: “ON” isn't “On”, nor “OR” “Or”.
const codes = phraseBook('fr', { 'On': 'Activé', 'Or': 'Ou', 'Toronto': 'Toronto', 'AI': 'IA', 'ResourceHub has {0} matches for {1}.': '{0} résultats pour {1}.' })
assert.deepEqual([codes('Toronto, ON'), codes('ON'), codes('Portland, OR'), codes('AI'), codes('On'), codes('on')], [undefined, undefined, undefined, 'IA', 'Activé', 'activé'])
assert.equal(codes(['ResourceHub has ', '95', ' matches for ', 'Toronto, ON', '.']), '95 résultats pour Toronto, ON.')

// A phrase of several sentences goes before its sentences one by one: what a stepping stone says aloud.
const stone = phraseBook('es', { 'Step {0}: {1}. {2}. {3}': 'Paso {0}: {=1}. {2}. {3}', 'Step {0}: {1}': 'Paso {0}: {1}', '{0} step': '{0} paso',
  'Education': 'Educación', 'Next step': 'Próximo paso', 'Saved.': 'Guardado.', 'You have {0} new messages.': 'Tienes {0} mensajes nuevos.' })
const plan = (text) => (text === 'Ask for more time' ? 'Pedir más tiempo' : undefined)
assert.equal(stone('Step 2: Ask for more time. Education. Next step', true, plan), 'Paso 2: Pedir más tiempo. Educación. Próximo paso')
assert.equal(stone('Step 2: Call Dr. Lee. Education. Next step', true, plan), 'Paso 2: Call Dr. Lee. Educación. Próximo paso')
assert.equal(stone('Saved. You have 3 new messages.'), 'Guardado. Tienes 3 mensajes nuevos.')
// A block in the calendar: a time in a list stays as it is, a word we don't have keeps the whole list as it was.
assert.equal(stone('Ask for more time, Sunday 27 December, 12:01', true, plan), 'Pedir más tiempo, domingo, 27 de diciembre, 12:01')
assert.deepEqual([stone('Education, my own words, 12:01', true, plan), stone('12:01, 14')], [undefined, undefined])

// In French no line starts with “?”, “:” or “»”. A clock time, a link and the other languages stay as they are.
assert.equal(unbroken('fr', 'Chercher « Paris » : prêt ? Oui !'), 'Chercher «\u00a0Paris\u00a0»\u00a0: prêt\u00a0? Oui\u00a0!')
assert.equal(unbroken('fr', 'À 10:30, https://a.org/?b=1'), 'À 10:30, https://a.org/?b=1')
assert.equal(unbroken('es', 'a ? b'), 'a ? b')
const french = phraseBook('fr', { 'Open “{0}”?': 'Ouvrir « {0} » ?', 'Autism': 'Autisme' })
assert.equal(french('Open “Autism”?'), 'Ouvrir «\u00a0Autism\u00a0»\u00a0?')
assert.equal(french('Open “My plan”?'), 'Ouvrir «\u00a0My plan\u00a0»\u00a0?')

const languages = ['de', 'es', 'fr', 'it', 'pt', 'zh']
const urgent = /\b(911|988|crisis|suicid|emergency|danger|delete|under 18|consent|I agree)\b/i
for (const app of ['frontend', 'servicehub-mvp']) {
  const folder = new URL(`../../${app}/lib/phrases/`, import.meta.url)
  assert.deepEqual(readdirSync(folder).filter((f) => !f.startsWith('.')).sort(), languages.map((l) => `${l}.json`))
  const books = Object.fromEntries(languages.map((l) => [l, JSON.parse(readFileSync(new URL(`${l}.json`, folder), 'utf8'))]))
  const phrases = new Set(languages.flatMap((l) => Object.keys(books[l])))
  assert.ok(phrases.size > 2500, `${app}: ${phrases.size} phrases`)
  for (const lang of languages) {
    const book = books[lang]
    const missing = [...phrases].filter((t) => !Object.hasOwn(book, t))
    assert.ok(missing.length < phrases.size / 100, `${app} ${lang} lacks ${missing.length}: ${missing.slice(0, 5).join(' | ')}`)
    assert.deepEqual(missing.filter((t) => urgent.test(t)), [], `${app} ${lang}: urgent words are never left in English`)
    for (const [english, said] of Object.entries(book)) assert.equal(fault(lang, english, said), undefined, `${app} ${lang}: ${english}`)
    const same = Object.entries(book).filter(([english, said]) => english === said && english.split(' ').length > 3)
    assert.ok(same.length < 40, `${app} ${lang} leaves ${same.length} long phrases in English: ${same.slice(0, 5).map(([t]) => t).join(' | ')}`)
    // Every phrase is found again by what the page shows.
    const find = phraseBook(lang, book)
    const advice = [
      'First, ask one service about free support while you explore assessment options.',
      'Ask by phone or online first to avoid an extra commute.',
      'If family support is hard to get, ask what you can discuss privately before sharing details.',
    ]
    const reply = find([...advice, 'ResourceHub has 52 matches for Lagos, Nigeria.'].join(' '))
    assert.ok(reply?.includes('Lagos, Nigeria') && advice.every(t => reply.includes(book[t])), `${app} ${lang}: practical advice, original city`)
    assert.ok(find('Doesn’t mention: walk-ins')?.includes(book['walk-ins']), `${app} ${lang}: missing walk-in evidence`)
    for (const text of app === 'frontend'
      ? ['Find a support group', 'This time looks free on your Hurtle calendar. Nothing is booked yet.']
      : ['Your account needs a date of birth to confirm you’re 18 or older.', 'Add your date of birth in Hurtle Settings']) {
      assert.ok(find(text) && find(text) !== text, `${app} ${lang}: ${text}`)
    }
    const plain = Object.keys(book).filter((t) => !/\{\d/.test(t))
    for (const t of plain.filter((_, i) => i % 7 === 0)) assert.ok(find(t), `${app} ${lang}: ${t}`)
  }
}
console.log('phrases: ok')
