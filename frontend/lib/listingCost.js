// ResourceHub and Hurtle deploy separately. The offline tests compare both copies.
/**
 * Database rows use snake_case; saved plan tools use camelCase.
 * @typedef {{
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
  if (!label) return row.kind === 'product' || row.type === 'product'
    ? 'Price not confirmed · ask the seller' : 'Cost not confirmed · ask the provider'
  if (label === 'Paid') return 'Paid · price not listed'
  return showPaid && label !== 'Free' ? `Paid · ${label}` : label
}

// A first-visit tag has no separate price provenance, even on a paid listing.
/** @param {string} id @param {(id: string) => string} name */
export function listingTagLabel(id, name) {
  return id === 'free_first_visit' ? 'Ask about first-visit fees' : name(id)
}