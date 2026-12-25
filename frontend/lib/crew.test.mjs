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
const { question, replyTo, localSuggestion } = await import('./crewReply.ts')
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
    assert.equal(req.context.includes('Timer'), b.name === 'Scout')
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
    assert.equal(fetch.mock.callCount(), 0)
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor)
    else delete globalThis.localStorage
    if (original === undefined) delete globalThis.window
    else globalThis.window = original
  }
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
  values.delete('autinerary.ownModel.v1')
  assert.equal((await run()).conversational, true)
  assert.deepEqual(calls.at(-1).body.llm_config, { model: 'test', effort: 'high' })
  for (const safety of [{ by: 'rules', dropped: true }, { by: 'rules', care: true }]) {
    response = { reply: 'Local help', safety, model: null }
    assert.equal((await run()).conversational, false)
  }
  response = { failed: true, reply: 'Unavailable' }
  await assert.rejects(run(), /unavailable/)
  assert.equal(calls.length, 5)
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