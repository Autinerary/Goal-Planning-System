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
export const FAMILY_PRIVACY_SUMMARY = 'We follow Canada’s privacy law (PIPEDA), we never sell your information, and you can delete it at any time.'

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
      title: 'Canadian privacy law',
      text: 'We follow Canada’s privacy law (PIPEDA). Your information is stored in the United States (Ohio), and connections to Autinerary are encrypted.',
      link: { href: '/privacy', label: 'Privacy' },
    },
    {
      key: 'control',
      title: 'Yours to change or delete',
      text: 'You can see, correct or delete your information at any time.',
      link: { href: '/delete-my-data', label: 'Delete my data' },
    },
    {
      key: 'care',
      title: 'Not medical advice',
      text: 'Autinerary helps you plan and find services. It isn’t medical advice, and it isn’t a crisis service: if someone is in danger, call 911. In Canada you can call or text 9-8-8 at any time.',
      link: { href: '/terms#what', label: 'Terms' },
    },
  ]
}
