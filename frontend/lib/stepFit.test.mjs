import assert from 'node:assert/strict'
import { test } from 'node:test'
import { audienceMatcher, ownStudentsOnly, stepMatcher, taskHints } from './stepFit.js'
import { toolsFromRecs } from './milestoneTools.ts'
import { localServices, rankMore } from './moreTools.ts'

const step = { name: 'Find a support group' }
const group = (id, description, extra = {}) => ({
  id, name: 'Peer support group', category: 'Support_group', description, tags: [], ...extra,
})
const siblings = group('s', 'A program exclusively for siblings aged 4–18.', {
  rating: 5, reviews: 100, helpsWith: [{ category: 'Community', points: ['A support group for adults'] }],
})
const child = group('c', 'Open to children and teens.')
const adult = group('a', 'For autistic adults.')
const parents = group('p', 'For parents and caregivers of autistic children.')
const staff = group('t', 'For educators, health professionals and allies only.')
const mixed = group('m', 'For children, teens and adults of all ages.')
const options = {
  exclude: new Set(), norms: ['ADHD'], ratings: new Map([['s', { sum: 500, count: 100, norms: { adhd: 100 } }]]),
  limit: 10, hubUrl: 'https://hub.example', place: null, student: false, reachable: () => true,
}

test('self support excludes restricted participants, not family or staff mentioned in passing', () => {
  for (const request of [step, { ...step, audience: 'self' }, {
    ...step, description: 'My sister suggested this group. Ask a caregiver for a ride and talk about my child.',
  }]) {
    const accepts = audienceMatcher(request)
    for (const row of [
      siblings, parents, child, staff,
      { name: 'Adult sibling support group' }, { name: 'Caregiver-only workshop' },
      { description: 'Weekly meetup for brothers & sisters of autistic adults.' },
      { description: 'Open only to parents/guardians.' }, { description: 'Allies only.' },
      { description: 'Group for kids of all ages.' }, { description: 'Ages: 4-18' },
      { age_ranges: ['children_5_8', 'teens_13_17'] }, { ageRanges: ['preteens_9_12'] },
      { tags: ['siblings'] }, { tags: ['parent_support'] },
    ]) assert.equal(accepts(row), false, JSON.stringify(row))
    for (const row of [
      adult, mixed, {}, { description: 'For children and adults.' },
      { description: 'For autistic adults, parents and caregivers.' },
      { description: 'Led by professionals. We discuss siblings, children, parents and allies.' },
      { description: 'Professional support. A parent or sibling can accompany you.' },
      { description: 'Open to all ages. Parents can attend too.', tags: ['parent_support'] },
      { age_ranges: ['teens_13_17', 'young_adults_18_30'] },
    ]) assert.equal(accepts(row), true, JSON.stringify(row))
  }
})

test('only the requested role opts into a role-specific group; age alone is not a role', () => {
  for (const [fields, row] of [
    [{ name: 'Find a support group for my younger sister' }, siblings],
    [{ goal: 'Join a sibling support group' }, siblings],
    [{ description: 'I want to meet others as a parent.' }, parents],
    [{ audience: 'caregiver' }, parents], [{ forPerson: 'their child' }, child],
    [{ audience: 'child' }, child], [{ name: 'Find a support group for my autistic child' }, child],
    [{ name: 'Find a group for professionals' }, staff], [{ audience: 'ally' }, staff],
  ]) {
    const request = { ...step, ...fields }
    assert.deepEqual(toolsFromRecs([row], request).map(t => t.id), [row.id], JSON.stringify(fields))
  }
  assert.deepEqual(toolsFromRecs([siblings, parents, staff, adult, child, mixed], { ...step, audience: 'child' })
    .map(t => t.id), ['c', 'm'])
  assert.equal(audienceMatcher({ name: 'Support group for adult siblings' })(siblings), false)
  assert.equal(audienceMatcher({ name: 'Find a group for myself', forPerson: 'their child' })(child), false)
  assert.equal(audienceMatcher(step)({ description: 'For siblings of all ages.' }), false)
})

test('saved, more and local suggestions apply eligibility before projection and limits', () => {
  const pool = [siblings, parents, staff, child, group('b', '', { age_ranges: ['children_5_8'] }), mixed]
  assert.deepEqual(toolsFromRecs(pool, step).map(t => t.id), ['m'])
  assert.deepEqual(rankMore(pool, step, { ...options, limit: 1 }).map(t => t.resourceId), ['m'])
  assert.deepEqual(localServices(pool, step, { ...options, forWhom: 'adult' }).map(t => t.id), ['m'])
  assert.deepEqual(localServices([child, adult, mixed], step, { ...options, forWhom: null }).map(t => t.id).sort(), ['a', 'c', 'm'])
  assert.deepEqual(rankMore(pool, { ...step, forPerson: 'their child' }, options).map(t => t.resourceId).sort(), ['b', 'c', 'm'])
  assert.deepEqual(toolsFromRecs([{ name: 'Support group', tags: ['siblings'] }, { name: 'Support group' }], step)
    .map(t => t.id), ['t1'], 'filtering a legacy listing must not change another listing’s saved ID')
})

test('audience cannot create an activity match or filter hints and step-free shelves', () => {
  const trip = { name: 'Plan bus fares for my sibling' }
  assert.deepEqual(toolsFromRecs([siblings, { name: 'Transit planner for parents' }], trip), [])
  assert.deepEqual(rankMore([siblings], trip, options), [])
  assert.deepEqual(toolsFromRecs([{ name: 'Hotel accommodations for siblings' }],
    { name: 'Ask for academic accommodations for my sibling' }), [])
  const hint = 'Compare the group for parents with your group.'
  assert.deepEqual(taskHints([hint], step.name), [hint])
  assert.equal(toolsFromRecs([siblings]).length, 1)
})

// The same cases as in backend/tests/test_step_fit.py.
test('a word and its plural are one word', () => {
  for (const [name, listing] of [
    ['Get help with your taxes', 'Free income tax clinic'], ['Find coaches', 'ADHD coach'],
    ['Visit nearby libraries', 'Toronto Public Library'], ['Look for part-time jobs', 'Student job board'],
    ['Track your headaches', 'A headache diary'], ['Try a class', 'Evening classes'],
  ]) assert.ok(stepMatcher({ name })(listing), name)
  assert.equal(stepMatcher({ name: 'Walk around campus' })('Campus housing'), false, 'campus alone says nothing')
})

test('a school’s own service is for its students: one nearby, or the one the step names', () => {
  const ask = { name: 'Ask your college for exam accommodations' }
  for (const name of ['Humber Polytechnic — Learning Centre', 'University of Toronto — Accessibility Services',
    'Université de Montréal — Soutien', 'NAIT — Peer Mentorship', 'Collège Boréal — Réussite scolaire']) assert.ok(ownStudentsOnly(name, ask), name)
  for (const name of ['Toronto Public Library — Learning Centre', 'Tourette OCD Alberta Network (University of Calgary)', null, ''])
    assert.equal(ownStudentsOnly(name, ask), false, String(name))
  for (const [name, school] of [['Contact Humber’s learning centre', 'Humber Polytechnic — Learning Centre'],
    ['Email the University of Toronto', 'University of Toronto — Accessibility Services'], ['Ask NAIT for a mentor', 'NAIT — Peer Mentorship']])
    assert.equal(ownStudentsOnly(school, { name }), false, name)
  assert.ok(ownStudentsOnly('University of Toronto — ADHD Skills Group', { name: 'Find a group in Toronto' }))

  // “Recommend more”: a far school's online service stays out, a near one stays in.
  const row = (id, name, city, lat, lng) => ({ id, name, category: 'Education_support', description: 'Exam accommodations and accessibility services.',
    status: 'approved', delivery: 'both', location: { city, province: 'Ontario', country: 'Canada' }, geo_lat: lat, geo_lng: lng })
  const pool = [row('far', 'Cambrian College — Accessibility Services', 'Sudbury', 46.49, -81.0), row('near', 'Humber Polytechnic — Accessible Learning', 'Toronto', 43.73, -79.61)]
  const at = (step, place) => rankMore(pool, step, { ...options, place }).map(t => t.resourceId)
  const mississauga = { city: 'Mississauga', province: 'Ontario', country: 'Canada', lat: 43.59, lng: -79.64 }
  assert.deepEqual(at(ask, mississauga), ['near'])
  assert.deepEqual(at({ name: 'Ask Cambrian for exam accommodations' }, mississauga).sort(), ['far', 'near'])
  assert.deepEqual(at(ask, { province: 'Ontario', country: 'Canada' }).sort(), ['far', 'near'], 'only a province: either may be theirs')
})
