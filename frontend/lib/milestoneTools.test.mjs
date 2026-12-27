// Run from frontend/: node --experimental-strip-types lib/milestoneTools.test.mjs
import assert from 'node:assert/strict'
import {
  MAX_TOOLS, canRate, cleanEdits, costLabel, costRank, excludedKeys, hubPath, hubSearchPath, nextStatus, resourceIdOf,
  stillListed, toolKey, toolsFromRecs, visibleTools, whereLabel, withAdded, withRemoved, withRestored, reviewLabel, priceLabel,
} from './milestoneTools.ts'
import { taskHints } from './stepFit.js'
import { fit, isSelfListing, normWords, rankMore, typeFor, words } from './moreTools.ts'
import { labelsFor, normLabel } from './resourceLabels.ts'
import { tagLabel } from './filters/tags.ts'

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const tool = (n, extra = {}) => ({ id: `sh_${U(n)}`, resourceId: U(n), name: `Tool ${n}`, ...extra })
const listed = { sourceType: 'operator', costSource: 'listed', currency: 'CAD' }
const direct = { source_type: 'operator', cost_source: 'listed', currency: 'CAD' }

// ── Statuses: the chosen one again clears it (the bug: it alternated) ──
assert.equal(nextStatus(null, 'wishlist'), 'wishlist')
assert.equal(nextStatus('wishlist', 'wishlist'), null)
assert.equal(nextStatus('wishlist', 'current'), 'current')
assert.equal(nextStatus('current', 'current'), null)
assert.equal(nextStatus('current', 'past'), 'past')
assert.equal(nextStatus(undefined, 'past'), 'past')
// Rating only once it has been used.
assert.ok(canRate('past') && !canRate('current') && !canRate('wishlist') && !canRate(null))

// ── One key per tool: the ResourceHub resource ──
assert.equal(resourceIdOf({ id: `sh_${U(1)}` }), U(1))
assert.equal(resourceIdOf({ id: 'kb_3', url: `https://hub.example/resources/${U(2)}` }), U(2))
assert.equal(resourceIdOf({ id: 'kb_3', url: 'https://example.org' }), null)
assert.equal(toolKey({ id: 'kb_3' }), 'kb_3')
assert.equal(toolKey(tool(4)), U(4))
// Two tools never share a rating key (the bug: rating one rated them all).
assert.notEqual(toolKey(tool(1)), toolKey(tool(2)))

// ── The list: five at most, removed ones gone, added ones after ──
const base = [1, 2, 3, 4, 5, 6].map((n) => tool(n))
assert.deepEqual(visibleTools(base).map((t) => t.name), ['Tool 1', 'Tool 2', 'Tool 3', 'Tool 4', 'Tool 5'])
let edits = cleanEdits(null)
assert.deepEqual(edits, { removed: [], added: [] })
edits = withRemoved(edits, U(2))
assert.deepEqual(visibleTools(base, edits).map((t) => t.name), ['Tool 1', 'Tool 3', 'Tool 4', 'Tool 5'])
// The sixth doesn't appear by itself after a removal: only "Recommend more" adds.
assert.ok(!visibleTools(base, edits).some((t) => t.name === 'Tool 6'))
edits = withAdded(base, edits, tool(9))
const shown = visibleTools(base, edits)
assert.equal(shown.length, MAX_TOOLS)
assert.equal(shown[4].name, 'Tool 9')
assert.equal(shown[4].added, true)
// Full: adding again changes nothing.
assert.deepEqual(withAdded(base, edits, tool(10)), edits)
// Removing an added one, and putting a removed one back.
const less = withRemoved(edits, U(9))
assert.equal(less.added.length, 0)
assert.deepEqual(withRestored(less, U(2)).removed, [U(9)])
// Not suggested again: shown, removed, or already suggested.
const ex = excludedKeys(base, edits)
assert.ok(ex.has(U(1)) && ex.has(U(2)) && ex.has(U(9)) && !ex.has(U(6)))
// Stored edits are cleaned.
assert.deepEqual(cleanEdits({ removed: ['a', 3], added: [{ id: 'x', name: 'X' }, { nope: true }] }), { removed: ['a'], added: [{ id: 'x', name: 'X' }] })

// ── The plan's own list: free first, then the cheapest; ties keep the agent's order ──
const recs = [
  { id: 'a', name: 'Paid 40', ...listed, price: 40, costType: 'paid', type: 'service' },
  { id: 'b', name: 'Unknown', type: 'weird' },
  { id: 'c', name: 'Free', ...listed, costType: 'free' },
  { id: 'd', name: 'Paid 10', ...direct, price: '10.00' },
  { nope: true },
]
assert.deepEqual(toolsFromRecs(recs).map((t) => t.name), ['Free', 'Paid 10', 'Paid 40', 'Unknown'])
assert.equal(toolsFromRecs(recs)[3].type, 'other')
assert.deepEqual(toolsFromRecs(null), [])
// Older plans hold our own listing; it isn't shown.
assert.deepEqual(toolsFromRecs([{ id: 'x', name: 'Autinerary' }, { id: 'y', name: 'ResourceHub guide' }, { id: 'z', name: 'Study hall' }]).map((t) => t.name), ['Study hall'])

// ── Links: ResourceHub, not the service's own site ──
assert.equal(hubPath(tool(7, { url: 'https://service.example' })), `/resources/${U(7)}`)
assert.equal(hubPath({ id: 'kb_1', name: 'Focus timer' }), '/search?q=Focus+timer')
assert.equal(hubSearchPath('Set up a structured study schedule!'), '/search?q=Set+structured+study+schedule')
assert.equal(hubSearchPath('a'), '/search')
const [legacyLink, noListing] = toolsFromRecs([
  { id: 'kb_2', name: 'Old link', url: `https://old.example/resources/${U(2)}?tracking=1` },
  { id: 'kb_3', name: 'Focus timer', url: 'https://unchecked.example' },
])
assert.equal(resourceIdOf(legacyLink), U(2))
assert.equal(new URL(legacyLink.url).pathname, `/resources/${U(2)}`)
assert.doesNotMatch(legacyLink.url, /old\.example|tracking/)
assert.equal(noListing.url, undefined)
assert.equal(hubPath(noListing), '/search?q=Focus+timer')

// ── Cost ──
assert.equal(costLabel({ ...listed, costType: 'free' }), 'Free')
assert.equal(costLabel({ ...listed, price: 0 }), 'Free')
assert.equal(costLabel({ ...listed, price: '12.5' }), '$12.50')
assert.equal(costLabel({ ...listed, costType: 'paid' }), 'Paid')
assert.equal(costLabel({ costType: 'free' }), null)
assert.equal(costLabel({ price: 0 }), null)
assert.equal(costLabel({ price: '12.5' }), null)
assert.equal(costLabel({ costType: 'paid' }), null)
assert.equal(costLabel({ price: null }), null)

// An import never becomes a price or “Free”, even when the saved row says “listed”. One that says it is free is
// “usually free, check first”: after a listed free one, before a price (“free first, or if none, the cheapest”).
const unproven = [
  { ...listed, price: 0, costType: 'free', source_ref: 'operator:import' },
  { ...direct, price: '0.01', cost_type: 'paid', importBatch: 'sample-batch' },
  { ...direct, cost_type: 'free', costSource: 'usual' },
  { ...listed, costType: 'paid', price: '0.00' },
  { price: 0, costType: 'free' },
].map((fields, i) => Object.freeze(tool(30 + i, { ...fields, url: 'https://unchecked.example' })))
const ordered = toolsFromRecs([...unproven, ...recs, tool(40, { ...listed, costType: 'paid' }),
  tool(41, { type: 'product', sourceType: 'vendor', price: '2.50', currency: 'USD' })])
assert.deepEqual(ordered.map(costRank), [[0, 0], [1, 0], [1, 0], [1, 0], [2, 2.5], [2, 10], [2, 40], [3, 0], [3, 0], [4, 0], [4, 0]])
const [freeImport, cheapImport, usual, contradiction, bare] = unproven.map(t => t.id)
assert.deepEqual(ordered.map(t => t.id), ['c', freeImport, usual, bare, `sh_${U(41)}`, 'd', 'a', cheapImport, `sh_${U(40)}`, contradiction, 'b'])
assert.equal(ordered[4].currency, 'USD')
assert.equal(ordered[5].price, 10)
assert.deepEqual(ordered.filter(t => t.usualCost).map(priceLabel),
  ['Usually free, check first', 'Usually free, check first', 'Usually free, check first', 'Usually paid, check first'])
for (const raw of unproven) {
  const rank = costRank(raw)
  for (const projected of [toolsFromRecs([raw])[0], cleanEdits({ added: [raw] }).added[0],
    visibleTools([], { added: [raw], removed: [] })[0], withAdded([], cleanEdits(null), raw).added[0]]) {
    assert.equal(projected.price, null)
    assert.equal(projected.costType, null)
    assert.deepEqual(costRank(projected), rank)
    assert.equal(new URL(projected.url).pathname, `/resources/${raw.resourceId}`)
    assert.doesNotMatch(JSON.stringify(projected), /unchecked\.example|source_?ref|import_?batch|cost_source|cost_type/i)
  }
}
const [realEdit] = visibleTools([], cleanEdits({ added: [tool(42, { ...direct, price: '9.25' })] }))
assert.equal(priceLabel(realEdit), '$9.25')
assert.deepEqual(costRank(realEdit), [2, 9.25])

// ── Where a service is: on the plan's own, on added ones, and never invented ──
const [inTown, online, unplaced] = [{ place: 'Toronto, ON', online: true }, { online: true }, { place: 7, online: 'yes' }]
  .map((fields, i) => toolsFromRecs([tool(50 + i, fields)])[0])
assert.deepEqual([inTown, online, unplaced].map(whereLabel), ['Toronto, ON · online too', 'Online', null])
assert.equal(whereLabel(visibleTools([], withAdded([], cleanEdits(null), inTown))[0]), 'Toronto, ON · online too')

// ── A step for a support group lists groups, not a school that offers support ──
const school = tool(60, { name: 'Brain school', category: 'School', description: 'In-person and online support for learning disabilities' })
const circle = tool(61, { name: 'Tuesday circle', description: 'Adults with ADHD meet weekly' })
const coach = tool(62, { name: 'ADHD coach', description: 'One to one coaching' })
for (const name of ['Join a support group for learning disabilities', 'Try peer support', 'Go to a self-help group online']) {
  assert.deepEqual(toolsFromRecs([school, coach, circle], { name }).map(t => t.name), ['Tuesday circle'], name)
}
assert.deepEqual(toolsFromRecs([coach, circle], { name: 'Find a coach or a peer circle' }).map(t => t.name), ['ADHD coach', 'Tuesday circle'])

// ── Recommend more ──
assert.deepEqual([...words('Study schedules and the support services')].sort(), ['schedule', 'study'])
assert.ok(normWords(['Sensory Impairment', 'ADHD']).has('adhd') && normWords(['Sensory Impairment']).has('sensory'))
assert.equal(typeFor('app'), 'product')
assert.equal(typeFor('Education Support'), 'other')
const pool = [
  { id: U(21), name: 'Study skills workshop', description: 'Weekly study schedule coaching', category: 'Education Support', tags: [], ...direct, cost_type: 'paid', price: 40 },
  { id: U(22), name: 'Campus study hall', description: 'Free quiet study space', category: 'Education Support', tags: [], ...direct, cost_type: 'free', price: null },
  { id: U(23), name: 'Dog park', description: 'Off-leash area', category: 'park', tags: [], ...direct, cost_type: 'free', price: null },
  { id: U(24), name: 'Shown already', description: 'Study schedule help', category: 'x', tags: [], ...direct, cost_type: 'free', price: null },
  { id: U(25), name: 'Rated for ADHD', description: 'Coaching', category: 'x', tags: [], cost_type: null, price: null },
]
const ratings = new Map([[U(25), { sum: 9, count: 2, norms: { adhd: 2 } }]])
const more = rankMore(pool, { name: 'Set up a structured study schedule' }, { exclude: new Set([U(24)]), norms: ['ADHD'], ratings, limit: 5, hubUrl: 'https://hub.example/' })
// Free first among the ones that fit. Norm scores alone don't make a step match.
assert.deepEqual(more.map((t) => t.name), ['Campus study hall', 'Study skills workshop'])
assert.equal(more[0].url, `https://hub.example/resources/${U(22)}`)
assert.equal(more[0].resourceId, U(22))
const rated = rankMore(pool, { name: 'Try coaching' }, { exclude: new Set(), norms: ['ADHD'], ratings, limit: 5, hubUrl: 'x' }).find(t => t.resourceId === U(25))
assert.equal(rated.rating, 4.5)
assert.equal(reviewLabel(rated), '4.5 out of 5 · 2 reviews')
assert.equal(reviewLabel({ rating: 4.5 }), 'No rating listed')
assert.equal(reviewLabel({ rating: 6, reviews: 10 }), 'No rating listed')
assert.equal(priceLabel({ price: '  ' }), 'Cost not confirmed · ask the provider')
assert.equal(priceLabel({ costType: 'paid' }), 'Cost not confirmed · ask the provider')
assert.equal(priceLabel({ price: '2.25' }), 'Cost not confirmed · ask the provider')
assert.equal(priceLabel({ ...listed, costType: 'paid' }), 'Paid · price not listed')
assert.equal(priceLabel({ ...listed, price: '2.25' }), '$2.25')
const transport = { name: 'Plan transport to campus', description: 'For a student with ADHD', goal: 'Finish university' }
const saved = ['Calm', 'Todoist', 'TED Talks', 'Immigrant support group'].map((name, i) => tool(i, { name, description: 'Help for university students with ADHD', rating: 5, reviews: 400 }))
saved.push(tool(8, { name: 'Transit planner', ...listed, price: '2.25', helpsWith: [{ category: 'Design', points: ['Label colour palettes'] }] }))
const matched = toolsFromRecs(saved, transport)
assert.deepEqual(matched.map(t => t.name), ['Transit planner'])
assert.equal(priceLabel(matched[0]), '$2.25')
assert.deepEqual(matched[0].helpsWith, [])
assert.deepEqual(visibleTools(matched, { removed: [U(8)], added: [saved[0]] }).map(t => t.name), ['Calm'])
assert.equal(visibleTools(base, { removed: [], added: [saved[4]] })[4].name, 'Transit planner')
assert.equal(saved[4].helpsWith.length, 1, 'never rewrite the original plan')
assert.match(taskHints(['Join an immigrant group', 'Label colour palettes'], transport.name)[0], /route and its fare/)
assert.equal(toolsFromRecs([{ name: 'Campus hotel accommodations' }], { name: 'Ask for academic accommodations' }).length, 0)
assert.deepEqual(toolsFromRecs([{ name: 'Calm', description: 'Guided meditation' }], { name: 'Try meditation' }).map(t => t.name), ['Calm'])
assert.equal(rankMore(pool, { name: 'Go on' }, { exclude: new Set(), norms: [], ratings, limit: 1, hubUrl: 'x' }).length, 0)
assert.equal(fit(pool[2], words('study schedule'), normWords([]), undefined), 0)
// Never our own listing.
assert.ok(isSelfListing({ name: 'ResourceHub study guide' }) && isSelfListing({ name: 'x', is_first_party: true }) && !isSelfListing({ name: 'Study hall' }))
assert.equal(rankMore([{ ...pool[1], name: 'Autinerary study hall' }], { name: 'study' }, { exclude: new Set(), norms: [], ratings, limit: 3, hubUrl: 'x' }).length, 0)

// ── Labels, from ResourceHub's own data ──
const labels = labelsFor(
  { category: 'Education Support', tags: ['funding', 'charity', 'funding'], cost_type: 'free', cost_source: 'listed', source_type: 'operator', currency: 'CAD', age_ranges: ['young_adults_18_30'] },
  { hearing_impairment: 1, adhd: 3 },
  tagLabel,
)
assert.deepEqual(labels, {
  kind: 'Service',
  type: 'Education Support',
  tags: ['Funding resources', 'Charity'],
  norms: ['ADHD', 'Hearing impairment'],
  cost: 'Free',
  price: null, costType: 'free', costSource: 'listed', sourceType: 'operator', currency: 'CAD',
  ages: ['Young adults (18-30)'],
})
assert.equal(labelsFor({ category: 'app', tags: null, cost_type: null, price: 5 }).kind, 'Product')
assert.equal(labelsFor({ category: 'app', tags: null, cost_type: null, price: 5 }).cost, null)
assert.equal(labelsFor({ category: 'app', tags: null, cost_type: null, price: 5, cost_source: 'listed', source_type: 'operator' }).cost, 'Paid')
assert.equal(normLabel('sensory_deaf'), 'Deaf or Hard of Hearing')

console.log('milestoneTools: ok')

// A listing ResourceHub took down is hidden; one not checked yet, a failed check, or a tool that isn't a listing stays.
{
  const kept = tool(1), removed = tool(2), unchecked = tool(3), app = { id: 'app_x', name: 'An app', url: 'https://example.org' }
  const checked = new Set([U(1), U(2)])
  const listed = new Set([U(1)])
  assert.deepEqual(stillListed([kept, removed, unchecked, app], checked, listed).map((t) => t.name), ['Tool 1', 'Tool 3', 'An app'])
  assert.deepEqual(stillListed([kept, removed], new Set(), new Set()).map((t) => t.name), ['Tool 1', 'Tool 2'])   // nothing checked: nothing hidden
}
console.log('stillListed: ok')
