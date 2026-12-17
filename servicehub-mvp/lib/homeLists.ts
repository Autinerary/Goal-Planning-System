const lists = [
  { id: 'matches', title: 'For you', account: true },
  { id: 'recent', title: 'Recently added' },
  { id: 'prices', title: 'Lowest prices' },
  { id: 'helpful', title: 'Helpful reviews' },
  { id: 'explore', title: 'Suggestions' },
  { id: 'nearby', title: 'Near you', account: true },
  { id: 'ratings', title: 'Community ratings' },
  { id: 'categories', title: 'Ratings by category' },
  { id: 'concerns', title: 'Community concerns' },
  { id: 'patterns', title: 'Community patterns' },
] as const

export type HomeList = typeof lists[number]

/** A URL selects one list, not an instruction to fetch every home feed. */
export function homeLists(signedIn: boolean, requested?: string | string[]) {
  const available = lists.filter(item => signedIn || !('account' in item))
  const active = available.find(item => item.id === requested) ?? available[0]
  return { available, active }
}