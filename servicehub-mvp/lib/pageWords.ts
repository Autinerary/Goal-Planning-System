/**
 * Puts the page's own words into the chosen language, wherever they are: text, and the labels, hints and picture
 * descriptions that screen readers say. New and changed parts are done as they appear. The same file in both apps.
 *
 * “3 of 7 done” reaches the page as four pieces of text (3, of, 7, done). They are looked up as one phrase, so a language
 * can use its own word order, and shown in the place of the first piece; the others are kept, empty, for React.
 *
 * Never touched: anything inside data-no-i18n="true" or translate="no" (what people wrote, names, listings), unless
 * something nearer says data-phrases. That is for our own words inside a part the browser's translator must stay out
 * of: this looks words up on the device and sends nothing anywhere.
 */
import type { Find } from './phrases.js'

const OFF = '[data-no-i18n="true"],[translate="no"],script,style,code,pre,textarea,[contenteditable]:not([contenteditable="false"])'
const ATTRIBUTES = ['placeholder', 'title', 'aria-label', 'alt', 'aria-description', 'aria-valuetext', 'aria-roledescription', 'label']

type Kept = { source: string; shown: string }
const texts = new WeakMap<Text, Kept>()
const attributes = new WeakMap<Element, Map<string, Kept>>()

const isOff = (el: Element | null) => {
  const near = el?.closest(`${OFF},[data-phrases]`)
  return !el || (!!near && !near.hasAttribute('data-phrases'))
}

/** Is this marked as words of ours, so that “Ada’s path” is known to be a name and a word? */
const isOurs = (el: Element | null) => !!el?.closest('[data-phrases]')

/** The English this holds: what was here before we changed it, or what the page has written since. */
const english = (now: string, kept?: Kept) => (kept && now === kept.shown ? kept.source : now)

/** The pieces of text that stand side by side in this element, with only React's own marks between them. */
function rows(parent: Node): Text[][] {
  const found: Text[][] = []
  let row: Text[] = []
  for (let node = parent.firstChild; node; node = node.nextSibling) {
    if (node.nodeType === Node.TEXT_NODE) { if (!row.length) found.push(row); row.push(node as Text) }
    else if (node.nodeType !== Node.COMMENT_NODE || node.nodeValue !== ' ') row = []
  }
  return found
}

function changeTexts(parent: Node, find: Find | null) {
  if (!(parent instanceof Element) || isOff(parent)) return
  const put = (text: string, said?: string) => (said === undefined ? text : text.replace(text.trim(), () => said))
  for (const row of rows(parent)) {
    const sources = row.map((node) => english(node.nodeValue ?? '', texts.get(node)))
    const whole = sources.join('')
    const said = row.length > 1 && /\p{L}/u.test(whole) ? find?.(sources, isOurs(parent)) : undefined
    row.forEach((node, i) => {
      const source = sources[i]
      if (said !== undefined) return show(node, source, i ? '' : put(whole, said))
      // A full stop alone after Chinese words is a Chinese one.
      const looked = /\p{L}/u.test(source) ? find?.(source, isOurs(parent)) : !i && afterHan(node) ? find?.(source.trim(), true) : undefined
      show(node, source, put(source, looked))
    })
  }
}

const afterHan = (node: Text) => /\p{Script=Han}$/u.test(node.previousSibling?.textContent ?? '')

function show(node: Text, source: string, shown: string) {
  if (shown === source && !texts.has(node)) return
  texts.set(node, { source, shown })
  if (node.nodeValue !== shown) node.nodeValue = shown
}

function changeLabels(el: Element, find: Find | null) {
  let kept = attributes.get(el)
  for (const name of ATTRIBUTES) {
    const now = el.getAttribute(name)
    // A textarea's own hint is ours; what is typed in it isn't.
    if (!now || isOff(el.localName === 'textarea' ? el.parentElement : el)) continue
    const source = english(now, kept?.get(name))
    const shown = find?.(source, true) ?? source
    if (!kept) attributes.set(el, (kept = new Map()))
    kept.set(name, { source, shown })
    if (shown !== now) el.setAttribute(name, shown)
  }
}

function changeAll(root: Node, find: Find | null) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT)
  for (let node: Node | null = root; node; node = walker.nextNode()) {
    if (!(node instanceof Element)) continue
    changeLabels(node, find)
    changeTexts(node, find)
  }
}

/** What the browser itself asks (“Delete this note?”) isn't on the page, so it is changed on the way there, line by line. */
const asks: { alert?: typeof window.alert; confirm?: typeof window.confirm } = {}
function changeQuestions(find: Find | null) {
  const said = (text: unknown) => String(text ?? '').split('\n').map((line) => find?.(line, true) ?? line).join('\n')
  const alert = (asks.alert ??= window.alert.bind(window)), confirm = (asks.confirm ??= window.confirm.bind(window))
  window.alert = find ? (text?: unknown) => alert(said(text)) : alert
  window.confirm = find ? (text?: string) => confirm(said(text)) : confirm
}

/** Changes the page now and as it changes. Null puts the English back. Returns how to stop. */
export function changeWords(find: Find | null): () => void {
  changeAll(document.body, find)
  changeQuestions(find)
  if (!find) return () => {}
  const watcher = new MutationObserver((changes) => {
    // One piece of a phrase that changes, comes or goes changes the whole phrase: once for each element.
    const parents = new Set<Node | null>()
    for (const change of changes) {
      if (change.type === 'attributes') changeLabels(change.target as Element, find)
      else parents.add(change.type === 'characterData' ? change.target.parentNode : change.target)
      change.addedNodes.forEach((node) => changeAll(node, find))
    }
    parents.forEach((parent) => { if (parent) changeTexts(parent, find) })
  })
  watcher.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES })
  return () => watcher.disconnect()
}

// ------------------------------------------------------------------ from one app to the other
/** The language a link from our other app came with (“?lang=es”), taken out of the address once it is read. */
export function languageInLink(): string | null {
  const here = new URL(window.location.href)
  const lang = here.searchParams.get('lang')
  if (lang === null) return null
  here.searchParams.delete('lang')
  window.history.replaceState(window.history.state, '', here)
  return lang
}

/** Links to the other app open it in the same language. English goes unsaid: it may be nobody's choice. */
export function carryLanguage(lang: string, otherApp: string): () => void {
  if (lang === 'en' || !otherApp) return () => {}
  const carry = (event: Event) => {
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null
    if (!link || link.origin !== otherApp) return
    const to = new URL(link.href)
    to.searchParams.set('lang', lang)
    link.href = to.href
  }
  // Before the browser follows it, in this tab or a new one.
  for (const kind of ['pointerdown', 'click']) document.addEventListener(kind, carry, true)
  return () => { for (const kind of ['pointerdown', 'click']) document.removeEventListener(kind, carry, true) }
}
