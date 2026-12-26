// A request opens a draft, never a write. Only call this with the person's own
// input. In particular, neither an answer nor a journal draft is a command.
const journal = /^(?:(?:please|can you|could you|would you|i want to|i need to)\s+)*(?:(?:save|add|write|log|record|put|keep|make|create|start)(?:\s+(?:this|it|that))?(?:\s+(?:to|in|into|as))?\s+)?(?:(?:my|a|the|new|a new)\s+)?(?:(?:journal|diary)(?: entry)?|(?:private |quick )?notes?(?: (?:to|for) (?:self|myself|me))?|reflection)\b[\s:,.!?–—-]*/i
const negative = /\b(?:don['’]?t|do not|never|stop|cancel|not going to|won['’]?t|can['’]?t|cannot|didn['’]?t|did not|please no)\b/i
const withheld = /\b(?:keep (?:this|it) private|(?:this|it) is private|not for (?:ai|chat)|(?:don['’]?t|do not|never)\s+(?:send|share|tell|record|store|save|write (?:it |this )?down))\b/i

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
  if (/^(?:schedule|book|block out|add (?:a |another |an? new )?(?:task|event)|remind me|put .* (?:on|at|tomorrow|today)|add .* (?:on|to|in) (?:my |the )?calendar|make time for|set aside)\b/i.test(command) ||
      (role === 'calendar_optimization' && !/[?]/.test(text) && /^(?:(?:(?:next |this )?(?:sun|mon|tues|wednes|thurs|fri|satur)day|today|tomorrow)(?:$| (?:at |from |\d|noon|midnight))|at \d|\d{1,2}:\d{2}|\d+\s*[ap]m)/i.test(command))) return 'schedule'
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

// Consume both ends together, BEFORE the single-time parser. Bare 9 to 10
// needs a period; 09:00–10:00 is a clock range. Never infer an overnight end.
const interval = /(?:^|\s)(?:(from|at)\s+)?(\d{1,2})(?::(\d{1,2}))?(?:\s*([ap])\.?m\.?)?\s*(?:to\b|until\b|[-–—])\s*(\d{1,2})(?::(\d{1,2}))?(?:\s*([ap])\.?m\.?)?(?![\d:a-z])/gi
function clock(raw, mm, period) {
  const h = Number(raw)
  if ((mm && (mm.length !== 2 || Number(mm) >= 60)) || h > 23 || (period && (!h || h > 12))) return NaN
  return (period ? h % 12 + (period.toLowerCase() === 'p' ? 12 : 0) : h) * 60 + Number(mm || 0)
}

// Local calendar days (not UTC). Unsupported/invalid times and dates stay
// blank for the user to supply. A bare hour is called out for confirmation.
/** @param {string} words @param {string} step */
export function scheduleDraft(words, step, now = new Date()) {
  let name = words.trim().replace(/^(?:(?:please|can you|could you|would you|i want to|i need to)\s+)*(?:schedule|put|add|book|block out|remind me to|make time for|set aside)\b\s*(?:(?:a |another |an? new )?(?:task|event)\b)?[\s:-]*/i, '')
    .replace(/\b(?:to|on|in) (?:my |the )?calendar\b/i, ' ')
  const repeats = /\b(?:each|every|daily|nightly|monthly|yearly|annually|(?:bi)?weekly|recurr?ing|repeats?|repeating|weekdays|weekends|\w+days)\b/i.test(words)
  let date = '', time = '', minutes = '15', ambiguous = false
  name = name.replace(/\b(?:(?:on|for)\s+)?(\d{4}-\d\d-\d\d|(?:next |this )?(?:sun|mon|tues|wednes|thurs|fri|satur)day|today|tomorrow)\b/i, (_, value) => {
    const day = value.toLowerCase()
    if (/^\d/.test(day)) {
      const d = new Date(day+'T12:00:00')
      if (iso(d) === day) date = day
    } else {
      const i = week.indexOf(day.replace(/^(next|this) /, ''))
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
    ambiguous = !period && !mm && h > 0 && h <= 12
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
  name = name.replace(/^[\s,:-]+|[\s,.!?]+$/g, '').replace(/\s+/g,' ')
  if (!name || /^(?:it|this|that|(?:the |my |this )?(?:next )?step)$/i.test(name)) name = step
  return {name, date:repeats ? '' : date, time, minutes, ambiguous, repeats}
}