// A request opens a draft, never a write. Only call this with the person's own
// input. In particular, neither an answer nor a journal draft is a command.
const journal = /^(?:(?:please|can you|could you|would you|i want to|i need to)\s+)*(?:(?:save|add|write|log|record|put|keep|make|create|start)(?:\s+(?:this|it|that))?(?:\s+(?:to|in|into|as))?\s+)?(?:(?:my|a|the|new|a new)\s+)?(?:(?:journal|diary)(?: entry)?|(?:private |quick )?notes?(?: (?:to|for) (?:self|myself|me))?|reflection)\b[\s:,.!?–—-]*/i
const negative = /\b(?:don['’]?t|do not|never|stop|cancel|not going to|won['’]?t|can['’]?t|cannot|didn['’]?t|did not|please no)\b/i
const withheld = /\b(?:keep (?:this|it) private|(?:this|it) is private|not for (?:ai|chat)|(?:don['’]?t|do not|never)\s+(?:send|share|tell|record|store|save|write (?:it |this )?down))\b/i
// “Yes, please book it.” “Let's schedule that.”
const lead = /^(?:(?:yes|yeah|yep|ok(?:ay)?|sure|great|perfect|(?:sounds|looks) good|that works|let['’]?s|please|can you|could you|would you|i want to|i need to|i['’]d like to)\b[\s,.!:–—-]*)+/i
const booking = /^(?:schedule|book(?!\s+(?:clubs?|recommendations?|lists?|shops?|stores?|about|by)\b)|reserve|pencil in|block (?:out|off))\b/i
// The object is a block of time, not a free service ('find a free 30 minute assessment').
const freeBlock = /^(?:find|show|get|give) (?:me )?(?:a )?(?:(?:free|open|available) )?(\d+)[ -]+(?:(?:free|open|available) )?(min(?:ute)?s?|h(?:ou)?rs?)\b(?:[ -]+(?:slot|block|window|of free time))?(?=\s+(?:today|tomorrow|to|for|on|this|in my calendar)\b|[.?!]*$)/i

/** @param {string} words @param {string} role */
export function requestFor(words, role) {
  const text = words.trim()
  // Err on the side of privacy: never hand a possible private note to chat,
  // even if the person is asking *not* to write it down.
  if (withheld.test(text)) return 'private'
  // An explicit Journal request is already local. “Private:” or a word
  // like “private-sector” in its body should not discard the draft.
  if (journal.test(text)) return 'journal'
  if (/\bprivate\s*(?:[:–—-]|$)/i.test(text)) return 'private'
  if (/\b(?:journal|diary|notes? (?:to|for) (?:myself|self|me)|private (?:notes?|reflection)|quick notes?|(?:my|this|a) notes?|(?:in|to|into) (?:my |the )?notes?)\b|\bnotes?\s*:/i.test(text)) {
    if (negative.test(text)) return 'private'
    // A question about an existing entry isn't a new note or permission to
    // transmit one. The separate reader asks before looking at any entry.
    if (/\b(?:journal|diary)\b/i.test(text) && /^(?:what|why|how|do you|did you|have you|(?:please |can you |could you |would you )?(?:summari[sz]e|review|analy[sz]e|reflect on|notice|spot))\b/i.test(text)) return 'observe'
    return /^(?:(?:please|can you|could you|would you)\s+)*(?:read|show|view|open)\b/i.test(text) ? 'notes' : 'journal'
  }
  const command = text.replace(/^(?:(?:please|can you|could you|would you|i want to|i need to)\s+)+/i, '')
  if (/^(?:add|set|create|start|new|plan) (?:me )?(?:a |my )?(?:new )?goal\b/i.test(command)) return 'goal'
  if (negative.test(text)) return 'talk'
  if (/^(?:undo|uncheck|reopen) (?:my |the |this )?task\b/i.test(command)) return 'tasks'
  if (/^(?:undo|uncheck|reopen|mark .*incomplete)\b/i.test(command)) return 'undo'
  if (/^(?:what(?:'s|’s| is| do I have) (?:on|in) my (?:calendar|schedule)|show (?:me )?(?:my )?(?:calendar|schedule|day|week)|agenda|upcoming tasks)\b/i.test(command)) return 'agenda'
  if (/^(?:show (?:me )?(?:my |the )?tasks|(?:my |today['’]s )?tasks|(?:mark|complete|finish|tick|check off) (?:my |the |this )?task)\b/i.test(command)) return 'tasks'
  const agreed = text.replace(lead, '')
  if (freeBlock.test(plainly(agreed))) return 'schedule'
  if (booking.test(agreed) || /^(?:add (?:a |another |an? new )?(?:task|event)|remind me|put .* (?:on|at|tomorrow|today|in (?:my |the )?calendar)|add .* (?:on|to|in) (?:my |the )?calendar|make time for|set aside)\b/i.test(agreed) ||
      (role === 'calendar_optimization' && !/[?]/.test(text) && /^(?:(?:(?:next |this )?(?:sun|mon|tues|wednes|thurs|fri|satur)day|today|tomorrow)(?:$| (?:at |from |\d|noon|midnight))|at \d|\d{1,2}:\d{2}|\d+\s*[ap]m)/i.test(agreed))) return 'schedule'
  if (/\b(?:make (?:that|it|this|this step|the step|my step) (?:easier|smaller|shorter|simpler)|shrink|simplify|break (?:this|it|that|this step|the step) down|(?:this|that|it|step|task) (?:feels |is )?too (?:much|hard|big|large)|change (?:my|this|the) step|rewrite|restore (?:the )?original)\b/i.test(text) ||
      (role === 'adaptation' && /^(?:feels? )?too (?:big|large|much|hard)\b/i.test(command))) return 'change'
  if (/^(?:(?:show|find|list|open) (?:me )?)?(?:(?:my|the|saved|some) )*(?:tools?|resources?|recommendations?)\b|^what (?:can|could|would) help\b/i.test(command)) return 'tools'
  if (/^(?:(?:i['’]?m |i am |i['’]ve |i |all )?(?:done|finished|completed|did it)(?: (?:it|this|that|(?:this |the |my )?(?:step|milestone)))?|mark .* (?:done|complete)|complete (?:this |my |the )?(?:step|milestone))[.!]*$/i.test(command)) return 'finish'
  if (/\b(?:next step|what['’]s next|what comes next|show (?:me )?(?:my |the )?(?:steps|path|plan))\b/i.test(text)) return 'path'
  return 'talk'
}

/** @param {string} words */
export function journalText(words) {
  return words.trim().replace(journal, '').replace(/^(?:save|put|add|write) (.+?) (?:in|to|into) (?:my |the )?(?:journal|notes)[.!]?$/i, '$1').trim()
}

const week = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday']
const two = n => String(n).padStart(2,'0')
const iso = d => `${d.getFullYear()}-${two(d.getMonth()+1)}-${two(d.getDate())}`

const months = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec']
const month = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?'
const written = new RegExp(String.raw`\b(?:(sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)(?:day)?\.?,?\s+)?(?:the\s+)?(?:(20\d\d)-(\d\d)-(\d\d)\b|` +
  String.raw`(?:(${month})\.?\s+(\d{1,2})(?:st|nd|rd|th)?|(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(${month}))\b(?!\s*(?::|[ap]\.?m\b|min|h(?:ou)?rs?\b|km\b|%))(?:,?\s+(20\d\d)\b)?)`, 'gi')
/** “Tuesday, December 29” or “5 January” as one date: the next time it comes round. A day of the week that doesn't
 * agree with it stays beside it, so neither is chosen. @param {string} words @param {Date} now */
const dated = (words, now) => words.replace(written, (whole, day, y, mm, dd, m1, d1, d2, m2, y2) => {
  const at = mm ? Number(mm) - 1 : months.indexOf((m1 || m2).slice(0, 3).toLowerCase()), n = Number(dd || d1 || d2), year = Number(y || y2)
  let d = new Date(year || now.getFullYear(), at, n, 12)
  if (!year && iso(d) < iso(now)) d = new Date(now.getFullYear() + 1, at, n, 12)
  if (d.getMonth() !== at || d.getDate() !== n) return whole
  const name = day && week.find(w => w.startsWith(day.toLowerCase().slice(0, 3)))
  return `${name && name !== week[d.getDay()] ? `${name} ` : ''}${iso(d)}`
})

// Consume both ends together, BEFORE the single-time parser. Bare 9 to 10
// needs a period; 09:00–10:00 is a clock range. Never infer an overnight end.
const interval = /(?:^|\s)(?:(from|at)\s+)?(\d{1,2})(?::(\d{1,2}))?(?:\s*([ap])\.?m\.?)?\s*(?:to\b|until\b|[-–—])\s*(\d{1,2})(?::(\d{1,2}))?(?:\s*([ap])\.?m\.?)?(?![\d:a-z])/gi
function clock(raw, mm, period) {
  const h = Number(raw)
  if ((mm && (mm.length !== 2 || Number(mm) >= 60)) || h > 23 || (period && (!h || h > 12))) return NaN
  return (period ? h % 12 + (period.toLowerCase() === 'p' ? 12 : 0) : h) * 60 + Number(mm || 0)
}

// Said another way: “between 2 and 3 PM”, “half an hour”.
const plainly = (/** @type {string} */ words) => words.replace(/\bbetween (?=\d)([^,.;!?\n]{1,12}?) and (?=\d)/gi, 'from $1 to ')
  .replace(/\bhalf an hour\b/gi, '30 minutes').replace(/\b(?:an|one) hour and a half\b/gi, '90 minutes').replace(/\b(?:an|one) hour\b/gi, '60 minutes')

/** The day and time an answer suggests, for “Book it”. It only fills in the form the person checks: an answer never
 * opens one, names the task or saves anything.
 * @param {string} answer @param {Date} now */
function suggested(answer, now) {
  answer = dated(plainly(answer).replace(/\b([ap])\.\s?m\b\.?/gi, '$1m'), now)
  const days = /\b(?:(?:\w+day )?\d{4}-\d\d-\d\d|(?:next |this )?(?:sun|mon|tues|wednes|thurs|fri|satur)day|today|tomorrow)\b/gi
  const times = /\b\d{1,2}(?::\d\d)?(?:\s*[ap]m\b)?\s*(?:to|until|[-–—])\s*\d{1,2}(?::\d\d)?\s*[ap]m\b|\b\d{1,2}(?::\d\d)?\s*[ap]m\b|\b\d{1,2}:\d\d\b|\bnoon\b/gi
  // Each time goes with the day named just before it, or after it in the same sentence: “Today is Sunday, so try
  // Tuesday at 10:00” is about Tuesday.
  const said = []
  let before = ''
  for (const sentence of answer.split(/[.!?;](?=\s|$)|\n/)) {
    const named = [...sentence.matchAll(days)]
    for (const at of sentence.matchAll(times)) {
      const day = named.filter(d => d.index < at.index).pop()?.[0] || named[0]?.[0] || before
      if (day) said.push(`${day} ${/^noon/i.test(at[0]) ? '' : 'at '}${at[0]}`)
    }
    before = named.pop()?.[0] || before
  }
  // It often ends with the words to type (“Schedule Sunday at 10:00 AM”).
  const typed = (answer.match(/\b(?:schedule|book)\b[^”"\n]*/gi) || []).pop()
  const drafts = [typed, ...said].flatMap(words => words ? [{ words, ...scheduleDraft(words, '', now) }] : []).filter(d => d.date && d.time)
  // “It's 9:14 on Sunday, so try Monday at 10”: the time it is isn't the suggestion.
  const past = (/** @type {{words:string, time:string}} */ d) => new RegExp(`\\b(?:today|${week[now.getDay()]}|${iso(now)})\\b`, 'i').test(d.words) &&
    d.time <= `${two(now.getHours())}:${two(now.getMinutes())}`
  const found = drafts.find(d => !past(d)) || drafts[0]
  if (!found) return
  // “for 45 minutes”, not “with a 15-minute buffer”.
  const long = /\b(\d{1,3})[- ]?(min|hour|hr)[a-z]*\b(?![^.!?\n]{0,12}\b(?:buffer|break|rest|breath|cushion|gap))/i.exec(answer)
  if (long && found.minutes === '15') found.minutes = String(Number(long[1]) * (/^h/i.test(long[2]) ? 60 : 1))
  return found
}

// Local calendar days (not UTC). Unsupported/invalid times and dates stay
// blank for the user to supply. A bare hour is called out for confirmation.
/** @param {string} words @param {string} step @param {Date} [now] @param {string} [answer] the suggestion they are answering */
export function scheduleDraft(words, step, now = new Date(), answer = '') {
  const command = dated(plainly(words.trim()), now).replace(lead, '')
  const freeTime = freeBlock.test(command)
  let name = command.replace(freeBlock, '$1 $2').replace(/^(?:schedule|put|add|book(?: me)?(?: in)?|reserve|pencil in|block (?:out|off)|remind me to|make time for|set aside)\b\s*(?:(?:a |another |an? new )?(?:task|event)\b)?[\s:-]*/i, '')
    .replace(/\b(?:to|on|in) (?:my |the )?calendar\b/i, ' ')
  const repeats = /\b(?:each|every|daily|nightly|monthly|yearly|annually|(?:bi)?weekly|recurr?ing|repeats?|repeating|weekdays|weekends|\w+days)\b/i.test(words)
  let date = freeTime ? iso(now) : '', time = '', minutes = '15', ambiguous = false, weekday = false
  name = name.replace(/\b(?:(?:on|for)\s+)?(\d{4}-\d\d-\d\d|(?:next |this )?(?:sun|mon|tues|wednes|thurs|fri|satur)day|today|tomorrow)\b/i, (_, value) => {
    const day = value.toLowerCase()
    if (/^\d/.test(day)) {
      const d = new Date(day+'T12:00:00')
      date = iso(d) === day ? day : ''
    } else {
      const i = week.indexOf(day.replace(/^(next|this) /, ''))
      weekday = i >= 0
      const offset = i < 0 ? Number(day === 'tomorrow') : (i - now.getDay() + 7) % 7
      const d = new Date(now)
      d.setDate(d.getDate() + (offset || (day.startsWith('next ') ? 7 : 0)))
      date = iso(d)
    }
    return ' '
  })
  let durationGiven = false
  name = name.replace(/(?:^|\s)(?:for\s+)?([+-]?(?:\d*\.)?\d+)\s*(mins?|minutes?|hrs?|hours?)\b/i, (_, n, unit) => {
    durationGiven = true
    const length = Number(n) * (/^h/i.test(unit) ? 60 : 1)
    minutes = Number.isInteger(length) && length >= 1 && length <= 1440 ? String(length) : ''
    return ' '
  })
  let ranged = false
  name = name.replace(interval, (whole, cue, a, am, ap, b, bm, bp) => {
    if (!cue && !am && !ap && !bm && !bp) return whole // e.g. “read pages 1–5”
    if (ranged) { time = ''; minutes = ''; return ' ' }
    ranged = true
    const military = am && bm && a.length === 2 && b.length === 2
    const start = clock(a, am, ap || bp)
    const end = clock(b, bm, bp || ap)
    if ((ap || bp || military) && end > start && (!durationGiven || Number(minutes) === end - start)) {
      time = `${two(Math.floor(start / 60))}:${two(start % 60)}`
      minutes = String(end - start)
    } else minutes = ''
    return ' '
  })
  if (!ranged) name = name.replace(/\b(?:at\s+)?(noon|midnight)\b/i, (_, word) => {
    time = /^noon$/i.test(word) ? '12:00' : '00:00'
    return ' '
  }).replace(/\b(?:(?:at|from)\s+|(?=\d{1,2}(?::|\s*[ap]\.?m)))(\d{1,2})(?::(\d\d))?(?:\s*([ap])\.?m\.?)?(?![\d:a-z])/i, (_, raw, mm, period) => {
    if (time) { time = ''; return ' ' }
    let h = Number(raw)
    if (Number(mm || 0) > 59 || h > 23 || (period && (h < 1 || h > 12))) return ' '
    // “at 2:00” is a question too. Only 02:00, 14:00 or a period settles it.
    ambiguous = !period && h > 0 && h <= 12 && !(mm && raw.length === 2 && h < 10)
    if (period) h = h % 12 + (period.toLowerCase() === 'p' ? 12 : 0)
    else if (ambiguous && h < 8) h += 12
    time = `${two(h)}:${mm || '00'}`
    return ' '
  })
  // Don't silently treat “1 hour 30 minutes” as one hour, or choose one
  // of two conflicting dates for a single appointment.
  if (/\b\d+\s*(?:mins?|minutes?|hrs?|hours?)\b/i.test(name)) minutes = ''
  if (/\b(?:\d{4}-\d+-\d+|today|tomorrow|(?:sun|mon|tues|wednes|thurs|fri|satur)day)\b/i.test(name)) date = ''
  if (/\b(?:at \d+|\d+:\d+|\d+\s*[ap]\.?m|noon|midnight)\b/i.test(name)) time = ''
  if (/\b(?:from|until)\s+\d|(?:^|\s)to\s+(?:\d|noon|midnight)|\b(?:until|to)\s*$/i.test(name) || (ranged && /\b(?:GMT|UTC|[ECMP][SD]T)\b/i.test(name))) {
    time = ''; minutes = ''
  }
  const idea = !freeTime && answer && suggested(answer, now)
  // “Book it”, “Saturday morning”, “Book it at 10 instead”: the rest comes from the suggestion they are answering.
  if (idea && !(date && time) && (!date || date === idea.date)) {
    if (!time) ({ time, ambiguous } = idea)
    if (!time || !durationGiven) minutes = ranged ? minutes : idea.minutes
    if (!date) date = idea.date
  }
  // A time that has gone by today: “Saturday at 9” is next Saturday, and “today at 9” in the evening is 9 PM.
  // Anything else stays as they put it, and the form says that it has passed.
  const passed = () => !!time && date === iso(now) && time <= `${two(now.getHours())}:${two(now.getMinutes())}`
  if (passed()) {
    if (weekday) date = iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7))
    else if (ambiguous && Number(time.slice(0, 2)) < 12) {
      const morning = time
      time = `${two(Number(time.slice(0, 2)) + 12)}${time.slice(2)}`
      if (passed()) time = morning
    }
  }
  name = name.replace(/\s+/g,' ').replace(/^[\s,:-]+|[\s,.!?]+$/g, '').replace(/^(?:(?:(?:a|an|the|some) )?(?:time|slot|spot|hour) )?(?:for|to) /i, '').replace(/ for me$/i, '')
  if (/^(?:(?:it|this|that|me|a|an|the|my|some|time|slot|spot|hour|next|step|one|then|instead|please|morning|afternoon|evening|night)(?: |$))*$/i.test(name)) name = step
  return {name, date:repeats ? '' : date, time, minutes, ambiguous, repeats, ...(freeTime ? { freeTime: true } : {})}
}

/** Only intervals, never names or notes. Prefer a quarter hour but don't miss a shorter exact fit.
 * @param {string} date @param {number} minutes
 * @param {{date:string, start:number, end:number}[]} busy @param {Date} now
 * @returns {{ date: string, time: string, slot: 'found' | 'tomorrow' | 'full' }} */
export function openSlot(date, minutes, busy, now) {
  const today = iso(now)
  const day = new Date(date + 'T12:00:00')
  day.setDate(day.getDate() - 1)
  for (let offset = 0; offset <= Number(date === today); offset++) {
    const previous = iso(day)
    day.setDate(day.getDate() + 1)
    const key = iso(day)
    let start = Math.max(9 * 60, key === today ? now.getHours() * 60 + now.getMinutes() + 1 : 0)
    const blocks = busy.flatMap(b => b.date === key ? [b] : b.date === previous && b.end > 1440
      ? [{ start: 0, end: b.end - 1440 }] : []).sort((a,b) => a.start - b.start)
    const limit = 22 * 60
    for (const block of [...blocks, { start: limit, end: limit }]) {
      const until = Math.min(limit, block.start)
      if (start + minutes <= until) {
        const rounded = Math.ceil(start / 15) * 15
        const at = rounded + minutes <= until ? rounded : start
        return { date: key, time: `${two(Math.floor(at / 60))}:${two(at % 60)}`, slot: offset ? 'tomorrow' : 'found' }
      }
      start = Math.max(start, block.end)
    }
  }
  return { date, time: '', slot: 'full' }
}