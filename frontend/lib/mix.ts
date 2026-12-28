/** What “People with your mix” says, the same on the Path, in Path Market and from the Explorer. For pages: which
 * choices were compared is only ever read on the server (lib/mixStories.ts). */

/** With one or two, a reader could tell who wrote them. So that looks the same as none (STEP 111 does the same). */
export const FEWEST = 3

export const NONE_YET = 'Fewer than three people with your mix have shared a story so far, and we never show fewer than three.'
export const NO_CHOICES = 'Save the private norms that matter most to you, and we can look for people who share them.'
export const NOT_CHECKED = 'We couldn’t check for stories right now.'

export const sharedLine = (shared: number) => shared >= 3 ? 'Each of them shares at least three of your private norms.'
  : shared === 2 ? 'Each of them shares at least two of your private norms.' : 'Each of them shares at least one of your private norms.'
