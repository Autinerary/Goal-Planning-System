import {controls} from '../../lib/island/controls.js'
import {clamp} from '../../lib/island/kit.js'
import {CrewCove} from '../../lib/island/robots.js'
import {portrait,team} from '../../lib/island/team.js'
import {blank,goals,pathFor,valid} from './plans.js'
import {conversation,resetChats,showChat} from './conversation.js'

const $ = id => document.getElementById(id)
const all = selector => [...document.querySelectorAll(selector)]
const icon = id => `<svg class="symbol" aria-hidden="true"><use href="#i-${id}"/></svg>`
const page=$('page'), stage=$('stage'), sheet=$('sheet'), panel=$('panel'), canvas=$('sea')
const illustrated=document.querySelector('.world'), top=document.querySelector('.top')
const pins=all('[data-pin]'), stops=all('.stop')
$('space').dataset.mode='world'
$('company').title='Quiet company · simulation'
$('company').setAttribute('aria-label','Try quiet company (simulation)')
$('reset').title='Restart the demo'
$('fold').setAttribute('aria-label','Close panel and explore')
$('crew').title='Chat with the six island robots'
$('guide-dialog').querySelector('button').onclick=()=>$('guide-dialog').close()

// Only indices of built-in examples and three booleans may survive a reload.
// No account, free text, API, model, or production storage keys are used.
const key='hurtle.prototype.agent-island.v1'
let keepInTab=true
function read() {
  try {
    const saved=JSON.parse(sessionStorage.getItem(key) || 'null')
    if(valid(saved)) return {goal:saved.goal,picks:saved.picks,light:saved.light}
  } catch { keepInTab=false }
  return null
}
let plan=read(), choice=plan?.goal ?? 0, path=pathFor(plan || blank(choice))
let screen=plan?'path':'goal', current=Math.max(0,path.next), draft=null
let undo=null, feedback='', agent=-1, paused=false, company=false
let mode='island', open=true, backTo=null, world=null, resizeObserver, listeners, frame, hintTimer

function save(next) {
  if(keepInTab) {
    try {
      if(next) sessionStorage.setItem(key,JSON.stringify(next))
      else sessionStorage.removeItem(key)
    } catch {
      $('problem').hidden=false
      $('problem').textContent='The change couldn’t be saved in this tab. Your path is unchanged.'
      $('problem').focus()
      return false
    }
  }
  plan=next
  if(plan) choice=plan.goal
  path=pathFor(plan || blank(choice))
  return true
}

const heading = (kicker,title) => `<div class="row"><p class="eyebrow">${kicker}</p></div><h2 tabindex="-1" id="title">${title}</h2>`
const primary = (action,text,symbol='arrow') => `<button class="cta" id="${action}" data-act="${action}">${text}${icon(symbol)}</button>`
const link = (action,text) => `<button data-act="${action}">${text}</button>`
const voice = (i,text) => `<button class="voice" data-meet="${i}">${portrait(i)}<span><b>${team[i].name}</b>${text}</span>${icon('arrow')}</button>`
const radio = (name,i,selected,symbol,title,detail='') => `<label class="option"><span class="stamp">${icon(symbol)}</span><span>${title}${detail?`<small>${detail}</small>`:''}</span><input type="radio" name="${name}" value="${i}" ${i===selected?'checked':''}></label>`

function setup() {
  return `${heading('Interactive prototype','Pick a sample goal')}
    <p class="lead">You lead the way through Cloud Valley. Hare has the plan. Turtle has the compass. Finish a step to build on your island.</p>
    <fieldset class="choices" aria-labelledby="title">${goals.map((g,i)=>radio('goal',i,choice,g.icon,g.name,g.obstacle)).join('')}</fieldset>
    ${primary('build','Build my path')}
    <button class="meet" data-meet="1"><span class="faces">${team.map((_,i)=>portrait(i)).join('')}</span>Chat with the crew</button>
    <p class="fine">Simulated conversations · No live AI or account</p>`
}

function routeList() {
  return path.steps.map(s=>`<li><button class="entry tone${s.i+1}" data-step="${s.i}" aria-current="${s.i===path.next?'step':'false'}">
    <span class="stamp">${s.done?icon('check'):s.i+1}</span>
    <span class="copy">${s.title}<span class="hint">${s.done?'Saved · ':''}${s.day} · ${s.minutes} min · ${s.place}</span></span>
    ${icon(s.done?'pen':'arrow')}</button></li>`).join('')
}

function route() {
  const complete=path.next<0
  const name=complete?'Sample path complete':path.goal.name
  const receipt=undo ? `<div class="receipt row spread"><span class="row">${icon('check')}${undo.message}</span>${link('undo','Undo')}</div>` : ''
  const architect=choice===0?'Let’s practise for an interview before applying.':'Let’s make the trip easier to picture before you go.'
  return `${heading(`${path.goal.focus} · ${path.count} of 3`,name)}${receipt}
    ${complete?`<p class="lead">${path.goal.after}</p>`:!path.count?voice(1,architect):''}
    ${mode==='steps'?'':`<ol class="list" aria-label="Your sample milestones">${routeList()}</ol>`}
    ${complete?primary('take','Download sample plan','download'):primary('next',path.count?'Open next step':'Start first step')}
    <div class="under">${complete?link('restart','Try another goal'):link('week','See my sample week')}${mode==='world'?link('explore','Explore island'):''}</div>`
}

function task() {
  const s=path.steps[current]
  return `${heading(`Step ${current+1} · ${s.smaller?'Smaller step':s.place}`,s.title)}
    <p class="lead">${s.prompt}</p>
    <div class="support"><button data-meet="3">${portrait(3)}${s.day} · ${s.minutes} min</button><button data-meet="2">${portrait(2)}Get a tip</button></div>
    <fieldset class="choices" aria-labelledby="title">${s.options.map(([symbol,text],i)=>radio('pick',i,draft,symbol,text)).join('')}</fieldset>
    <p id="required" class="failure" role="alert" hidden>Pick an option first. Nothing has changed.</p>
    ${primary('save',s.done?'Keep this choice':['Save & build','Build the bridge','Light the beacon'][current])}
    <div class="under">${s.done?'':link('adjust',s.smaller?'See original step':'Make it easier')}${link('pause','Not today')}${link('path','My path')}</div>`
}

function adjust() {
  const s=path.steps[current], original=path.goal.milestones[current], proposed=s.smaller?original:s.shorter
  return `${heading('Simulated check-in','Change this step?')}
    ${voice(4,feedback)}
    ${voice(5,`Try “${proposed.title}”. ${proposed.prompt}`)}
    <p class="callout">${s.day} · ${s.minutes} min → <b>${proposed.minutes} min</b>. Your saved steps stay the same.</p>
    ${primary('accept',s.smaller?'Restore original step':'Use smaller step')}
    <div class="under">${link('keep','Keep my current step')}</div>`
}

function renderCard() {
  if(agent>=0) return conversation(agent,plan?(screen==='step'?'Back to step':screen==='adjust'?'Back to check-in':'Back to path'):'Back to goals')
  if(paused) return `${heading('On pause','Take a break')}<p>You won’t lose your work. Come back when you’re ready.</p>${primary('resume','Resume my step')}`
  if(screen==='goal') return setup()
  if(screen==='step') return task()
  if(screen==='adjust') return adjust()
  return route()
}

function refreshArtwork(animate) {
  for(const site of all('[data-site]')) {
    const slot=site.dataset.site
    const show=site.dataset.value.split(',').includes(path.buildings[slot] || '')
    site.style.display=show?'':'none'
    site.classList.toggle('reveal',show && mode==='island' && animate===slot && !site.parentElement.hasAttribute('data-site'))
  }
  $('stripe').setAttribute('fill',path.buildings.question==='tour'?'#225992':'#e15943')
  $('eyes').style.display=paused?'none':''
  $('sleep').style.display=paused?'':'none'
  $('guideMap').style.display=plan?'':'none'
  $('raft').style.display=company?'':'none'
  const [x,y]=company?[676,550]:!plan?[366,462]:[[352,466],[438,417],[746,329]][current]
  $('guide').style.transform=`translate(${x}px, ${y}px) scale(${company ? .59 : .8})`
  for(const s of path.steps) for(const button of [pins[s.i],stops[s.i]]) {
    button.hidden=!plan || paused || agent>=0
    button.dataset.label=s.title
    button.dataset.built=button.hasAttribute('data-pin')?(s.done?'yes':'no'):String(s.done)
    button.firstElementChild.innerHTML=s.done?icon('check'):String(s.i+1)
    button.setAttribute('aria-current',s.i===current?'step':'false')
    button.setAttribute('aria-label',`${s.i+1}. ${s.done?'Review: ':''}${s.title}`)
  }
}

function draw({animate='',focus=false,notice=''}={}) {
  const spatial=mode==='world', list=mode==='steps'
  page.classList.toggle('plain',list)
  page.classList.toggle('spatial',spatial)
  page.classList.toggle('sheet-open',spatial && open)
  page.classList.toggle('meeting',agent>=0)
  stage.hidden=!spatial
  illustrated.hidden=spatial
  sheet.hidden=spatial && !open
  $('map').hidden=list
  $('listView').hidden=!list
  $('listView').innerHTML=plan?routeList():''
  $('world-title').textContent=plan?path.goal.name:'Explore Cloud Valley'
  $('world-kicker').textContent=plan?`${path.goal.island} · ${path.count} of 3`:'Hurtle · Agent demo'
  $('isle-name').querySelector('strong').textContent=plan?path.goal.island:'Hurtle'
  $('demo-tag').textContent=company?'Simulated company':'Simulated agents'
  $('context').textContent=`Simulated agents · No live AI or account · ${keepInTab?'Sample choices stay in this tab.':'Choices last until reload.'}`
  for(const button of all('[data-mode]')) button.setAttribute('aria-pressed',String(button.dataset.mode===mode))
  $('walk').disabled=paused
  $('crew').setAttribute('aria-pressed',String(agent>=0))
  $('company').hidden=paused || !plan
  $('company').setAttribute('aria-pressed',String(company))
  $('companyLabel').textContent=company?'Leave preview':'Quiet company'
  $('company').setAttribute('aria-label',company?'Leave quiet company':'Try quiet company (simulation)')
  $('company').title=company?'Leave quiet company':'Quiet company · simulation'
  $('reset').hidden=!plan
  $('objective').hidden=open
  $('objective').setAttribute('aria-expanded',String(open))
  $('tally').textContent=plan?`${path.count} / 3`:''
  $('objective').querySelector('.kicker span').textContent=plan?path.goal.name:'Hurtle · Prototype'
  $('next-title').textContent=paused?'Resume my step':!plan?'Pick a sample goal':path.next<0?'My sample plan':path.steps[path.next].title
  panel.innerHTML=renderCard()+'<p id="problem" class="failure" role="alert" tabindex="-1" hidden></p>'
  if(agent>=0) showChat({agent,path,current,feedback,started:!!plan,paused,act,meet,redraw:draw,
    resizeStep() {
      const light=[...plan.light]
      light[current]=!light[current]
      if(!save({...plan,light})) return false
      draft=null; undo=null; feedback=''
      if(screen==='adjust') screen='step'
      return true
    }})
  if(!keepInTab) panel.insertAdjacentHTML('beforeend','<p class="fine">Choices last until reload.</p>')
  sheet.scrollTop=0
  refreshArtwork(animate)
  if(world) {
    world.feature(spatial?agent:-1)
    if(!spatial) world.visit.clear()
    world.update({answers:path.buildings,paused,company,hasPlan:!!plan,blooms:plan?path.count:0},spatial,!!animate)
    layout()
  }
  $('notice').textContent=notice
  if(focus && !sheet.hidden) {
    ;($('say') || $('title')).focus({preventScroll:true})
    if(!spatial && $('title').getBoundingClientRect().bottom>innerHeight) panel.scrollIntoView({block:'start'})
  }
}

function show(screenName,notice='',animate='') {
  screen=screenName
  open=true
  agent=-1
  hint('')
  draw({focus:true,notice,animate})
}
function visit(i) {
  world?.stop()
  if(!open) backTo=Number.isInteger(i)?pins[i]:$('objective')
  if(world?.following || world?.scale!==1) world?.setFollow(false)
  if(!plan) return show('goal')
  if(paused) return show(screen)
  const index=Number.isInteger(i)?i:path.next
  if(index<0) return show('path')
  current=index
  draft=plan.picks[current]
  show('step')
}
function close() {
  world?.stop()
  agent=-1
  open=false
  hint('')
  draw()
  const target=backTo && !backTo.hidden?backTo:$('objective')
  target.focus({preventScroll:true})
  backTo=null
}
function meet(i) {
  world?.stop()
  hint('')
  agent=i
  open=true
  draw({focus:true})
}
function changeMode(next) {
  if(next==='world' && !world) return
  mode=next
  world?.stop()
  hint('')
  if(next!=='world') open=true
  draw()
}

function download() {
  if(!plan || path.next>=0) return
  const text=[`Hurtle · ${path.goal.name} (sample plan)`,path.goal.focus,'',
    ...path.steps.map(s=>`${s.day} · ${s.minutes} min · ${s.title}\r\n${s.result}`),'',path.goal.after,
    'Prototype with simulated agents. No real calendar or account was changed.'].join('\r\n')
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}))
  link.download=choice===0?'Hurtle-interview-sample.txt':'Hurtle-campus-sample.txt'
  link.click()
  URL.revokeObjectURL(link.href)
}

function confirm(reset) {
  world?.stop()
  const dialog=$('dialog')
  dialog.innerHTML=`<div class="badge">${icon(reset?'reset':'people')}</div>
    <h3 id="dialogTitle">${reset?'Try another goal?':'Try quiet company?'}</h3>
    <p id="description">${reset?'Restarting clears only this sample path in this tab. Your real plan won’t change.':'Read with a fox at the cloud lookout. This is a simulation. No other people, camera or microphone are connected.'}</p>
    <button class="cta" id="confirm">${reset?'Restart demo':'Try simulation'}</button><div class="under"><button id="cancel" autofocus>Cancel</button></div>`
  $('cancel').onclick=()=>dialog.close()
  $('confirm').onclick=()=>{
    dialog.close()
    if(reset) {
      if(!save(null)) { if(mode==='world' && !open) hint('Could not clear the sample. Your path is unchanged.'); return }
      resetChats()
      undo=null; draft=null; current=0; paused=false; company=false; feedback=''; backTo=null
      show('goal','Demo reset.')
      world?.reset()
    } else {
      company=true; agent=-1
      if(mode==='world') open=false
      draw({notice:'Simulated quiet company. No one else is connected.'})
    }
  }
  dialog.showModal()
}

function act(action) {
  switch(action) {
    case 'build':
      if(!save(blank(choice))) return
      current=0
      return show('path','Three sample milestones. No steps completed yet.')
    case 'path':
      current=path.next<0?2:path.next
      return show('path')
    case 'next': return visit(path.next)
    case 'week': return meet(3)
    case 'explore': return close()
    case 'back': return show(screen)
    case 'save': {
      if(draft===null) {
        $('required').hidden=false
        panel.querySelector('input')?.focus()
        return
      }
      if(draft===plan.picks[current]) return act('path')
      const before=plan, picks=[...plan.picks], slot=['start','route','question'][current]
      picks[current]=draft
      if(!save({...plan,picks})) return
      const message=`${path.steps[current].place} ${before.picks[current]===null?'built':'updated'}`
      undo={before,current,message}
      current=path.next<0?2:path.next
      return show('path',message,slot)
    }
    case 'undo':
      if(!undo || !save(undo.before)) return
      current=undo.current; draft=plan.picks[current]; undo=null
      return show('step','Last choice undone.')
    case 'adjust':
      feedback=plan.light[current]?'You asked to see the original version again.':`You asked for a smaller version of “${path.steps[current].title}”.`
      return show('adjust')
    case 'keep': return show('step','The path has not changed.')
    case 'accept': {
      const light=[...plan.light]
      light[current]=!light[current]
      if(!save({...plan,light})) return
      draft=null; undo=null
      return show('step','Updated this step and its sample time. No progress was awarded.')
    }
    case 'pause':
      paused=true; company=false
      return show('step','Paused. Your work stays on the island.')
    case 'resume':
      paused=false
      return show('step')
    case 'restart': return confirm(true)
    case 'take': return download()
  }
}
panel.onchange=event=>{
  const input=event.target
  if(input.name==='goal') {
    if(choice!==Number(input.value)) resetChats()
    choice=Number(input.value)
    path=pathFor(blank(choice))
  } else if(input.name==='pick') {
    draft=Number(input.value)
    $('required').hidden=true
  }
}
document.querySelector('main').addEventListener('click',event=>{
  const button=event.target.closest('button')
  if(!button) return
  const {act:action,meet:bot,index,pin,step}=button.dataset
  if(bot!==undefined) meet(Number(bot))
  else if((index ?? pin ?? step)!==undefined) visit(Number(index ?? pin ?? step))
  else if(action) act(action)
})
for(const b of all('[data-mode]')) b.onclick=()=>changeMode(b.dataset.mode)
$('crew').onclick=()=>agent<0?meet(1):show(screen)
$('company').onclick=()=>{
  if(!company) return confirm(false)
  company=false
  draw({notice:'Left the simulated session.'})
}
$('reset').onclick=()=>confirm(true)
$('fold').onclick=close
$('objective').onclick=()=>visit()
window.addEventListener('keydown',e=>{
  if(e.key==='Escape' && !document.querySelector('dialog[open]') && agent>=0) {
    e.preventDefault(); e.stopImmediatePropagation(); show(screen)
  }
})

// Keep the island and the three button targets within the space the open card leaves.
function layout() {
  if(!world || mode!=='world') return
  const rect=stage.getBoundingClientRect(), y=Math.ceil(top.getBoundingClientRect().bottom-rect.top)
  if(page.style.getPropertyValue('--above')!==`${y}px`) page.style.setProperty('--above',`${y}px`)
  const deck=$('deck').getBoundingClientRect()
  let x=8, bottom=deck.height?deck.top-rect.top-6:rect.height-8
  if(open) {
    const card=sheet.getBoundingClientRect()
    if(card.width>rect.width*.56 || getComputedStyle(sheet).transform!=='none') bottom=card.top-rect.top-7
    else x=card.right-rect.left+10
  }
  frame={x,y,w:Math.max(1,rect.width-x-8),h:Math.max(1,bottom-y)}
  world.resize(Math.round(rect.width),Math.round(rect.height),frame)
}
function locate(points) {
  if(!frame || mode!=='world') return
  const used=[]
  for(const i of [current,...[0,1,2].filter(n=>n!==current)]) {
    const p=points[i], pin=pins[i]
    pin.hidden=true
    if(!plan || agent>=0 || paused || world.following || p.behind) continue
    const positions=[]
    for(const a of [p.x,...used.flatMap(u=>[u.x+51,u.x-51])]) {
      for(const b of [p.y,...used.flatMap(u=>[u.y-51,u.y+51])]) {
        const x=clamp(a,frame.x+24,frame.x+frame.w-24), y=clamp(b,frame.y+48,frame.y+frame.h-5)
        if(used.some(q=>Math.abs(x-q.x)<49 && Math.abs(y-q.y)<49)) continue
        if(Math.abs(x-p.x)>48 || Math.abs(y-p.y)>65) continue
        positions.push({x,y,cost:Math.abs(x-p.x)*1.3+Math.abs(y-p.y)})
      }
    }
    if(!positions.length) continue
    const pos=positions.sort((a,b)=>a.cost-b.cost)[0]
    pin.hidden=false
    pin.style.left=`${pos.x}px`; pin.style.top=`${pos.y}px`
    used.push(pos)
  }
}
function hint(text) {
  clearTimeout(hintTimer)
  $('hint').hidden=!text
  $('hint').textContent=text
  if(text) hintTimer=setTimeout(()=>hint(''),4500)
}
function follow(on) {
  const button=$('walk')
  button.setAttribute('aria-pressed',String(on))
  button.querySelector('span').textContent=on?'Overview':'Walk'
  button.title=on?'Show the whole island':'Walk with Hare and Turtle'
  $('guide-line').textContent=on?'W A S D or tap a path to walk':'Drag to orbit  ·  Tap a path to walk'
  hint('')
}
function stopRendering() {
  listeners?.abort()
  resizeObserver?.disconnect()
  clearTimeout(hintTimer)
  const previous=world
  world=null
  previous?.dispose()
}
function fallback() {
  stopRendering()
  $('space').hidden=true
  $('unavailable').hidden=false
  if(mode!=='steps') mode='island'
  open=true
  draw({notice:'Switched to the illustrated planner.'})
}
function init() {
  const gl=canvas.getContext('webgl2',{antialias:true,alpha:false,powerPreference:'default'})
  if(!gl) return fallback()
  listeners=new AbortController()
  const ui={onVisit:visit,onPins:locate,onFollow:follow,meet,onError:fallback,hello:$('wave'),
    onHelp:text=>hint(text.startsWith('Save your route')?'Finish step 2 to build the bridge.':text),
    close,isOpen:()=>open}
  world=new CrewCove(canvas,gl,ui)
  controls(world,ui,listeners.signal)
  canvas.addEventListener('webglcontextlost',fallback,{signal:listeners.signal})
  $('centre').onclick=()=>world.setFollow(false)
  $('in').onclick=()=>world.zoom(1.21)
  $('out').onclick=()=>world.zoom(1/1.21)
  $('walk').onclick=()=>{
    if(open) close()
    world.setFollow(!world.following)
    canvas.focus({preventScroll:true})
  }
  $('how').onclick=()=>{world.stop(); $('guide-dialog').showModal()}
  resizeObserver=new ResizeObserver(layout)
  for(const el of [stage,top,$('deck'),sheet]) resizeObserver.observe(el)
  window.addEventListener('pagehide',e=>e.persisted?world?.stop():stopRendering())
  window.addEventListener('pageshow',layout)
  mode='world'
  draw()
}
try { init() } catch { fallback() }