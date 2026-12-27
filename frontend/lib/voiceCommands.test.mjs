// Run from frontend/: node --experimental-strip-types lib/voiceCommands.test.mjs
import assert from 'node:assert/strict'
import { parseVoiceCommand as p, bestMatch } from './voiceCommands.ts'

assert.deepEqual(p('Go to calendar'), { kind: 'go', to: '/calendar', label: 'the Calendar' })
assert.deepEqual(p('open my calendar please'), { kind: 'go', to: '/calendar', label: 'the Calendar' })
assert.deepEqual(p('Calendar.'), { kind: 'go', to: '/calendar', label: 'the Calendar' })
assert.equal(p('go to my next step').to, 'next-step')
assert.equal(p('open resource hub').to, 'hub:/')
assert.equal(p('take me to Tidbits').to, 'hub:/community')
assert.deepEqual(p('go back'), { kind: 'back' })
assert.deepEqual(p('Scroll down'), { kind: 'scroll', dir: 'down' })
assert.deepEqual(p('scroll to the top'), { kind: 'scroll', dir: 'top' })
assert.deepEqual(p('read this page'), { kind: 'read' })
assert.deepEqual(p('Stop.'), { kind: 'stop' })
assert.deepEqual(p('what can I say'), { kind: 'help' })
assert.deepEqual(p('where am I'), { kind: 'where' })
assert.deepEqual(p('click save changes'), { kind: 'click', name: 'save changes' })
assert.deepEqual(p('press the next button'), { kind: 'click', name: 'next' })
assert.deepEqual(p('search for speech therapy near Guelph'), { kind: 'search', query: 'speech therapy near guelph' })
assert.deepEqual(p('find a quiet pool'), { kind: 'search', query: 'a quiet pool' })
// "find resources" is a place, not a search.
assert.equal(p('find resources').kind, 'go')
assert.deepEqual(p('Ask what is a milestone?'), { kind: 'ask', question: 'what is a milestone?' })
assert.equal(p('blah blah').kind, 'unknown')
assert.equal(p('').kind, 'unknown')

// The control a spoken name means.
const opts = [{ name: 'Save changes' }, { name: 'Save as a draft' }, { name: 'Open this step' }]
assert.equal(bestMatch('save changes', opts)?.name, 'Save changes')
assert.equal(bestMatch('save', opts)?.name, 'Save changes')
assert.equal(bestMatch('draft', opts)?.name, 'Save as a draft')
assert.equal(bestMatch('nothing like it', opts), null)
console.log('voiceCommands: ok')

// ── In the other languages (lib/voiceWords.js) ──
import { readFileSync } from 'node:fs'
import { DESTINATIONS, VOICE_HELP, introCommand, listenFor } from './voiceCommands.ts'
import { SPOKEN } from './voiceWords.js'
{
  const said = Object.fromEntries(Object.keys(SPOKEN).map((lang) => [lang, JSON.parse(readFileSync(new URL(`./phrases/${lang}.json`, import.meta.url), 'utf8'))]))
  assert.deepEqual(Object.keys(SPOKEN).sort(), ['de', 'es', 'fr', 'it', 'pt', 'zh'])
  const quoted = (text) => [...text.matchAll(/["“„«]\s*([^"“”„«»]+?)\s*["”“»]/g)].map((m) => m[1]).filter((q) => !/^\{/.test(q))
  for (const [lang, words] of Object.entries(SPOKEN)) {
    assert.equal(words.places.length, DESTINATIONS.length, `${lang}: a name for every page`)
    // The help names real commands: the first eight can be said as they stand.
    const list = said[lang][VOICE_HELP].split(/[:：] ?/)[1].split(/, |、/)
    assert.deepEqual(list.slice(0, 8).map((one) => p(one, lang).kind), ['go', 'go', 'go', 'back', 'scroll', 'read', 'stop', 'where'], `${lang}: ${list.slice(0, 8).join(' | ')}`)
    assert.deepEqual(list.slice(0, 3).map((one) => p(one, lang).to), ['/calendar', 'next-step', 'hub:/'], lang)
    // And so does every sentence that says what to say.
    const sentences = Object.entries(said[lang]).filter(([english]) => /\bsay "(help|stop|read this page|click)/i.test(english) || /\bsay help\b/.test(english))
    assert.ok(sentences.length >= 8, `${lang}: ${sentences.length}`)
    for (const [english, sentence] of sentences) {
      const command = /say "?(help|stop|read|click)/i.exec(english)[1], asked = quoted(sentence).at(-1)
      assert.equal(p(asked ?? '', lang).kind, command, `${lang}: “${asked}” in ${sentence}`)
    }
    const intro = quoted(said[lang]['Listening… say "next", "back", or "skip"'])
    assert.deepEqual(intro.map((one) => introCommand(one, lang)), ['next', 'back', 'skip'], `${lang}: ${intro}`)
    assert.equal(introCommand(quoted(said[lang]["Here's a quick tour. You can tap Next, or press the microphone and say 'next' to go hands-free."]).at(-1), lang), 'next', lang)
    // English still works, and nonsense is still nothing.
    assert.equal(p('go to my next step', lang).to, 'next-step', lang)
    assert.equal(p('stop', lang).kind, 'stop', lang)
    assert.deepEqual(p('blah blah', lang), { kind: 'unknown', heard: 'blah blah' })
    assert.equal(p('', lang).kind, 'unknown')
  }
  const calendar = { kind: 'go', to: '/calendar', label: 'the Calendar' }
  for (const [lang, sentence, command] of [
    ['es', 'Abrir el calendario, por favor.', calendar], ['fr', 'Ouvre le calendrier, s’il te plaît', calendar], ['de', 'Bitte den Kalender öffnen', calendar],
    ['it', 'Apri il mio calendario per favore', calendar], ['pt', 'Por favor, abra o meu calendário', calendar], ['zh', '请打开我的日历页面。', calendar],
    ['es', 'Calendario', calendar], ['zh', '今天', calendar],
    ['es', 'Haz clic en “Guardar cambios”', { kind: 'click', name: 'Guardar cambios' }], ['fr', 'Appuyez sur le bouton Enregistrer l’étape', { kind: 'click', name: 'Enregistrer l’étape' }],
    ['de', 'Klicke auf Änderungen speichern', { kind: 'click', name: 'Änderungen speichern' }], ['de', 'Diesen Schritt öffnen klicken', { kind: 'click', name: 'Diesen Schritt öffnen' }],
    ['it', 'Premi il pulsante Salva', { kind: 'click', name: 'Salva' }], ['pt', 'Clique no botão Salvar', { kind: 'click', name: 'Salvar' }], ['zh', '点击保存按钮', { kind: 'click', name: '保存' }],
    ['es', 'Buscar psicóloga en Bogotá', { kind: 'search', query: 'psicóloga en Bogotá' }], ['fr', 'Cherche un psychologue à Montréal', { kind: 'search', query: 'un psychologue à Montréal' }],
    ['de', 'Suche nach Ergotherapie in Köln', { kind: 'search', query: 'Ergotherapie in Köln' }], ['it', 'Cerca una piscina tranquilla', { kind: 'search', query: 'una piscina tranquilla' }],
    ['pt', 'Procure por terapia da fala', { kind: 'search', query: 'terapia da fala' }], ['zh', '搜索多伦多的语言治疗', { kind: 'search', query: '多伦多的语言治疗' }],
    ['es', 'Pregunta al asistente ¿qué es un hito?', { kind: 'ask', question: 'qué es un hito?' }], ['fr', 'Demande à l’assistant ce qu’est une étape', { kind: 'ask', question: 'ce qu’est une étape' }],
    ['de', 'Frage den Assistenten was ein Meilenstein ist', { kind: 'ask', question: 'was ein Meilenstein ist' }], ['zh', '问助手什么是里程碑', { kind: 'ask', question: '什么是里程碑' }],
    ['de', 'Zeig mir meine Assistenten', { kind: 'go', to: '/agents', label: 'My agents' }], ['de', 'zum Assistenten', { kind: 'go', to: '/assistant', label: 'the Assistant' }],
    ['zh', '打开我的助手', { kind: 'go', to: '/agents', label: 'My agents' }], ['zh', '打开助手', { kind: 'go', to: '/assistant', label: 'the Assistant' }],
    ['es', 'Buscar recursos', { kind: 'go', to: 'hub:/', label: 'ResourceHub' }], ['pt', 'rolar para cima', { kind: 'scroll', dir: 'up' }], ['fr', 'Aller en haut de la page', { kind: 'scroll', dir: 'top' }],
    ['de', 'Hör auf', { kind: 'stop' }], ['it', 'Dove sono?', { kind: 'where' }], ['fr', 'Où suis-je ?', { kind: 'where' }],
  ]) assert.deepEqual(p(sentence, lang), command, `${lang}: ${sentence}`)
  // A button in Chinese is heard without the spaces it is written with.
  assert.equal(bestMatch('打开resourcehub', [{ name: '关闭' }, { name: '打开 ResourceHub' }])?.name, '打开 ResourceHub')
  assert.equal(bestMatch('ne plus afficher l’étape', [{ name: 'Ne plus afficher l\'étape' }])?.name, 'Ne plus afficher l\'étape')
  // The microphone listens for the person's own kind of a language when the browser names one.
  assert.deepEqual([listenFor('en', ['fr-CA']), listenFor('es', ['en-CA', 'es-MX']), listenFor('es', ['en-CA', 'es']), listenFor('zh')], ['en-US', 'es-MX', 'es-ES', 'zh-CN'])
  assert.deepEqual(['next', 'go back', 'got it', 'let’s go', 'hmm'].map((one) => introCommand(one)), ['next', 'back', 'skip', 'skip', null])
}
console.log('voiceCommands: the other languages ok')
