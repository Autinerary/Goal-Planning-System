import { test } from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import * as norms from './norms/private.ts'
import * as age from './age.ts'
import * as child from './childAccount.ts'
import * as places from './search/worldPlace.js'

register('data:text/javascript,' + encodeURIComponent(`import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
export async function resolve(s,c,next) {
  try { return await next(s,c) } catch (e) { if (s.startsWith('.') && !/\\.[a-z]+$/.test(s)) return next(s+'.ts',c); throw e }
}
export async function load(url,c,next) {
  return url.endsWith('.json') ? { format:'module', shortCircuit:true, source:'export default '+readFileSync(fileURLToPath(url),'utf8') } : next(url,c)
}`))
const mixStories = await import('./mixStories.ts')

function load(path, deps) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
  const result = {}
  new Function('exports','require',outputText)(result, id => deps[id])
  return result
}
const exp = load('./experiences.ts', { './norms/private': norms, './search/worldPlace.js': places })
const tag = { id:'black', connection:'lived' }
const choices = [tag,{ id:'low_income', connection:'family', impact:'some' }]
const story = { goal:'Practice', tried:'One page', helped:'Writing notes', didntHelp:'', outcome:'I finished', firstStep:'Open the book', country:'NG' }
const input = { revision:null, story, tags:[tag], publish:true, allowMatching:true, version:1 }
const adult = id => ({ id, app_metadata:{ date_of_birth:'1991-04-12' } })

test('a private catalogue supports specific terms, connections and optional impact only where relevant', () => {
  for (const [search,id] of Object.entries({ Black:'black', 'low income':'low_income', rural:'rural', religion:'sikh', caste:'caste_discrimination', हिन्दी:'hindi', português:'portuguese', gender:'nonbinary' })) {
    assert.ok(norms.privateMatches(search).some(n => n.id === id))
  }
  assert.deepEqual(norms.privateChoices(choices), choices)
  for (const item of [[tag,tag],[{...tag,impact:'some'}],[{...tag,id:'unknown'}],[{...tag,connection:'someone'}],[{...tag,owner:'me'}],new Array(31)]) {
    assert.equal(norms.privateChoices(item),null)
  }
  assert.equal(exp.isTags(choices),false)
})

// Real route code with a row-filtering store. The database trigger, grants and
// the cohort query are exercised separately in the migration rehearsal.
function fixture() {
  const tables = { private_norms:[], path_experiences:[] }
  const state = { user:adult('alice'), review:false, down:false, matches:[], picked:null }
  const session = { auth:{getUser:()=>({data:{user:state.user}})}, rpc:()=>({data:state.review}) }
  const admin = {
    rpc(name,{viewer,picked,...rest}) {
      assert.equal(name,'matching_path_experiences'); assert.equal(viewer,state.user.id); assert.deepEqual(rest,{})
      state.picked=picked; return {data:state.matches}
    },
    from(table) {
      let rows = tables[table] ?? [], op, data
      const run = () => {
        if (state.down) return { error:{message:'private failure'} }
        if (op==='delete' && tables[table]) tables[table] = tables[table].filter(r=>!rows.includes(r))
        if (op==='update') rows.forEach(r=>Object.assign(r,data))
        if (op==='insert' || op==='upsert') {
          const prior = tables[table].find(r=>r.user_id===data.user_id)
          if (prior && op==='insert') return {error:{code:'23505'}}
          if (prior) Object.assign(prior,data); else tables[table].push(data)
          rows = [data]
        }
        return {data:rows}
      }
      return { select(){return this}, eq(k,v){rows=rows.filter(r=>r[k]===v);return this}, neq(k,v){rows=rows.filter(r=>r[k]!==v);return this},
        update(v){op='update';data=v;return this}, insert(v){op='insert';data=v;return this}, upsert(v){op='upsert';data=v;return this},
        delete(){op='delete';return this}, order(){return this}, limit(){return this}, then(resolve){resolve(run())},
        maybeSingle(){const r=run();return {...r,data:r.data?.[0]??null}},single(){return this.maybeSingle()} }
    },
  }
  const deps = { '@/lib/supabase/server':{createClient:()=>session,createServerSupabase:()=>session}, '@/lib/supabase/admin':{createAdminClient:()=>admin},
    '@/lib/age':age,'@/lib/childAccount':child,'@/lib/experiences':exp,'@/lib/norms/private':norms,'@/lib/mixStories':mixStories,
    'next/server':{NextResponse:Response},'@/lib/pathPrivacy':{withoutOtherPeople:x=>x},
    '@/lib/server/achievements':{recordAchievement:async (id,name)=>{ (state.earned ||= []).push([id,name]) }} }
  function api(name, app='frontend') {
    const route = load(`../../${app}/app/api/${name}/route.ts`,deps)
    return async (method='GET',body,owner=state.user?.id,origin='https://site.test') => {
      const res = await route[method](new Request('https://site.test/api/'+name,{method,body:JSON.stringify(body),headers:{origin,'x-hurtle-owner':owner,'content-type':'application/json'}}))
      assert.match(res.headers.get('Cache-Control'),/no-store/)
      return { code:res.status,...await res.json() }
    }
  }
  return {state,tables,api}
}

test('the same confirmed filters work across apps; failures, account changes and clearing are distinct',async()=>{
  const {api,state,tables}=fixture(), hub=api('me/private-norms','servicehub-mvp'), app=api('me/private-norms')
  const body={owner:'alice',choices,consent:true}
  for(const call of [app,hub]) {
    assert.equal((await call('PUT',{...body,consent:false})).code,400)
    assert.equal((await call('PUT',body,'carol')).code,409)
    assert.equal((await call('PUT',body,'alice','https://other.test')).code,403)
    state.user={id:'alice',user_metadata:adult('alice').app_metadata}
    assert.equal((await call('PUT',body)).code,403)
    state.user=adult('alice')
    assert.deepEqual(await call('PUT',body),{code:200,owner:'alice',choices})
    assert.deepEqual((await (call===app ? hub : app)()).choices,choices)
    state.user=adult('bob');assert.deepEqual((await call()).choices,[])
    state.user=adult('alice');state.down=true;assert.equal((await call()).code,503);state.down=false
    assert.deepEqual((await call('PUT',{...body,choices:[]})).choices,[])
    assert.deepEqual(tables.private_norms,[])
  }
})

test('separate explicit consent, protected revision review, no author or private fields in reader results, withdrawal under changed eligibility',async()=>{
  const {api,state,tables}=fixture(), call=api('path-experiences')
  for(const user of [null,{...adult('alice'),is_anonymous:true},{id:'alice'}, {id:'alice',app_metadata:{date_of_birth:'2020-01-01'}}, {...adult('alice'),user_metadata:{managed_by_guardian:true}}]) {
    state.user=user;assert.ok([401,403].includes((await call('PUT',input)).code))
  }
  state.user=adult('alice')
  for(const bad of [{publish:false},{version:2},{allowMatching:false},{tags:choices},{status:'approved'},{story:{...story,name:'tester'}},{story:{...story,goal:'test@example.invalid'}},{story:{...story,country:'XYZ'}}]) {
    assert.equal((await call('PUT',{...input,...bad})).code,400)
  }
  const first = await call('PUT',input)
  assert.equal(first.status,'pending');assert.equal((await call('PUT',input)).code,409)
  // Sending a story in earns "First Story"; the refused tries did not.
  assert.deepEqual(state.earned,[['alice','first_story']])
  const decision = {revision:first.revision,decision:'approved',checked:true}
  assert.equal((await call('PATCH',decision)).code,403)
  state.review=true;assert.equal((await call('PATCH',decision)).code,409)
  state.user=adult('bob')
  assert.deepEqual((await call()).stories,[])
  assert.equal((await call('DELETE',{revision:first.revision})).code,409)
  assert.equal((await call('PUT',{...input,revision:first.revision})).code,409)
  const queue = await call('POST',{action:'queue'})
  assert.equal(queue.queue[0].revision,first.revision);assert.doesNotMatch(JSON.stringify(queue),/alice|user_id/)
  assert.equal((await call('PATCH',decision)).reviewed,true)
  state.review=false
  assert.deepEqual(await call(),{code:200,owner:'bob',mine:null,stories:[story],canReview:false,eligible:true})
  const match = (picked=['black','low_income']) => call('POST',{action:'match',picked})
  assert.equal((await match()).needsChoices,true)
  // Up to three of their own saved choices, and nothing else, reach the database.
  tables.private_norms.push({user_id:'bob',choices})
  for (const picked of [undefined,[],['black','black'],['black','low_income','rural','woman'],[tag],'black']) assert.equal((await match(picked ?? null)).code,400)
  assert.equal((await call('POST',{action:'match'})).code,400)
  assert.equal((await match(['black','rural'])).code,409)
  assert.equal(state.picked,null)
  state.matches = Array(2).fill({story,tags:[tag],shared:2})
  assert.deepEqual(await match(),{code:200,owner:'bob',needsChoices:false,shared:0,stories:[]})
  assert.deepEqual(state.picked,['black','low_income'])
  state.matches.push({story,shared:2});assert.deepEqual(await match(),{code:200,owner:'bob',needsChoices:false,shared:2,stories:[story,story,story]})
  state.user=adult('alice');const edit=await call('PUT',{...input,revision:first.revision})
  assert.equal(edit.status,'pending');assert.notEqual(edit.revision,first.revision);assert.deepEqual((await call()).stories,[])
  state.user=adult('bob');state.review=true;assert.equal((await call('PATCH',decision)).code,409)
  state.user={id:'alice'};assert.equal((await call('DELETE',{revision:edit.revision})).withdrawn,true)
  assert.deepEqual(tables.path_experiences,[])
})

test('people with your mix: signed-in adults only, three stories or none, and never which norms were compared',async()=>{
  const {api,state,tables}=fixture(), route=api('path-experiences'), mix=(...more)=>route('POST',{action:'mix'},...more)
  for(const [user,code] of [[null,401],[{...adult('alice'),is_anonymous:true},401],[{id:'alice'},403],[{id:'alice',user_metadata:adult('alice').app_metadata},403],
    [{id:'alice',app_metadata:{date_of_birth:'2020-01-01'}},403],[{...adult('alice'),user_metadata:{managed_by_guardian:true}},403]]) {
    state.user=user;const refused=await mix();assert.equal(refused.code,code);assert.equal(refused.stories,undefined)
  }
  state.user=adult('alice')
  assert.equal((await mix('carol')).code,409);assert.equal((await mix('alice','https://other.test')).code,403)
  assert.deepEqual(await mix(),{code:200,owner:'alice',needsChoices:true,shared:0,stories:[],near:[],mine:null})
  assert.equal(state.picked,null)
  tables.private_norms.push({user_id:'alice',choices},{user_id:'bob',choices:[{id:'rural',connection:'lived'}]})
  const others=n=>Array.from({length:n},(_,i)=>({story:{...story,helped:i?'Writing notes':'The library'},shared:2}))
  state.matches=others(2);await route('PUT',input)
  assert.deepEqual(await mix(),{code:200,owner:'alice',needsChoices:false,shared:0,stories:[],near:[],mine:'pending'})
  assert.deepEqual(state.picked,['black','low_income'])
  state.matches=others(3);const found=await mix()
  assert.equal(found.stories.length,3);assert.equal(found.shared,2);assert.deepEqual(found.near,['library',null,null])
  assert.doesNotMatch(JSON.stringify(found),/black|low_income|rural|impact|connection|user_id/)
  assert.equal((await route('POST',{action:'mix',picked:['black']})).code,403)
  state.down=true;assert.equal((await mix()).code,503)
})

test('backup exports private records, progress preserves them, a full reset deletes them but restore cannot authorize anything',async()=>{
  const {api,tables}=fixture()
  const call=api('path-experiences')
  await call('PUT',input);await api('me/private-norms')('PUT',{choices,owner:'alice',consent:true})
  const data=api('me/data')
  tables.private_norms.push({user_id:'bob',choices:[]})
  tables.signup_price_interest = ['alice','bob'].map((user_id, i) => ({user_id,monthly_usd:i ? 0 : 10,consent_version:1}))
  for (const method of ['GET','POST','PUT']) assert.equal((await data(method,undefined,'bob')).code,401)
  assert.equal((await data('POST',{scope:'all'},'alice','https://other.test')).code,401)
  assert.equal((await data('POST',{scope:'other'})).code,400)
  const {backup}=await data()
  assert.deepEqual(backup.tables.signup_price_interest,[{user_id:'alice',monthly_usd:10,consent_version:1}])
  assert.deepEqual(backup.tables.private_norms.map(row=>row.user_id),['alice'])
  assert.equal(backup.tables.path_experiences.length,1)
  assert.equal((await data('POST',{scope:'progress'})).ok,true)
  assert.equal(tables.path_experiences.length,1);assert.equal(tables.private_norms.length,2)
  assert.equal(tables.signup_price_interest.length,2)
  assert.equal((await data('POST',{scope:'all'})).ok,true)
  assert.equal(tables.path_experiences.length,0);assert.equal(tables.private_norms.length,1)
  assert.deepEqual(tables.signup_price_interest,[{user_id:'bob',monthly_usd:0,consent_version:1}])
  backup.tables.signup_price_interest[0].monthly_usd=20
  backup.tables.path_experiences[0].status='approved'
  const result=await data('PUT',{backup})
  assert.deepEqual(result.restored,{});assert.deepEqual(result.skipped,[])
  assert.deepEqual(tables.path_experiences,[]);assert.deepEqual(tables.private_norms.map(row=>row.user_id),['bob'])
  assert.deepEqual(tables.signup_price_interest,[{user_id:'bob',monthly_usd:0,consent_version:1}])
})

test('an unavailable account export is not a successful empty backup',async()=>{
  const {state,api}=fixture()
  state.down=true
  const result=await api('me/data')()
  assert.equal(result.code,503);assert.equal(result.backup,undefined)
  assert.doesNotMatch(result.error,/private failure/)
})