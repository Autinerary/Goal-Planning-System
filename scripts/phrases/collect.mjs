// Every English phrase a person can see in an app, read from the code its pages load.
//   collect('frontend') or collect('servicehub-mvp') -> Map(phrase -> { context, file, uses })
// A phrase is what stands between two tags: text with the values beside it, as "{0} of {1} done". lib/pageWords.ts joins
// the same pieces on the page. A choice between two texts ("place" or "places") is written out both ways.
// The context is the whole sentence it belongs to, so a translator sees what a link or a bold word stands in.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { onlySmallWords } from '../../frontend/lib/phrases.js'
import { backendWords } from './backend.mjs'

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const ts = createRequire(join(ROOT, 'frontend/package.json'))('typescript')
const K = ts.SyntaxKind

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', hellip: '…', mdash: '—', ndash: '–', middot: '·', times: '×', rarr: '→', larr: '←', copy: '©', bull: '•', check: '✓', eacute: 'é' }
const decode = (s) => s.replace(/&(#x?[\da-f]+|\w+);/gi, (all, n) =>
  n[0] === '#' ? String.fromCodePoint(n[1].toLowerCase() === 'x' ? parseInt(n.slice(2), 16) : +n.slice(1)) : NAMED[n] ?? all)
/** What React makes of the text between two tags: lines trimmed and joined with one space. */
const jsxText = (raw) => {
  const lines = raw.split(/\r?\n/)
  return decode(lines.map((l, i) => {
    let s = l.replace(/\t/g, ' ')
    if (i > 0) s = s.trimStart()
    if (i < lines.length - 1) s = s.trimEnd()
    return s
  }).filter(Boolean).join(' '))
}
export const tidy = (s) => s.trim().replace(/\s+/g, ' ')

// ---------------------------------------------------------------- the files a page loads
// Left in English: staff pages; terms, privacy and the other legal pages (a lawyer's translation, not ours); credits and
// licences; what is written to an AI model or to a service in the person's name; word lists the searches match on; and
// words that already have their own translations (the crisis contacts).
const ENGLISH = {
  frontend: /^(app\/(admin|privacy|terms|cookies|refunds|credits|business\/outreach)\/|lib\/(i18n|worldHelp|stepFit|aiSafety|deviceSafety|modelSafetyTest|chatRules|signupKit|trainingSet|savedLocation|phrases|planTranslate|voiceWords|usStates)\.|lib\/search\/(worldPlace|support|towns|areas|townsHere|otherWords|otherWordsHere|kinds|understand|words)\.|lib\/tune\/|lib\/island3d\/|lib\/supabase\/)/,
  'servicehub-mvp': /^(app\/(admin|seed)\/|components\/admin\/|lib\/(language|worldHelp|stepFit|llm|cloudAi|phrases|usStates)\.|lib\/search\/(worldPlace|support|towns|areas|townsHere|otherWords|otherWordsHere|understand|words|products|outside)\.|lib\/agents\/|lib\/supabase\/|lib\/embeddings\/|lib\/moderation\/)/,
}
// Of what only the server runs, just the answers people see: what an address of ours says went wrong, a chat's own
// replies, a notice. Not the emails, or what staff, a timer or the payment company asks for.
const NOT_SEEN = /^(app\/api\/(admin|cron|stripe|shop\/stripe-webhook|community\/admin|embeddings)\/|lib\/(email|newsletter|weeklyPicks|push|apns|webPush|cronAuth|stripe)[A-Za-z]*\.)/
// The words pages show from data files: which of their fields are for people (the rest is ids, links, AI instructions).
const DATA = {
  'lib/shop/taxonomy.json': /^(label|description|help)$/,
  'lib/pathResources.json': /^(title|what|where)$/,
  'lib/built-in-agents.json': /^(name|does|looksAt|note|label)$/,
  'lib/mediaTranscripts.json': /^(title|transcript)$/,
}
// What listings are filed under. These names are only in the database.
const CATEGORIES = 'Amusement Park, Animal Therapy, Bank, Café, Child Care, Cinema, Community Center, Dentist, Doctor, Education Support, Employment, Food Support, Funding & Benefits, Horseback Riding, Hotel, Insurance & Financial Planning, Legal & Future Planning, Museum, Newcomer Services, Organization, Park, Recreation, Restaurant, School, Senior Care, Shelter, Social Services, Store, Support Group, Supported Housing, Swimming, Therapist, Zoo & Aquarium'.split(', ')
// The parts of Canada the search names without a province (lib/search/areas.js). The others are written like an address (“Peel Region, ON”).
const AREAS = 'Northern Ontario, Northwestern Ontario, Northeastern Ontario, Southwestern Ontario, Southeastern Ontario, Southern Ontario, Central Ontario, Eastern Ontario, National Capital Region, BC Interior, Northern BC, The Maritimes, Atlantic Canada, The Prairies, Western Canada, Eastern Canada, Northern Canada'.split(', ')
// Lower-case words Hurtle shows from its lists: animals and their colours, and one answer.
const PLAIN_WORDS = 'bunny, fox, owl, cat, dog, bear, deer, butterfly, turtle, penguin, dolphin, dragon, orange, gold, green, teal, blue, purple, pink, red, either'.split(', ')
const PAGE = /^(page|layout|template|error|global-error|not-found|loading)\.tsx$/
/** The files that pages load, or (with `server`) the ones only the app's own addresses do. A server file whose type a
 * page names (`import type`) is read both ways: as one that shows words, and as one that answers with them. */
function files(app, server = false, types = true) {
  const base = join(ROOT, app), queue = [], seen = new Set(server ? files(app, false, false) : [])
  const pages = new Set(seen)
  const walk = (dir) => readdirSync(dir).forEach((n) => {
    const f = join(dir, n)
    if (statSync(f).isDirectory()) { if (server || n !== 'api' && n !== 'node_modules') walk(f) } else if (server ? n === 'route.ts' : PAGE.test(n)) queue.push(f)
  })
  walk(join(base, server ? 'app/api' : 'app'))
  const find = (from, spec) => {
    const at = spec.startsWith('@/') ? join(base, spec.slice(2)) : spec.startsWith('.') ? resolve(dirname(from), spec) : null
    if (!at) return null
    return [at, `${at}.tsx`, `${at}.ts`, `${at}.js`, `${at}.mjs`, join(at, 'index.tsx'), join(at, 'index.ts')].find((f) => existsSync(f) && statSync(f).isFile() && /\.(tsx?|m?js)$/.test(f))
  }
  while (queue.length) {
    const f = queue.pop()
    if (seen.has(f)) continue
    const raw = readFileSync(f, 'utf8'), text = types ? raw : raw.replace(/^(?:import|export) type [^'"]*from\s+['"][^'"]+['"]/gm, '')
    if (server ? NOT_SEEN.test(relative(base, f)) : /^import ['"]server-only['"]/m.test(text)) continue
    seen.add(f)
    for (const [, a, b] of text.matchAll(/(?:from\s+|import\s+|import\(\s*)(?:'([^']+)'|"([^"]+)")/g)) {
      const next = find(f, a || b)
      if (next && !seen.has(next)) queue.push(next)
    }
  }
  return [...seen].filter((f) => !pages.has(f)).sort()
}

// ---------------------------------------------------------------- what is text, and what is code
const CODE_ATTRIBUTE = /^(className|class|href|id|type|name|key|style|src|srcSet|role|rel|target|method|htmlFor|viewBox|d|fill|stroke.*|transform|points|xmlns|data-.*|autoComplete|inputMode|sizes|media|as|lang|dir|accept|pattern|action|property|content|crossOrigin|referrerPolicy|allow|loading|variant|size|tone|color|icon|scope|form|aria-(?!label|description|valuetext|roledescription).*|.*(ClassName|Id|Class|Url|Href|Path|Key))$/
const CODE_CALL = /^(includes|startsWith|endsWith|indexOf|getItem|setItem|removeItem|get|has|set|querySelector|querySelectorAll|getElementById|getElementsByClassName|closest|matches|addEventListener|removeEventListener|dispatchEvent|createElement|setAttribute|getAttribute|removeAttribute|hasAttribute|append|delete|match|matchAll|test|split|localeCompare|rpc|from|select|eq|neq|order|channel|on|fetch|require|import|log|warn|error|info|debug|getContext|toLocaleDateString|toLocaleTimeString|toLocaleString|DateTimeFormat|NumberFormat|RegExp|Event|CustomEvent|URL|cva|cn|clsx|track|trackEvent|revalidatePath|setProperty|getPropertyValue|register|postMessage|importKey|deriveKey|encode|digest|mark|measure|requestPermission|navigate|push|prefetch|redirect|TextDecoder|Worker|BroadcastChannel|Headers|charAt|lastIndexOf|search|replace|replaceAll|padStart|padEnd|join|formatToParts|createHash|createHmac|useQuery|gtag|supportsType|item)$/
const CODE_PROPERTY = /^(id|key|type|kind|href|url|path|route|src|icon|color|colour|className|class|slug|code|value|method|mode|status|state|table|column|credentials|cache|headers|variant|size|tone|theme|weekday|month|day|year|hour|minute|timeZone|locale|numeric|style|currency|display|position|event|action|source|role|provider|model|engine|field|sort|scope|permission|rel|query|sql|prompt|system|regex|pattern|words|keywords|aliases|match|terms|synonyms|tag|tags|category|group|bg|border|text(Class|Color)|accent|gradient|fill|stroke|font.*|animation|transition|transform|background.*|box.*|cursor|overflow|width|height|margin.*|padding.*|Content-Type|Authorization|Accept|sha|hash|version|license|creator|artist|credit|image|img|photo|file|filename|avatar|emoji|lang|country|phone|email|sms|tel)$/
const words = (s) => s.replace(/\{\d+\}/g, ' ').match(/[A-Za-zÀ-ÿ’']{2,}/g) || []
/** English a person reads: a sentence, a label or a word with a capital. Never a path, a class list or a code. */
function reads(s, sure = false) {
  const t = tidy(s)
  if (!t || t.length > 1200 || !words(t).length) return false
  if (/^(https?:|mailto:|tel:|data:|[./#@](?!\s)|[a-z]+:\/\/)/.test(t) || /^[\w.+-]+@[\w-]+\.\w+$/.test(t)) return false
  if (/[{}<>]=?|=>|&&|\|\||;$|\$\{|\\[wdsb]/.test(t.replace(/\{\d+\}/g, ''))) return false
  if (/\(\?[:=!<]|\[\^|\\[a-z]|^\^|\$$|\w\|\w/.test(t) || /\b(repeat|translate|rotate|scale|brightness|saturate|rgba?|hsla?|url|var|calc|gradient|bezier)\(|\d(px|rem|fr|vh|vw|ms)\b/.test(t)) return false
  // How a date is written (“d MMM yyyy”), not words.
  if (t.includes(' ') && t.split(/[^\p{L}]+/u).filter(Boolean).every((w) => /^(E{3,4}|d{1,2}|M{1,4}|yy(yy)?|HH?|hh?|mm|a)$/.test(w))) return false
  if (sure) return true
  if (/(^|\s)([a-z-]+:)?-?(px|py|pt|pb|pl|pr|mx|my|mt|mb|ml|mr|w|h|min-w|min-h|max-w|max-h|text|bg|border|rounded|flex|grid|gap|items|justify|font|leading|shadow|ring|inline|absolute|relative|space|sm|md|lg|hover|focus)[-:]/.test(` ${t}`)) return false
  if (/^[A-Z0-9_]+$/.test(t) && !/^(OK|AM|PM|AI|FAQ|PDF|CSV)$/.test(t)) return false
  if (!/\s/.test(t)) return /^[A-ZÀ-Ý][a-zà-ÿ’']+(-[A-Za-zÀ-ÿ’']+)*[.!?…:]?$/.test(t)
  if (/^[a-z0-9_-]+( [a-z0-9_-]+)*$/.test(t)) return /\b(the|your|you|a|an|to|of|and|is|are|in|for|with|not|this|it|on|at|no|we|or|by|from|has|have|can|more|away|left|done|ago|per|old)\b/.test(t)
  return true
}

const INLINE = /^(b|strong|em|i|a|Link|span|bdi|code|abbr|time|kbd|u|small|mark|sub|sup|button|select|label)$/

/** A phrase with values has to say something of its own: “{0} of {1}” in one text could be anybody's. */
const strong = (t) => !/\{\d\}/.test(t) || !onlySmallWords(t)

// Which values are text, and which are a link or an icon? TypeScript knows.
const programs = new Map()
function program(app) {
  if (!programs.has(app)) {
    const base = join(ROOT, app), { config } = ts.readConfigFile(join(base, 'tsconfig.json'), ts.sys.readFile)
    const { options, fileNames } = ts.parseJsonConfigFileContent(config, ts.sys, base)
    programs.set(app, ts.createProgram(fileNames, { ...options, noEmit: true, incremental: false }))
  }
  return programs.get(app)
}
const VALUE = '\0', THEIRS = '\x03', UNKNOWN = {}, isText = (part) => typeof part === 'string'
// A value that is a name or somebody's words stays as it is, also when it reads like one of ours (a friend called April).
const NAME = /^(name|names|firstName|lastName|fullName|full_name|displayName|display_name|pseudonym|username|nickname|theirName|goal|their_goal|task_title|content|dream|city)$/

// Where the server's files hold what people see.
const SAYS = /^(error|reply|message|notice|detail|note|reason|warning|hint|summary|title|body|label|text)$/
const FOR_US = /^(Invalid|Unauthori[sz]ed|Forbidden|Not authenticated|Internal server|Missing|Unknown|Bad )/

function readFile(app, file, add, server = false, whole = null) {
  const known = server ? undefined : program(app).getSourceFile(file), types = known && program(app).getTypeChecker()
  const src = known ?? ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, /\.tsx$/.test(file) ? ts.ScriptKind.TSX : /\.ts$/.test(file) ? ts.ScriptKind.TS : ts.ScriptKind.JSX)
  /** Can this value be text, and can it be an element? */
  const kinds = (type) => {
    const F = ts.TypeFlags
    const each = (type.isUnion() ? type.types : [type]).filter((t) => !(t.flags & (F.BooleanLike | F.Null | F.Undefined | F.Void | F.Never))).map((t) =>
      t.flags & (F.StringLike | F.NumberLike | F.BigIntLike) || t.isIntersection() && t.types.some((part) => part.flags & F.StringLike) ? [true, false]
        : t.flags & (F.Any | F.Unknown | F.TypeParameter) ? [true, true] : types.isArrayType(t) ? kinds(types.getTypeArguments(t)[0]) : [false, true])
    return [each.some(([text]) => text), each.some(([, element]) => element)]
  }
  // One way an element's child can look: its texts (VALUE where a value goes) and elements, and what has to be so for it.
  const way = (parts = [], when = {}) => ({ parts, when })
  /** `n !== 1` and `n === 1` ask the same, the other way round. */
  const question = (e) => {
    let same = true
    for (;;) {
      if (ts.isParenthesizedExpression(e)) e = e.expression
      else if (ts.isPrefixUnaryExpression(e) && e.operator === K.ExclamationToken) { same = !same; e = e.operand }
      else break
    }
    const text = e.getText(src), not = ts.isBinaryExpression(e) && e.operatorToken.kind === K.ExclamationEqualsEqualsToken
    return not ? [text.replace('!==', '==='), !same] : [text, same]
  }
  const under = (list, [asked, same], yes) => list.filter((w) => w.when[asked] !== !(same === yes)).map((w) => way(w.parts, { ...w.when, [asked]: same === yes }))
  const agree = (a, b) => Object.entries(a.when).every(([asked, yes]) => (b.when[asked] ?? yes) === yes)
  const once = (list) => {
    const seen = new Map()
    for (const w of list) {
      const id = w.parts.map((part) => (isText(part) ? part : '\x01')).join('\x02'), had = seen.get(id)
      if (had) had.when = Object.fromEntries(Object.entries(had.when).filter(([asked, yes]) => w.when[asked] === yes)); else seen.set(id, way(w.parts, w.when))
    }
    return [...seen.values()]
  }
  /** Everything a child can show. The strings and fragments in it are added to `used`, so that nobody reads them a second time. */
  const ways = (c, used) => {
    if (c.kind === K.JsxText) return [way([jsxText(c.text)])]
    if (c.kind === K.JsxFragment) { used.push(c); return inRow(c.children, used) }
    if (c.kind === K.JsxElement || c.kind === K.JsxSelfClosingElement) return [way([c])]
    if (c.kind === K.JsxExpression) return c.expression ? ways(c.expression, used) : [way()]
    if (ts.isParenthesizedExpression(c) || ts.isAsExpression(c) || ts.isNonNullExpression(c) || ts.isSatisfiesExpression(c)) return ways(c.expression, used)
    if (ts.isStringLiteralLike(c)) { used.push(c); return [way([c.text])] }
    if (ts.isNumericLiteral(c)) return [way([c.text])]
    if ([K.NullKeyword, K.TrueKeyword, K.FalseKeyword].includes(c.kind) || c.getText(src) === 'undefined') return [way()]
    // plural(n, 'task') and count(n, 'entry', 'entries'): the number and its noun, for one and for more.
    if (ts.isCallExpression(c) && /^(plural|count)$/.test(c.expression.getText(src)) && c.arguments.length > 1 && c.arguments.slice(1).every(ts.isStringLiteralLike)) {
      const [n, one, many] = c.arguments, isOne = `${n.getText(src)} === 1`
      used.push(...c.arguments.slice(1))
      return [way([`${VALUE} ${one.text}`], { [isOne]: true }), way([`${VALUE} ${many?.text ?? `${one.text}s`}`], { [isOne]: false })]
    }
    if (ts.isConditionalExpression(c)) { const asked = question(c.condition); return once([...under(ways(c.whenTrue, used), asked, true), ...under(ways(c.whenFalse, used), asked, false)]) }
    const sign = ts.isBinaryExpression(c) ? c.operatorToken.kind : null
    if (sign === K.AmpersandAmpersandToken) return once([way([], { [question(c.left)[0]]: !question(c.left)[1] }), ...under(ways(c.right, used), question(c.left), true)])
    if (sign === K.BarBarToken || sign === K.QuestionQuestionToken) {
      const mine = [], other = ways(c.right, mine)
      // `count ?? 0`: a number either way.
      if (other.every((w) => w.parts.every((part) => isText(part) && !/\p{L}/u.test(part)))) return ways(c.left, used)
      used.push(...mine)
      return once([...under(ways(c.left, used), question(c.left), true), ...under(other, question(c.left), false)])
    }
    const type = types?.getTypeAtLocation(c), [text, element] = types ? kinds(type) : [true, false]
    if (ts.isTemplateExpression(c)) { used.push(c); return joinedText([c.head.text, ...c.templateSpans.flatMap((span) => [span.expression, span.literal.text])], used) }
    if (sign === K.PlusToken && text && !(type?.flags & ts.TypeFlags.NumberLike)) return joinedText([c.left, c.right], used)
    // The tour's own places have names too, and so do the tables of our words (WHY_WE_ASK.goal).
    const last = ts.isPropertyAccessExpression(c) ? c.name.text : ts.isIdentifier(c) ? c.text : ''
    const own = NAME.test(last) && !/^[A-Z][A-Z_]+\./.test(c.getText(src)) && !file.endsWith('InteractiveDemo.tsx')
    return [...(text ? [way([own ? THEIRS : VALUE])] : []), ...(element ? [way([UNKNOWN])] : []), ...(text || element ? [] : [way()])]
  }
  /** `${n} place${n === 1 ? '' : 's'}`: one text, written out for every choice in it (two each, eight in all). */
  const joinedText = (pieces, used) => {
    let all = [way([''])]
    for (const piece of pieces) {
      const mine = []
      let some = isText(piece) ? [way([piece])] : once(ways(piece, mine).map((w) => way([w.parts.every(isText) ? w.parts.join('') : VALUE], w.when)))
      if (some.length > 2 || all.length * some.length > 8) some = [way([VALUE])]; else used.push(...mine)
      all = all.flatMap((a) => some.filter((b) => agree(a, b)).map((b) => way([a.parts[0] + b.parts[0]], { ...a.when, ...b.when })))
    }
    return once(all)
  }
  const textIn = (w) => w.parts.filter(isText).join('')
  /** Children side by side, in every way together. Where that is too much, the longest choice becomes a value and is read by itself. */
  const inRow = (children, used) => {
    const each = children.map((c) => { const mine = []; return { all: ways(c, mine), mine } })
    const size = (one) => (one.all.length > 1 ? 1 + one.all.map(textIn).join('').length : 0)
    for (;;) {
      let rows = [way()]
      for (const one of each) { rows = rows.flatMap((a) => one.all.filter((b) => agree(a, b)).map((b) => way([...a.parts, ...b.parts], { ...a.when, ...b.when }))); if (rows.length > 64) break }
      rows = once(rows)
      if (rows.length < 2 || rows.length <= 8 && rows.map(textIn).join('').length <= 1200 || !each.some(size)) { for (const one of each) if (one.mine) used.push(...one.mine); return rows }
      const long = each.reduce((a, b) => (size(b) > size(a) ? b : a))
      long.all = [way([VALUE]), ...(long.mine && long.all.some((w) => !w.parts.every(isText)) ? [way([UNKNOWN])] : [])]
      long.mine = null
    }
  }
  // The phrase, and which of its values are somebody's own.
  const theirs = new Map()
  const numbered = (text) => {
    const own = []
    let n = 0
    const phrase = tidy(text).replace(/[\0\x03]/g, (mark) => { if (mark === THEIRS) own.push(n); return `{${n++}}` })
    if (own.length) theirs.set(phrase, [...new Set([...(theirs.get(phrase) || []), ...own])])
    return phrase
  }
  /** The same row as phrases and the elements between them. Two messages with nothing between them ("Checking…{error}") are two phrases. */
  const parted = (w) => {
    const out = []
    let line = ''
    for (const part of [...w.parts, null]) {
      if (isText(part)) { line += part; continue }
      for (const text of line.split(/(?<=[.!?…])(?=[\0\x03])|(?<=[.!?…\0\x03])(?=\p{Lu}\p{Ll})/u)) if (tidy(text)) out.push(numbered(text))
      if (part) out.push(part)
      line = ''
    }
    return out
  }
  const used = new Set()
  // A choice that shows nothing can leave a gap (“until , and”): the page doesn't show it that way.
  const gapless = (list) => { const good = list.filter((t) => !/\s[,.;:!?)]|“”|\(\)/.test(t)); return good.length ? good : list }
  const phrases = (children) => {
    const mine = [], rows = inRow(children, mine)
    mine.forEach((node) => used.add(node))
    return new Set(gapless(rows.flatMap(parted).filter((part) => isText(part) && reads(part, true))))
  }
  const longest = (children) => inRow(children, []).reduce((a, b) => (textIn(b).length > textIn(a).length ? b : a))

  /** One element's children as a sentence, with a mark where a value goes. */
  const sentence = (node, depth = 0) => longest(node.children).parts.map((part) => {
    if (isText(part)) return part.replace(/[\0\x03]/g, '{…}')
    const tag = part === UNKNOWN ? '' : (part.openingElement ?? part).tagName.getText(src)
    if (part.kind === K.JsxElement && depth < 3) return INLINE.test(tag) ? sentence(part, depth + 1) : `\n${sentence(part, depth + 1)}\n`
    return /^(br|hr|input|img)$/.test(tag) ? '\n' : part === UNKNOWN ? '{…}' : ''
  }).join('')
  /** The same sentence as its phrases in order; null stands for a value of its own, '\\n' starts another line. */
  const pieces = (node) => parted(longest(node.children)).flatMap((part) => {
    if (typeof part === 'string') return [part]
    if (part === UNKNOWN) return [null]
    const tag = (part.openingElement ?? part).tagName.getText(src)
    // A block of its own is read on its own; one of our components (<Email />) stands for a value.
    if (part.kind === K.JsxElement) return INLINE.test(tag) && !/^(button|select|label)$/.test(tag) ? pieces(part) : ['\n']
    return /^[A-Z]/.test(tag) && !/Icon$|^(ChevronRight|ExternalLink|ArrowRight|Check|X|Star)$/.test(tag) ? [null] : ['\n']
  })
  const around = (held, text) => {
    const marked = text.replace(/\{\d+\}/g, '{…}'), lines = held.split('\n').map(tidy)
    const main = text.split(/\{\d+\}/).map((t) => t.trim()).reduce((a, b) => (b.length > a.length ? b : a))
    const line = lines.find((l) => l.includes(marked)) ?? lines.find((l) => l.includes(main)) ?? ''
    return line.length <= marked.length ? '' : line.slice(0, 500)
  }
  /** “{0} place{s} near {1}” as every form it can take. */
  const template = (node) => gapless(ways(node, []).map((w) => numbered(w.parts[0])))
  /** Is this string code rather than text? Look at what holds it. */
  const isCode = (node) => {
    let at = node, p = node.parent
    while (p && (ts.isParenthesizedExpression(p) || ts.isConditionalExpression(p) && p.condition !== at || ts.isAsExpression(p) || ts.isNonNullExpression(p) || ts.isSatisfiesExpression?.(p) ||
      ts.isBinaryExpression(p) && [K.PlusToken, K.BarBarToken, K.QuestionQuestionToken, K.AmpersandAmpersandToken].includes(p.operatorToken.kind) || ts.isArrayLiteralExpression(p) || ts.isTemplateSpan(p) || ts.isTemplateExpression(p))) { at = p; p = p.parent }
    if (!p) return false
    if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isExternalModuleReference(p) || ts.isLiteralTypeNode(p) || ts.isCaseClause(p) || ts.isElementAccessExpression(p) || ts.isPropertyName?.(node) && p.name === node) return true
    if (ts.isPropertyAssignment(p) && p.name === at) return true
    if (ts.isConditionalExpression(p)) return true
    if (ts.isBinaryExpression(p)) return ![K.EqualsToken].includes(p.operatorToken.kind)
    if (ts.isJsxAttribute(p) || ts.isJsxExpression(p) && ts.isJsxAttribute(p.parent)) return CODE_ATTRIBUTE.test((ts.isJsxAttribute(p) ? p : p.parent).name.getText(src))
    if (ts.isPropertyAssignment(p)) return CODE_PROPERTY.test(p.name.getText(src).replace(/['"]/g, ''))
    if (ts.isCallExpression(p) || ts.isNewExpression(p)) {
      const called = p.expression
      const name = called ? (ts.isPropertyAccessExpression(called) ? called.name.text : called.getText(src)) : ''
      return CODE_CALL.test(name)
    }
    return false
  }
  /** In the server's files: does this string end up in an answer? */
  const isSaid = (node, text) => {
    if (!/^[A-Z“‘0-9{]/.test(text) || !/\s/.test(text) || FOR_US.test(text) || !/\p{L}{3}/u.test(text)) return false
    let at = node, p = node.parent
    while (p && (ts.isParenthesizedExpression(p) || ts.isConditionalExpression(p) && p.condition !== at || ts.isAsExpression(p) || ts.isTemplateSpan(p) || ts.isTemplateExpression(p) ||
      ts.isBinaryExpression(p) && [K.PlusToken, K.BarBarToken, K.QuestionQuestionToken, K.AmpersandAmpersandToken].includes(p.operatorToken.kind))) { at = p; p = p.parent }
    if (ts.isPropertyAssignment(p)) return p.initializer === at && SAYS.test(p.name.getText(src).replace(/['"]/g, ''))
    if (ts.isCallExpression(p)) return /(^|\.)notes\.push$/.test(p.expression.getText(src))
    if (ts.isVariableDeclaration(p)) return /^[A-Z_]+$/.test(p.name.getText(src)) && text.length < 240 && /[.?!]$/.test(text)
    return ts.isReturnStatement(p) && /[.?!]$/.test(text) && text.length < 240
  }
  // Inside a part kept out of translation, only what is marked data-phrases.
  const visit = (node, held, off = false) => {
    if (node.kind === K.JsxElement || node.kind === K.JsxFragment) {
      const opening = node.openingElement, tag = opening?.tagName.getText(src)
      if (tag === 'style' || tag === 'script' || tag === 'code' || tag === 'pre') return
      const attrs = opening?.attributes.properties ?? []
      const named = (name) => attrs.find((a) => a.name?.getText(src) === name)
      if (named('data-phrases')) off = false
      // With a condition (data-no-i18n={name ? 'true' : undefined}), the words beside it are ours.
      else if (named('data-no-i18n')?.initializer?.text === 'true' || named('translate')?.initializer?.text === 'no') off = true
      if (whole && !off && !(INLINE.test(tag || '') && held)) {
        let line = []
        for (const part of [...pieces(node), '\n']) {
          if (part !== '\n') { line.push(part); continue }
          if (line.filter((t) => t !== null && reads(t, true)).length && line.length > 1) whole(line, file)
          line = []
        }
      }
      if (!held || !INLINE.test(tag || '') && !used.has(node)) held = sentence(node)
      if (!off && !used.has(node)) for (const text of phrases(node.children)) add(text, around(held, text), file, theirs.get(text))
    }
    // The label of a protected part is ours; the words in it aren't.
    const inside = off && !ts.isJsxAttribute(node.parent) && !(ts.isJsxExpression(node.parent) && ts.isJsxAttribute(node.parent.parent))
    if (inside || used.has(node)) { /* what somebody wrote, or what is in a phrase already */ }
    else if (ts.isStringLiteralLike(node) && !isCode(node)) { const inside = ts.isJsxExpression(node.parent) && !ts.isJsxAttribute(node.parent.parent); if (reads(node.text, inside)) add(tidy(node.text), '', file) }
    else if (ts.isTemplateExpression(node) && !isCode(node)) { for (const t of template(node)) if (reads(t) && strong(t)) add(t, '', file, theirs.get(t)) }
    ts.forEachChild(node, (c) => visit(c, held, off))
  }
  const visitServer = (node) => {
    if (ts.isStringLiteralLike(node)) { const text = tidy(node.text); if (isSaid(node, text) && reads(text, true)) add(text, '', file) }
    else if (ts.isTemplateExpression(node)) { for (const t of template(node)) if (isSaid(node, t) && reads(t, true) && strong(t)) add(t, '', file) }
    ts.forEachChild(node, visitServer)
  }
  if (server) visitServer(src); else visit(src, '')
}

const collected = new Map()
export function collect(app) {
  if (collected.has(app)) return collected.get(app)
  const found = new Map()
  collected.set(app, found)
  const add = (text, context, file, theirs = []) => {
    const had = found.get(text)
    if (!had) return found.set(text, { context, file: relative(join(ROOT, app), file), uses: 1, theirs })
    had.uses++
    had.theirs = [...new Set([...had.theirs, ...theirs])]
  }
  const read = (list, server) => { for (const f of list) if (!ENGLISH[app].test(relative(join(ROOT, app), f))) readFile(app, f, add, server) }
  read(files(app), false)
  read(files(app, true), true)
  for (const { text, about, file, theirs } of backendWords(app)) if (reads(text, true) && strong(text)) add(text, about, file, theirs)
  for (const [name, fields] of Object.entries(DATA)) {
    const data = join(ROOT, app, name)
    if (!existsSync(data)) continue
    const walk = (value, field) => {
      if (typeof value === 'string') { if (fields.test(field) && reads(value, true)) add(tidy(value), '', data) }
      else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) walk(v, Array.isArray(value) ? field : k)
    }
    walk(JSON.parse(readFileSync(data, 'utf8')), '')
  }
  if (app === 'frontend') for (const word of PLAIN_WORDS) add(word, '', join(ROOT, app, 'app/components/GamificationSettings.tsx'))
  for (const name of CATEGORIES) add(name, 'What kind of place or service a listing is.', join(ROOT, app, 'app/page.tsx'))
  for (const name of AREAS) add(name, 'A part of Canada, by its usual name on a map. Without an article before it, because it stands after a colon or in brackets too.', join(ROOT, app, 'lib/search/areas.js'))
  // What ResourceHub's search of Google Maps can look for (the rest of that file is what is sent there).
  const outside = join(ROOT, app, 'lib/search/outside.ts')
  const topics = existsSync(outside) ? readFileSync(outside, 'utf8').match(/TOPICS = \{([^}]+)\}/)[1] : ''
  for (const [, topic] of topics.matchAll(/^ +'?([A-Za-z -]+)'?: \[/gm)) add(topic, 'What to look for on Google Maps, in a list to pick from.', outside)
  // The names of what somebody can ask a search for (the rest of that file is what listings are matched on).
  const support = join(ROOT, app, 'lib/search/support.ts')
  for (const [, label] of readFileSync(support, 'utf8').matchAll(/: rule\(\d, '([^']+)'/g)) add(label, 'Doesn’t mention: {…}', support)
  return found
}

/** The sentences that are shown in pieces, around a link or a value: [{ parts: ['You can', 'turn AI off', 'at any time.'], file }]. */
export function sentences(app) {
  const found = new Map()
  const whole = (parts, file) => { const id = parts.join('|'); if (!found.has(id)) found.set(id, { parts, file: relative(join(ROOT, app), file) }) }
  for (const f of files(app)) if (/\.tsx$/.test(f) && !ENGLISH[app].test(relative(join(ROOT, app), f))) readFile(app, f, () => {}, false, whole)
  return [...found.values()]
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const app of process.argv[2] ? [process.argv[2]] : ['frontend', 'servicehub-mvp']) {
    const all = collect(app)
    console.log(app, all.size, 'phrases,', [...all.keys()].join(' ').split(/\s+/).length, 'words')
  }
}
