import {portrait,team} from '../../lib/island/team.js'
import {requestFor,journalText,scheduleDraft,openSlot} from '../../lib/island/requests.js'
import {report} from './plans.js'

// Fictional walkthrough only. None of this state is part of the sample plan,
// sessionStorage, the download, or a request to an account.
let threads, agenda, entries
export function resetChats() {
  threads=team.map(()=>({turns:[],input:'',draft:null}))
  agenda=[]; entries=[]
}
resetChats()
const $ = id => document.getElementById(id)
const button = (action,label) => `<button type="button" data-chat="${action}">${label}</button>`
const suggestions = [
  [['approach','Try another way'],['path','What’s first?']],
  [['path','Show my path'],['schedule','Plan a time']],
  [['tools','Show me a tip'],['path','Next step']],
  [['schedule','Schedule a task'],['agenda','My sample week']],
  [['journal','Write a journal entry'],['notes','Read my entries']],
  [['change','Change this step'],['approach','Another way']],
]

// This template has only hard-coded labels. All typed and saved text below
// goes into DOM text nodes or field values, never into the template.
export function conversation(i,back) {
  const who=team[i]
  return `<div class="row chat-head">${portrait(i)}<div><h2 id="title" tabindex="-1">${who.name}</h2><p class="role">${who.job}</p></div></div>
    <p class="demo-only">Scripted chat · Sample changes only. Text clears on reload.</p>
    <div id="talk" role="log" tabindex="0" aria-label="Chat with ${who.name}" aria-live="polite"><p class="report" id="hello"></p></div>
    <div id="options" class="chat-options"></div>
    <form id="reply"><input type="text" aria-label="Write to ${who.name}" placeholder="Ask ${who.name}…" maxlength="1000" id="say" autocomplete="off" required><button type="submit">Send</button></form>
    <div id="preview"></div>
    <div class="roster" role="group" aria-label="Chat with another robot">${team.map((member,n)=>
      `<button type="button" data-meet="${n}" aria-pressed="${n===i}">${portrait(n)}<span>${member.name}</span></button>`).join('')}</div>
    <div class="under"><button id="back" data-act="back">${back}</button></div>`
}

export function showChat({agent,path,current,feedback,started,paused,act,redraw,resizeStep}) {
  const thread=threads[agent], who=team[agent], step=path.steps[current]
  const hello=report(agent,path,current,feedback,started)
  const og=path.goal.milestones[current]
  const proposal=step.smaller?og:step.shorter
  const talk=$('talk'), options=$('options'), say=$('say'), preview=$('preview')
  $('hello').textContent=`Hi! I’m ${who.name}. ${hello}`
  const line=(user,text)=>{
    const el=document.createElement('p')
    el.textContent=text
    el.className=user?'mine':'theirs'
    el.setAttribute('aria-label',`${user?'You':who.name}: ${text}`)
    talk.append(el)
    talk.scrollTop=talk.scrollHeight
  }
  for(const t of thread.turns) line(t.user,t.text)
  const tell=(user,text)=>{
    thread.turns.push({user,text}); line(user,text)
    if(thread.turns.length>40) { thread.turns.shift(); talk.children[1].remove() }
  }
  say.value=thread.input
  say.oninput=()=>{thread.input=say.value}
  const prompt=(items=suggestions[agent])=>{
    options.innerHTML=items.map(([action,text])=>button(action,text)).join('')
  }
  prompt()
  function edit(draft) {
    thread.draft=draft
    $('reply').hidden=options.hidden=!!draft
    preview.replaceChildren()
    if(!draft) { say.focus(); return }
    const time=draft.kind==='schedule'
    preview.innerHTML=`<form id="sample-save">
      ${time?`<label>Task<input name="name" required maxlength="200"></label><label>Once, on<input type="date" name="date" required></label>
        <label>Local time<input type="time" name="time" required></label><label>Minutes<input type="number" name="minutes" min="1" max="1440" required></label>`:
        '<label>Sample journal entry<textarea name="text" maxlength="1000" rows="3" required></textarea></label>'}
      <button class="cta" type="submit">${time?'Add to sample week':'Keep sample entry'}</button>${button('cancel','Cancel')}
    </form>`
    const form=$('sample-save')
    for(const f of form.querySelectorAll('input,textarea')) {
      f.value=draft[f.name]
      f.oninput=()=>{draft[f.name]=f.value;f.setCustomValidity('')}
    }
    form.onsubmit=e=>{
      e.preventDefault()
      const field=form.querySelector('input,textarea')
      if(!field.value.trim()) {field.setCustomValidity('Write something first.');field.reportValidity();return}
      if(time) {
        const item=`${draft.date} · ${draft.time} · ${draft.minutes} min — ${draft.name.trim()}`
        const [h,m]=draft.time.split(':').map(Number),start=h*60+m
        if(!agenda.some(a=>a.item===item)) agenda.push({item,date:draft.date,start,end:start+Number(draft.minutes)})
        tell(false,`In the sample week: ${item}`)
      } else {
        entries.push(draft.text.trim()); tell(false,'Kept in the sample journal until reload. Observer can show it to you.')
      }
      edit(null); prompt()
    }
  }
  if(thread.draft) edit(thread.draft)
  function answer(action,text='') {
    const tip=report(0,path,current,feedback,started)
    const next=path.steps[path.next]
    prompt()
    switch(action) {
      case 'cancel': edit(null); return
      case 'build': return act('build')
      case 'step': return act('next')
      case 'accept':
        if(!started || step.done || paused || !resizeStep()) return
        thread.turns.push({user:false,text:`Changed to “${proposal.title}” · ${proposal.minutes} min. No step was marked done.`})
        redraw({focus:true});return
      case 'schedule': {
        const now=new Date(), draft=scheduleDraft(text,step.title,now)
        if(draft.freeTime && draft.date && !draft.time && draft.minutes) {
          const gap=openSlot(draft.date,Number(draft.minutes),agenda,now)
          Object.assign(draft,gap)
          tell(false,'Sample week only, not your calendar. '+(gap.slot==='tomorrow'?'How about tomorrow instead?':gap.slot==='full'?'No gap found. Try a different date.':'Would this time work?'))
        } else tell(false,draft.repeats?'This demo adds one date at a time. Pick a date.':draft.ambiguous?'Check AM or PM before adding this once.':'What time would work? Check this one-off task first.')
        edit({kind:action,...draft});break
      }
      case 'tasks':
      case 'agenda': tell(false,[report(3,path,current,feedback,started),...agenda.map(a=>a.item)].join('\n'));break
      case 'private': tell(false,'Nothing saved.');break
      case 'observe': tell(false,entries.length?'In this sample, only you can read your entries. Try looking for one thing that helped or got in the way.':'There’s no sample entry yet. This walkthrough can’t access your personal journal.');break
      case 'journal': tell(false,'Only the words in this box go in the sample journal.'); edit({kind:action,text:journalText(text)});break
      case 'notes': tell(false,entries.length?entries.join('\n\n'):'No sample entries yet.');break
      case 'change':
        if(!started || paused || step.done) {tell(false,!started?'Build the sample path first.':paused?'Resume your path before changing a step.':'That step is finished. Your work stays on the island.');break}
        tell(false,`Try “${proposal.title}” instead? ${proposal.prompt} ${step.minutes} → ${proposal.minutes} min.`)
        prompt([['accept',step.smaller?'Use original':'Use smaller step'],['cancel','Keep this step']]);break
      case 'approach': tell(false,agent===0?`Here’s another way: ${step.tool}`:tip);break
      case 'tools': tell(false,agent===2?`For “${step.title}”: ${step.prompt}`:step.tool);break
      case 'undo': tell(false,'Use Undo beside the last build on your path.');break
      case 'goal': case 'finish': case 'path':
        if(!next) {tell(false,path.goal.after);break}
        tell(false,`${!started?'In this example, start with':'Next up:'} “${next.title}”. ${next.prompt}`)
        if(!paused) prompt([started?['step','Try this step']:['build','Build sample path'],['schedule','Choose a time']]);break
      default:
        if(/^(hi|hey|hello)\b/i.test(text)) tell(false,`Hi! We’re working on “${path.goal.name}”. ${who.job} with me, or try one of the choices below.`)
        else if(/nervous|anxious|worried|overwhelmed|hard|stuck|tired/i.test(text)) {
          tell(false,`We can take this slowly. ${tip}`); prompt([['change','Make it easier'],['journal','Write it down']])
        } else if(agent===4) {tell(false,'Would you like to keep that thought, or give yourself a smaller step?');prompt([['journal','Write it down'],['change','Try less']])}
        else answer(['approach','path','tools','agenda','journal','change'][agent])
    }
    const focus=preview.querySelector('input,textarea') || say
    if(focus.isConnected) focus.focus()
  }
  $('reply').onsubmit=e=>{
    e.preventDefault()
    const text=say.value.trim()
    if(!text) return
    const action=requestFor(text,who.id)
    thread.input=say.value=''
    tell(true,action==='journal'?'Draft a journal entry':action==='private'?'Keep this private':text)
    answer(action,text)
  }
  for(const el of [options,preview]) el.onclick=e=>{
    const b=e.target.closest('[data-chat]')
    if(!b) return
    if(b.dataset.chat!=='cancel') tell(true,b.textContent)
    answer(b.dataset.chat)
  }
}