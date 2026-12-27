import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire, register } from 'node:module'
import ts from 'typescript'
import { DIRECTORY, worldHelp, smsHref, revealCare } from './worldHelp.js'
import { HELP_SYSTEM } from './helpKnowledge.ts'
import { translatePhrase, TRANSLATED_LANGUAGES } from './i18n.ts'
import { REACH_OUT_MESSAGE, reachOutMailHref, reachOutSmsHref } from './crisis.ts'

register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,next) {
  return next(s === './checkerPolicy' ? s + '.ts' : s, c)
}`))
const safety = await import('./aiSafety.ts')

test('Help distinguishes templates from evidence and app policy from cloud provider terms', () => {
  const help = readFileSync(new URL('../app/help/page.tsx', import.meta.url), 'utf8').replace(/\s+/g, ' ')
  const market = help.match(/id: 'path-model',.*?href: '\/path-market'/)?.[0] ?? ''
  assert.match(market, /template/i)
  assert.match(market, /reviewed/i)
  assert.match(market, /permission|consent/i)
  assert.ok(!help.includes('rated by people with similar norms'))
  assert.ok(!help.includes('neither does Google') && !help.includes('Nothing is kept:'))
  for (const text of [help, HELP_SYSTEM]) {
    assert.ok(/Google Cloud Vertex AI/.test(text))
    assert.ok(/retention|retain/i.test(text))
    assert.ok(/under 18/.test(text))
  }
})

test('language never picks a region, invents a number or changes a contact destination', () => {
  assert.equal(DIRECTORY, 'https://findahelpline.com/')
  const en = worldHelp()
  assert.match(en.danger, /local emergency services/)
  assert.match(en.region, /Canada and the US/)
  assert.match(en.lines[3].name, /Ontario, Canada/)
  assert.match(en.lines[4].name, /young people, Canada/)
  for (const invalid of [null, {}, 'pt-BR', 'constructor', '__proto__', 'toString', ['de']]) assert.deepEqual(worldHelp(invalid), en)
  for (const {code} of TRANSLATED_LANGUAGES) {
    const words = worldHelp(code)
    assert.deepEqual(Object.keys(words), Object.keys(en))
    for (const field of Object.keys(en).filter(k => k !== 'lines')) assert.ok(words[field].trim())
    assert.doesNotMatch(words.danger + words.options + words.choose, /911|988|9-8-8|686868/)
    if (code !== 'en') assert.notEqual(words.danger, en.danger)
    assert.deepEqual(words.lines.map(l => [l.tel, l.sms && smsHref(l.sms, l.smsBody)]), [
      ['911', undefined], ['988', 'sms:988'], ['988', 'sms:988'],
      ['18669255454', 'sms:686868?&body=GOOD2TALKON'], ['18006686868', 'sms:686868?&body=CONNECT'],
    ])
    const suggestion = translatePhrase(code, REACH_OUT_MESSAGE)
    if (code !== 'en') assert.notEqual(suggestion, REACH_OUT_MESSAGE)
    const edit = `${suggestion}\n&?#=+`
    const sms = new URL(reachOutSmsHref(edit)), email = new URL(reachOutMailHref(edit, translatePhrase(code, 'Can we talk?')))
    for (const url of [sms, email]) {
      assert.equal(url.pathname, '')
      assert.equal(url.searchParams.get('body'), edit)
      assert.equal(url.hash, '')
    }
  }
})

test('911 and 9-8-8 can be pressed without opening anything, in every language', () => {
  const load = createRequire(import.meta.url)
  const { outputText } = ts.transpileModule(readFileSync(new URL('../app/components/HelpContacts.tsx', import.meta.url), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } })
  const card = {}
  new Function('exports', 'require', outputText)(card, id => id === '@/lib/worldHelp.js' ? { DIRECTORY, worldHelp, smsHref } : load(id))
  for (const { code } of TRANSLATED_LANGUAGES) {
    const html = load('react-dom/server').renderToStaticMarkup(load('react').createElement(card.default, { lang: code }))
    const [open, folded] = html.split('<details')
    for (const href of ['tel:911', 'sms:988', 'tel:988', DIRECTORY]) assert.ok(open.includes(`href="${href}"`), `${code} ${href}`)
    for (const href of ['tel:18669255454', 'tel:18006686868']) assert.ok(folded.includes(`href="${href}"`), `${code} ${href}`)
  }
})

test('only the latest exchange can reveal help, inside the log and without undoing a manual scroll', () => {
  const at = top => ({ getBoundingClientRect: () => ({ top }) })
  const old = at(-300), current = at(80)
  const moves = []
  const log = { ...at(130), scrollTop: 200, querySelectorAll: selector => {
    assert.equal(selector, '[data-care-card]')
    return [old, current]
  }, scrollTo: opts => moves.push(opts) }
  const user = { role: 'user' }, reply = { role: 'assistant' }, urgent = { ...user, care: true }, care = { ...reply, care: true }
  assert.equal(revealCare(log, [user, care, urgent]), current)
  assert.deepEqual(moves, [{ top: 150, behavior: 'instant' }])
  log.scrollTop = 520
  assert.equal(revealCare(log, [user, care, urgent, reply], current), current)
  for (const turns of [[], [user], [care, user], [care, reply], [urgent, reply, user], [urgent, reply, user, reply]]) {
    assert.equal(revealCare(log, turns), null)
  }
  assert.equal(moves.length, 1)
  assert.equal(revealCare(log, [user, care]), current)
  assert.deepEqual(moves[1], { top: 470, behavior: 'instant' })
  assert.equal(revealCare({ ...log, querySelectorAll: () => [] }, [urgent]), null)
  assert.equal(moves.length, 2)
})

test('the Help route handles urgent requests without provider, quota, sign-in or disclosure to later chat', async () => {
  const source = readFileSync(new URL('../app/api/help/chat/route.ts', import.meta.url), 'utf8')
  const {outputText} = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022}})
  let ready = false, off = false, checks = 0
  const sent = [], route = {}
  const deps = {
    'next/server': {NextResponse:Response}, '@/lib/aiSafety': safety, '@/lib/helpKnowledge': { HELP_SYSTEM },
    '@/lib/newsletter': {ipHash:() => 'synthetic'}, '@/lib/noAiServer': {noAiHere:async () => off},
    '@/lib/cloudAi': {cloudAiReady:() => { checks++; return ready }, askCloud:async messages => { sent.push(messages); return 'Ok' }},
  }
  new Function('exports', 'require', 'process', outputText)(route, id => deps[id], {env:{}})
  const ask = (...messages) => route.POST(new Request('https://test.invalid/api/help/chat', {method:'POST', body:JSON.stringify({messages})}))
  const danger = {role:'user',content:'Estou em perigo agora'}, next = {role:'user',content:'How do I change settings?'}
  const urgent = async () => {
    const before = [checks, sent.length]
    const res = await ask(danger)
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('cache-control'), 'no-store')
    const reply = await res.json()
    assert.equal(reply.crisis, true)
    assert.match(reply.reply, /local emergency services.*https:\/\/findahelpline\.com\/.*Canada or the US.*9-8-8/)
    assert.deepEqual([checks,sent.length], before)
  }
  await urgent()
  assert.equal((await ask({role:'assistant', content:'not a question'})).status, 400)
  assert.equal((await (await ask(next)).json()).local, true)
  assert.equal(sent.length, 0)
  ready = true
  for (off of [true, 'child']) {
    await urgent()
    assert.equal((await (await ask(next)).json()).noAi, true)
    assert.equal(sent.length, 0)
  }
  off = false
  await ask(danger, {role:'assistant',content:'previous care exchange'}, next)
  assert.deepEqual(sent[0], [{role:'system', content:HELP_SYSTEM}, next])
  for (let i = 3; i < 30; i++) assert.equal((await ask(next)).status, 200)
  assert.equal((await ask(next)).status, 429)
  await urgent()
})