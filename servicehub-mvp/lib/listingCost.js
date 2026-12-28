// ResourceHub and Hurtle deploy separately. The offline tests compare both copies.
/**
 * Database rows use snake_case; saved plan tools use camelCase.
 * @typedef {{
 *   name?: string | null, category?: string | null, tags?: string[] | null, usualCost?: 'free' | 'paid' | 'income' | null,
 *   price?: number | string | null, currency?: string | null, kind?: string, type?: string | null,
 *   cost_type?: string | null, cost_source?: string | null, source_type?: string | null,
 *   source_ref?: string | null, import_batch?: string | null,
 *   costType?: string | null, costSource?: string | null, sourceType?: string | null,
 *   sourceRef?: string | null, importBatch?: string | null
 * }} CostEvidence
 */

/**
 * Only a direct operator's listed cost or a vendor's product price. STEP 78
 * backfilled 'listed' from numbers, and imports use both 'listed' and
 * 'operator'. Approval and last_verified_at don't verify the cost.
 * Return only the fields safe to pass on to a plan, never import identifiers.
 * @param {CostEvidence} row
 */
export function listedCost(row) {
  if (row.source_ref != null || row.sourceRef != null || row.import_batch != null || row.importBatch != null) return null
  const sourceType = row.source_type ?? row.sourceType
  const costSource = row.cost_source ?? row.costSource
  const type = row.cost_type ?? row.costType
  if ((row.sourceType != null && row.sourceType !== sourceType) ||
      (row.costSource != null && row.costSource !== costSource) ||
      (row.costType != null && row.costType !== type)) return null

  // products has no cost_source column. Never promote a community observation
  // or an imported operator price to a vendor offer.
  const product = row.kind === 'product' || (row.type === 'product' && sourceType === 'vendor')
  if (product) {
    if (sourceType !== 'vendor' || row.price == null || (costSource != null && costSource !== 'listed')) return null
  } else if (sourceType !== 'operator' || costSource !== 'listed') return null

  if (type != null && type !== 'free' && type !== 'paid') return null
  let price = null
  if (row.price != null) {
    // DECIMAL(10, 2) may arrive as text. In particular, Number(' ') is zero.
    if (typeof row.price !== 'number' && typeof row.price !== 'string') return null
    const raw = String(row.price).trim()
    if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(raw)) return null
    price = Number(raw)
    if ((type === 'free' && price !== 0) || (type === 'paid' && price === 0)) return null
  } else if (type == null) return null

  const currency = typeof row.currency === 'string' && /^[A-Z]{3}$/.test(row.currency) ? row.currency : null
  return { costType: type ?? (price === 0 ? 'free' : 'paid'), price, currency, sourceType, costSource }
}

// Kinds of place where going in normally costs money, or normally doesn't.
// STEP 78 guessed cost_type from the kind of place, and imports copied some
// from the provider's own page. Neither confirms today's price.
const usuallyPaid = new Set(['restaurant', 'café', 'cafe', 'hotel', 'museum', 'recreation', 'swimming', 'horseback riding',
  'amusement park', 'zoo & aquarium', 'cinema', 'store', 'animal therapy'])
const unguessable = new Set(['doctor', 'dentist', 'bank'])
const publicSchool = /\b(?:public school|catholic|elementary|secondary|high school|middle school|junior school|collegiate|composite)\b|(?:^|[^\p{L}])[ée]cole(?=$|[^\p{L}])/iu
const feeSchool = /\b(?:private|priv[ée]e?|academy|montessori|prep|preparatory|international|islamic|christian|language)\b/i

/** What this kind of place usually costs. Always shown as “usually … check first”, never as a price.
 * A doctor, an osteopath or a private school is not “usually free”. 'income': it depends on what somebody earns.
 * @param {CostEvidence} row @returns {'free' | 'paid' | 'income' | null} */
export function usualCost(row) {
  if (listedCost(row) || row.kind === 'product' || row.type === 'product') return null
  if (row.usualCost === 'free' || row.usualCost === 'paid' || row.usualCost === 'income') return row.usualCost
  if (row.tags?.includes('income_based_fees')) return 'income'
  const type = row.cost_type ?? row.costType
  if ((type !== 'free' && type !== 'paid') || (row.costType != null && row.costType !== type)) return null
  // A free place with a price, or a paid one at zero, says nothing.
  if (row.price != null && Number(row.price) > 0 !== (type === 'paid')) return null
  const kind = String(row.category ?? '').trim().toLowerCase()
  if (unguessable.has(kind)) return null
  if ((row.cost_source ?? row.costSource) === 'listed') return type
  if (type === 'paid') return usuallyPaid.has(kind) ? type : null
  if (kind !== 'school') return type
  const name = String(row.name ?? '')
  return publicSchool.test(name) && !feeSchool.test(name) ? type : null
}

/** A price copied from the provider's own page into an import. Worth showing, not proof of today's price.
 * @param {CostEvidence} row */
function copiedPrice(row) {
  const raw = String(row.price ?? '').trim()
  if (listedCost(row) || row.kind === 'product' || row.type === 'product' || (row.cost_type ?? row.costType) !== 'paid' ||
      (row.cost_source ?? row.costSource) !== 'listed' || !/^\d{1,8}(?:\.\d{1,2})?$/.test(raw) || !Number(raw)) return null
  return Number(raw)
}

/** The amount a price limit or a price sort can use; null when nothing says. @param {CostEvidence} row */
export function knownPrice(row) {
  const cost = listedCost(row)
  if (cost) return cost.costType === 'free' ? 0 : cost.price
  return copiedPrice(row) ?? (usualCost(row) === 'free' ? 0 : null)
}

/** What a saved plan keeps of a cost: the listed one, or only what such a place usually costs. Never import
 * identifiers, and never a guess as a price. @param {CostEvidence} row */
export function planCost(row) {
  return listedCost(row) ?? { price: null, costType: null, usualCost: usualCost(row) }
}

/** Free, usually free, by income, then by price, then paid with no price, then unknown: “free first, or if none,
 * the cheapest”. The planner does the same (cost_order in tool_recommendation_agent.py).
 * @param {CostEvidence} row @returns {[number, number]} */
export function costRank(row) {
  const cost = listedCost(row)
  if (cost?.costType === 'free') return [0, 0]
  if (cost?.price != null) return [2, cost.price]
  const usual = cost ? 'paid' : usualCost(row)
  return usual === 'income' ? [1, 1] : [usual === 'free' ? 1 : usual === 'paid' ? 3 : 4, 0]
}

/** The Free and Paid filters. A guess counts, because its label says “usually … check first”.
 * @param {CostEvidence} row @param {'free' | 'paid'} wanted */
export function fitsCost(row, wanted) {
  const cost = listedCost(row)
  if (cost) return cost.costType === wanted
  return wanted === 'free' ? usualCost(row) === 'free' : (row.cost_type ?? row.costType) === 'paid' || row.usualCost === 'paid'
}

/** @param {CostEvidence} row */
export function costLabel(row) {
  const cost = listedCost(row)
  if (!cost) return null
  if (cost.costType === 'free') return 'Free'
  if (cost.price == null) return 'Paid'
  if (!cost.currency) return `${cost.price.toFixed(2)} · confirm currency`
  return new Intl.NumberFormat('en-CA', { style: 'currency', currency: cost.currency }).format(cost.price)
}

/** @param {CostEvidence} row */
export function priceLabel(row, showPaid = false) {
  const label = costLabel(row)
  if (!label) {
    if (row.kind === 'product' || row.type === 'product') return 'Price not confirmed · ask the seller'
    const copied = copiedPrice(row)
    if (copied != null && typeof row.currency === 'string' && /^[A-Z]{3}$/.test(row.currency)) {
      return `Listed at ${new Intl.NumberFormat('en-CA', { style: 'currency', currency: row.currency }).format(copied)}, check first`
    }
    const usual = usualCost(row)
    if (usual === 'income') return 'Fees based on income, ask first'
    return usual ? `Usually ${usual}, check first` : 'Cost not confirmed · ask the provider'
  }
  if (label === 'Paid') return 'Paid · price not listed'
  return showPaid && label !== 'Free' ? `Paid · ${label}` : label
}

// A first-visit tag has no separate price provenance, even on a paid listing.
/** @param {string} id @param {(id: string) => string} name */
export function listingTagLabel(id, name) {
  return id === 'free_first_visit' ? 'Ask about first-visit fees' : name(id)
}