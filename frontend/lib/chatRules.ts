/**
 * What a model may not state as fact in a chat: it has no directory, no saved picks and no other people's results.
 * A sentence that names a provider, gives a link, a phone number or a price, or claims such a result is taken out.
 * The rest of the answer stays. The same rules as the backend's (core/chat_rules.py), for answers written on the
 * person's own device, and tested on the same examples.
 */

// Ordinary words that come before “centre” or “services” in advice, or start a sentence.
const ordinary = ('the a an your their its any some local ask call email contact visit try use find check if when most many student students disability ' +
  'accessibility accessible health mental counselling counseling community career careers learning academic crisis emergency campus family public ' +
  'university college school support peer social and of for legal aid employment human wellness writing tutoring library recreation medical youth city ' +
  'or tell look at to from with this that these those each every one online walk-in hr').split(' ')
const mayName = ('i hurtle resourcehub autinerary path saved settings focus calendar journal monday tuesday wednesday thursday friday saturday sunday ' +
  'january february march april may june july august september october november december adhd autism pomodoro mom mum dad dr').split(' ')

// No lookbehind in this file: it runs in the browser, and Safari before 16.4 can't load a file that has one.
const organisation = /(?:^|[^\p{L}\p{N}_])((?:[A-Z][\p{L}\p{N}_&’'-]*\s+(?:(?:of|for|and|the|&)\s+)?){1,5})(?:Clinic|Foundation|Association|Charity|Organi[sz]ation|Helpline|Hotline|Institute|Initiative|Society|Network|Alliance|Council|Coalition|Cent(?:re|er)|Hospital|Services?|Program(?:me)?|Line)(?![\p{L}\p{N}_])/gu
const sendTo = /\b(?:[Cc]ontact|[Vv]isit|[Tt]ry|[Cc]all|[Uu]se|[Dd]ownload|[Jj]oin|[Rr]ecommend|[Ll]ook up|[Ss]earch for|[Cc]heck out|[Ss]ign up (?:for|with))\s+(?:the\s+)?([A-Z][\p{L}\p{N}_’'-]*)/gu
// Any address, but not a file (“resume.pdf”).
const link = /https?\s*:|www\s*\.|[\p{L}\p{N}_]@[\p{L}\p{N}_]|[\p{L}\p{N}_-]{2,}\.(?!(?:pdf|docx?|txt|xlsx?|pptx?|png|jpe?g|csv|zip|mp3|mp4|md|js)(?![\p{L}\p{N}_]))[a-z]{2,}(?![\p{L}\p{N}_])/u
const phone = /(?:\d[ ().+-]{0,2}){7}/
const date = /\b\d{4}-\d{2}-\d{2}\b/g
const price = /\b(?:costs?|charges?|fees?|prices?|priced|sessions?|appointments?|therap\w+|covers?|coverage|grants?|benefits?|bursar\w+|rebates?|credits?|per (?:hour|visit|session))\b/i
const amount = /[$€£₹]\s*\d/
const claim = new RegExp([
  "\\b(?:no saved (?:tools|resources|picks)|your (?:saved )?(?:list|picks) (?:has|have|contains?|includes?|is empty|are empty)",
  "(?:there (?:are|is)|you have|you['’]ve saved) \\w+ (?:in your (?:saved )?list|(?:saved )?(?:picks?|listings?|matches))",
  "(?:i|we)?\\s*(?:found|matched) (?:\\d+|\\w+) (?:\\w+ )?(?:people|users|matches|listings|services)",
  "similar (?:people|users)|success patterns?|(?:people|others) like you|worked for (?:others|other people|similar))\\b",
].join('|'), 'i')
// The end of a sentence, but not “Dr. Lee” or “e.g. Monday”.
const stop = /\b(?:Dr|Mrs?|Ms|Prof|St|vs|e\.g|i\.e)\.|([.!?])(?=\s+["“(*]*[A-ZÀ-Þ0-9])/g
const numbered = /^(\s*)\d+([.)]\s)/

const sentences = (line: string) => line.replace(stop, (found, end) => (end ? `${found}\u0000` : found)).split('\u0000')
const bare = (word: string) => word.replace(/^[’']+|[’']+$/g, '').toLowerCase()

// The directory of crisis lines is the one address we give a model (backend core/crisis.py), so an answer keeps it.
const ourLink = /(?:https?:\/\/)?(?:www\.)?findahelpline\.com\b\/?/gi

function unsupported(whole: string, said: string) {
  const sentence = whole.replace(ourLink, ' ')
  const known = new Set((said.match(/[\p{L}\p{N}_’'-]+/gu) || []).map((w) => w.replace(/^[’'-]+|[’'-]+$/g, '').toLowerCase()))
  const isKnown = (word: string, list: string[]) => list.includes(bare(word)) || known.has(bare(word))
  return Array.from(sentence.matchAll(organisation)).some((m) => m[1].trim().split(/\s+/).some((w) => !isKnown(w, ordinary))) ||
    Array.from(sentence.matchAll(sendTo)).some((m) => !isKnown(m[1], ordinary) && !mayName.includes(bare(m[1]))) ||
    // Someone who brought up an amount is being helped with the sums.
    (price.test(sentence) && amount.test(sentence) && !amount.test(said)) ||
    link.test(sentence) || phone.test(sentence.replace(date, ' ')) || claim.test(sentence)
}

/** The reply without the sentences it has no source for, or '' when too little is left. `said` is what the person
 *  wrote: a name they used is theirs, and so are sums with their own amounts. */
export function withoutUnsupported(reply: string, said = ''): string {
  const lines: string[] = []
  let number = 0
  let cut = false
  for (const line of reply.split('\n')) {
    let text = sentences(line).filter((s) => !unsupported(s, said)).join('').trimEnd()
    if (text !== line.trimEnd()) {
      cut = true
      if (!/[\p{L}\p{N}_]{2}/u.test(text.replace(numbered, ''))) continue
    }
    // A list that lost a step is numbered again.
    if (numbered.test(text)) {
      number = /^\s*1[.)]\s/.test(text) ? 1 : number + 1
      text = text.replace(numbered, `$1${number}$2`)
    }
    lines.push(text)
  }
  if (!cut) return reply
  const text = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()
  return (text.match(/[\p{L}\p{N}_]+/gu) || []).length >= 8 ? text : ''
}
