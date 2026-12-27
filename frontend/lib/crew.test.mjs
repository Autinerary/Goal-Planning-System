// Synthetic plan, calendar and note receipts only. No network, storage or AI.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { readFileSync } from 'node:fs'
import { team, planCrew, portrait } from './island/team.js'
import { requestFor, scheduleDraft, journalText } from './island/requests.js'

register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(s, c, next) {
    if (s === './supabase/client') return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(
      'export const createClient = () => ({ auth: { getSession: async () => ({ data: { session: null } }) } })') }
    try { return await next(s, c) } catch (e) {
      if (s.startsWith('.') && !/\\.[a-z]+$/.test(s)) return next(s + '.ts', c)
      throw e
    }
  }`))
const { earned, islandPlan } = await import('./islandPlan.ts')
const { ISLAND_AGENTS } = await import('./island/agents.ts')
const { saveDraft, calendarRow, noteDraft, readList, smallerStep } = await import('./crewActions.ts')
const { appendTurns, question, replyTo, localSuggestion, engineerStep } = await import('./crewReply.ts')
const { readCompletedMilestoneIds } = await import('./raceProgress.ts')
const { withoutHiddenGoals } = await import('./hiddenGoals.ts')
const { aboutAnswer } = await import('./aiSafety.ts')
const { planTaskLists } = await import('./taskDay.ts')
const { doneThisWeek, tickPlanTask } = await import('./planTaskDone.ts')
const now = new Date(2026, 11, 23, 23, 40)
const sample = { id: 'a/b ?#1', goal: 'Study', name: 'Practise', description: 'Before lunch', tasks: [{ name: 'Read once' }], tools: [{ name: 'Timer' }] }
const row = (task, status = 200) => Response.json(task, { status })

test('artwork and instructions use semantic identity, not planning order', () => {
  const { agents } = JSON.parse(readFileSync(new URL('./built-in-agents.json', import.meta.url)))
  assert.equal(team.length, 6)
  assert.deepEqual(ISLAND_AGENTS.map(a => [a.key, a.name, a.paint]), team.map(b => [b.id, b.name, b.paint]),
    'Races map and Walk must open the same characters as Path and the offline demo')
  assert.deepEqual(planCrew.map(b => [b.id, b.number]), agents.map(a => [a.id, a.number]))
  assert.equal(new Set(team.map((_, i) => portrait(i))).size, 6)
  for (const b of team) {
    const req = question(b.id, [
      { role: 'assistant', content: 'local receipt' }, { role: 'user', content: 'private draft' },
      { role: 'user', content: 'An idea?', conversational: true },
    ], sample.goal, sample)
    assert.equal(req.agent.name, b.name)
    assert.equal(req.agent.purpose, b.job)
    assert.deepEqual(req.messages, [{ role: 'user', content: 'An idea?' }])
    assert.doesNotMatch(JSON.stringify(req), /private draft|local receipt|Before lunch/)
    assert.equal(req.context.includes('Timer'), false, 'even Scout uses server-checked listings, not raw saved names')
  }
})

test('any robot can follow the chat to a lookup, without a word of it reaching a model', () => {
  const turns = [
    { role: 'user', content: 'Find free ADHD support for my private situation.', conversational: false },
    { role: 'assistant', content: 'Please name a city.', sources: [], conversational: false },
    { role: 'user', content: 'Lagos, Nigeria', conversational: true },
  ]
  const asked = 'Find free ADHD support for my private situation.'
  for (const robot of ['tool_recommendation', 'path_planning']) {
    const request = question(robot, turns)
    assert.deepEqual(request.lookup, { earlier: [asked], afterLookup: true })
    assert.deepEqual(request.messages, [{role: 'user', content: 'Lagos, Nigeria'}], 'the model gets only the new question')
  }
  // Commands, drafts and receipts were never chat, and an urgent message is left out.
  const others = [{ role: 'user', content: 'Put practice on Friday' }, { role: 'assistant', content: 'Saved.' }, { role: 'user', content: 'urgent', care: true, conversational: false }]
  assert.deepEqual(question('path_planning', [...others, ...turns]).lookup.earlier, [asked])
  assert.equal(question('path_planning', [...turns, ...others]).lookup, undefined)
  turns[1].sources = undefined
  assert.equal(question('tool_recommendation', turns).lookup.afterLookup, false)
})

test('retiring old turns preserves the position of the pending care card, even on a failed reply', () => {
  const turn = { role: 'user', content: 'Same words', care: true }
  const answer = { role: 'assistant', content: 'A response' }
  for (const size of [0, 39, 40]) {
    const thread = { firstTurn: 17, messages: Array.from({ length: size }, () => ({ ...turn })) }
    const pendingKey = thread.firstTurn + size
    for (const added of [[turn, answer], [{ ...answer, care: true }]]) {
      const after = appendTurns(thread, added)
      assert.equal(after.messages.length, Math.min(40, size + added.length))
      assert.equal(after.messages[pendingKey - after.firstTurn], added[0])
      assert.equal(after.firstTurn + after.messages.length, pendingKey + added.length)
      if (size) assert.equal(after.messages[0], thread.messages[after.firstTurn - thread.firstTurn])
    }
  }
})

test('commands distinguish private notes, plan tasks, milestones and conversation', () => {
  for (const [text, intent] of [
    ['What do you notice in my latest journal entry?', 'observe'], ['Can you summarize my journal?', 'observe'],
    ['Do not read my journal', 'private'], ['Journal: What day is it?', 'journal'],
    ['Add to my journal: hello', 'journal'], ['Put this in my journal', 'journal'], ['Read my notes', 'notes'],
    ['Don’t save this in my journal: hello', 'private'], ['Make it easier', 'change'], ['I did it!', 'finish'],
    ['Keep this private: hello', 'private'], ['Please do not save a note: hello', 'private'],
    ['Please write a private note for myself: hello', 'journal'], ['Read my journal', 'notes'],
    ['Would you please show my notes?', 'notes'], ['Reopen this task', 'tasks'],
    ['Mark this step complete', 'finish'], ['Undo', 'undo'], ['Show my tasks', 'tasks'], ['Show my week', 'agenda'],
    ['What can help me with this?', 'tools'], ['Add a goal: driving', 'goal'], ['What’s next?', 'path'],
    ['I didn’t finish', 'talk'], ['Please do not schedule this tomorrow', 'talk'], ['I am done talking', 'talk'],
    ['I was too overwhelmed to finish today.', 'talk'], ['How can I fit breaks into my schedule?', 'talk'],
    ['Today was hard.', 'talk'], ['My book was useful.', 'talk'],
    ['How do I use those tools?', 'talk'], ['Yesterday was too much.', 'talk'],
    ['This feels like too much. Can we make it easier?', 'change'],
  ]) assert.equal(requestFor(text, 'reflection_analysis'), intent, text)
  assert.equal(requestFor('Tomorrow at 10', 'calendar_optimization'), 'schedule')
  assert.equal(requestFor('Journal: Schedule Saturday from 9:00 to 10:00 AM', 'calendar_optimization'), 'journal')
  assert.equal(requestFor('Feels too big', 'adaptation'), 'change')
  assert.equal(requestFor('Don’t make it smaller', 'adaptation'), 'talk')
  assert.equal(requestFor('Journal: This step feels too big', 'adaptation'), 'journal')
  assert.equal(requestFor('Today was hard.', 'calendar_optimization'), 'talk')
  assert.equal(requestFor('Could we talk about tomorrow?', 'calendar_optimization'), 'talk')
  assert.equal(journalText('Put my thought in my journal'), 'my thought')
  assert.equal(journalText('Please write a private note for myself: hello'), 'hello')
})

test('private prefixes, self notes and negative instructions stay local for every robot', () => {
  const withheld = ['Private: sample', 'Private — sample', 'This is private: sample', 'This is private. Sample',
    'Please keep this private.', 'Please don’t save this note.', 'Do not write this in my diary.',
    'Don’t write this down: sample', 'Do not share this with anyone.', 'Please do not send this to AI.']
  const drafts = ['Note to myself: sample', 'Notes for me: sample', 'Note to self — sample',
    'Write a private note for me: sample', 'Quick note: sample', 'Diary entry: sample']
  for (const bot of team) {
    for (const input of withheld) assert.equal(requestFor(input, bot.id), 'private', input)
    for (const input of drafts) {
      assert.equal(requestFor(input, bot.id), 'journal', input)
      assert.equal(journalText(input), 'sample', input)
    }
    assert.equal(requestFor('Journal: I didn’t finish today.', bot.id), 'journal')
    for (const body of ['private-sector interviews', 'Keep my details private', 'Private: try again']) {
      for (const prefix of ['Journal: ', 'Please write a private note for myself: ']) {
        assert.equal(requestFor(prefix + body, bot.id), 'journal', prefix + body)
        assert.equal(noteDraft(prefix + body).text, body)
      }
    }
    assert.equal(requestFor('Journal: do not save this.', bot.id), 'private')
    assert.equal(requestFor('Read my notes', bot.id), 'notes')
    assert.equal(requestFor('How do I take better notes?', bot.id), 'talk')
    assert.equal(requestFor('Please don’t schedule this.', bot.id), 'talk')
  }
})

test('chat explanations omit technical names and preserve safety facts', () => {
  const source = { model: 'private-engine-01' }
  for (const [by, check] of [['device', /on your device/], ['rules', /safety rules/], ['unavailable', /couldn’t run/], ['openai', /checked for safety/], ['google', /checked for safety/]]) {
    const lines = aboutAnswer(source, { by, hidden: ['email'] }, 'chat').join(' ')
    assert.doesNotMatch(lines, /private-engine-01|model|embedding|openai|google|gemini/i)
    assert.match(lines, /Written by AI/)
    assert.match(lines, check)
    assert.match(lines, /email address was hidden/)
    assert.match(lines, /AI can be wrong/)
  }
  assert.match(aboutAnswer(source, null)[0], /private-engine-01/)
})

test('scheduled and step checklists share real task IDs for this week only', () => {
  const scheduled = { id: 'scheduled/1', milestoneId: 's', title: 'Start here', helperTricks: ['Find a book'] }
  const day = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][new Date().getDay()]
  const days = [{ name: 'Other', tasks: [{ id: 'b', name: 'Later' }] }, { name: day, tasks: [scheduled, { name: 'No saved ID' }] }]
  const plan = [{ id: 'plan', name: 'Plan task' }, { id: 'clouded', milestoneId: 'hidden', name: 'Not visible' }]
  const { today, week } = planTaskLists(days, plan, [scheduled, { id: 'small', name: 'Start small' }], new Set(['s']))
  assert.deepEqual(today, [{ id: scheduled.id, name: scheduled.title, helperTricks: scheduled.helperTricks }])
  assert.deepEqual(week.map(t => t.id), [scheduled.id, 'small', 'b', 'plan'])
  assert.equal(planTaskLists([], plan).today[0].id, 'plan')
  const tick = tickPlanTask({}, week[0].id, now)
  assert.ok(doneThisWeek(tick.planTaskDone, now).has(today[0].id))
  assert.equal(doneThisWeek(tick.planTaskDone, new Date(2026, 11, 30)).size, 0)
  assert.equal(tickPlanTask(tick, today[0].id, now).done, false)
})

const draft = (words) => ({ kind: 'schedule', id: 'same-draft', ...scheduleDraft(words, sample.name, now) })
const freeCall = 'Find me 30 free minutes today to call one support group'
test('a duration to call a group asks for time; a free group is still a service request', () => {
  for (const { id } of team) {
    assert.equal(requestFor(freeCall, id), 'schedule')
    assert.equal(requestFor('Can you find a free 20 minute slot tomorrow to phone a clinic?', id), 'schedule')
    assert.equal(requestFor('Find me a free support group today', id), 'talk')
    assert.equal(requestFor('Find a free 30 minute assessment', id), 'talk')
    assert.equal(requestFor('Don’t find me 30 free minutes today', id), 'talk')
    assert.equal(requestFor('Journal: ' + freeCall, id), 'journal')
  }
  const proposed = scheduleDraft(freeCall, sample.name, now, 'Try today at 9 AM for an hour.')
  assert.deepEqual([proposed.freeTime, proposed.date, proposed.time, proposed.name, proposed.minutes], [true, '2026-12-23', '', 'call one support group', '30'])
  const next = draft('Can you find a free 20 minute slot tomorrow to phone a clinic?')
  assert.deepEqual([next.name,next.date,next.minutes], ['phone a clinic','2026-12-24','20'])
})

test('propose a local gap around recurring, moved, dated and planned tasks; a proposal never writes or calls AI', async t => {
  const { proposeTime } = await import('./crewTime.ts')
  const at = new Date(2026,11,23,9,4)
  const proposed = scheduleDraft(freeCall, sample.name, at)
  let data = { owner:'me', tasks:[
    { client_id:'a', day:'Wednesday', time:'09:30', duration_minutes:30, scheduled_date:null },
    { client_id:'b', day:'Wednesday', time:'10:00', duration_minutes:30, scheduled_date:'2026-12-23' },
    { client_id:'c', day:'Wednesday', time:'11:00', duration_minutes:60, scheduled_date:null },
    { client_id:'c~2026-12-23', day:'Thursday', time:'11:00', duration_minutes:60, scheduled_date:'2026-12-24' },
  ] }
  const calls = []
  t.mock.method(globalThis,'fetch',async (url, init)=>{
    calls.push([url,init.method ?? 'GET',init.body]); return row(data)
  })
  const options = { owner:'me', signal:new AbortController().signal, timing:{ start:'morning', breaks:'none' },
    schedule:[{ day:'Wednesday', tasks:[{ id:'p1', name:'Appointment', startTime:'10:30', estimatedDuration:30 }] }] }
  const choice = await proposeTime(proposed,options,at)
  assert.deepEqual([choice.slot,choice.date,choice.time,choice.name,choice.minutes],['found','2026-12-23','11:00','call one support group','30'])
  const late = await proposeTime(proposed,options,now)
  assert.deepEqual([late.slot,late.date,late.time],['tomorrow','2026-12-24','09:00'])
  data.tasks = [{ client_id:'packed', time:'00:00', duration_minutes:1440, scheduled_date:'2026-12-23' },
    { client_id:'packed2', time:'00:00', duration_minutes:1440, scheduled_date:'2026-12-24' }]
  const full = await proposeTime(proposed,options,at)
  assert.deepEqual([full.slot,full.time],['full',''])
  for (data of [{owner:'different',tasks:[]},{owner:'me',tasks:[{}]},{owner:'me'}]) {
    const missing = await proposeTime(proposed,options,at)
    assert.deepEqual([missing.slot,missing.time],['unavailable',''])
  }
  assert.deepEqual(calls,Array(6).fill(['/api/me/calendar','GET',undefined]))
})

test('a gap respects overnight bookings and the movable plan hours shown in Calendar', async t => {
  const { proposeTime } = await import('./crewTime.ts')
  const at = new Date(2026,11,23,8,5)
  const values = scheduleDraft(freeCall,'',at)
  const tasks = [{client_id:'night', scheduled_date:'2026-12-22',time:'23:00:00',duration:'11 hr'}]
  t.mock.method(globalThis,'fetch', async url => row(url==='/api/me/calendar'?{owner:'me',tasks}:{owner:'me',progress:[]}))
  const options = {owner:'me',signal:new AbortController().signal,scenarios:{average_case:{days:[{
    date:'2026-12-23', tasks:[{ id:'read',name:'Read',adjustedDuration:60 }]
  }]}}}
  // Flexible plan task starts at 09:00 with a 15 minute buffer in the calendar.
  const proposed = await proposeTime(values,options,at)
  assert.equal(proposed.time,'10:00')
  assert.equal((await proposeTime(values,{...options,timing:{start:'morning',breaks:'none'}},at)).time,'11:00')
})

test('Timekeeper understands a local interval, not a task called to 10:00 AM', async t => {
  const words = 'Schedule Saturday from 9:00 to 10:00 AM'
  assert.equal(requestFor(words, 'calendar_optimization'), 'schedule')
  const date = '2026-12-26'
  const task=draft(words)
  assert.deepEqual(calendarRow(task), { name:sample.name, client_id:task.id, scheduled_date:date, day:'Saturday',
    time:'09:00',duration_minutes:60,duration:'60 min',priority:'medium',source:'You' })
  assert.equal(calendarRow({...task,...scheduleDraft(words,'',now)}),null)
  assert.equal(draft('Schedule reading pages 1–5 on Saturday from 9:00 to 10:00 AM').name,'reading pages 1–5')
  assert.equal(calendarRow(draft('Schedule Saturday from 9am to 10am or 11am to 12pm')),null)
  for(const [text,start,min] of [['9:30 to 10:15 PM','21:30',45],['1pm–2:30','13:00',90],['09:00-10:00','09:00',60],
    ['11:30 am to 12:15 pm','11:30',45],['12 to 1 pm','12:00',60],['14:45 until 16:00','14:45',75]]) {
    const r=calendarRow(draft('Schedule practice Saturday from '+text))
    assert.equal(r?.name,'practice',text); assert.equal(r.time,start);assert.equal(r.duration_minutes,min)
  }
  for(const text of ['10 to 9 am','9 to 10','12:30 pm to 12:30 pm','10:30 PM to 1 AM','13 to 14 PM','08:61 to 10:00',
    '9am to 10am for 20 min','9:00 AM to 10:00 AM at noon','8:30 AM to 10:00 AM UTC','9 AM to', '09:00 to 10:0']) {
    assert.equal(calendarRow(draft('Schedule Saturday from '+text)),null,text)
  }
  let writes=0
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    writes++;assert.equal(url,'/api/me/calendar');assert.equal(init.headers['x-hurtle-owner'],'a')
    return row({owner:'a',task:JSON.parse(init.body)})
  })
  assert.equal(writes,0);assert.equal((await saveDraft(task,undefined,'a')).calendar.durationMinutes,60);assert.equal(writes,1)
})

test('one-time appointments use a real local day, exact time and positive whole minutes', () => {
  const friday = draft('Put interview practice on Friday at 3')
  assert.equal(friday.ambiguous, true)
  assert.deepEqual(calendarRow(friday), { name: 'interview practice', client_id: 'same-draft', day: 'Friday', scheduled_date: '2026-12-25', time: '15:00', duration: '15 min', duration_minutes: 15, priority: 'medium', source: 'You' })
  const tuesday = draft('Schedule Art for Tuesday at 11:30am for 20 min')
  assert.equal(tuesday.date, '2026-12-29')
  assert.equal(tuesday.time, '11:30')
  assert.equal(tuesday.minutes, '20')
  assert.equal(draft('Schedule it tomorrow at 12am').name, sample.name)
  assert.equal(draft('Schedule it tomorrow at 12am').time, '00:00')
  assert.equal(draft('Schedule it tomorrow at noon').time, '12:00')
  assert.equal(draft('Schedule it tomorrow at 10').date, '2026-12-24')
  assert.equal(draft('Schedule it today at 10').date, '2026-12-23')
  for (const phrase of ['2026-02-30 at noon', 'Friday at 24:01', 'tomorrow at 12:82', 'Friday at 18pm', 'weekly on Tuesday at noon',
    'every Friday at 4', 'each Friday at 3', 'Friday at 1 for -20 min', 'Friday at 3 for 0 min', 'tomorrow at 10 for 25 hours',
    'Friday at 1 for 1 hour 20 min', 'today or tomorrow at 10', 'tomorrow', 'Friday at 3 for 4.2 minutes',
    'tomorrow at noon or at 2pm', 'tomorrow at 9am or midnight', 'Friday at noon or midnight', 'Tuesday at 9 or at 10']) {
    assert.equal(calendarRow(draft('Schedule art ' + phrase)), null, phrase)
  }
  for (const date of ['', '2026-01-32', '2026-12-25trash']) assert.equal(calendarRow({ ...friday, date }), null)
})

// Saturday, 26 December 2026, 8:30 PM.
const saturday = new Date(2026, 11, 26, 20, 30)
const asked = (words, answer) => {
  assert.equal(requestFor(words, 'calendar_optimization'), 'schedule', words)
  const { name, date, time, minutes } = scheduleDraft(words, sample.name, saturday, answer)
  return [name, date, time, minutes]
}
test('Timekeeper never fills in a time that has gone by when a later one was meant', () => {
  assert.deepEqual(asked('Schedule Saturday from 9:00 to 10:00 AM'), [sample.name, '2027-01-02', '09:00', '60'])
  assert.deepEqual(asked('Schedule Saturday at 9 PM'), [sample.name, '2026-12-26', '21:00', '15'])
  assert.deepEqual(asked('Schedule a walk today at 9'), ['a walk', '2026-12-26', '21:00', '15'])
  // Said exactly, so it stays, and the form says that it has passed.
  assert.deepEqual(asked('Schedule a walk today at 8 AM'), ['a walk', '2026-12-26', '08:00', '15'])
  const told = question('calendar_optimization', [], undefined, undefined, saturday).agent.instructions
  assert.match(told, /Saturday, December 26, 2026 at 8:30.*Never suggest a time before that/)
  assert.doesNotMatch(question('path_planning', [], undefined, undefined, saturday).agent.instructions, /2026/)
})

test('Timekeeper reads a written date', () => {
  assert.deepEqual(asked('Schedule the dentist on January 5 at 3pm'), ['the dentist', '2027-01-05', '15:00', '15'])
  assert.deepEqual(asked('Schedule Tuesday, 29 December at 10 AM'), [sample.name, '2026-12-29', '10:00', '15'])
  assert.deepEqual(asked('Book Sat Jan 2nd, 2027 from 1 to 2 PM'), [sample.name, '2027-01-02', '13:00', '60'])
  assert.deepEqual(asked('Schedule marathon 10 km on Friday at 7am'), ['marathon 10 km', '2027-01-01', '07:00', '15'])
  assert.deepEqual(asked('Schedule a call on February 30 at 3pm').slice(1), ['', '15:00', '15'])
})

test('“Book it” fills in the form from the time the Timekeeper suggested, and nothing else', () => {
  assert.deepEqual(asked('Book me in for Saturday at 9'), [sample.name, '2027-01-02', '09:00', '15'])
  const answer = 'Try Sunday from 10:00 to 10:45 AM, with a 15-minute buffer after. If that suits you, say “Book it”.'
  for (const words of ['Book it', 'Yes, please book it.', 'Great, let’s schedule that']) {
    assert.deepEqual(asked(words, answer), [sample.name, '2026-12-27', '10:00', '45'], words)
  }
  assert.deepEqual(asked('Book it at 11 AM instead', answer), [sample.name, '2026-12-27', '11:00', '45'])
  assert.deepEqual(asked('Book it', 'How about tomorrow between 2 and 3 PM?'), [sample.name, '2026-12-27', '14:00', '60'])
  assert.deepEqual(asked('Book it', 'Monday at 1:30 PM for half an hour works.'), [sample.name, '2026-12-28', '13:30', '30'])
  // A real answer, 27 December 2026. “Today” is why, not when.
  assert.deepEqual(asked('Book it', 'Since today is Saturday, the office isn’t open yet, so let’s aim for a weekday.\nTry Tuesday, December 29 from 10:00 AM to 10:30 AM for a 30-minute block.'), [sample.name, '2026-12-29', '10:00', '30'])
  assert.deepEqual(asked('Book it', 'It’s 8:30 PM on Saturday, so nothing is open now. Try Monday at 9:30 a.m. for 20 minutes.'), [sample.name, '2026-12-28', '09:30', '20'])
  assert.deepEqual(asked('Book it', 'Tomorrow is Sunday. A short block at 4:00 PM would work.'), [sample.name, '2026-12-27', '16:00', '15'])
  assert.deepEqual(asked('Book it', 'Tuesday, 2026-12-29 at 1 PM is free.'), [sample.name, '2026-12-29', '13:00', '15'])
  // 30 December is a Wednesday: which one was meant isn’t for us to say.
  assert.deepEqual(asked('Book it', 'Try Tuesday, December 30 at 10 AM.'), [sample.name, '', '', '15'])
  // Their own day and time win. A name in an answer is never used, and with no time suggested there is none.
  assert.deepEqual(asked('Book a call on Tuesday at 4 PM', answer), ['a call', '2026-12-29', '16:00', '15'])
  assert.deepEqual(asked('Book it', 'Schedule Pay Sam on Sunday at 10 AM'), [sample.name, '2026-12-27', '10:00', '15'])
  assert.deepEqual(asked('Book it', 'What day suits you?'), [sample.name, '', '', '15'])
  for (const words of ['Book club ideas?', 'Book recommendations please', 'Which book should I read?']) {
    assert.equal(requestFor(words, 'pattern_recognition'), 'talk', words)
  }
})

test('visible real steps, grouped goals, edited resources and progressive disclosure', () => {
  const steps = [sample, { ...sample, id: 'b', name: 'Visit', goal: 'Travel' }, { ...sample, id: 'c', name: 'Hidden', goal: 'Old' }]
  const plan = { userProfile: { goals: ['Study', 'Travel'], hiddenGoals: ['Old'] }, path: { milestones: steps },
    agentResponses: [{ agentId: 'path_planning', result: { milestones: steps } },
      { agentId: 'tool_recommendation', result: { recommendations: { [sample.id]: [{ id: 'r', name: 'Removed' }] } } }],
    toolEdits: { [sample.id]: { removed: ['r'], added: [{ id: 'manual', name: 'Notebook' }] } } }
  const result = islandPlan(withoutHiddenGoals(plan))
  assert.deepEqual(result.goals.map(g => g.name), ['Study', 'Travel'])
  assert.deepEqual(result.steps[0].tools.map(t => t.name), ['Notebook'])
  assert.equal(islandPlan({ userProfile: plan.userProfile, path: plan.path }).steps.length, 0)
  const old = islandPlan({ races: [{ id: 'race', name: 'Garden', milestones: [{ id: '1', name: 'Plant' }, { name: 'No ID' }] }] })
  assert.equal(old.goals[0].name, 'Garden')
  assert.equal(old.steps.length, 1)
  const many = { milestones: Array.from({ length: 64 }, (_, i) => ({ id: `step-${i}`, goal: 'Learn', dimension: i < 16 ? 'education' : 'workplace' })) }
  const locked = islandPlan(many).goals[0]
  assert.equal(locked.steps.length, 16)
  assert.equal(earned(locked, new Set()).total, 64)
  const goal = islandPlan(many, new Set(['step-0'])).goals[0]
  assert.equal(goal.steps.length, 64)
  assert.equal(earned(goal, null), null)
  const world = n => earned(goal, new Set(goal.steps.slice(0, n).map(s => s.id)))
  assert.equal(world(0).buildings.start, '')
  assert.equal(world(1).buildings.start, 'library')
  assert.equal(world(31).buildings.route, '')
  assert.equal(world(32).buildings.route, 'desk')
  assert.equal(world(63).next.id, 'step-63')
  assert.equal(world(64).buildings.question, 'break')
  assert.equal(earned(old.goals[0], new Set(['1'])).buildings.question, 'break')
  assert.equal(earned(result.goals[1], new Set([sample.id])).count, 0)
})

test('only a matching saved row counts, retries keep the draft ID; no calendar fallback to weekly', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, '/api/me/calendar')
    assert.equal(init.credentials, 'include')
    const task = JSON.parse(init.body)
    calls.push(task)
    if (calls.length === 1) throw Error('interrupted')
    return row({ task: calls.length === 2 ? { ...task, scheduled_date: null } : task })
  })
  const task = draft('Schedule reading tomorrow at 9')
  await assert.rejects(saveDraft({ ...task, date: '' }))
  assert.equal(calls.length, 0)
  await assert.rejects(saveDraft(task))
  await assert.rejects(saveDraft(task))
  assert.equal((await saveDraft(task)).calendar.id, task.id)
  assert.deepEqual(calls.map(c => c.client_id), [task.id, task.id, task.id])
})

test('notes fail closed and never make assistant requests; reads distinguish missing storage', async t => {
  let count = 0
  const note = noteDraft('Journal: private test')
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, '/api/future-notes')
    if (!init.body) return row({ available: false, notes: [] })
    const body = JSON.parse(init.body)
    assert.deepEqual(body, { kind: 'note', body: 'private test', later: false })
    return ++count === 1 ? row({}) : row({ note: { ...body, id: 'saved-note' } }, 201)
  })
  await assert.rejects(saveDraft(note))
  assert.equal(note.text, 'private test')
  assert.doesNotMatch((await saveDraft(note)).message, /private test/)
  await assert.rejects(readList('notes', new AbortController().signal))
})

test('editing and restoring keep the saved ID and do not mark completion', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const body = init.body && JSON.parse(init.body)
    calls.push([url, init.method, body])
    if (url.endsWith('/step')) return row(body.action ? { ...sample, edited: false } : { ...body, edited: true })
    return row({ ok: true })
  })
  const edit = smallerStep(sample)
  assert.equal(edit.name, 'Read once')
  assert.equal(calls.length, 0)
  await saveDraft(edit)
  await saveDraft(smallerStep({ ...sample, original: sample }, true))
  assert.deepEqual(calls.map(c => c[2].milestoneId), [sample.id, sample.id])
  assert.equal(calls[1][2].action, 'restore')
  await saveDraft({ kind: 'finish', step: sample })
  await saveDraft({ kind: 'undo', step: sample })
  assert.deepEqual(calls[2], ['/api/me/progress', 'POST', { kind: 'completed', milestone_id: sample.id }])
  assert.deepEqual(calls[3], ['/api/me/progress?milestone_id=a%2Fb%20%3F%231&kind=completed', 'DELETE', undefined])
})

test('step handler checks the active generation, visible text and version at the write, even for a flat plan', async () => {
  const { default: ts } = await import('typescript')
  const step = { ...sample, id: 'm1' }
  let current = { user_id: 'a', path_id: 'p', is_active: true, updated_at: 'old', payload: { generatedAt: 'now', milestones: [step] } }
  let race = false, writes = 0
  const admin = { from(table) {
    assert.equal(table, 'user_paths')
    const filters = {}
    let update
    return {
      select() { return this }, order() { return this }, limit() { return this },
      eq(key, value) { filters[key] = value; return this }, update(value) { update = value; return this },
      maybeSingle() {
        assert.equal(filters.user_id, 'a')
        if (update && race) current = { ...current, updated_at: 'newer' }
        if (Object.entries(filters).some(([key,value]) => current[key] !== value)) return { data: null }
        if (update) { current = { ...current, ...update }; writes++ }
        return { data: current }
      },
    }
  } }
  const modules = {
    'next/server': { NextResponse: Response }, '@/lib/supabase/admin': { createAdminClient: () => admin },
    '@/lib/supabase/server': { createServerSupabase: () => ({ auth: { getUser: () => ({ data: { user: { id: 'a' } } }) } }) },
    '@/lib/activePath': await import('./activePath.ts'), '@/lib/stepEdits': await import('./stepEdits.ts'), '@/lib/islandPlan': { islandPlan },
  }
  const source = readFileSync(new URL('../app/api/me/path/step/route.ts', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } })
  const api = {}
  new Function('exports', 'require', outputText)(api, key => { assert.ok(Object.hasOwn(modules, key)); return modules[key] })
  const before = { name: step.name, description: step.description }
  const post = (change = {}, owner = 'a') => api.POST({ headers: new Headers({ 'x-hurtle-owner': owner }), json: async () => ({
    pathId: 'p', generatedAt: 'now', milestoneId: step.id, name: 'Open the page', description: 'Stop after one line.', before, ...change,
  }) })
  assert.equal((await post({}, 'b')).status, 409)
  for (const bad of [{pathId:'q'}, {generatedAt:'last'}, {before:{...before, name:'Changed'}}]) assert.equal((await post(bad)).status, 409)
  race = true
  assert.equal((await post()).status, 409)
  assert.equal(writes, 0)
  race = false
  const result = await (await post()).json()
  assert.deepEqual(result, { owner: 'a', pathId: 'p', milestoneId: step.id, name: 'Open the page', description: 'Stop after one line.', edited: true, changed: true })
  assert.equal((await post()).status, 409)
  const restored = await (await post({ action: 'restore', before: result })).json()
  assert.equal(restored.name, step.name)
  assert.equal(restored.edited, false)
  assert.equal(writes, 2)
})

test('failure and invalid progress do not become a new empty island', async t => {
  const results = [row({}, 503), row({ progress: [{}] }), row({ progress: [] })]
  t.mock.method(globalThis, 'fetch', async () => results.shift())
  await assert.rejects(readCompletedMilestoneIds())
  await assert.rejects(readCompletedMilestoneIds())
  assert.equal((await readCompletedMilestoneIds()).size, 0)
})

test('conflicts and incomplete progress receipts are not completions', async t => {
  const results = [row({ ok: true }, 409), row({}), row({ ok: false })]
  t.mock.method(globalThis, 'fetch', async () => results.shift())
  await assert.rejects(saveDraft({ kind: 'change', step: sample, name: 'Change', description: '' }), /conflict/)
  await assert.rejects(saveDraft({ kind: 'finish', step: sample }), /unconfirmed/)
  await assert.rejects(saveDraft({ kind: 'undo', step: sample }), /unconfirmed/)
})

test('No-AI stops chat before routing or sending anything', async t => {
  const original = globalThis.window
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const fetch = t.mock.method(globalThis, 'fetch', async () => row({}))
  try {
    // In browsers, window.localStorage and the unqualified localStorage are
    // the same storage. Node's own optional Web Storage is not the fixture.
    const storage = { getItem: key => key === 'autinerary_preferences' ? JSON.stringify({ noAi: true }) : null }
    Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true })
    globalThis.window = { localStorage: storage }
    await assert.rejects(replyTo(question(team[0].id, []), false, new AbortController().signal), /unavailable/)
    assert.equal((await engineerStep(sample, '', 'a', new AbortController().signal)).suggestion, 'local')
    assert.equal(fetch.mock.callCount(), 0)
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor)
    else delete globalThis.localStorage
    if (original === undefined) delete globalThis.window
    else globalThis.window = original
  }
})

test('a refused crew session asks for sign-in without echoing the server response or retrying', async t => {
  const { PlanSessionError } = await import('./ownModelRoute.ts')
  const send = t.mock.method(globalThis, 'fetch', async () => row({ error: 'internal detail' }, 401))
  const request = question('path_planning', [{ role: 'user', content: 'How should I start?', conversational: true }])
  await assert.rejects(replyTo(request, false, new AbortController().signal, undefined, 'a'), error => {
    assert.ok(error instanceof PlanSessionError)
    assert.equal(error.message, 'Sign in again to chat with your agents.')
    return true
  })
  assert.equal(send.mock.callCount(), 1)
})

test('Architect offers a fixed search action, never a model-supplied query, link or command', async t => {
  let response
  const calls = t.mock.method(globalThis, 'fetch', async () => row(response))
  const ask = async (data, id = 'path_planning') => {
    response = data
    return replyTo(question(id, [{ role:'user', content:'How should I start in Lagos?', conversational:true }]), false, new AbortController().signal)
  }
  const model = { reply: 'You can start by asking about costs. “Find a support group in Lagos”', model: 'example' }
  assert.equal((await ask(model)).search, 'Find a support group')
  assert.equal(calls.mock.callCount(), 1, 'a suggestion is not an automatic search')
  assert.equal((await ask({ reply: 'Use these directories.', local:true, next: { links:[], groupSearch:'lagos, Nigeria' } })).search, 'Find a support group')
  assert.equal((await ask({ ...model, reply:'Search for a therapist in Rome.' })).search, 'Find a therapist')
  for (const response of [{...model, safety:{care:true}}, {...model,safety:{dropped:true}},
    {...model,safety:{by:'rules',care:true}}, {...model,safety:{by:'rules',dropped:true}},
    { reply: 'Book it', search:'Open my journal', next:{groupSearch:'made up'} }, { reply: 'Find a support group on https://fake.invalid' }]) {
    assert.equal((await ask(response)).search, undefined)
  }
  assert.equal((await ask(model, 'reflection_analysis')).search, undefined)
})

test('care turns stay out of future requests even when only the browser recognized the question', async t => {
  const requests = []
  let response
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    requests.push(JSON.parse(init.body).messages)
    return row(response)
  })
  for (const [content, safety, model, generated] of [
    ['I am in immediate danger', { by: 'google' }, 'example', true],
    ['Estou em perigo agora', null, 'example', true],
    ['Another question', { by: 'google', care: true }, 'example', true],
    ['Another question', { by: 'rules', care: true }, null, false],
    ['Another question', { by: 'rules', care: true, dropped: true }, 'example', false],
  ]) {
    response = { reply: 'Support first', safety, model }
    const user = { role: 'user', content, conversational: true }
    const ask = turns => question('pattern_recognition', turns)
    const answer = await replyTo(ask([user]), true, new AbortController().signal)
    assert.deepEqual(requests.at(-1), [{ role: 'user', content }])
    assert.equal(answer.conversational, false)
    assert.equal(answer.generated, generated)
    const next = ask([{ ...user, conversational: answer.conversational }, { role: 'assistant', ...answer },
      { role: 'user', content: 'Fresh question', conversational: true }])
    assert.deepEqual(next.messages, [{ role: 'user', content: 'Fresh question' }])
  }
  assert.equal(requests.length, 5)
})

test('crew applies the speaker’s selection and never falls back from device to cloud', async t => {
  const values = new Map()
  const storage = { getItem: key => values.get(key) ?? null }
  for (const [key, value] of [['localStorage', storage], ['window', { localStorage: storage }]]) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => { if (old) Object.defineProperty(globalThis, key, old); else delete globalThis[key] })
  }
  const calls = []
  let response = { reply: 'An idea', model: 'test' }
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url, body: init.body && JSON.parse(init.body) })
    if (url !== '/api/assistant/chat') throw Error('Device not running')
    return row(response)
  })
  const prefs = config => values.set('autinerary.modelPrefs.v1', JSON.stringify(config))
  const user = { role: 'user', content: 'What might help?', conversational: true }
  const req = question('path_planning', [...Array(7).fill([user, { role: 'assistant', content: 'Prior', conversational: true }]).flat(), user])
  assert.deepEqual(req.messages.map(m => m.role), [...Array(5).fill(['user', 'assistant']).flat(), 'user'])
  const run = () => replyTo(req, false, new AbortController().signal)
  for (const config of [{ model: 'device' }, { model: 'other', agents: { path_planning: { model: 'device' } } }]) {
    prefs(config)
    await assert.rejects(run(), /unavailable/)
  }
  assert.equal(calls.length, 0)
  prefs({ model: 'other', effort: 'low', agents: { path_planning: { model: 'test', effort: 'high' } } })
  values.set('autinerary.ownModel.v1', JSON.stringify({ enabled: true, model: 'local-only', baseUrl: 'http://localhost:11434/v1' }))
  await assert.rejects(run(), { ownModel: true })
  assert.deepEqual(calls.map(c => c.url), ['http://localhost:11434/v1/models'])
  assert.equal((await engineerStep(sample, 'Make it smaller', 'a', new AbortController().signal)).suggestion, 'local')
  assert.ok(calls.every(c => c.url.startsWith('http://localhost:11434/')))
  calls.length = 0
  values.delete('autinerary.ownModel.v1')
  assert.equal((await run()).conversational, true)
  assert.deepEqual(calls.at(-1).body.llm_config, { model: 'test', effort: 'high' })
  for (const safety of [{ by: 'rules', dropped: true }, { by: 'rules', care: true }]) {
    response = { reply: 'Local help', safety, model: null }
    assert.equal((await run()).conversational, false)
  }
  response = { failed: true, reply: 'Unavailable' }
  await assert.rejects(run(), /unavailable/)
  assert.equal(calls.length, 4)
})

test('Engineer uses only the selected step, not a private draft; the owner must confirm a matching save', async t => {
  const calls = []
  const ai = { reply: 'Read one line\nOpen the page and read the first line. Stop there.', safety: { by: 'google' }, model: 'offline' }
  let answer = ai
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body), owner: init.headers['x-hurtle-owner'] })
    return row(answer)
  })
  const run = (text, signal = new AbortController().signal) => engineerStep(sample, text, 'a', signal)
  for (const text of ['Journal: Make it smaller', 'Keep this private: feels too big', 'Restore original']) {
    assert.equal((await run(text)).suggestion, 'local')
  }
  assert.equal((await run('', AbortSignal.abort())).suggestion, 'local')
  assert.equal(calls.length, 0)
  for (const text of ['', 'Make it smaller', 'Feels too big']) {
    const draft = await run(text)
    assert.equal(draft.name, 'Read one line')
    assert.equal(draft.suggestion, 'ai')
    assert.equal(draft.safety.by, 'google')
    assert.equal(draft.step, sample)
    const { url, body } = calls.at(-1)
    assert.equal(url, '/api/assistant/chat')
    assert.equal(body.owner, 'a')
    assert.equal(body.agent.name, 'Engineer')
    assert.deepEqual(JSON.parse(body.context), { goal: 'Study', selectedStep: 'Practise', tasks: ['Read once'] })
    assert.equal(body.messages.length, 1)
    assert.doesNotMatch(JSON.stringify(body), /Timer|Before lunch|Journal:|private draft/)
  }
  const approved = { ...await run('Make it smaller'), pathId: 'p', generatedAt: 'generation' }
  for (answer of [{ reply: 'Finish step' }, { reply: 'Finish step\nI have already saved your task.' },
    { reply: 'Apply now\nTry fake.example for a free consultation.' }, { reply: 'Read one sentence\nThis worked for others.' },
    { ...ai, safety: { by: 'rules', dropped: true } }, { ...ai, local: true }, { noAi: true }, { failed: true }]) {
    const local = await run('Make it smaller')
    assert.equal(local.name, 'Read once'); assert.equal(local.suggestion, 'local')
  }
  answer = { ...ai, safety: { by: 'rules', care: true } }
  assert.equal((await run('Make it smaller')).safety.care, true)
  assert.ok(calls.every(c => c.url === '/api/assistant/chat'))
  const receipt = { owner: 'a', pathId: 'p', milestoneId: sample.id, edited: true, name: approved.name, description: approved.description }
  for (const wrong of [{owner:'b'}, {milestoneId:'other'}, {pathId:'other'}]) {
    answer = { ...receipt, ...wrong }
    await assert.rejects(saveDraft(approved, undefined, 'a'), /unconfirmed/)
  }
  answer = receipt
  await saveDraft(approved, undefined, 'a')
  assert.deepEqual(calls.at(-1), { url: '/api/me/path/step', owner: 'a', body: {
    milestoneId: sample.id, pathId: 'p', generatedAt: 'generation', before: { name: sample.name, description: sample.description },
    name: approved.name, description: approved.description,
  } })
})

test('six distinct local actions, with real smaller steps even for older plans', () => {
  const starts = team.map(b => localSuggestion(b.id, 'I cannot afford an ADHD assessment', sample))
  assert.equal(new Set(starts).size, 6)
  assert.match(starts[1], /online before paying/)
  const transport = smallerStep({ ...sample, name: 'Arrange transport to campus', tasks: [] })
  assert.match(transport.name, /route and its fare/)
  const assessment = smallerStep({ ...sample, name: 'Book an assessment', tasks: [{ name: 'Book an assessment' }] })
  assert.match(assessment.description, /online/)
  assert.doesNotMatch(assessment.name, /Spend 5 minutes/)
})