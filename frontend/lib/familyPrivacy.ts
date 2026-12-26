/**
 * "Safe and private": how Autinerary keeps a family's information, in a few
 * plain lines for parents. Shown on the parent view's Home
 * (components/SafePrivateCard) and on the For parents page (app/parents).
 *
 * Neurture puts a short "Safe & Private" promise in front of parents (the
 * team, December 2026: "refer to Neurture for guidance: everything and
 * anything compliance"). Every line here repeats what the Privacy page
 * (app/privacy) or the Terms (app/terms) already say, so the three can't
 * disagree: change them together. Naming PIPEDA was the user's choice on
 * 11 December 2026, before the team's meeting with counsel; Neurture also
 * names HIPAA, which is a US health law and isn't claimed here.
 *
 * Plain data, no imports. Tested in lib/parentView.test.mjs.
 */

export interface PrivacyLine {
  key: 'accounts' | 'never' | 'law' | 'control' | 'care'
  title: string
  text: string
  link?: { href: string; label: string }
}

/** The lines in one sentence, for the top of the parent view's card. */
export const FAMILY_PRIVACY_SUMMARY = 'We never sell your information. You can ask to see, correct or delete it at any time.'

/** `sponsored`: NEXT_PUBLIC_SPONSORED === 'on' (sponsored listings shown), as on the Privacy page. */
export function familyPrivacyLines(opts: { sponsored: boolean }): PrivacyLine[] {
  return [
    {
      key: 'accounts',
      title: 'You manage your child’s account',
      text: 'Accounts are for adults. You add a child under 18 from your Family page, and you manage their account and can see it.',
      link: { href: '/privacy#children', label: 'People under 18' },
    },
    {
      key: 'never',
      title: opts.sponsored ? 'Never sold' : 'Never sold, no ads',
      text: opts.sponsored
        ? 'We don’t sell your information or use it to train AI models. Sponsored listings are always labelled, and never chosen from a profile of you.'
        : 'We don’t sell your information, we don’t show ads, and we don’t use your information to train AI models.',
    },
    {
      key: 'law',
      title: 'Where your information goes',
      text: 'Connections to Autinerary are encrypted. Our database is in Ohio, United States. Providers can process information outside your country. Your rights depend on where you live. In Canada, protections may include PIPEDA.',
      link: { href: '/privacy', label: 'Privacy' },
    },
    {
      key: 'control',
      title: 'Yours to change or delete',
      text: 'You can ask to see, correct or delete your information at any time.',
      link: { href: '/delete-my-data', label: 'Delete my data' },
    },
    {
      key: 'care',
      title: 'Not medical advice',
      text: 'Autinerary isn’t a crisis service and doesn’t provide medical advice. If you or someone else is in immediate danger, contact local emergency services where you are now.',
      link: { href: '/help#talk-now', label: 'Choose your country to find a helpline' },
    },
  ]
}
