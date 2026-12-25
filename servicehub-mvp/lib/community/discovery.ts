/** Browsing excludes empty shells. The writer can still start a group by joining it. */
export function discoverableGroup(group: { joined?: boolean; member_count?: number }) {
  return group.joined === true || (typeof group.member_count === 'number' && Number.isSafeInteger(group.member_count) && group.member_count > 0)
}

export type FeedTopics = { norms: string[]; areas: string[] }
export type TopicTags = { barrier_tags?: string[] | null; category_tags?: string[] | null }

const tagList = (tags: unknown): tags is string[] => Array.isArray(tags) && tags.every(t => typeof t === 'string' && t.trim())

export function checkedTopics(topics?: FeedTopics | null): FeedTopics | null {
  return topics && tagList(topics.norms) && tagList(topics.areas) ? topics : null
}

/** These three sort controls also restrict which posts the server returns. */
export function restrictsPosts(sort: string) {
  return sort === 'solved' || sort === 'unanswered' || sort === 'solutions'
}

/** Failed reads never advertise the full taxonomy. Leave applied options removable. */
export function offeredTopics(topics: FeedTopics | null, barriers: string[], conditions: string[], areas: string[]): FeedTopics {
  return {
    norms: [...new Set([...(topics?.norms ?? []), ...barriers, ...conditions.map(c => c.split(':')[0])])],
    areas: [...new Set([...(topics?.areas ?? []), ...areas])],
  }
}

/** Do not infer availability from page one or expose individual post details. */
export async function feedTopics(read: (start: number, end: number) => PromiseLike<{ data: TopicTags[] | null; error: unknown }>): Promise<FeedTopics | null> {
  const norms = new Set<string>()
  const areas = new Set<string>()
  for (let start = 0; start < 20_000; start += 1000) {
    const { data, error } = await read(start, start + 999)
    if (error || !Array.isArray(data)) return null
    for (const row of data) {
      if (!row || ![row.barrier_tags, row.category_tags].every(tags => tags == null || tagList(tags))) return null
      for (const n of row.barrier_tags ?? []) norms.add(n)
      for (const a of row.category_tags ?? []) areas.add(a)
    }
    if (data.length < 1000) return { norms: [...norms], areas: [...areas] }
  }
  return null // unknown availability, not an empty community
}