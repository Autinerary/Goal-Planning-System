// The views Races opens in (app/races/page.tsx): your island, the stepping stones, or the list. Track View showed the
// same route as the stepping stones, so it is part of them now, as ways of laying the route out.

export type RacesView = 'island' | 'stones' | 'list'
/** In the order of the switch. */
export const VIEW_ORDER: RacesView[] = ['island', 'stones', 'list']

/** The view a saved choice or a link names: an old choice or link to Track View opens the stepping stones. */
export function viewNamed(v: unknown): RacesView | null {
  if (v === 'track') return 'stones'
  return VIEW_ORDER.includes(v as RacesView) ? v as RacesView : null
}

/** The ways the stepping stones can be laid out. */
export const ROUTE_SHAPES = [
  { id: 'stones', label: 'By area' },
  { id: 'pads', label: 'Any order' },
  { id: 'one', label: 'As One' },
  { id: 'separate', label: 'Separate' },
] as const
export type RouteShape = (typeof ROUTE_SHAPES)[number]['id']
