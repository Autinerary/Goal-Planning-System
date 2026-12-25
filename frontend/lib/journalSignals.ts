/** Local hints, never a diagnosis or a score. Don't use questions as the person's own words. */
type Entry = { summary?: string; freeFormText?: string; questions?: { a?: string }[] }

export function entryWords(entry: Entry) {
  const answers = Array.isArray(entry.questions) ? entry.questions.map(qa => qa?.a) : []
  const words = (typeof entry.freeFormText === 'string' ? entry.freeFormText.trim() : '')
  const parts = new Set<string>()
  if (words) parts.add(words)
  for (const answer of answers) {
    if (typeof answer === 'string' && answer.trim() && !words.includes(answer.trim())) parts.add(answer.trim())
  }
  // A legacy summary is typically a prefix of the answers, not another entry.
  const summary = entry.summary?.trim()
  if (!words && summary && summary !== 'Reflection recorded' && ![...parts].join('\n').includes(summary.replace(/\.\.\.$/, ''))) parts.add(summary)
  return [...parts].join('\n')
}

export const AFTERNOON_REVIEW = '/calendar?review=afternoon'

export function journalSignals(words: string) {
  const text = words.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ')
  const later = /\b(?:mornings? (?:are |is |feel |felt |were )?(?:too |really |so )?(?:hard|tough|difficult|exhausting|rough)|(?:struggle|can't focus) (?:in |with )(?:the )?mornings?|(?:prefer |better in (?:the )?)afternoons?)\b/.test(text)
    && !/\b(?:can't|cannot|don't|do not|never) (?:do |prefer |work in (?:the )?)?afternoons?\b/.test(text)
  const tired = /\b(?:exhaustion|exhausted|burn(?:t|ed)? out|burnout|drained|too tired|low energy)\b/.test(text) && !/\b(?:not|no longer) (?:exhausted|too tired|drained)\b/.test(text)
  const stuck = /\b(?:freez(?:e|ing) (?:up|when|at|before|on)|froze(?: up)?|stuck|can't start|couldn't start|overwhelmed)\b/.test(text) || /\bfreezing\b/.test(text) && tired
  // Asking what something costs, or reporting a waived fee, isn't a money problem.
  const cost = /\b(?:(?:can't|cannot|couldn't|unable to) (?:afford|pay)|(?:don't|do not) have (?:enough |any )?money|no money(?! (?:worries|problems|issues))|low[- ]income|unaffordable|too (?:expensive|much money))\b/.test(text.replace(/\b(?:isn't|wasn't|not|never) too (?:expensive|much money)\b/g, ''))
    || /\b(?:costs?|fees?|price) (?:is |are |was |were )?(?:too high|a (?:problem|barrier|struggle)|an issue|stops? me|worr(?:y|ies) me)\b/.test(text)
    || /\b(?:need help (?:paying|with)|worried about|struggling with) (?:the )?(?:costs?|fees?|price)\b/.test(text.replace(/\b(?:not|never|no longer) (?:worried about|struggling with)\b/g, ''))
  const themes = [later && 'timing', tired && 'low energy', stuck && 'getting stuck', cost && 'cost'].filter(Boolean)
  const action = cost ? `Try one short message: “Is there a free way to start${later ? ' in the afternoon' : ''}, or help with the cost?” You can stop at a draft.`
    : later ? 'Would one short afternoon block work better? You can review a later start on Calendar.'
    : tired || stuck ? 'Rest is an option. If you want to start, just open the material and pick one thing you need.'
    : 'Which part of the day would you like to repeat or change?'
  const observation = themes.length ? `I noticed words about ${themes.join(' and ')}. ${action}` : `I can’t tell what stood out from this entry alone. ${action}`
  return { later, tired, stuck, cost, observation, hasClue: themes.length > 0 }
}