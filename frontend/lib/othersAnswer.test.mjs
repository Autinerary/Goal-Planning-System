// “What worked for others?”: the Path's matched stories in the chats, or one sentence, one small step and one free
// peer group. Nothing private reaches the backend or an AI. Run: node --experimental-strip-types lib/othersAnswer.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import * as jsx from 'react/jsx-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import * as age from './age.ts'
import * as child from './childAccount.ts'

register('data:text/javascript,' + encodeURIComponent(`import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
export async function resolve(s,c,next) {
  if (s === './supabase/client') return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(
    'export const createClient = () => ({ auth: { getSession: async () => ({ data: { session: null } }) } })') }
  try { return await next(s,c) } catch (e) { if (s.startsWith('.') && !/\\.[a-z]+$/.test(s)) return next(s+'.ts',c); throw e }
}
export async function load(url,c,next) {
  return url.endsWith('.json') ? { format:'module', shortCircuit:true, source:'export default '+readFileSync(fileURLToPath(url),'utf8') } : next(url,c)
}`))
const mix = await import('./mix.ts')
const { nearOf } = await import('./mixStories.ts')
const { othersAnswer, NO_NORMS } = await import('./othersAnswer.ts')
const { assistantResult } = await import('./assistantResult.ts')
const { firstMove } = await import('./stepStart.ts')
const { DIRECTORIES } = await import('./search/directories.ts')
const directory = await import('./directoryAnswer.ts')

const story = (helped, goal = 'TEST: practice') => ({ goal, tried: 'One page', helped, didntHelp: '', outcome: 'I finished', firstStep: 'TEST: open the book', country: 'NG' })
const found = { needsChoices: false, shared: 2, stories: ['TEST: a tutor', 'TEST: a support group for autism', 'TEST: the library', 'TEST: a fourth'].map((h) => story(h)) }
const none = { needsChoices: false, shared: 0, stories: [] }
const sentences = (text) => text.split(/(?<=[.!?])\s+/).filter(Boolean).length

test('the same three stories as the Path, each with a search for what helped', () => {
  const answer = othersAnswer(found, 'What worked for others?')
  assert.equal(answer.reply, `Here’s what helped people with your mix. ${mix.sharedLine(2)}`)
  assert.deepEqual(answer.stories, found.stories.slice(0, 3).map((s) => ({ goal: s.goal, helped: s.helped, near: nearOf(s) })))
  assert.ok(answer.stories.some((s) => s.near), 'what helped is a service or a place somewhere')
  assert.equal(answer.step, undefined)
  assert.equal(answer.group, undefined)
})

test('with none: one sentence, one small step for what they described, and one free peer group', () => {
  for (const [words, step] of [
    ['What worked for others getting an ADHD assessment?', /^Write down three things/],
    ['How do others cope while looking for a therapist?', /^Write one message to one therapist/],
    ['What helped other people who need a family doctor?', /^Write down the one thing/],
    ['What worked for others who could not afford it? I need something free', /^Ask one place what it costs/],
    ['What helped other people find a job?', /^Pick one job or form/],
    ['What worked for others with essays at school?', /^Open the work/],
    ['What worked for others who feel lonely?', /^Pick one group/],
    ['Has this worked for anyone else? I can’t get started', /^Set a timer for 10 minutes/],
    ['What worked for others?', /^Write one sentence that starts/],
    ['¿Qué les funcionó a otras personas para encontrar trabajo?', /^Pick one job or form/],
  ]) {
    const answer = othersAnswer(none, words)
    assert.equal(answer.reply, mix.NONE_YET)
    assert.equal(sentences(answer.reply), 1)
    assert.match(answer.step, step, words)
    assert.ok(answer.group.name && answer.group.url.startsWith('https://') && answer.group.note, words)
    assert.equal(answer.stories, undefined)
  }
  // From what they said before, the newest first; then the step in view.
  assert.match(othersAnswer(none, 'What worked for others?', ['I need a job', 'I feel lonely']).step, /^Pick one group/)
  assert.equal(othersAnswer(none, 'What worked for others?', ['Hello'], 'Book the assessment').step, firstMove({ name: 'Book the assessment', tasks: [] }).description)
})

test('the group fits their words, never anything saved, and every other reason is one plain sentence', () => {
  const groups = DIRECTORIES.filter((d) => d.kind === 'group')
  const black = othersAnswer(none, 'What worked for other Black people with ADHD?').group
  assert.ok(groups.some((d) => d.url === black.url && d.name === black.name), black.name)
  const plain = othersAnswer(none, 'What worked for others?').group
  assert.ok(plain.url.startsWith('https://'), 'somebody who said nothing about themselves still gets one')
  for (const looked of ['visitor', 'no-birth-date', 'not-adult', 'unavailable', { ...none, needsChoices: true }]) {
    const answer = othersAnswer(looked, 'What worked for others?')
    assert.equal(sentences(answer.reply), 1, answer.reply)
    assert.notEqual(answer.reply, mix.NONE_YET, 'we didn’t look, so we can’t say there are none')
    assert.ok(answer.step && answer.group && !answer.stories)
  }
  assert.equal(othersAnswer('unavailable', 'x').reply, mix.NOT_CHECKED)
  assert.equal(othersAnswer({ ...none, needsChoices: true }, 'x').reply, NO_NORMS)
})

test('the chat gets the answer from the server, and keeps the backend’s words if it can’t be made', async () => {
  const upstream = () => Response.json({ reply: 'Stories are in Path Market.', grounding: 'paths' })
  const made = await (await assistantResult('Hurtle', upstream(), undefined, async () => ({ reply: 'One sentence.', step: 's' }))).json()
  assert.deepEqual([made.reply, made.paths, made.local, made.model, made.others], ['One sentence.', true, true, null, { reply: 'One sentence.', step: 's' }])
  for (const others of [undefined, async () => { throw new Error('private') }]) {
    const plain = await (await assistantResult('Hurtle', upstream(), undefined, others)).json()
    assert.deepEqual([plain.reply, plain.paths, plain.others], ['Stories are in Path Market.', true, undefined])
  }
})

test('only confirmed adults get stories, and the backend is sent neither a story nor a saved norm', async () => {
  let user, looked = found, sent = []
  const asked = []
  const db = { auth: { getUser: async () => ({ data: { user } }), getSession: async () => ({ data: { session: user && { user, access_token: 'test-only' } } }) },
    from: (table) => { assert.equal(table, 'profiles'); const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: null }) }; return q } }
  const deps = { 'next/server': { NextResponse: Response, NextRequest: Request }, '@/lib/assistantResult': { assistantResult }, '@/lib/childAccount': child, '@/lib/age': age,
    '@/lib/supabase/server': { createServerSupabase: () => db }, '@/lib/supabase/admin': { createAdminClient: () => 'the service client' },
    '@/lib/noAiServer': { noAiFor: async () => false }, '@/lib/aboutMe': { aboutMeForAssistant: () => '' }, '@/lib/directoryAnswer': directory, '@/lib/scoutPicks': {}, '@/lib/hubSearch': {},
    '@/lib/mixStories': { storiesForMix: async (client, id) => { asked.push([client, id]); if (looked instanceof Error) throw looked; return looked } }, '@/lib/othersAnswer': { othersAnswer } }
  const route = {}
  new Function('exports', 'require', 'process', 'fetch', ts.transpileModule(readFileSync(new URL('../app/api/assistant/chat/route.ts', import.meta.url), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(route, (id) => deps[id] ?? assert.fail(id),
    { env: { NEXT_PUBLIC_API_URL: 'https://api.invalid' } }, async (_, options) => { sent.push(options.body); return Response.json({ reply: 'Elsewhere.', grounding: 'paths' }) })
  const ask = async (who, more = { stories: true }) => { user = who; return (await route.POST({ json: async () => ({ messages: [{ role: 'user', content: 'What worked for others?' }], ...more }) })).json() }
  const adult = { id: 'ada', app_metadata: { date_of_birth: '1990-04-02' }, user_metadata: {} }

  const answer = await ask(adult)
  assert.equal(answer.others.stories.length, 3)
  assert.equal(answer.reply, answer.others.reply)
  assert.deepEqual(asked, [['the service client', 'ada']])
  assert.doesNotMatch(sent[0], /TEST:|norm/i)
  looked = new Error('private')
  assert.equal((await ask(adult)).reply, mix.NOT_CHECKED)
  looked = found
  asked.length = 0
  for (const [who, said] of [
    [null, /signed-in adults/], [{ ...adult, is_anonymous: true }, /signed-in adults/],
    [{ id: 'bo', app_metadata: {}, user_metadata: {} }, /add your date of birth/],
    [{ id: 'cy', app_metadata: {}, user_metadata: { date_of_birth: '1990-04-02' } }, /adults whose age we can confirm/], // they can write their own
  ]) {
    const other = await ask(who)
    assert.match(other.others.reply, said)
    assert.equal(other.others.stories, undefined)
  }
  assert.deepEqual(asked, [], 'nobody else’s choices were read')
  // A chat that only shows words (an agent they built) is told where stories are, and nothing is read for it.
  const words = await ask(adult, {})
  assert.deepEqual([words.reply, words.others, asked], ['Elsewhere.', undefined, []])
})

test('the card shows stories as their authors wrote them, or the step and the group', () => {
  const { outputText } = ts.transpileModule(readFileSync(new URL('../app/components/OthersCard.tsx', import.meta.url), 'utf8'),
    { fileName: 'OthersCard.tsx', compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } })
  const deps = { 'react/jsx-runtime': jsx, 'next/link': { default: ({ children, ...props }) => createElement('a', props, children) }, 'lucide-react': { ExternalLink: () => null },
    '@/lib/serviceHub': { goHubHref: (path) => `/go/servicehub?next=${encodeURIComponent(path)}` } }
  const card = {}
  new Function('exports', 'require', outputText)(card, (id) => deps[id] ?? assert.fail(id))
  const show = (answer) => renderToStaticMarkup(createElement(card.default, { found: answer }))

  const stories = show(othersAnswer({ ...found, stories: [story('TEST: <b>notes</b> at the library'), story('TEST: a tutor')] }, 'x'))
  assert.match(stories, /translate="no" dir="auto"[^>]*>TEST: &lt;b&gt;notes&lt;\/b&gt; at the library/)
  assert.match(stories, /Find this near you/)
  assert.match(stories, /href="\/path-market\?stories=mix"[^>]*>Read their full stories/)
  assert.doesNotMatch(stories, /One small step|A free peer group/)

  const empty = show(othersAnswer(none, 'What worked for others?'))
  assert.match(empty, /One small step[\s\S]*A free peer group/)
  assert.match(empty, /data-no-i18n="true">[^<]+<\/span>/)
  assert.doesNotMatch(empty, /What helped|Read their full stories/)
})

test('the chat keeps what the server answered with, and doesn’t send it back to a model', async (t) => {
  const { question, replyTo } = await import('./crewReply.ts')
  const others = othersAnswer(found, 'What worked for others?')
  const calls = t.mock.method(globalThis, 'fetch', async () => Response.json({ reply: others.reply, local: true, paths: true, others }))
  const turn = { role: 'user', content: 'What worked for others?', conversational: true }
  const step = { id: 'a', goal: 'Study', name: 'Practise', description: '', tasks: [], tools: [] }
  const answer = await replyTo(question('pattern_recognition', [turn], 'Study', step), false, new AbortController().signal)
  const sent = JSON.parse(calls.mock.calls[0].arguments[1].body)
  assert.deepEqual([sent.step, sent.stories], ['Practise', true])
  assert.deepEqual([answer.others, answer.paths, answer.conversational, answer.generated], [others, true, false, false])
})
