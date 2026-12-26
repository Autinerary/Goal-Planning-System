/**
 * Who to call when things are really hard right now: one list, used by the
 * glossary's "Talk to someone now", Start here's and setup's "Help right now",
 * and the starter kits. The goal helper's lines are the same
 * (backend/core/goal_helper.py, CRISIS).
 *
 * Riipen Labs, Group 24 (September 2026): "Immediate Need: Diagnosis
 * Navigator vs. School IEP vs. Crisis Support". Kids Help Phone was added for
 * parents whose child needs to talk to someone. Regional data is shared with ResourceHub.
 */
import { worldHelp } from './worldHelp.js'
export { smsHref } from './worldHelp.js'

export interface CrisisLine {
  name: string
  /** What to do, in words, with the number. */
  how: string
  /** The number to dial, for a tel: link. */
  tel?: string
  /** The number to text, for an sms: link, and the word to send. Text comes first: many autistic people find a
   *  phone call the hardest way to reach out (9 November 2026). */
  sms?: string
  smsBody?: string
  /** Distinguishes the US Lifeline from the Canadian service at the same number. */
  outsideCanada?: boolean
}

export const CRISIS_LINES: CrisisLine[] = worldHelp().lines

/** "Message someone you trust": words to start with, sent by the person from their own phone or email, to whoever
 *  they choose. Writing the first words is often the hardest part. Autinerary doesn't send or keep it. */
export const REACH_OUT_MESSAGE = 'I’m having a really hard time right now. Could you call or text me when you can?'
export const reachOutSmsHref = (message: string): string => `sms:?&body=${encodeURIComponent(message)}`
export const reachOutMailHref = (message: string, subject = 'Can we talk?'): string =>
  `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`

/** For Ontario families in the Ontario Autism Program (ontario.ca/page/ontario-autism-program). */
export const OAP_URGENT = {
  name: 'Urgent response services (Ontario Autism Program)',
  how: 'for a child or teen in the program with an immediate need. Ask AccessOAP: 1-833-425-2445.',
  tel: '18334252445',
}

export const NOT_A_CRISIS_SERVICE = worldHelp().note
