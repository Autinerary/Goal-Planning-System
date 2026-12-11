import Link from 'next/link'
import {
  ArrowDown,
  ArrowRight,
  Flag,
  CalendarDays,
  Wrench,
  PenLine,
  UserPlus,
  ListChecks,
  Rocket,
  ChevronDown,
  HeartHandshake,
  Gift,
  User,
  MessagesSquare,
  Layers,
  ShieldCheck,
} from 'lucide-react'
import LookInside, { type InsideShot } from './components/LookInside'
import FunnelPing from './components/FunnelPing'
import MediaPlayer from './components/MediaPlayer'
import ListenSection from './components/ListenSection'
import StoriesSection from './components/StoriesSection'
import NewsletterPrompt from './components/NewsletterPrompt'
import PublicDisplay from './components/PublicDisplay'
import { EXPLAINER } from '@/lib/media'
import { gaEnabled } from '@/lib/analytics'
import StartHere from './components/StartHere'
import { CONTACT_EMAIL } from '@/lib/contact'
import SectionCarousel from './components/SectionCarousel'

/**
 * Landing page: what a visitor needs before deciding to make an account.
 *
 * Rebuilt from Riipen Labs' onboarding review (Team 1, Sept 2026). Their
 * findings for this page: text over the sky photo was hard to read (measured:
 * 45 of 50 text elements below WCAG AA, most at about 1.1:1, white on
 * near-white), it did not say what Autinerary offers before asking for an
 * account, and there was no single obvious first step. Recommendations: one
 * clear primary call to action, fewer secondary visual elements, simple
 * guidance on what users can do and how the features connect, and introduce
 * information gradually rather than all at once.
 *
 * So: dark text on solid panels, one button label used everywhere ("Create
 * your free account"), sign-in demoted to a text link, no animated clouds,
 * and the longer details folded into expandable sections.
 *
 * Every statement here describes something the app actually does. The old
 * page claimed "thousands of journeys" (there are about a hundred real
 * users) and "5 minutes" (never measured); both are gone.
 *
 * Riipen Labs, Group 4 then recommended a guided "Start Here" before the full
 * ecosystem, and specific action words ("Find starter resources", "Explore
 * services", "Learn what to expect") instead of broad ones. So the hero's one
 * primary button now leads into Start Here, which ends in "Save this path"
 * (the free account); creating an account straight away stays one click
 * away, as the secondary button.
 *
 * Riipen Labs, Group 11 asked for value and trust before the account: what
 * makes Autinerary different ("Why Autinerary"), a preview of what the app
 * looks like inside, and "what you'll share / what you get / how we protect
 * it", with honest answers explained and "prefer not to say" always there.
 * The screenshots are of the real app with a sample plan; retake them when
 * those screens change (docs/first-visit-to-return.md says how). For "proof
 * of impact" they suggested beta results as they are measured, alongside
 * research on need: "So far in the beta" waits for measured results, and the
 * research is one sourced line under "Who it's for".
 */

const PRIMARY_CTA =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-700 px-7 py-4 text-lg font-semibold text-white shadow-md transition-colors hover:bg-indigo-800 focus:outline-none focus-visible:ring-4 focus-visible:ring-indigo-300'
const SECONDARY_CTA =
  'inline-flex items-center justify-center gap-2 rounded-xl border-2 border-indigo-700 bg-white px-6 py-3.5 text-lg font-semibold text-indigo-800 transition-colors hover:bg-indigo-50 focus:outline-none focus-visible:ring-4 focus-visible:ring-indigo-300'
const SERVICE_HUB_URL = (process.env.NEXT_PUBLIC_SERVICE_HUB_URL || 'http://localhost:3001').replace(/\/$/, '')

const WHAT_YOU_GET = [
  {
    icon: Flag,
    title: 'Your goals, broken into steps',
    body: 'Each goal becomes a "race" with small milestones you tick off, so you can see progress instead of holding it in your head.',
  },
  {
    icon: CalendarDays,
    title: 'A schedule that fits your energy',
    body: 'Your calendar has low, balanced and high-energy versions of the day, so a hard day still has a plan.',
  },
  {
    icon: Wrench,
    title: 'Tools and services for each step',
    body: 'Milestones come with tools and supports, and ResourceHub lets you find services rated by people with similar norms.',
  },
  {
    icon: PenLine,
    title: 'A journal to look back on',
    body: 'Write how things went and notice what is working. Streak freezes mean one missed day does not undo the weeks before it.',
  },
  {
    icon: MessagesSquare,
    title: 'Advice from people like you',
    body: 'Tidbits has questions and answers from people with similar experiences, so you can learn from lived experience, not only from experts.',
  },
  {
    icon: Layers,
    title: 'Built for more than one norm',
    body: 'Plan around everything you navigate at once, like ADHD and being a newcomer. Positive and non-clinical: we talk about norms, not deficits.',
  },
]

// Real screens with a sample plan (Riipen Labs, Group 11: "a short visual
// tour on the homepage ... so visitors see the result before they start").
// A look inside: one screen at a time, chosen by the visitor (components/
// LookInside.tsx; Riipen Labs, Group 12's guided demo).
const PREVIEW: InsideShot[] = [
  {
    id: 'path',
    title: 'Your Path',
    src: '/preview/path.jpg',
    alt: 'The Path on a phone, under a top bar with named buttons. "Your next step" is "Choose a language to focus on", the first of 16 small steps, with an "Open this step" button and a note that the steps were written with AI.',
    detail: 'Your Path shows your next step, one at a time, out of the small steps your goal was broken into. Open it when you are ready.',
  },
  {
    id: 'step',
    title: 'A step',
    src: '/preview/step.jpg',
    alt: 'A step on a phone: "Choose a language to focus on", with a short explanation, its progress, and the next steps to take, starting with "List languages of interest".',
    detail: 'Each step says what to do in small parts, how far along you are, and what comes next.',
  },
  {
    id: 'calendar',
    title: 'Calendar',
    src: '/preview/calendar.jpg',
    alt: 'The calendar on a phone with Low Energy chosen: a schedule for hard days with only critical tasks. Balanced and High Energy are the other choices.',
    detail: 'Pick how much energy you have: low, balanced or high. On a low-energy day, only what matters most is planned.',
  },
  {
    id: 'resourcehub',
    title: 'ResourceHub',
    src: '/preview/resourcehub.jpg',
    alt: 'ResourceHub on a phone: "Find resources rated by people like you, for people like you", a search box, and categories such as Therapists, Schools and Doctors.',
    detail: 'Search services, places and organisations, rated by people with similar experiences. You can search without an account.',
  },
]

// What you share, what you get for it, and how it is protected (Group 11).
// Each statement is on the privacy page.
const EXCHANGE = [
  {
    icon: ListChecks,
    title: 'What you share',
    body: 'Required: that you are 18 or older, who you are here for, and one goal. Everything else is optional and asked later, in the app, when you choose, and \u201cPrefer not to share\u201d is always an answer.',
  },
  {
    icon: Gift,
    title: 'What you get for it',
    body: 'A plan and starter resources built from your answers. Honest answers give better matches, like services rated by people with similar norms.',
  },
  {
    icon: ShieldCheck,
    title: 'How it is protected',
    body: 'We don\u2019t sell your information, show ads, or use it to train AI. Sensitive answers are optional, and you can change or remove them, or ask us to delete everything.',
  },
]

const STEPS = [
  {
    icon: UserPlus,
    title: 'Create your account',
    body: 'Your name, email, a password and your date of birth. Autinerary is for adults 18 and over for now.',
  },
  {
    icon: ListChecks,
    title: 'Answer a short setup',
    body: 'Two short questions: who you are here for, and one goal. Then your path and starter resources are ready. Low on energy today? Say so, and it stops there. The rest is optional, for later.',
  },
  {
    icon: Rocket,
    title: 'Get your path and start',
    body: 'Your plan is built in about a minute. Then you start with your first milestone, and a short tour has you try the main parts.',
  },
]

const PLACES = [
  { name: 'autinerary.ca', detail: 'The website: about Autinerary, and things to read about autism. To learn.' },
  { name: 'The app (here)', detail: 'Your plan, calendar, journal and people. To plan a goal.' },
  { name: 'ResourceHub', detail: 'Services, places and things rated by people like you, and Tidbits. To find help, or ask.' },
]

const CONNECTIONS = [
  { label: 'Your answers', detail: 'your goal, and anything you add later' },
  { label: 'Your path', detail: 'goals become races with milestones' },
  { label: 'Tools & ResourceHub', detail: 'supports for each milestone' },
  { label: 'Your calendar', detail: 'next steps scheduled around your energy' },
  { label: 'Your journal', detail: 'look back, adjust your goals' },
]

// Results from Autinerary's own beta, for "So far in the beta" (Group 11:
// "share results from Autinerary's own beta as they are measured (for example,
// the share of users who saved a resource in their first week)"). Add one only
// once the trial has measured it, from the report (python -m
// scripts.onboarding_funnel, in backend/), never as an estimate: the figure,
// what it counts, how many people it is from, and the month. The section shows
// only when there is at least one.
const BETA_RESULTS: { figure: string; what: string; people: number; measured: string }[] = []

// Research on need (Group 11: "alongside credible research on need"). Canadian,
// like the people Autinerary serves, and about more than one norm at once.
const NEED_SOURCE =
  'https://www.canada.ca/en/public-health/services/publications/diseases-conditions/autism-spectrum-disorder-canadian-health-survey-children-youth-2019.html'

const NORM_EXAMPLES = [
  'Autism', 'ADHD', 'OCD', 'Bipolar', 'Anxiety', 'Learning differences',
  'Chronic illness', 'Physical disability', 'First-generation',
  'Visible minority', 'LGBTQ+', 'English as an additional language',
]

export default function HomePage() {
  return (
    <div className="min-h-screen text-slate-900">
      <FunnelPing event="landing_view" />
      <NewsletterPrompt />
      {/* Top bar: brand, beta status, and sign-in as a quiet link so it does
          not compete with the one primary action. */}
      <header className="relative z-10 bg-white/95 border-b border-slate-200">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="text-lg font-bold">Autinerary</span>
            <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900">
              Beta
            </span>
          </div>
          <div className="flex items-center gap-3">
            <PublicDisplay />
            <Link href="/login" className="text-sm font-medium text-indigo-800 underline-offset-4 underline">
              Sign in
            </Link>
          </div>
        </div>
      </header>

      {/* Hero. The sky stays as the backdrop, but the words sit on a solid
          panel so they are readable whatever the photo does behind them. */}
      <section
        className="relative px-4 py-10 md:py-16"
        style={{
          backgroundImage:
            "var(--page-clouds), var(--page-wash)",
          backgroundSize: 'cover, cover',
          backgroundPosition: 'center, center',
        }}
      >
        <div className="mx-auto max-w-3xl rounded-2xl bg-white/95 p-6 shadow-lg md:p-10">
          <h1 className="text-3xl font-bold leading-tight md:text-5xl">
            A life plan built around how you work
          </h1>
          <p className="mt-4 text-lg text-slate-700 md:text-xl">
            Autinerary turns your goals into small, clear steps, schedules them around your energy,
            and points you to tools and services rated by people with similar norms. Made for
            neurodivergent adults and the people who support them.
          </p>

          <div className="mt-8 flex flex-col items-start gap-3">
            <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
              <a href="#start" className={PRIMARY_CTA}>
                Find starter resources
                <ArrowDown className="h-5 w-5" aria-hidden="true" />
              </a>
              <Link href="/signup" className={SECONDARY_CTA}>
                Create your free account
              </Link>
            </div>
            <p className="text-sm text-slate-700">
              Free during the beta · No credit card · For adults 18+ · We never sell your information
            </p>
            <p className="text-sm">
              <a href={`${SERVICE_HUB_URL}/search`} className="font-medium text-indigo-800 underline underline-offset-2 hover:text-indigo-950">
                Explore services
              </a>
              <span aria-hidden="true" className="text-slate-500"> · </span>
              <a href="#how" className="font-medium text-indigo-800 underline underline-offset-2 hover:text-indigo-950">
                Learn what to expect
              </a>
              <span aria-hidden="true" className="text-slate-500"> · </span>
              <Link href="/parents" className="font-medium text-indigo-800 underline underline-offset-2 hover:text-indigo-950">
                For parents
              </Link>
            </p>
          </div>
        </div>
      </section>

      <SectionCarousel titles={[
        'Start here',
        'Why Autinerary',
        'A look inside',
        'How it works',
        "Who it's for",
        'Who makes it',
        'Cost, privacy and what setup asks',
      ]}>

        {/* Slide 1 — Start here */}
        <StartHere />

        {/* Slide 2 — Why Autinerary */}
        <section className="bg-white px-4 py-8 md:py-10" aria-label="Why Autinerary">
          <div className="mx-auto max-w-4xl">
            <p className="max-w-2xl text-base text-slate-600">
              Planning, services and advice from people with similar experiences, in one place and built around the norms you navigate.
            </p>
            <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {WHAT_YOU_GET.map(({ icon: Icon, title, body }) => (
                <div key={title} className="flex gap-3 rounded-xl bg-slate-50 p-4">
                  <Icon className="mt-0.5 h-5 w-5 shrink-0 text-indigo-600" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{title}</p>
                    <p className="mt-0.5 text-sm text-slate-600">{body}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Slide 3 — A look inside */}
        <section className="bg-slate-50 px-4 py-8 md:py-10" aria-label="A look inside">
          <div className="mx-auto max-w-4xl">
            <p className="text-sm text-slate-500">A short video and four screens with a sample plan for &ldquo;Learn a new language&rdquo;.</p>
            <div className="mt-4 max-w-3xl">
              <MediaPlayer item={EXPLAINER} />
            </div>
            <LookInside shots={PREVIEW} />
          </div>
        </section>

        {/* Slide 4 — How it works */}
        <section className="bg-slate-50 px-4 py-8 md:py-10" aria-label="How it works">
          <div className="mx-auto max-w-4xl">
            <ol className="grid gap-3 md:grid-cols-3">
              {STEPS.map(({ icon: Icon, title, body }, i) => (
                <li key={title} className="rounded-xl bg-white p-5 shadow-sm">
                  <div className="flex items-center gap-2">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-indigo-700 text-xs font-bold text-white" aria-hidden="true">
                      {i + 1}
                    </span>
                    <Icon className="h-4 w-4 text-indigo-600" aria-hidden="true" />
                  </div>
                  <p className="mt-3 text-sm font-semibold text-slate-900">{title}</p>
                  <p className="mt-1 text-sm text-slate-600">{body}</p>
                </li>
              ))}
            </ol>
            <details className="group mt-6 rounded-xl border border-slate-200 bg-white p-4">
              <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-medium text-slate-700">
                How the pieces connect
                <ChevronDown className="h-4 w-4 shrink-0 text-slate-500 transition-transform group-open:rotate-180" aria-hidden="true" />
              </summary>
              <ol className="mt-3 flex flex-col gap-1.5 md:flex-row md:gap-0">
                {CONNECTIONS.map((c, i) => (
                  <li key={c.label} className="flex items-center md:flex-1">
                    <div className="w-full rounded-lg bg-slate-50 px-3 py-2">
                      <p className="text-xs font-semibold text-slate-800">{c.label}</p>
                      <p className="text-xs text-slate-500">{c.detail}</p>
                    </div>
                    {i < CONNECTIONS.length - 1 && (
                      <ArrowRight className="mx-1 hidden h-4 w-4 shrink-0 text-slate-400 md:block" aria-hidden="true" />
                    )}
                  </li>
                ))}
              </ol>
            </details>
          </div>
        </section>

        {/* Slide 5 — Who it's for */}
        <section className="bg-white px-4 py-8 md:py-10" aria-label="Who it's for">
          <div className="mx-auto max-w-4xl">
            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-xl bg-slate-50 p-5">
                <div className="flex items-center gap-2">
                  <User className="h-5 w-5 text-indigo-600" aria-hidden="true" />
                  <p className="font-semibold text-slate-900">Planning for yourself</p>
                </div>
                <p className="mt-2 text-sm text-slate-600">
                  Tell us your goal and, whenever you like, the norms you navigate. Your plan is built from your answers, not generic advice.
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-5">
                <div className="flex items-center gap-2">
                  <HeartHandshake className="h-5 w-5 text-indigo-600" aria-hidden="true" />
                  <p className="font-semibold text-slate-900">Supporting someone</p>
                </div>
                <p className="mt-2 text-sm text-slate-600">
                  Parents, caregivers, educators and allies can sign up too. Ontario parents get <Link href="/kits" className="font-medium text-indigo-700 underline underline-offset-2">starter kits</Link> for assessment and school support.
                </p>
                <p className="mt-2 text-sm">
                  <Link href="/parents" className="font-medium text-indigo-800 underline underline-offset-2 hover:text-indigo-950">What Autinerary does for parents</Link>
                </p>
              </div>
            </div>
            <div className="mt-5">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-400">Norms people plan around</p>
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {NORM_EXAMPLES.map((n) => (
                  <li key={n} className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs text-slate-700">
                    {n}
                  </li>
                ))}
              </ul>
            </div>
            <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-4">
              <p className="text-sm font-semibold text-emerald-900">At your own pace</p>
              <p className="mt-1 text-sm text-emerald-800">
                How you work is not something to fix. Every step is small, your answers are saved, and{' '}
                <Link href="/help#talk-now" className="font-medium underline underline-offset-2">someone answers email</Link> at {CONTACT_EMAIL}.
              </p>
            </div>
          </div>
        </section>

        {/* Slide 6 — Who makes it */}
        <section className="bg-slate-50 px-4 py-8 md:py-10" aria-label="Who makes it">
          <div className="mx-auto max-w-4xl">
            <p className="max-w-2xl text-base text-slate-700">
              Made by{' '}
              <a href="https://www.autinerary.ca/about" className="font-medium text-indigo-800 underline underline-offset-2 hover:text-indigo-950">families far along their autism journeys</a>,
              for anyone just starting their own.
            </p>
            <ul className="mt-4 space-y-2">
              <li className="flex gap-2 text-sm text-slate-600">
                <span className="mt-0.5 text-indigo-500" aria-hidden="true">&#8226;</span>
                Your feedback decides what gets fixed next.
              </li>
              <li className="flex gap-2 text-sm text-slate-600">
                <span className="mt-0.5 text-indigo-500" aria-hidden="true">&#8226;</span>
                Starter kits credit their sources and show when they were last checked.
              </li>
              <li className="flex gap-2 text-sm text-slate-600">
                <span className="mt-0.5 text-indigo-500" aria-hidden="true">&#8226;</span>
                Email{' '}
                <a href={`mailto:${CONTACT_EMAIL}`} className="font-medium text-indigo-800 underline underline-offset-2 hover:text-indigo-950">{CONTACT_EMAIL}</a>
                {' '}— a person replies.
              </li>
            </ul>
          </div>
        </section>

        {/* Slide 7 — Cost, privacy and what setup asks */}
        <section className="bg-slate-50 px-4 py-8 md:py-10" aria-label="Cost, privacy and what setup asks">
          <div className="mx-auto max-w-4xl">
            <ul className="grid gap-3 md:grid-cols-3">
              {EXCHANGE.map(({ icon: Icon, title, body }) => (
                <li key={title} className="rounded-xl bg-white p-4 shadow-sm">
                  <Icon className="h-5 w-5 text-indigo-600" aria-hidden="true" />
                  <p className="mt-2 text-sm font-semibold text-slate-900">{title}</p>
                  <p className="mt-1 text-sm text-slate-600">{body}</p>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-slate-500">
              <Link href="/privacy" className="font-medium text-indigo-700 underline underline-offset-2 hover:text-indigo-900">
                Read what we collect and why
              </Link>
            </p>
            <div className="mt-4 space-y-2">
              {[
                {
                  q: 'Is Autinerary free?',
                  a: 'Yes — everything is free during the beta, no credit card needed. The core stays free after: your plan, Start here, ResourceHub, Tidbits and check-ins.',
                },
                {
                  q: 'What will setup ask me?',
                  a: 'Required: that you are 18+, who you are here for, and one goal. Everything else is optional and asked later, in the app, one question at a time.',
                },
                {
                  q: 'Where does Autinerary use AI?',
                  a: 'AI writes your plan from your goal. Some things are not AI: starter resources, your energy-day schedule, and crisis lines. Nothing here is medical advice.',
                },
              ].map(({ q, a }) => (
                <details key={q} className="group rounded-xl border border-slate-200 bg-white px-4 py-3">
                  <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-medium text-slate-800">
                    {q}
                    <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180" aria-hidden="true" />
                  </summary>
                  <p className="mt-2 text-sm text-slate-600">{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

      </SectionCarousel>

      {/* Final call to action: same label as the top, one decision. */}
      <section className="border-t border-slate-200 bg-white px-4 py-12 text-center md:py-16">
        <h2 className="text-2xl font-bold md:text-3xl">Ready to build your path?</h2>
        <div className="mt-6 flex flex-col items-center gap-3">
          <Link href="/signup" className={PRIMARY_CTA}>
            Create your free account
            <ArrowRight className="h-5 w-5" aria-hidden="true" />
          </Link>
          <p className="text-sm text-slate-700">
            Already have an account?{' '}
            <Link href="/login" className="font-medium text-indigo-800 underline underline-offset-4">
              Sign in
            </Link>
          </p>
        </div>
      </section>

    </div>
  )
}
