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
const active = await import('./activePath.ts')
const island = await import('./islandPlan.ts')
const tools = await import('./milestoneTools.ts')
const more = await import('./moreTools.ts')
const lookups = await import('./chatLookup.ts')
const { DIRECTORIES } = await import('./search/directories.ts')
const { nextSteps } = await import('./search/nextSteps.ts')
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

const lagosQuestion = "I live in Lagos, Nigeria. I have no money for an ADHD assessment. My commute is long and my family doesn't understand. What should I do first, and who can help me there?"
test('named help: a practical first step and local directories even with many results or an outage', async () => {
  for (const response of [{}, { down: true }, { results: fixture().rows.slice(0, 5) }]) {
    const { search, asked } = hub(response)
    const { reply, next } = await ask(lagosQuestion, search, { home: 'Markham, ON' })
    assert.deepEqual(asked, [{ q: 'diagnosis in Lagos, Nigeria', needs: 'cost,free,adhd,support', pageSize: '10' }])
    assert.match(reply, /free.*assessment/i)
    assert.match(reply, /commute|travell?ing/i)
    assert.match(reply, /family.*privat/i)
    assert.match(next.message, /assessment.*ADHD.*free/i)
    assert.doesNotMatch(next.message, /commute|family|two hour|no money|I have ADHD/i)
    assert.deepEqual(next.links.slice(0, 2).map(l => l.name), ['Lagos MiND providers', 'Lagos Lifeline'])
    assert.ok(next.links.every(l => l.url.startsWith('https://')))
    assert.equal(next.groupSearch, 'Lagos, Nigeria')
  }
  const india = hub({ results: fixture().rows.slice(0, 5) })
  const other = await ask('I live in Mumbai, India. I need free autism support. What should I do first? Who can help me here?', india.search)
  assert.equal(india.asked[0].needs, 'cost,free,autism,support')
  assert.ok(other.next.links.some(l => l.name === 'Nayi Disha'))
  assert.doesNotMatch(other.reply, /commute|family|assessment/)
})

test('the chats look in Atlanta and Houston for somebody with no insurance, and the message asks about the price', async () => {
  for (const [words, q, needs, said] of [
    ['Black therapist for ADHD in Atlanta no insurance', /^in Atlanta, United States$/i, 'therapy,cost,black,adhd', /Black clients\?.*ADHD\?.*lower price\?/],
    ['I live in Houston and I have no insurance, I need an ADHD assessment', /^diagnosis in Houston, United States$/i, 'cost,adhd,support', /assessment\..*ADHD\?.*lower price\?/],
  ]) for (const home of [undefined, 'Markham, ON']) {
    const { search, asked } = hub(), { reply, next } = await ask(words, search, { home })
    assert.equal(asked.length, 1)
    assert.match(asked[0].q, q)
    assert.equal(asked[0].needs, needs)
    assert.match(next.message, said)
    assert.match(reply, /United States/i)
    assert.doesNotMatch(reply, /Canada|insurance/)
    // Nothing only for Canada or Ontario.
    for (const { url } of next.links) assert.ok((DIRECTORIES.find((d) => d.url === url).countries ?? ['US']).includes('US'), url)
  }
})

test('a narrower group search keeps every need, not the whole story', async () => {
  const { search, asked } = hub()
  const earlier = [lagosQuestion]
  for (const words of ['Find a support group', 'Find a support group in Lagos', 'Find an autism support group in Mumbai, India']) {
    await ask(words, search, { earlier, home: 'Markham, ON' })
  }
  assert.deepEqual(asked[0], { q: 'in Lagos, Nigeria', needs: 'group,cost,free,adhd,support', pageSize: '10' })
  assert.deepEqual(asked[1], asked[0])
  assert.deepEqual(asked[2], { q: 'in Mumbai, India', needs: 'group,cost,free,adhd,autism,support', pageSize: '10' }, 'another place and condition: the earlier needs stay')
  await ask('Find an ADHD support group', search, { earlier })
  assert.deepEqual(asked[3], asked[0], 'repeating a need does not discard the other ones')
  await ask('Who can help me there?', search, { earlier:[...earlier, 'Find a support group'] })
  assert.deepEqual(asked[4], asked[0], 'a follow-up after clicking the suggested search still uses the narrowed needs')
  await ask('Find an assessment', search, { earlier })
  assert.deepEqual(asked[5], { q:'diagnosis in Lagos, Nigeria', needs:'cost,free,adhd,support',pageSize:'10' })
  await ask('Find an autism support group', search, { earlier })
  assert.deepEqual(asked[6], { q:'in Lagos, Nigeria',needs:'group,cost,free,adhd,autism,support',pageSize:'10' })
})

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
    ['Find a walk-in clinic in Toronto', 'clinic in Toronto, ON', 'walkin'],
    ['I feel awful today, my ex Dana left. Find a Black therapist in Toronto', 'in Toronto, ON', 'therapy,black'],
    ['Any quiet library near Ottawa where I can hide from my boss?', 'library in Ottawa, ON', ''],
    ['family doctor in Ottawa who speaks Arabic', 'in Ottawa, ON', 'doctor,speaks:arabic'],
    ['ADHD support in Lagos, Nigeria', 'in Lagos, Nigeria', 'adhd,support'],
    ['I need ADHD support', '', 'adhd,support', { online: '1' }],
  ]) {
    const { search, asked } = hub()
    await ask(words, search)
    assert.deepEqual(asked, [{ q, needs, pageSize: '10', ...more }], words)
  }
})

test('a service step previews the same search as chat without saving; only Recommend more adds an exact match', async () => {
  const db = fixture(), sample = db.rows[0]
  db.profile.location = sample.location
  const plan = { ...payload, toolEdits: { a: { removed: [id(1)], added: [] } } }
  db.path.payload = plan
  const found = { total:52, results:[sample, { ...db.rows[1], status:'pending' }, { ...db.rows[2], is_first_party:true },
    { ...db.rows[3], name:'Support group for siblings' }, { ...db.rows[4], name:'Annual conference', description:'Support group on October 24–25, 2020.' }, db.rows[5]] }
  const { search, asked } = hub(found)
  const chat = await ask('Find a support group', search, { home: directory.homePlace(db.profile.location) })
  assert.match(chat.reply, /52 matches/)
  assert.deepEqual(chat.sources.map(s => s.id), [id(1),id(6)])
  let writes = 0
  const modules = {
    'next/server':{ NextResponse:Response }, '@/lib/supabase/server':{ createServerSupabase:()=>db }, '@/lib/supabase/admin':{ createAdminClient:()=>db },
    '@/lib/activePath':{ ...active, updateActivePath:(_admin,owner,path,change)=>{
      assert.deepEqual([owner,path],['owner','path']); writes++; return change(plan)
    } }, '@/lib/islandPlan':island, '@/lib/milestoneTools':tools, '@/lib/moreTools':more,
    '@/lib/hubSearch':{ hubSearch:search }, '@/lib/directoryAnswer':directory, '@/lib/townCentre':{},
    '@/lib/hubPool':{ hubPool:()=>assert.fail('a support-group step must not fall back to a different pool') },
  }
  const source = readFileSync(new URL('../app/api/me/path/tools/route.ts', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, { compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020} })
  const route = {}
  new Function('exports','require',outputText)(route, key => { assert.ok(Object.hasOwn(modules,key),key); return modules[key] })
  const post = (action, overrides = {}) => route.POST({ json: async () => ({ action, milestoneId:'a', owner:'owner', words:'private note', ...overrides }) })
  assert.equal((await post('preview',{owner:'someone'})).status,403)
  for (const milestoneId of ['hidden','missing']) assert.equal((await post('preview',{milestoneId})).status,404)
  const preview = await (await post('preview')).json()
  assert.equal(preview.answer.reply, chat.reply)
  assert.deepEqual(preview.answer.sources, chat.sources.slice(1))
  assert.equal(writes,0)
  const saved = await (await post('more')).json()
  assert.equal(saved.added.resourceId,id(6))
  assert.equal(saved.added.price,0)
  assert.equal(writes,1)
  assert.deepEqual(asked,Array(3).fill({ q:'in Lagos, Nigeria', needs:'group,support', pageSize:'10' }))
  assert.doesNotMatch(JSON.stringify([preview,saved]), /private note|contact_info|unchecked.invalid|journal/)
  found.results = []; found.total = 0; found.closest = [{ ...db.rows[6], missing:['support group'] }]
  const close = await (await post('preview')).json()
  assert.match(close.answer.sources[0].note,/Doesn’t mention/)
  assert.equal((await (await post('more')).json()).added,null)
  found.down = true
  assert.match((await (await post('preview')).json()).answer.reply,/unavailable/)
  assert.equal((await post('more')).status,503)
  assert.equal(writes,1)
})

test('excluded first-page results cannot hide the next eligible support group', async () => {
  const db = fixture(), pages = []
  const results = Array.from({length:11}, (_,i) => ({ ...db.rows[0], id:id(i+1) }))
  const search = async params => {
    const page = Number(params.page || 1)
    pages.push(page)
    return { results:results.slice((page-1)*10,page*10), total:11 }
  }
  const preview = await directory.directoryForStep({ db, search, home:'lagos, Nigeria' }, {name:'Find a support group'}, new Set(results.slice(0,10).map(r=>r.id)))
  assert.deepEqual(pages,[1,2])
  assert.equal(preview.first.id,id(11))
  assert.deepEqual(preview.answer.sources.map(r=>r.id),[id(11)])
  const hidden = new Set(results.map(r => r.id))
  const step = { name:'Find a support group' }
  let calls = 0
  const skipped = await directory.directoryForStep({ db, search:async () => {
    calls++
    return { results:results.slice(0,10), total:5000 }
  } }, step, hidden)
  assert.equal(calls,3)
  assert.equal(skipped.first,undefined)
  assert.match(skipped.answer.reply,/No new matches to show/)
  const outage = await directory.directoryForStep({ db, search:async params => {
    if (params.page) throw new Error('down')
    return search(params)
  } }, step, hidden)
  assert.equal(outage.unavailable,true)
  assert.equal(outage.first,undefined)
  assert.match(outage.answer.reply,/unavailable/)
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
  assert.deepEqual(lagos.asked.map((a) => [a.q, a.needs]), [['in Lagos, Nigeria', 'adhd,support']])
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
  // The whole chat is read, so a need said at the start is still there.
  assert.deepEqual(directory.readEarlier(['a', 1, null, 'b'.repeat(900), ...'cdefg']).map(t => t.length), [1, 500, 1, 1, 1, 1, 1])
  assert.equal(directory.readEarlier(Array.from({ length: 80 }, (_, i) => `${i}`))[0], '30')
  assert.deepEqual(directory.readEarlier('not a list'), [])
  assert.equal(directory.homePlace({ city: 'Lagos', country: 'Nigeria' }), 'Lagos, Nigeria')
  assert.equal(directory.homePlace({ city: 'Ottawa', province: 'Ontario', country: 'Canada' }), 'Ottawa, ON')
  assert.equal(directory.homePlace(null), undefined)
  // There is a Sydney in Nova Scotia, and it isn't where these people live.
  assert.equal(directory.homePlace({ city: 'Sydney', province: 'New South Wales', country: 'Australia' }), 'Sydney, Australia')
  assert.equal(directory.homePlace({ city: 'Sydney', province: 'NS', country: 'Canada' }), 'Sydney, NS')
  const meant = (text, home) => directory.topicOf(text, home).place
  assert.equal(meant('a library in Sydney', 'Sydney, NS'), 'Sydney, NS')
  assert.equal(meant('a library in Sydney', 'Halifax, NS'), 'Sydney, NS')
  assert.equal(meant('a library in Sydney', 'Toronto, ON'), 'Sydney, Australia')
  assert.equal(meant('a library in Sydney'), 'Sydney, Australia')
  assert.equal(meant('a library in Sydney, Australia', 'Sydney, NS'), 'Sydney, Australia')
  assert.equal(meant('Can you help? I am in a hurry', 'lagos, Nigeria'), undefined)
  // A place is written the way it is spelled, however it was typed (“Houston, TX”, not “houston, TX”).
  assert.equal(meant('a therapist in houston tx'), 'Houston, TX, United States')
  assert.equal(meant('a clinic in port of spain, trinidad and tobago'), 'Port of Spain, Trinidad & Tobago')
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
      // Only a question about other people reads stories (lib/othersAnswer.test.mjs).
      '@/lib/age':{}, '@/lib/supabase/admin':{}, '@/lib/mixStories':{}, '@/lib/othersAnswer':{},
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
    assert.deepEqual(asked, [{ q: 'in Lagos, Nigeria', needs: 'cost,free,adhd,support', pageSize: '10' }])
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
    assert.deepEqual(asked[1], { q: 'in Lagos, Nigeria', needs: 'cost,free,adhd,support', pageSize: '10' })
    // “Any free ones?” is part of the same search: looked up with what was said before, and no model.
    await post({ ...place, messages:[{role:'user',content:'Any free ones?'}], afterLookup: true })
    assert.deepEqual([JSON.parse(sent[2]).directory_only, JSON.parse(sent[2]).messages], [true, [{ role:'user', content:'Any free ones?' }]])
    assert.match(asked[2].needs, /free/)
    assert.match(asked[2].needs, /adhd/)
    // Anything else is a chat, and what was said for the lookup still stays here.
    await post({ ...place, messages:[{role:'user',content:'Next question'}], afterLookup: true })
    assert.equal(JSON.parse(sent[3]).directory_only, undefined)
    assert.doesNotMatch(sent[3], /private situation|earlier/)
    if (app === 'frontend') {
      await post({ ...place, searchAction:true, earlier:[lagosQuestion], messages:[...place.messages,{role:'user',content:'Find a support group'}] })
      const button = JSON.parse(sent.at(-1))
      assert.equal(button.directory_only, true)
      assert.deepEqual(button.messages, [{ role:'user',content:'Find a support group' }])
      assert.doesNotMatch(sent.at(-1), /earlier|agent|private|lagos|adhd|context/i)
      assert.deepEqual(asked.at(-1), { q:'in Lagos, Nigeria', needs:'group,cost,free,adhd,support', pageSize:'10' })
    }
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

test('every need stays for the whole chat, and the places are the search page’s', async () => {
  const chat = []
  const say = async (words) => {
    const { search, asked } = hub()
    const answer = await ask(words, search, { earlier: lookups.lookupContext(chat).earlier })
    chat.push({ role: 'user', content: words }, { role: 'assistant', content: answer.reply, sources: [] })
    return { answer, asked: asked[0] }
  }
  const first = await say('Black therapist for ADHD in Atlanta no insurance')
  assert.deepEqual([first.asked.q, first.asked.needs], ['in Atlanta, United States', 'therapy,cost,black,adhd'])
  for (const asks of [/price/, /Black clients/, /ADHD/]) assert.match(first.answer.next.message, asks)
  for (const [words, q, needs] of [
    ['Any online ones?', 'in Atlanta, United States', 'therapy,cost,black,adhd,online'],
    ['What about Houston?', 'in Houston, United States', 'therapy,cost,black,adhd,online'],
    ['I also need one who speaks French', 'in Houston, United States', 'therapy,cost,black,adhd,online,speaks:french'],
    ['What about support groups?', 'in Houston, United States', 'group,cost,black,adhd,online,speaks:french,support'],
    // A library is asked for by price and access, not by who somebody is. Nothing is forgotten.
    ['Where is a library near there?', 'library in Houston, United States', 'cost,online'],
    ['Find me a therapist', 'in Houston, United States', 'therapy,cost,black,adhd,online,speaks:french'],
  ]) {
    const turn = await say(words)
    assert.deepEqual([turn.asked.q, turn.asked.needs], [q, needs], words)
  }
  // The dropped-ADHD case: a second message that names only who they are.
  chat.length = 0
  await say('I need a therapist for ADHD in Atlanta')
  assert.equal((await say('I want a Black therapist')).asked.needs, 'therapy,adhd,black')
  // The search page's places, those of a named country first.
  const { search } = hub()
  const answer = await ask('Black therapist for ADHD in Atlanta no insurance', search)
  const page = nextSteps(['therapy', 'cost', 'black', 'adhd'], { country: 'US' }, 'therapy')
  assert.deepEqual(answer.next.links.map((l) => l.url).sort(), [...page.directories, ...page.groups].map((l) => l.url).sort())
  // Somebody else's condition, and free time, aren't theirs.
  chat.length = 0
  await say('My boss has autism and I want more free time')
  assert.equal((await say('Find me a therapist in Atlanta')).asked.needs, 'therapy')
})

test('what adds to a search is told from a question for the assistant', () => {
  for (const words of ['Any online ones?', 'Are there any free ones?', 'What about Houston?', 'and in Houston?', 'Do any take no insurance?', 'I also need one who speaks French',
    'I am Black', 'I have ADHD', 'and for autism?', 'What about therapists?', 'a cheaper one?', 'Lagos, Nigeria', 'I live in Toronto']) assert.equal(directory.narrows(words), true, words)
  for (const words of ['How do I ask them about ADHD?', 'What should I say when I call?', 'I feel so overwhelmed by all this', 'Thank you for your support', 'Can you help me write the message?',
    'Why is it hard to find a doctor?', 'ok', 'yes please', 'Next question', 'That is not what I meant at all']) assert.equal(directory.narrows(words), false, words)
})
