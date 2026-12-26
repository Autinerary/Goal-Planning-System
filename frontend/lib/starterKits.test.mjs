// Public and local starter kits. Run from frontend/:
//   node --experimental-strip-types lib/starterKits.test.mjs
import assert from 'node:assert/strict'
import { STARTER_KITS, starterKit, kitDate, kitNoticeState, kitScopeLabel, KIT_AUDIENCES, KIT_IDS } from './starterKits.ts'
import {
  kitOrder, offerTmu, startKitOffers, orderForAnswers, REFINE_QUESTIONS, refineQuestionsFor,
  PATHWAY_ITEM_IDS, pathwayFor, suggestedStart, START_GOALS,
} from './startHere.ts'

assert.deepEqual(STARTER_KITS.map((k) => k.id), ['assessment', 'school', 'tmu', 'anywhere'])
assert.deepEqual(KIT_IDS, STARTER_KITS.map((k) => k.id))
for (const kit of STARTER_KITS) {
  assert.equal(starterKit(kit.id), kit, 'Each public URL still resolves without a location')
  assert.ok(kit.steps.length >= 5, kit.id)
  if (kit.id === 'anywhere') {
    assert.equal(kit.scope, 'worldwide')
    assert.match(kitScopeLabel(kit), /online.*worldwide/i)
    assert.equal(kit.coverage, undefined)
    assert.equal(kit.checked, undefined)
    assert.deepEqual(kit.sources, [])
    assert.deepEqual(kit.places, [])
    assert.equal(kit.inquiry, undefined)
    const prompts = kit.steps.map((s) => s.body).join(' ')
    assert.match(prompts, /online/)
    assert.match(prompts, /pay.*\?/)
    assert.match(prompts, /securely\?/)
    assert.doesNotMatch(prompts, /Ontario|TMU|OAP|\bIEP\b|\bIPRC\b|entitled to/i)
  } else {
    assert.equal(kit.scope, 'local')
    assert.equal(kit.coverage.country.code, 'CA')
    assert.equal(kit.coverage.subdivision.code, 'CA-ON')
    assert.match(kitScopeLabel(kit), /Ontario, Canada$/)
    if (kit.id !== 'tmu') {
      assert.equal(kit.coverage.institution, undefined)
      assert.ok(kit.places.length >= 2, kit.id)
    }
    // Every local guide names where its facts come from: official pages only.
    assert.ok(kit.sources.length >= 2, kit.id)
    for (const src of kit.sources) assert.match(src.href, kit.id === 'tmu' ? /^https:\/\/www\.torontomu\.ca\// : /^https:\/\/(www\.ontario\.ca|accessoap\.ca)\//, src.href)
    assert.match(kit.checked, /^\d{4}-\d{2}-\d{2}$/)
  }
  if (kit.id !== 'tmu') assert.equal(kit.notice, undefined)
  for (const step of kit.steps) if (step.link) assert.match(step.link.href, /^https:\/\//, step.link.href)
  // "Reviewed by" appears only once a real person has reviewed it.
  assert.equal(kit.review, undefined, `${kit.id}: add a review only when one has happened`)
  for (const text of [kit.title, kit.summary, ...kit.steps.flatMap((s) => [s.title, s.body])]) {
    assert.doesNotMatch(text, /\bbarriers?\b/i, 'The app says norms, never barrier')
  }
}
const campus = starterKit('tmu')
assert.deepEqual(campus.coverage.institution, { id: 'tmu', name: 'Toronto Metropolitan University' })
assert.match(kitScopeLabel(campus), /Toronto Metropolitan University/)
assert.equal(campus.checked, '2026-12-24')
assert.deepEqual(campus.sources.map((s) => s.href), [
  'https://www.torontomu.ca/accommodations/contact/',
  'https://www.torontomu.ca/accommodations/registration/documentation_requirements/',
  'https://www.torontomu.ca/bswd/',
  'https://www.torontomu.ca/accommodations/registration/',
  'https://www.torontomu.ca/black-student-success/',
])
const { template, optionalLine, support } = campus.inquiry
assert.equal(campus.steps.length, 5, 'The temporary notice must not change saved step indices')
assert.match(campus.steps[0].title, /Draft/)
for (const need of [/assignments/, /afford/, /while I wait/, /online/, /afternoon/]) assert.match(template, need)
assert.doesNotMatch(template, /Black|ADHD|diagnos/i)
assert.match(optionalLine, /Black students/)
assert.match(campus.steps[3].body, /not guaranteed/)
for (const link of [support, ...campus.steps.flatMap(step => step.link || [])]) assert.ok(campus.sources.some(s => s.href === link.href))

// Independent UTC anchors: both ends are Toronto standard time, including after New Year.
const { notice } = campus
assert.equal(notice.source.href, 'https://www.torontomu.ca/accommodations/')
assert.equal(notice.checked, '2026-12-25')
assert.match(notice.text, /AAS Student, Instructor and Make-Up Test Centre portals.*offline.*winter maintenance/)
assert.doesNotMatch(notice.text, /office|e-?mail|closed/i)
assert.equal(notice.timeZone, 'America/Toronto')
assert.equal(notice.startsAt, '2026-12-23T16:00:00-05:00')
assert.equal(notice.endsAt, '2027-01-07T09:00:00-05:00')
const start = Date.UTC(2026, 11, 23, 21)
const end = Date.UTC(2027, 0, 7, 14)
assert.deepEqual(kitNoticeState(notice, start - 1), { active: false, nextChangeAt: start })
for (const now of [start, Date.UTC(2026, 11, 25), end - 1]) {
  assert.deepEqual(kitNoticeState(notice, now), { active: true, nextChangeAt: end })
}
for (const now of [end, end + 1, NaN]) {
  assert.deepEqual(kitNoticeState(notice, now), { active: false, nextChangeAt: null })
}

// An optional area choice is separate from ordering already selected guides.
const areas = REFINE_QUESTIONS.find((q) => q.id === 'where').options.map((o) => o.id)
assert.deepEqual(areas, ['ontario', 'canada', 'outside'])
const ontario = { where: 'ontario' }
assert.deepEqual(kitOrder(KIT_IDS, 'school_work', { ...ontario, age: '6to12' }), ['school', 'assessment'])
assert.equal(offerTmu('self', 'school_work', ontario), true)
assert.equal(offerTmu('self', 'urgent', ontario), false)
assert.equal(offerTmu('child', 'services', { ...ontario, age: 'under6' }), false)
assert.deepEqual(startKitOffers('self', 'services', ontario), { parentIds: [], tmu: true, oap: false })
for (const role of ['child', 'family', 'work']) {
  assert.deepEqual(startKitOffers(role, 'school_work', { ...ontario, age: '6to12' }), {
    parentIds: ['school', 'assessment'], tmu: false, oap: true,
  })
  assert.deepEqual(startKitOffers(role, 'urgent', { ...ontario, age: 'under6' }), {
    parentIds: ['assessment', 'school'], tmu: false, oap: true,
  })
  assert.deepEqual(startKitOffers(role, 'services', { ...ontario, age: 'adult' }), {
    parentIds: [], tmu: true, oap: false,
  })
}
const neutral = { parentIds: [], tmu: false, oap: false }
for (const answers of [{}, { where: '' }, { where: 'canada' }, { where: 'outside' }, { where: 'CA-ON' }]) {
  assert.equal(offerTmu('self', 'school_work', answers), false)
  assert.deepEqual(startKitOffers('self', 'services', answers), neutral)
  assert.deepEqual(startKitOffers('child', 'school_work', { ...answers, age: '6to12' }), neutral)
  assert.deepEqual(startKitOffers('family', 'services', { ...answers, age: 'adult' }), neutral)
  assert.deepEqual(startKitOffers('work', 'urgent', answers), neutral)
}

assert.equal(starterKit('school').title, 'Support at school and an IEP in Ontario')
assert.equal(starterKit('nope'), undefined)
assert.equal(kitDate('2026-10-12'), '12 October 2026')
assert.ok(KIT_AUDIENCES.has('child') && !KIT_AUDIENCES.has('self'))

// Start here's optional questions (Group 21) reorder, never drop.
const items = ['autism', 'therapists', 'tidbits', 'book'].map((id) => ({ id }))
assert.deepEqual(orderForAnswers(items, {}).map((i) => i.id), ['autism', 'therapists', 'tidbits', 'book'])
assert.deepEqual(orderForAnswers(items, { how: 'talk' }).map((i) => i.id), ['tidbits', 'autism', 'therapists', 'book'])
assert.deepEqual(orderForAnswers(items, { soon: 'today' }).map((i) => i.id), ['therapists', 'autism', 'tidbits', 'book'])
assert.equal(orderForAnswers(items, { how: 'read', soon: 'exploring' }).length, 4)
assert.equal(REFINE_QUESTIONS.length, 4)
// For yourself three, with the two first questions Group 21's five; for someone
// supporting another person, their age first (Group 12).
assert.deepEqual(refineQuestionsFor('self').map((q) => q.id), ['where', 'soon', 'how'])
assert.deepEqual(refineQuestionsFor('child').map((q) => q.id), ['age', 'where', 'soon', 'how'])
assert.ok(PATHWAY_ITEM_IDS.includes('kit_assessment') && PATHWAY_ITEM_IDS.includes('kit_school'))
// A parent's needs from setup lead to the right starter resources.
assert.equal(suggestedStart('child', ['school']).need, 'school_work')
assert.equal(suggestedStart('child', ['assessment']).need, 'services')
assert.equal(suggestedStart('self', ['urgent']).need, 'urgent')
assert.ok(START_GOALS.some((g) => g.id === 'urgent'))
const urgent = pathwayFor('self', 'urgent').explanation
assert.match(urgent, /immediate danger.*local emergency services now/)
assert.match(urgent, /global helpline directory/)
assert.doesNotMatch(urgent, /911|free and open at any time/)

console.log('starterKits: all passed')
