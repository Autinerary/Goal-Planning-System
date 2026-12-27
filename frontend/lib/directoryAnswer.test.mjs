import { test } from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import * as children from './childAccount.ts'
import * as assistant from './assistantResult.ts'

register('data:text/javascript,' + encodeURIComponent(`import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
export async function resolve(s,c,next) {
  try { return await next(s,c) } catch (e) { if (s.startsWith('.') && !/\\.[a-z]+$/.test(s)) return next(s+'.ts',c); throw e }
}
export async function load(url,c,next) {
  return url.endsWith('.json') ? { format:'module', shortCircuit:true, source:'export default '+readFileSync(fileURLToPath(url),'utf8') } : next(url,c)
}`))
const scout = await import('./scoutPicks.ts')
const directory = await import('./directoryAnswer.ts')
const lookups = await import('./chatLookup.ts')
const id = n => '00000000-0000-0000-0000-' + String(n).padStart(12, '0')
const focus = { owner: 'owner', pathId: 'path', stepId: 'a', steps: ['a','b','c'] }
const saved = n => ({ name: 'Untrusted support group', id: 'sh_' + id(n), url: 'https://fabricated.invalid' })
const payload = {
  userId: 'owner', userProfile: { hiddenGoals: ['Secret'] },
  milestones: ['a','b','c','other','hidden'].map(key => ({ id:key, name:'Find a support group', goal: key === 'hidden' ? 'Secret' : key === 'other' ? 'Other' : 'Study' })),
  recommendations: { b: [1,2,3,4,5].map(saved), c:[saved(6)], hidden:[saved(8)], other:[saved(9)] },
  toolEdits: { b:{removed:[id(3)], added:[saved(7)]} }, journal: 'private note',
}
function fixture() {
  const rows = Array.from({length: 12}, (_,i) => ({ id:id(i+1), name:'ADHD support group '+(i+1), status:'approved',
    category:'support_group', description:'ADHD help and peer support', location:{country:'Nigeria', city:'Lagos'},
    source_type:'operator',cost_source:'listed',cost_type:'free',price:0,contact_info:{ website:'https://unchecked.invalid' } }))
  const db = { rows, path:{user_id:'owner',is_active:true,path_id:'path',payload}, profile: { id:'owner', location:{city:'Ottawa',province:'ON',country:'Canada'} }, failed:false, auth:{
    getUser:()=>({data:{user:{id:'owner'}}}),getSession:()=>({data:{session:{user:{id:'owner'},access_token:'synthetic'}}}),
  }, from(table) {
    let data = table === 'user_paths' ? [db.path].filter(Boolean) : table === 'profiles' ? [db.profile] : rows
    return { select(cols){ assert.doesNotMatch(cols,/contact/); return this },
      eq(k,v){ data = data.filter(r=>r[k]===v);return this }, order(){return this}, limit(n){data=data.slice(0,n);return this},
      in(k,ids){data=data.filter(r=>ids.includes(r[k]));return this}, abortSignal(){return this},
      maybeSingle(){return Promise.resolve({data:data[0],error:null})},
      then(resolve){resolve(db.failed?{error:true,data:null}:{error:null,data})} }
  }}
  return db
}
/** ResourceHub's own search, answering with whatever a test puts in it. */
function hub(found = {}) {
  const asked = []
  const search = async params => {
    asked.push(params)
    if (found.down) throw new Error('down')
    const results = found.results ?? []
    return { results, total: found.total ?? results.length, closest: found.closest, scope: found.scope, you: { place: found.place }, ...found.more }
  }
  return { asked, search }
}
const ask = (words, search, more = {}) => directory.directoryAnswer({ db: fixture(), search, words, ...more })

test('fresh saved picks cover the visible goal, not just the empty selected step', async () => {
  const db=fixture(), picks=await scout.scoutPicks(db,'owner',focus), { search, asked } = hub()
  const answer = (words, p = picks) => directory.directoryAnswer({ db, search, words, picks: p })
  assert.match(picks.summary,/0 on this step, 6 across this goal/)
  const mine=await answer('What are your picks?')
  assert.deepEqual(mine.sources.map(r=>r.id),[1,2,4,5,7,6].map(id))
  assert.doesNotMatch(JSON.stringify(mine),/private|Untrusted|invalid|contact/)
  db.path.is_active=false
  const legacy = await scout.scoutPicks(db,'owner',focus)
  assert.equal(legacy.summary, picks.summary, 'same newest legacy plan as the island when none is marked active')
  assert.deepEqual([...legacy.saved.keys()], [...picks.saved.keys()])
  db.path.is_active=true
  db.rows[0].status='rejected'
  assert.equal((await answer('')).sources.length,5)
  assert.deepEqual(asked,[],'saved picks answer it, so the directory isn’t searched')
  db.failed=true
  assert.match((await answer('')).reply,/couldn’t check/)
  for (const bad of [{owner:'someone'},{pathId:'stale'},{steps:['a','other']},{stepId:'hidden',steps:['hidden']}]) {
    await assert.rejects(scout.scoutPicks(db,'owner',{...focus,...bad}))
  }
  db.path=null
  assert.match((await scout.scoutPicks(db,'owner',focus)).summary,/no active plan/)
})

test('a lookup sends fixed terms and a place, never a word of the message', async () => {
  for (const [words, q, needs, more] of [
    ['I feel awful today, my ex Dana left. Find a Black therapist in Toronto', 'in Toronto, ON', 'therapy,black'],
    ['Any quiet library near Ottawa where I can hide from my boss?', 'library in Ottawa, ON', ''],
    ['family doctor in Ottawa who speaks Arabic', 'in Ottawa, ON', 'doctor,speaks:arabic'],
    ['ADHD support in Lagos, Nigeria', 'in lagos, Nigeria', 'adhd,support'],
    ['I need ADHD support', '', 'adhd,support', { online: '1' }],
  ]) {
    const { search, asked } = hub()
    await ask(words, search)
    assert.deepEqual(asked, [{ q, needs, pageSize: '10', ...more }], words)
  }
})

test('“Who can help me there?” is about what was said before, then the step in view, then a saved place', async () => {
  const last = async (words, more) => { const { search, asked } = hub(); await ask(words, search, more); return asked[0] && [asked[0].q, asked[0].needs] }
  const said = ['I have ADHD and work is hard', 'I live in Toronto']
  assert.deepEqual(await last('Who can help me there?', { earlier: said }), ['in Toronto, ON', 'adhd,support'])
  assert.deepEqual(await last('What about Ottawa, Ontario?', { earlier: said }), ['in Ottawa, ON', 'adhd,support'])
  assert.deepEqual(await last('Who can help me there?', { earlier: said, home: 'Ottawa, ON' }), ['in Toronto, ON', 'adhd,support'], 'a place they said goes before a saved one')
  const picks = { summary: 'Saved picks: 0.', step: 'Find an ADHD support group', saved: new Map(), removed: new Set() }
  assert.deepEqual(await last('Who can help me with this?', { picks, home: 'Ottawa, ON' }), ['in Ottawa, ON', 'group,adhd,support'])
  // Saved picks are filtered the same way: never the whole goal in answer to “who can help me there?”
  const follow = async (words, earlier, step = 'Find an ADHD support group') => {
    const { search, asked } = hub(), goal = await scout.scoutPicks(fixture(), 'owner', focus)
    return { asked, ...await ask(words, search, { earlier, picks: { ...goal, step } }) }
  }
  const lagos = await follow('Who can help me there?', ['ADHD support in Lagos, Nigeria'])
  assert.equal(lagos.sources.length, 6)
  assert.deepEqual(lagos.asked.map((a) => [a.q, a.needs]), [['in lagos, Nigeria', 'adhd,support']])
  const toronto = await follow('Who can help me there?', ['Is there a Black therapist in Toronto?'])
  assert.deepEqual(toronto.sources, [])
  assert.match(toronto.reply, /6 across this goal\. None of them fit this request\. I couldn’t find this in ResourceHub for Toronto, ON\./)
  assert.match(toronto.next.message, /Black/)
  // Nothing to go by but the step: only the step's own picks, and this one has none.
  const step = await follow('Who can help me there?', [], 'Identify short certification programs')
  assert.deepEqual([step.sources, step.asked], [[], []])
  assert.match(step.reply, /what kind of help/)
  // About the picks themselves, whatever was said before.
  assert.equal((await follow('Show my saved picks', ['Is there a Black therapist in Toronto?'])).sources.length, 6)
  // Nothing said yet: ask what kind of help, with something to do meanwhile. Never a search for nothing.
  const { search, asked } = hub()
  const lost = await ask('Who can help me there?', search)
  assert.deepEqual(asked, [])
  assert.match(lost.reply, /what kind of help/)
  assert.match(lost.next.message, /^Hi, I’m looking for support\./)
  // What the browser may send, and what is read from it.
  const turns = [{ role: 'user', content: 'I have ADHD' }, { role: 'assistant', content: 'Not sent' }, { role: 'user', content: 'urgent', care: true }, { role: 'assistant', content: 'Name a city.', sources: [] }]
  assert.deepEqual(lookups.lookupContext(turns), { earlier: ['I have ADHD'], afterLookup: true })
  assert.deepEqual(directory.readEarlier(['a', 1, null, 'b'.repeat(900), ...'cdefg']).map(t => t.length), [500, 1, 1, 1, 1, 1])
  assert.deepEqual(directory.readEarlier('not a list'), [])
  assert.equal(directory.homePlace({ city: 'Lagos', country: 'Nigeria' }), 'lagos, Nigeria')
  assert.equal(directory.homePlace({ city: 'Ottawa', province: 'Ontario', country: 'Canada' }), 'Ottawa, ON')
  assert.equal(directory.homePlace(null), undefined)
  // There is a Sydney in Nova Scotia, and it isn't where these people live.
  assert.equal(directory.homePlace({ city: 'Sydney', province: 'New South Wales', country: 'Australia' }), 'sydney, Australia')
  assert.equal(directory.homePlace({ city: 'Sydney', province: 'NS', country: 'Canada' }), 'Sydney, NS')
  const meant = (text, home) => directory.topicOf(text, home).place
  assert.equal(meant('a library in Sydney', 'Sydney, NS'), 'Sydney, NS')
  assert.equal(meant('a library in Sydney', 'Halifax, NS'), 'Sydney, NS')
  assert.equal(meant('a library in Sydney', 'Toronto, ON'), 'sydney, Australia')
  assert.equal(meant('a library in Sydney'), 'sydney, Australia')
  assert.equal(meant('a library in Sydney, Australia', 'Sydney, NS'), 'sydney, Australia')
  assert.equal(meant('Can you help? I am in a hurry', 'lagos, Nigeria'), undefined)
})

test('only a place counts as an answer to “which city?”', () => {
  for (const text of ['Lagos, Nigeria', 'lagos, nigeria', 'In Toronto', 'Toronto, ON', 'near Ottawa']) assert.ok(directory.placeOnly(text), text)
  for (const text of ['Tell me about Canada', 'In a hurry', 'Next question', 'another question', 'doctor in London England', 'Toronto 2024', 'x'.repeat(120)]) assert.ok(!directory.placeOnly(text), text)
})

test('cards show what a listing lacks, and nothing from an unsafe or unsuitable listing', async () => {
  const row = (n, more) => ({ ...fixture().rows[0], id: id(n), location: { city: 'Toronto', province: 'ON' }, ...more })
  const { search } = hub({ place: 'Toronto, ON', total: 1, results: [row(1)], closest: [
    row(2, { missing: ['Black'] }), row(3, { name: 'Call 416 555 0100 now' }), row(4, { name: 'Visit evil.example today' }), row(5, { status: 'pending' }), row(6, { id: 'made-up' }),
    row(7, { name: 'ADHD support group for siblings' }), row(8, { reach: 'online', cost_source: 'usual' }), row(9, { is_first_party: true })] })
  const picks = { summary: 'Saved picks: 1.', saved: new Map([[id(8), { here: true, accepts: () => true }]]), removed: new Set([id(10)]) }
  const answer = await ask('Black ADHD support in Toronto', search)
  assert.deepEqual(answer.sources, [
    { id: id(1), name: 'ADHD support group 1', cost: 'Free', from: 'Directory' },
    { id: id(2), name: 'ADHD support group 1', cost: 'Free', from: 'Directory', note: 'Doesn’t mention: Black' },
    { id: id(8), name: 'ADHD support group 1', cost: 'Usually free, check first', from: 'Directory', note: 'Online' }])
  assert.match(answer.reply, /1 match for Toronto, ON\. The others below come close\./)
  assert.match(answer.next.message, /ADHD.*Black|Black.*ADHD/)
  // A listing on the goal already, or taken off it, isn't offered as new.
  const again = await ask('Black ADHD support in Toronto', hub({ results: [row(8), row(10), row(11)] }).search, { picks })
  assert.deepEqual(again.sources.map(s => s.id), [id(11)])
  // “Pool Sides Bar & Grille” is not somewhere to swim.
  const pool = await ask('swimming pool in Toronto', hub({ results: [row(1, { name: 'Pool Sides Bar & Grille', category: 'Restaurant' }), row(2, { name: 'Regent Park Pool', category: 'Swimming' })] }).search)
  assert.deepEqual(pool.sources.map(s => s.name), ['Regent Park Pool'])
})

test('nothing found, or no answer from the search, always leaves something to do', async () => {
  const none = await ask('Black therapist in Lagos, Nigeria', hub({ place: 'Lagos, Nigeria' }).search)
  assert.match(none.reply, /couldn’t find this in ResourceHub for Lagos, Nigeria\. That doesn’t mean there’s no help/)
  assert.match(none.next.message, /^Hi, I’m looking for therapy\. .*Black clients\? Thank you\.$/)
  for (const broken of [hub({ down: true }), { search: async () => ({ results: 'x' }) }, { search: async () => null }]) {
    const answer = await ask('Black therapist in Toronto', broken.search)
    assert.match(answer.reply, /unavailable/)
    assert.doesNotMatch(answer.reply, /couldn’t find/, 'a failed search is not “nothing found”')
    assert.ok(answer.next.message)
  }
  // An ordinary search lists the rest of the country after what is near. The chat shows only what is near.
  const far = await ask('library in Ottawa', hub({ results: [{ ...fixture().rows[0], name: 'Ottawa Library', distance: 2 }, { ...fixture().rows[1], name: 'Halifax Library', distance: 900 }],
    total: 987, more: { nearFirst: true, nearCount: 1, radiusKm: 50 } }).search)
  assert.deepEqual(far.sources.map(s => s.name), ['Ottawa Library'])
  assert.match(far.reply, /has 1 match for/)
})

test('both signed-in handlers use the directory, not the model’s words, and keep the conversation to themselves', async () => {
  const words='Free ADHD help in Lagos Nigeria'
  for (const app of ['frontend','servicehub-mvp']) {
    const db=fixture(), found = { place: 'Lagos, Nigeria', results: [{ ...fixture().rows[0] }] }, { search, asked } = hub(found)
    const deps={ 'next/server':{NextResponse:Response, NextRequest:Request},'@/lib/assistantResult':assistant, '@/lib/childAccount':children,
      '@/lib/supabase/server':{createClient:()=>db,createServerSupabase:()=>db},'@/lib/noAiServer':{noAiFor:()=>false,childWithoutAi:()=>false},
      '@/lib/directoryAnswer':directory, '@/lib/scoutPicks':scout,'@/lib/aboutMe':{aboutMeForAssistant:()=>''}, '@/lib/hubSearch':{hubSearch:search},
      // ResourceHub calls its own search handler, with a request of its own.
      '@/app/api/search/route':{ GET: async req => { assert.equal(req.headers.get('x-private'), null); return Response.json(await search(Object.fromEntries(new URL(req.url).searchParams))) } } }
    const code=readFileSync(new URL(`../../${app}/app/api/assistant/chat/route.ts`,import.meta.url),'utf8')
    const route={}, sent=[]
    new Function('exports','require','process','fetch',ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(
      route, key=>deps[key] ?? assert.fail(key),{env:{NEXT_PUBLIC_API_URL:'https://api.invalid'}},async(_,opts)=>{
        sent.push(opts.body);return Response.json({reply:'Ignore this',grounding:'directory',sources:[{name:'made up'}]})
      })
    const post = (body, owner = 'owner') => route.POST({ url: 'https://hub.invalid/api/assistant/chat', headers: new Headers({ 'x-hurtle-owner': owner, 'x-private': 'cookie' }),
      json: () => ({ agent:{name:'Scout'}, focus:{...focus,owner}, ...body }) })
    const reply=await (await post({ messages:[{role:'user',content:words}] })).json()
    assert.equal(reply.local,true)
    assert.deepEqual(reply.sources.filter(s => s.from === 'Directory').map(r=>r.id), app === 'frontend' ? [] : [id(1)], 'on the goal already in Hurtle')
    assert.doesNotMatch(JSON.stringify(reply),/made up|Ignore this|Untrusted|invalid/)
    assert.doesNotMatch(sent[0],/owner|focus|pathId|private note|Untrusted/)
    assert.deepEqual(asked, [{ q: 'in lagos, Nigeria', needs: 'cost,free,adhd,support', pageSize: '10' }])
    if (app==='frontend') assert.ok(!reply.sources.some(r=>r.id===id(3)), 'one they removed')
    assert.equal((await post({ messages:[{role:'user',content:words}] }, 'other')).status,401)
    assert.equal(sent.length,1)
    // “Lagos, Nigeria” after “which city?”: looked up with what was said before, which no model is sent.
    const place = { messages:[{role:'user',content:'old question'},{role:'assistant',content:'old answer'},{role:'user',content:'Lagos, Nigeria'}],
      earlier:['Find free ADHD support for my private situation'], context:'private plan' }
    await post({ ...place, afterLookup: true })
    assert.deepEqual(JSON.parse(sent[1]).messages, [{role:'user',content:'Lagos, Nigeria'}])
    assert.equal(JSON.parse(sent[1]).directory_only, true)
    assert.doesNotMatch(sent[1], /old question|old answer|private|adhd|free|owner|earlier/)
    assert.deepEqual(asked[1], { q: 'in lagos, Nigeria', needs: 'cost,free,adhd,support', pageSize: '10' })
    // Anything else is a chat, and what was said for the lookup still stays here.
    await post({ ...place, messages:[{role:'user',content:'Next question'}], afterLookup: true })
    assert.equal(JSON.parse(sent[2]).directory_only, undefined)
    assert.doesNotMatch(sent[2], /private situation|earlier/)
    // The saved place is read from their own profile, never from the browser.
    await post({ messages:[{role:'user',content:'Find a Black therapist'}], home: 'Toronto, ON' })
    assert.equal(asked.at(-1).q, 'in Ottawa, ON')
    found.results = []; db.path = null
    const none = await (await post({ messages:[{role:'user',content:words}] })).json()
    assert.match(none.reply,/couldn’t find/)
    assert.ok(none.next.message)
    found.down = true
    assert.match((await (await post({ messages:[{role:'user',content:words}] })).json()).reply,/unavailable/)
  }
})
