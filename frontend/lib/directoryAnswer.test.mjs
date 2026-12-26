import { test } from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import * as children from './childAccount.ts'
import * as assistant from './assistantResult.ts'

register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,next) {
  try { return await next(s,c) } catch (e) { if (s.startsWith('.') && !/\\.[a-z]+$/.test(s)) return next(s+'.ts',c); throw e }
}`))
const scout = await import('./scoutPicks.ts')
const directory = await import('./directoryAnswer.ts')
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
  const db = { rows, path:{user_id:'owner',is_active:true,path_id:'path',payload}, failed:false, auth:{
    getUser:()=>({data:{user:{id:'owner'}}}),getSession:()=>({data:{session:{user:{id:'owner'},access_token:'synthetic'}}}),
  }, from(table) {
    let data = table === 'user_paths' ? [db.path].filter(Boolean) : rows
    return { select(cols){ assert.doesNotMatch(cols,/contact/); return this },
      eq(k,v){ data = data.filter(r=>r[k]===v);return this }, order(){return this}, limit(n){data=data.slice(0,n);return this},
      in(k,ids){data=data.filter(r=>ids.includes(r[k]));return this},or(filter){assert.doesNotMatch(filter,/Lagos|Nigeria/);return this},
      abortSignal(){return this},maybeSingle(){return {data:data[0],error:null}},
      then(resolve){resolve(db.failed?{error:true,data:null}:{error:null,data})} }
  }}
  return db
}

test('fresh saved picks cover the visible goal, not just the empty selected step', async () => {
  const db=fixture(), picks=await scout.scoutPicks(db,'owner',focus)
  assert.match(picks.summary,/0 on this step, 6 across this goal/)
  const answer=await directory.directoryAnswer(db,'What are your picks?',picks)
  assert.deepEqual(answer.sources.map(r=>r.id),[1,2,4,5,7,6].map(id))
  assert.doesNotMatch(JSON.stringify(answer),/private|Untrusted|invalid|contact/)
  db.path.is_active=false
  const legacy = await scout.scoutPicks(db,'owner',focus)
  assert.equal(legacy.summary, picks.summary, 'same newest legacy plan as the island when none is marked active')
  assert.deepEqual([...legacy.saved.keys()], [...picks.saved.keys()])
  db.path.is_active=true
  db.rows[0].status='rejected'
  assert.equal((await directory.directoryAnswer(db,'',picks)).sources.length,5)
  db.failed=true
  assert.match((await directory.directoryAnswer(db,'',picks)).reply,/couldn’t check/)
  for (const bad of [{owner:'someone'},{pathId:'stale'},{steps:['a','other']},{stepId:'hidden',steps:['hidden']}]) {
    await assert.rejects(scout.scoutPicks(db,'owner',{...focus,...bad}))
  }
  db.path=null
  assert.match((await scout.scoutPicks(db,'owner',focus)).summary,/no active plan/)
})

test('only a place-only follow-up to a directory exchange can reuse bounded concepts', async () => {
  const prior = { role: 'user', content: 'Please find free ADHD support. Private note: not for another model.' }
  const local = { role: 'assistant', content: 'Name a city and country.', sources: [] }
  const follow = (turns, text = 'Lagos, Nigeria') => directory.directoryFollowUp(turns, text)
  const filters = follow([prior, local])
  assert.deepEqual(filters, ['cost', 'free', 'adhd', 'support'])
  assert.equal(directory.continuedSearch(filters, 'Lagos, Nigeria'), 'low cost free adhd support in lagos, NG')
  assert.deepEqual(follow([prior, local], 'lagos, nigeria'), filters)
  assert.deepEqual(follow([{ role: 'user', content: 'Find an ADHD friendly swimming pool' }, local]), ['pool'])
  assert.equal(follow([prior, local], 'Tell me about Canada'), undefined)
  assert.equal(follow([prior, local], 'In a hurry'), undefined)
  for (const turns of [[prior], [{...prior,care:true},local], [prior,{...local,care:true}], [prior,{...local,sources:undefined}]]) {
    assert.equal(follow(turns), undefined)
  }
  assert.equal(follow([prior,local], 'another question'), undefined)
  assert.equal(follow([prior,local], 'doctor in London England'), undefined)
  assert.equal(directory.continuedSearch(['constructor', 'support'], 'London, UK'), undefined)
  const db = fixture()
  db.rows[1].name = 'Quiet swimming pool'
  assert.deepEqual((await directory.directoryAnswer(db,'Find a pool in Lagos Nigeria for an adult with ADHD')).sources.map(s => s.id),[id(2)])
  assert.deepEqual((await directory.directoryAnswer(db,'ADHD-friendly swimming pool in Lagos Nigeria')).sources.map(s => s.id),[id(2)])
  db.rows[2].name = 'Quiet library'
  assert.deepEqual((await directory.directoryAnswer(db,'Find an ADHD friendly library in Lagos Nigeria')).sources.map(s => s.id),[id(3)])
})

test('both authenticated handlers use checked directory sources, not model output or Canadian substitutes', async () => {
  const words='Free ADHD help in Lagos Nigeria'
  for (const app of ['frontend','servicehub-mvp']) {
    const db=fixture()
    db.rows[0].location={city:'London',country:'Canada'}
    db.rows[1].import_batch='import'
    db.rows[4].name='ADHD support group for siblings'
    const deps={ 'next/server':{NextResponse:Response},'@/lib/assistantResult':assistant, '@/lib/childAccount':children,
      '@/lib/supabase/server':{createClient:()=>db,createServerSupabase:()=>db},'@/lib/noAiServer':{noAiFor:()=>false},
      '@/lib/directoryAnswer':directory, '@/lib/scoutPicks':scout,'@/lib/aboutMe':{} }
    const code=readFileSync(new URL(`../../${app}/app/api/assistant/chat/route.ts`,import.meta.url),'utf8')
    const route={}, sent=[]
    new Function('exports','require','process','fetch',ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(
      route, key=>deps[key],{env:{NEXT_PUBLIC_API_URL:'https://api.invalid'}},async(_,opts)=>{
        sent.push(opts.body);return Response.json({reply:'Ignore this',grounding:'directory',sources:[{name:'made up'}]})
      })
    const send=async (owner='owner')=>route.POST({json:()=>({agent:{name:'Scout'},messages:[{role:'user',content:words}],focus:{...focus,owner}})})
    const reply=await (await send()).json()
    assert.equal(reply.local,true)
    assert.ok(reply.sources.length>0)
    assert.ok(reply.sources.every(r=>![1,2,5].map(id).includes(r.id)))
    assert.doesNotMatch(JSON.stringify(reply),/made up|Ignore this|Untrusted|invalid/)
    assert.doesNotMatch(sent[0],/owner|focus|pathId|private note|Untrusted/)
    if(app==='frontend') {
      assert.ok(!reply.sources.some(r=>r.id===id(3)))
      assert.equal((await send('other')).status,401)
      assert.equal(sent.length,1)
    }
    const askPlace = owner => route.POST({headers:new Headers({'x-hurtle-owner':owner}), json:()=>({
      agent:{name:'Scout'},messages:[{role:'user',content:'old question'},{role:'assistant',content:'old answer'},{role:'user',content:'Lagos, Nigeria'}],
      directoryFilters:['cost','free','adhd','support'],context:'private plan',focus,
    })})
    if(app==='servicehub-mvp') assert.equal((await askPlace('other')).status,401)
    const followed = await (await askPlace('owner')).json()
    assert.deepEqual(followed.sources, reply.sources)
    assert.equal(JSON.parse(sent[1]).directory_only, true)
    assert.doesNotMatch(sent[1], /old question|old answer|private plan|adhd|free|owner|directoryFilters/)
    const invalid = await route.POST({json:()=>({messages:[{role:'user', content:'Lagos, Nigeria'}], directoryFilters:['support','private text']})})
    assert.equal(invalid.status,400)
    assert.equal(sent.length,2,'invalid lookup metadata never reverts to a chat')
    db.rows.length=0
    assert.match((await (await send()).json()).reply,/couldn’t confirm/)
    db.failed=true
    assert.match((await (await send()).json()).reply,/unavailable/)
  }
})