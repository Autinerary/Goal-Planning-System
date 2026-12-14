import { createHmac, timingSafeEqual } from 'crypto'
import { signingSecret, verifyingSecrets } from './linkSecret'

/**
 * The vote links in the newsletter's last edition of a month (Community's
 * Choice, Goal 5). Server-only. Each carries who votes (u:<account> or
 * s:<newsletter subscriber>), the month, and a signature made with a
 * server-only secret, so a link cannot be made for someone else. A link only
 * opens the vote; voting is a button on the page (a mail app opening the
 * link does nothing).
 */

const VOTER = /^(u|s):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

// Signed with the current secret; a link signed with the previous one still works while it is accepted (lib/linkSecret.ts).
function key(secret: string = signingSecret()): Buffer {
  return createHmac('sha256', 'autinerary-choice-vote-v1').update(secret).digest()
}

const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(String(b || '')); return x.length === y.length && timingSafeEqual(x, y) }

export function voteSignature(voter: string, month: string, secret?: string): string {
  return createHmac('sha256', key(secret)).update(`${voter}|${month}`).digest('base64url')
}

export function voteSignatureMatches(voter: unknown, month: unknown, signature: unknown): boolean {
  try {
    if (!VOTER.test(String(voter || '')) || !MONTH.test(String(month || ''))) return false
    return verifyingSecrets().some((secret) => same(voteSignature(String(voter).toLowerCase(), String(month), secret), String(signature || '')))
  } catch {
    return false
  }
}

export function voteLink(appUrl: string, voter: string, month: string): string {
  const v = voter.toLowerCase()
  return `${appUrl.replace(/\/$/, '')}/community-choice?v=${encodeURIComponent(v)}&m=${month}&t=${encodeURIComponent(voteSignature(v, month))}`
}
