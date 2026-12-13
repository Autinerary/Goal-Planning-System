import type { Metadata } from 'next'
import Link from 'next/link'
import { Home, CalendarDays, Search, Users, BookOpen, MessagesSquare, ShieldCheck } from 'lucide-react'
import { familyPrivacyLines } from '@/lib/familyPrivacy'
import { CONTACT_EMAIL } from '@/lib/contact'

export const metadata: Metadata = {
  title: 'For parents · Autinerary',
  description:
    'Plan with your child, one small step at a time: a calm Home for parents, a week that fits your energy, services rated by people with similar needs, and your child’s own account, which you manage. Free during the beta.',
}

const SPONSORED = process.env.NEXT_PUBLIC_SPONSORED === 'on'

const PRIMARY_CTA =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-700 px-6 py-3.5 text-lg font-semibold text-white shadow-md transition-colors hover:bg-indigo-800 focus:outline-none focus-visible:ring-4 focus-visible:ring-indigo-300'
const SECONDARY_CTA =
  'inline-flex items-center justify-center gap-2 rounded-xl border-2 border-indigo-700 bg-white px-6 py-3 text-lg font-semibold text-indigo-800 transition-colors hover:bg-indigo-50 focus:outline-none focus-visible:ring-4 focus-visible:ring-indigo-300'
const linkClass = 'font-medium text-indigo-800 underline underline-offset-2 hover:text-indigo-950'

// What a parent gets, each already in the app (the home page's list, said for parents).
const WHAT_YOU_GET = [
  { Icon: Home, title: 'A plan you make together', body: 'A goal you are working on with your child becomes small, clear steps. Your Home shows the next one, and how far you have come.' },
  { Icon: CalendarDays, title: 'A week that fits your energy', body: 'The Calendar has lighter and fuller versions of each day, so a hard day still has a plan.' },
  { Icon: Search, title: 'Services for your child', body: 'ResourceHub has services, places and products rated by people with similar needs, including support for parents and help paying for services.' },
  { Icon: Users, title: 'Your child’s own account', body: 'Add a child under 18 from the Family page. You manage their account and can see how their plan is going.' },
  { Icon: BookOpen, title: 'Starter kits for Ontario', body: 'Step-by-step guides to getting an autism assessment and support at school, with places that can help. No account needed.' },
  { Icon: MessagesSquare, title: 'Ask other parents', body: 'Tidbits has questions and answers from people with similar experiences, not only from experts.' },
]

// The order setup takes since December 2026: ResourceHub first, then the plan (lib/hubFirst.ts).
const HOW = [
  { title: 'Create your free account', body: 'Free during the beta, with no credit card. Accounts are for adults.' },
  { title: 'Find a first place to start', body: 'ResourceHub asks who you are here as and what you are hoping to find, then shows places to try. Choose “Parent or family”. Anything sensitive is always optional.' },
  { title: 'Make your plan', body: 'Your first goal becomes small steps, with services and tools for each one. Add your child from the Family page whenever you like.' },
]

/**
 * /parents: what Autinerary does for parents, for anyone, signed in or not.
 *
 * The team, December 2026: "Make Hurtle UI simplified for parents; refer to
 * Neurture for guidance". Neurture's site speaks to families in a few calm
 * sections: what you get, how it works, safe and private, who makes it, and
 * that it is free. So does this page, with Autinerary's own facts; the
 * privacy lines are lib/familyPrivacy.ts, shared with the parent view's Home.
 * A public page, so it is in AuthContext's publicRoutes, PAYWALL_OPEN,
 * FeedbackGate's SKIP_PREFIXES and InteractiveDemo's list.
 */
export default function ParentsPage() {
  const privacy = familyPrivacyLines({ sponsored: SPONSORED })
  return (
    <main className="bg-slate-50">
      {/* Hero */}
      <section className="bg-white px-4 py-10 md:py-14" aria-labelledby="parents-heading">
        <div className="mx-auto max-w-3xl">
          {/* Signed out, public pages have no app header: say whose page this is, as the app header does. */}
          <Link href="/" className="inline-flex min-h-[2.75rem] items-center gap-2 rounded-lg focus:outline-none focus-visible:ring-4 focus-visible:ring-indigo-300">
            <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600">
              <span className="text-sm font-bold text-white">A</span>
            </span>
            <span className="text-lg font-bold text-slate-700">Autinerary</span>
          </Link>
          <p className="mt-6 text-sm font-semibold uppercase tracking-wide text-indigo-800">For parents and caregivers</p>
          <h1 id="parents-heading" className="mt-2 text-3xl font-bold text-slate-900 sm:text-4xl">
            Plan with your child, one small step at a time
          </h1>
          <p className="mt-4 text-lg text-slate-800">
            Autinerary turns a goal you are working on together, like a calmer morning, support at school or a first job, into
            small, clear steps planned around energy. It points you to services rated by people with similar needs, and keeps
            your family’s information private.
          </p>
          <div className="mt-6 flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
            <Link href="/signup" className={PRIMARY_CTA}>Create your free account</Link>
            <Link href="/login" className={SECONDARY_CTA}>Sign in</Link>
          </div>
          <p className="mt-3 text-sm text-slate-700">Free during the beta · No credit card · Accounts are for adults (18+): you add your child</p>
        </div>
      </section>

      {/* What you get */}
      <section className="px-4 py-10" aria-labelledby="get-heading">
        <div className="mx-auto max-w-3xl">
          <h2 id="get-heading" className="text-2xl font-bold text-slate-900">What you get</h2>
          <ul className="mt-5 grid gap-4 sm:grid-cols-2">
            {WHAT_YOU_GET.map(({ Icon, title, body }) => (
              <li key={title} className="rounded-2xl border border-slate-200 bg-white p-5">
                <p className="flex items-center gap-2 font-semibold text-slate-900">
                  <Icon className="h-5 w-5 text-indigo-700" aria-hidden="true" />
                  {title}
                </p>
                <p className="mt-2 text-slate-700">{body}</p>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-slate-800">
            Not ready to sign up? The <Link href="/kits" className={linkClass}>starter kits</Link> are open to everyone.
          </p>
        </div>
      </section>

      {/* The parent view */}
      <section className="bg-white px-4 py-10" aria-labelledby="simple-heading">
        <div className="mx-auto max-w-3xl">
          <h2 id="simple-heading" className="text-2xl font-bold text-slate-900">A simpler app for parents</h2>
          <p className="mt-3 text-slate-800">
            When you tell us you are here for your child, Autinerary starts in the parent view: four tabs (Home, Calendar,
            Family and Resources) and one calm Home with your next step together, your children and the places you use most.
            ResourceHub has a parent view too, with the six things parents most often look for first. Everything else is
            a click away, under Show all features, and you can turn the parent view off in Settings.
          </p>
        </div>
      </section>

      {/* How it works */}
      <section className="px-4 py-10" aria-labelledby="how-heading">
        <div className="mx-auto max-w-3xl">
          <h2 id="how-heading" className="text-2xl font-bold text-slate-900">How it works</h2>
          <ol className="mt-5 space-y-4">
            {HOW.map((step, i) => (
              <li key={step.title} className="flex gap-4 rounded-2xl border border-slate-200 bg-white p-5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-700 font-bold text-white" aria-hidden="true">
                  {i + 1}
                </span>
                <span>
                  <span className="block font-semibold text-slate-900">{step.title}</span>
                  <span className="mt-1 block text-slate-700">{step.body}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Safe and private */}
      <section className="bg-white px-4 py-10" aria-labelledby="safe-heading" id="safe">
        <div className="mx-auto max-w-3xl">
          <h2 id="safe-heading" className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <ShieldCheck className="h-6 w-6 text-emerald-700" aria-hidden="true" />
            Safe and private
          </h2>
          <ul className="mt-5 space-y-3">
            {privacy.map((l) => (
              <li key={l.key} className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-slate-800">
                <span className="block font-semibold text-slate-900">{l.title}</span>
                <span className="mt-1 block">
                  {l.text}
                  {l.link && (
                    <>
                      {' '}
                      <Link href={l.link.href} className={linkClass}>{l.link.label}</Link>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Who makes it, and the way in */}
      <section className="px-4 py-10" aria-labelledby="who-heading">
        <div className="mx-auto max-w-3xl">
          <h2 id="who-heading" className="text-2xl font-bold text-slate-900">Who makes it</h2>
          <p className="mt-3 text-slate-800">
            Made by families far along their autism journeys, for families just starting theirs, in Ontario, Canada. Your
            feedback decides what gets fixed next, and a person answers{' '}
            <a href={`mailto:${CONTACT_EMAIL}`} className={linkClass}>{CONTACT_EMAIL}</a>.{' '}
            <Link href="/about" className={linkClass}>About and contact</Link>
          </p>
          <div className="mt-8 rounded-2xl border border-indigo-200 bg-white p-6 text-center">
            <p className="text-xl font-bold text-slate-900">Ready to start?</p>
            <div className="mt-4 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
              <Link href="/signup" className={PRIMARY_CTA}>Create your free account</Link>
              <Link href="/login" className={SECONDARY_CTA}>Sign in</Link>
            </div>
          </div>
        </div>
      </section>
    </main>
  )
}
