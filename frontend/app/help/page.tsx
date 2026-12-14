import type { Metadata } from 'next'
import Link from 'next/link'
import { NO_AI_CHANGES } from '@/lib/noAi'
import type { ReactNode } from 'react'
import { goHubHref } from '@/lib/serviceHub'
import { CONTACT_EMAIL } from '@/lib/contact'
import TellUsForm from '../components/TellUsForm'
import HelpSearch, { type HelpEntry } from './HelpSearch'
import FeedbackButton from '../components/FeedbackButton'
import HelpChat from '../components/HelpChat'

export const metadata: Metadata = {
  title: 'What things are called · Autinerary',
  description: 'What Autinerary’s own words mean, in plain language, and how the website, the app and ResourceHub fit together.',
}

/*
 * What things are called (Riipen Labs, Group 34: "publish short explanations
 * for Tidbits, Pit Stop, mentors, races, and messaging"; Group 36: "terms
 * such as 'Races', 'Norms', and 'Path Model' may be unfamiliar", and "a
 * visual roadmap connecting its platforms"). Every line describes what the
 * app does today; check it against the code when a feature changes. Public,
 * so it can be read before signing up.
 */

// `plain`: the body as plain words, for search, when the body is more than text.
type Term = { id?: string; term: string; body: ReactNode; plain?: string; href?: string; linkText?: string }

/** A term's anchor: its own id, or one made from its name. */
function termId(t: Term): string {
  return t.id || t.term.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

const linkClass = 'font-medium text-indigo-800 underline underline-offset-2'

function Terms({ items }: { items: Term[] }) {
  return (
    <dl className="mt-4 divide-y divide-slate-100">
      {items.map((t) => (
        <div key={t.term} id={termId(t)} className="scroll-mt-20 py-4">
          <dt className="font-semibold text-slate-900">{t.term}</dt>
          <dd className="mt-1 leading-relaxed text-slate-800">
            {t.body}
            {t.href && (
              <>
                {' '}
                <Link href={t.href} className={linkClass}>{t.linkText || `Open ${t.term}`}</Link>
              </>
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function Section({ id, title, intro, children }: { id: string; title: string; intro?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="mt-12 scroll-mt-20">
      <h2 id={`${id}-heading`} className="text-2xl font-bold text-slate-900">{title}</h2>
      {intro && <p className="mt-2 text-slate-700">{intro}</p>}
      {children}
    </section>
  )
}

const PLACES = [
  {
    name: 'autinerary.ca',
    what: 'The website',
    body: 'About Autinerary and its mission, and things to read about autism, such as diagnosis and services.',
    when: 'Go here to learn.',
    account: 'No account needed.',
  },
  {
    name: 'The app',
    what: 'app.autinerary.ca, where you are now',
    body: 'Your plan: a goal broken into small steps, a calendar, a journal, and your people.',
    when: 'Go here to plan.',
    account: 'Free account.',
  },
  {
    name: 'ResourceHub',
    what: 'Services, places and things',
    body: 'Services, places, products and books, rated by people with similar norms, and Tidbits, where people ask and answer questions.',
    when: 'Go here to find help near you, or to ask.',
    account: 'You can look around without an account. Saving, rating and asking use the same account as the app.',
  },
]

const PLAN_TERMS: Term[] = [
  // What a path is, before where it is (Riipen Labs, Groups 16 and 19:
  // "path" and "milestone" were never defined; lib/terms.ts says the same).
  { id: 'path', term: 'Path', body: 'Your plan for a goal: the goal broken into small steps called milestones, each with a few tasks and tools that can help. The Path is also your home page in the app: it shows your next step, a check-in when one is due, and Quick Links to everything else.', href: '/path', linkText: 'Open your Path' },
  { id: 'races', term: 'Races', body: 'Your goals, each set out as a race made of milestones, so a big goal becomes small steps. It is your own race, at your own pace: not a contest with anyone.', href: '/races', linkText: 'Open Races' },
  { id: 'dream-land', term: 'Dream Land', body: 'The look of the Races page: a world with a race track and your Dream Self in a car. It is the same page as Races, not a separate place.' },
  { id: 'milestones', term: 'Milestones', body: 'The steps of a race. Each one comes with tools and resources suggested for it. Tick it off when it is done. Steps in the next area unlock when you finish the area you are in.', href: '/milestones', linkText: 'Open your milestone' },
  { term: 'Tasks', body: 'Today’s small things to do, from your plan. They repeat each week, so a tick counts for the week you made it. Ticks show in the Calendar too, and you add tasks of your own there. Each task has its own page, with tricks for it and a Motivation Wheel to spin once as you start.', href: '/tasks', linkText: 'Open Tasks' },
  { id: 'companion', term: 'Companion', body: 'Your spirit animal, with you on the Task tab and on each task’s page. It is off unless you turn on the Companion switch. Drag it to any corner. On a computer, “Keep on top” puts it in a small window above your other windows while this tab is open; it sees nothing on your screen.' },
  { id: 'calendar', term: 'Calendar, and Low, Balanced and High energy', body: 'Your week, with your plan’s tasks spread across it. Low Energy, Balanced and High Energy are three versions of the same week, from lighter to fuller, worked out by fixed rules from your plan. Pick the one that fits how you feel today; the calendar remembers it for the day. You can add your own tasks, and save the week to another calendar app. Day, Week and Month show real dates, as a list or in time blocks.', href: '/calendar', linkText: 'Open the Calendar' },
  { id: 'weather', term: 'Sunny Day, Grey Day and the forecast', body: 'Under the energy levels in the Calendar, say what kind of day today is: a Sunny Day or a Grey Day. It colours the day, and the sky behind the app that day. Turn on the local forecast and it suggests one, says when a rain day is coming and offers to make it a Grey Day. In Customize animals and themes, you can also match each day’s energy to the weather. The forecast uses your device’s approximate location (about 10 km), sent to Open-Meteo.', href: '/calendar', linkText: 'Open the Calendar' },
  { id: 'analysis', term: 'Analysis', body: 'In the Calendar: your daily, weekly and monthly patterns, and your best days, from the tasks you tick, your own tasks and the milestones you finish. When in the day you get the most done, which weekdays, which weeks of the month, and the energy you chose. Only you see it.', href: '/calendar?view=analysis', linkText: 'Open Analysis' },
  { id: 'journal', term: 'Journal', body: 'A place to write how things are going, and to look back at what you wrote. How your entries read counts towards Mentality in Life Stats. After an entry you may see a short note about it, written by AI.', href: '/reflection', linkText: 'Open the Journal' },
  { id: 'quick-note', term: 'Quick Note to Self', body: 'In the Journal: a thought to keep for later. Ask for it back and it shows on the next task you open, under From past you. “Stop for now” on a task leaves a note to future you the same way. Only you can read them, and they are all in your Memories.', href: '/reflection?mode=note', linkText: 'Write one' },
  { id: 'path-model', term: 'Path model and Path Market', body: 'A path model is a ready-made starting point for a plan in one area of life, such as school or work, shared by someone with experience. Path Market lists them. Starting one offers goal ideas for you to choose from; nothing is chosen for you. You can share your own.', href: '/path-market', linkText: 'Open Path Market' },
]

const PROGRESS_TERMS: Term[] = [
  {
    id: 'life-stats',
    term: 'Life Stats',
    body: (
      <>
        Five scores out of 10, from what you do in Autinerary, over the last 7 days unless it says otherwise. <strong>Mentality</strong>: how your
        journal entries read, plus milestones you finished. <strong>Happiness</strong>: your mood check-ins, or your
        journal when you haven’t checked in. <strong>Focus</strong>: how much of what you planned you did.{' '}
        <strong>Activity</strong>: how many days you did something here. It counts what you do in the app, not how
        you feel, so a quiet day only means a quiet day. <strong>Commitment</strong>: how many of the last four
        weeks you came back.
      </>
    ),
    plain: 'Five scores out of 10: Mentality, Happiness, Focus, Activity and Commitment, from what you do in Autinerary over the last 7 days.',
    href: '/stats',
    linkText: 'See your Life Stats',
  },
  { id: 'streaks', term: 'Streaks and freezes', body: 'A streak is the number of days in a row you opened Autinerary or finished a task, counted in the browser you use. It shows from two days. A freeze covers one missed day so your streak doesn’t reset: you start with two, and earn one for every 7 days in a row, up to five.' },
  { id: 'check-ins', term: 'Check-ins and the mood calendar', body: '“How are you today?”: pick how you feel from 1 to 10, and add a note if you like. It is on the Life Stats page, and with Life Stats on your Path once you choose Show more. Your answers make up Happiness and the mood calendar on the Life Stats page, which only you can see. Now and then Autinerary also asks one question, such as whether it has been useful, or, by email if you haven’t been back for a while, what got in the way. You can turn those emails off in Settings, under Emails.', href: '/stats', linkText: 'Open Life Stats' },
  { term: 'Reels', body: 'A short slideshow of your progress: milestones done, streaks and stats. It builds itself as you go.' },
]

const YOU_TERMS: Term[] = [
  // Riipen Labs, Group 15: "Let users choose identity- vs. person-first language".
  { id: 'words', term: 'Words we use', body: 'In Settings, under Words we use: identity-first (“autistic person”), person-first (“person with autism”), or no preference. Your plan and the assistant write about autism and ADHD the way you choose. The app’s own pages say “neurodivergent” where they can. Talking with someone? Both are used in the community: ask which they prefer, and use the words they use for themselves.', href: '/profile/settings#words', linkText: 'Open Settings' },
  { id: 'norms', term: 'Norms', body: 'The systemic realities you navigate: for example a condition or difference such as autism or ADHD, your identity or circumstances, such as being an immigrant or English being an additional language, or money and access, such as limited transport. Autinerary talks about norms, not deficits. Sharing them is optional. They shape the tools and services suggested to you.' },
  { id: 'simple-view', term: 'Simple view and Show more', body: 'The Path starts in Simple view, with one thing at a time. “Show more” adds the rest, such as Life Stats and your people; “Simplify” goes back. It never changes by itself.' },
  { id: 'parent-view', term: 'Parent view', body: 'Simple view for parents, for anyone who answered “My child” when asked who they are here for: four tabs (Home, Calendar, Family and Resources), and a Home with your next step together, your children and how we keep your family’s information safe. “Show all features” opens the rest. Turn it off, or on, in Settings.' },
  { id: 'today-view', term: 'Today view', body: 'Simple view with one thing at a time, made with ADHD in mind: how much energy you have today (the Calendar’s Low, Balanced or High), one next step, your week with no streak to lose, and one thing from ResourceHub. “Make this easier” shows tricks or a shorter task, and “Not today” brings a task back later in the week. “Full view” opens the rest. It is on for people who told us ADHD is one of their norms; turn it off, or on, in Settings.' },
  { id: 'character', term: 'Your character', body: 'A cartoon of you, made on the Ideal Self page. It stands on your race track at the step you are on. Until you make one, a plain placeholder stands there.', href: '/ideal-self', linkText: 'Change your character' },
  { id: 'complete-your-profile', term: 'Complete your profile', body: 'The optional questions, which setup no longer asks: your city, your norms and support needs, what motivates you, your character and Dream Self, spirit animals, how the app looks, and reminders for your first two weeks. Your Path suggests one at a time, and Your profile has all of them. Each says what it changes, and you can change any answer later.', href: '/profile', linkText: 'Open Your profile' },
  { id: 'dream-self', term: 'Dream Self and Alternate Persona', body: 'Your Dream Self is the person you are growing into: your dream, and how you picture yourself. It drives the car in Dream Land. On the Ideal Self page you can write your Dream Self’s goals for each part of life, and turn any of them into a plan. An Alternate Persona is an optional alter-ego for your Dream Self: a confident version of you that you can step into, with its own name and look.', href: '/ideal-self', linkText: 'Open Ideal Self' },
  { id: 'spirit-animals', term: 'Spirit animals', body: 'Friendly animal guides shown on your Path. You can have one for every day, one for busy days and one for lighter days, or one for each day of the week. Choose them in Settings.' },
  { term: 'Your profile', body: 'Your name, how friends see you (with a username, pronouns, a few words about you and a photo, if you like), who can find you, your email address and password. You can also take a break there, or delete your account.', href: '/profile', linkText: 'Open your profile' },
  { id: 'about-me', term: 'About me', body: 'A page about you, in your own words: what you are good at, what helps, what is hard and what you want people to know. Only you can see it. Turn on Share with the assistant and the assistant reads it with each question.', href: '/about-me', linkText: 'Open About me' },
  { id: 'pause', term: 'Pausing your account', body: 'A break with nothing lost. While your account is paused we send you no reminders, check-ins, weekly picks or notifications, and nobody can find you in search. Resume from your Path or Your profile.', href: '/profile#pause', linkText: 'Pause or resume' },
]

const HARE_WORLD_TERMS: Term[] = [
  { term: 'Friends, mentors and role models', body: 'A friend supports you. A mentor guides you. A role model is someone you look up to. If someone adds you as their mentor or role model, they appear with your friends, marked “Chose you as a mentor” or “Chose you as a role model”.', href: '/hare-world', linkText: 'Open Hare World' },
  { id: 'discoverable', term: 'Discoverable', body: 'Off unless you turn it on, in Your profile. When it is on, other signed-in people can find you by searching your name, your username or your whole email address, and send you a request. Your email address is never shown to them.' },
  { id: 'cards', term: 'A person’s card', body: 'Choose someone in Hare World to open their card: how you are connected and since when, a few words about them, and notes that only you can see.' },
  { id: 'messages', term: 'Messages and notes of support', body: 'Message anyone you are connected to, in Hare World, then Messages. A note of support is a short, kind message; it also shows on their Path. You can unsend what you sent, and report a message you got: the team sees a copy. Only connected people can message each other.', href: '/hare-world/messages', linkText: 'Open Messages' },
  { id: 'with-your-people', term: 'Updates, memes, calls, tasks and goals together', body: 'In Hare World, under With your people. Updates show the steps your people finished; it isn’t a contest. Memes are an emoji or a few words for your connections. A call is booked for a time, with a link to a private video room (Jitsi Meet) or your own link. Someone who chose you as their mentor can be sent small tasks, which they accept, decline or tick off. And you can invite someone to work on one of your goals together. Beside your goals, in Hare World and in Races, are the icons of your people working on a goal like yours.', href: '/hare-world#updates', linkText: 'Open Hare World' },
  { id: 'blocking', term: 'Blocking', body: 'Choose Block on a person’s card or on their request. It removes your connection and any requests, both ways; neither of you can find or see the other, and they aren’t told. To undo it, open Blocked people at the bottom of Hare World.' },
  { id: 'requests', term: 'Requests, and what accepting shares', body: 'When someone with an account adds you, you get a request in Hare World, and a notification if you turned them on. You can accept or decline. If you accept, you can each see the other’s path, calendar and race progress. Either of you can remove the other at any time; it ends the connection for both of you, and they aren’t told. On each person’s card you can choose less: Share (your path, calendar and progress), Restrict (only the milestones you finish, and moments you share with your people) or Private (nothing of your journey; you can still message each other). You can also add someone by name only, as a note for yourself: they aren’t told and see nothing.' },
  { id: 'role-model-galleria', term: 'Role Model Galleria', body: 'People to look up to, suggested by the community and reviewed before they appear. You can suggest someone.', href: '/hare-world/role-models', linkText: 'Open the Galleria' },
  { id: 'groups', term: 'Collab groups', body: 'Groups you make or join, such as for family, school or work. Anyone can find and join a public group; a private one needs its code. Each group has a page with its members and rules. Its leader can change the rules, remove someone, or hand the group to another member. There is no group chat yet.' },
  { id: 'relationships', term: 'Relationships and matching', body: 'Join Relationships in Hare World to meet people on a similar path. Only people who join are suggested to each other, with what they chose to show: what they are looking for (friends, an accountability buddy, a mentor or someone to mentor), the areas of life they are working on, and a short note. You need to be findable (Discoverable), and it isn’t for Family accounts. A match is a friend request: they accept or not.' },
  { id: 'social', term: 'Hare World Social and Memories', body: 'When you finish a task or a milestone, you can capture the moment: a photo, a video or a few words about how you got there, mess-ups and beginnings included. A moment is only yours unless you share it with your people, or with everyone in Hare World once the team has looked at it. Trending shows the most cheered lately, and anyone can report a moment. Your moments, and your notes to future you, are in Memories. Family accounts keep theirs private.', href: '/hare-world?view=social', linkText: 'Open Hare World Social' },
  { term: 'Family', body: 'For a parent or guardian: add children under 18, each with an account you manage, and follow their journey. Its button is at the top of the app once you choose Show more on your Path.', href: '/family', linkText: 'Open Family' },
]

const TOOLS_TERMS: Term[] = [
  { term: 'Pit Stop', body: 'Your tools: the apps, products and supports your plan suggested for your milestones, on shelves you can search. Your people are in Hare World.', href: '/pit-stop', linkText: 'Open Pit Stop' },
  { term: 'ResourceHub', body: 'Services, places, products and books, rated by people with similar norms. It is a separate site with the same account; links from the app keep you signed in. Ratings and written reviews are public on each listing.', href: goHubHref('/'), linkText: 'Open ResourceHub' },
  { id: 'tidbits', term: 'Tidbits', body: 'Questions and answers from people with similar experiences, in ResourceHub. You post under a pseudonym, not your real name. People vote answers up or down, the person who asked can accept one, and helpful points add up the votes, plus 15 for each accepted answer. It is a place to learn from each other, not a contest. You can delete your own posts and answers, and report anything that breaks the rules.', href: goHubHref('/community'), linkText: 'Open Tidbits' },
  // Riipen Labs, Group 15: "Visible safety signals in community spaces: clear
  // moderation policy, content warnings, and an easy report path".
  { id: 'community-guidelines', term: 'Community guidelines', body: 'How people treat each other in Tidbits and Hare World, what moderators remove, how to report something, and how to put a content note on a post about something hard. Moderators are people on the Autinerary team.', href: goHubHref('/community/guidelines'), linkText: 'Read the guidelines' },
  { id: 'starter-resources', term: 'Starter resources', body: 'A few real listings from ResourceHub, picked from your answers without AI, so there is something useful from the start.', href: '/start', linkText: 'Open Start here' },
]

const HELP_TERMS: Term[] = [
  { term: 'Help', body: 'At the top of every page. Turn it on, then tap any button: you see what it does first, and tap again to use it.' },
  { term: 'How it works', body: 'A short tour of the four main parts of the app, with one small thing to try on each: open your next step, open the Calendar, pick today’s energy, and open Display. You can skip any of them. It starts once by itself, and you can replay it any time from the top bar, where the button says “How it works”, or “Guide” on a phone. “Show me” beside each part points at it on the page.' },
  { id: 'display', term: 'Display', body: 'On your Path, beside Show more: light or dark, text size, contrast, and how lively the app looks. It changes at once, and the same choices are in Settings.', href: '/path', linkText: 'Open your Path' },
  { id: 'search-help', term: 'Searching this page', body: 'Type a word in “Search this page” at the top to find what it means. The assistant can answer other questions in your own words.', href: '/assistant', linkText: 'Ask the assistant' },
  { term: 'Back', body: 'Most pages have a Back button at the top left. The bar of tabs above Path, Calendar and Tasks moves between them.' },
  { term: 'Settings', body: 'How the app looks, language, reminders and emails, spirit animals, and backing up your data.', href: '/profile/settings', linkText: 'Open Settings' },
]

// The table of contents: each section, and the words in it, smaller and
// indented under it (Riipen Labs, Group 27: "text size variation in the table
// of contents to indicate sub-heading/pages within a larger topic").
const CONTENTS: { id: string; label: string; terms?: Term[]; extra?: { id: string; label: string }[] }[] = [
  { id: 'places', label: 'Three places, one account' },
  { id: 'plan', label: 'Your plan', terms: PLAN_TERMS },
  { id: 'progress', label: 'How you’re doing', terms: PROGRESS_TERMS },
  { id: 'you', label: 'About you', terms: YOU_TERMS },
  { id: 'hare-world', label: 'People: Hare World', terms: HARE_WORLD_TERMS },
  { id: 'pit-stop', label: 'Tools and resources', terms: TOOLS_TERMS },
  { id: 'help-on-pages', label: 'Help on every page', terms: HELP_TERMS },
  { id: 'ai', label: 'Where AI is used' },
  { id: 'beta', label: 'It’s in beta', extra: [{ id: 'tell-us', label: 'Tell us how it’s going' }] },
  { id: 'not-yet', label: 'Not working yet' },
  { id: 'talk-now', label: 'Talk to someone now' },
]

// What the search looks through (Riipen Labs, Group 27: "a search bar ... to
// locate their exact resource without navigating through multiple pages";
// Group 28: "a chatbot or searchable help option").
const SEARCH_ENTRIES: HelpEntry[] = [
  ...CONTENTS.map((sec) => ({ id: sec.id, term: sec.label, section: 'Section', text: '' })),
  ...CONTENTS.flatMap((sec) => (sec.terms || []).map((t) => ({
    id: termId(t),
    term: t.term,
    section: sec.label,
    text: typeof t.body === 'string' ? t.body : t.plain || '',
  }))),
  { id: 'ai', term: 'AI', section: 'Where AI is used', text: 'AI writes your plan from your goal, the goal helper, Dream Self pictures and journal notes. Starter resources, energy levels and crisis lines are not AI. Suggestions for each step are linked from your next step on the Path.' },
  { id: 'no-ai', term: 'No-AI mode', section: 'Where AI is used', text: 'A switch in Settings: nothing you type or have saved is sent to an AI model, ours, another company’s or one on your own device. Your plan comes from our templates, your journal is saved without a reading, search matches your own words, and the assistant, My agents and voice control are off. The safety check uses word rules only.' },
  { id: 'stream', term: 'Stream', section: 'Where AI is used', text: 'Paste a message or add a chat screenshot: Stream marks the words that may not mean what they say, explains each one, and lists what the message asks you to do.' },
  { id: 'ai-safety', term: 'Safety check', section: 'Where AI is used', text: 'What you write to the assistant, an agent or Stream, and the answer, are checked first: personal details hidden from the AI, crisis lines when someone may be in danger (in the journal too), unsafe answers written again. Light on purpose.' },
  { id: 'tell-us', term: 'Feedback', section: 'It’s in beta', text: 'Tell us what is hard, missing or too much, at any time.' },
  { id: 'talk-now', term: 'Crisis lines', section: 'Talk to someone now', text: '9-8-8 Suicide Crisis Helpline, Kids Help Phone, 988 Lifeline, emergency 911.' },
]

export default function HelpPage() {
  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10">
      <article className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
        <p className="text-sm font-semibold text-indigo-800">Autinerary</p>
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 mt-1">What things are called</h1>
        <p className="mt-4 leading-relaxed text-slate-800">
          Autinerary uses some names of its own. This page says what each one means, in plain words. You can also tap{' '}
          <strong>Help</strong> at the top of any page, then tap a button, to see what that button does before it does it.
        </p>

        <HelpSearch entries={SEARCH_ENTRIES} />

        <nav aria-label="On this page" className="mt-6 rounded-xl bg-slate-50 p-4">
          <p className="text-base font-bold text-slate-900">On this page</p>
          <ol className="mt-3 grid gap-x-8 gap-y-4 sm:grid-cols-2">
            {CONTENTS.map((sec) => {
              const sub = [...(sec.terms || []).map((t) => ({ id: termId(t), label: t.term })), ...(sec.extra || [])]
              return (
                <li key={sec.id}>
                  <a href={`#${sec.id}`} className="text-base font-semibold text-indigo-900 underline underline-offset-2">{sec.label}</a>
                  {sub.length > 0 && (
                    <ul className="mt-1.5 space-y-1 border-l-2 border-slate-200 pl-3">
                      {sub.map((t) => (
                        <li key={t.id}><a href={`#${t.id}`} className="text-sm text-indigo-800 underline underline-offset-2">{t.label}</a></li>
                      ))}
                    </ul>
                  )}
                </li>
              )
            })}
          </ol>
        </nav>

        <Section id="places" title="Three places, one account" intro="Autinerary is three places that work together. You don’t need all three.">
          <ol className="mt-5 grid gap-3 md:grid-cols-3 md:gap-0" aria-label="The website, the app and ResourceHub">
            {PLACES.map((place, i) => (
              <li key={place.name} className="relative flex md:items-stretch">
                <div className="flex w-full flex-col rounded-xl border-2 border-indigo-200 bg-indigo-50/60 p-4 md:mx-2">
                  <p className="text-xs font-bold uppercase tracking-wide text-indigo-800">{i + 1}. {place.what}</p>
                  <p className="mt-1 text-lg font-bold text-slate-900">{place.name}</p>
                  <p className="mt-2 flex-1 text-sm text-slate-800">{place.body}</p>
                  <p className="mt-3 text-sm font-semibold text-slate-900">{place.when}</p>
                  <p className="mt-1 text-xs text-slate-700">{place.account}</p>
                </div>
                {i < PLACES.length - 1 && (
                  <span aria-hidden="true" className="absolute -bottom-3 left-1/2 z-10 -translate-x-1/2 text-xl text-indigo-700 md:-right-3 md:bottom-auto md:left-auto md:top-1/2 md:-translate-y-1/2 md:translate-x-0">
                    <span className="md:hidden">↓</span><span className="hidden md:inline">→</span>
                  </span>
                )}
              </li>
            ))}
          </ol>
          <p className="mt-5 text-slate-800">
            The app and ResourceHub share one account, so you sign up once. Links from the app to ResourceHub keep you
            signed in. Each milestone in your plan suggests tools, and ResourceHub is where you find services for it.
          </p>
          <p className="mt-2 text-slate-800">
            Not sure where to start? To plan a goal, use the app. To find a service near you or ask a question, try{' '}
            <a href={goHubHref('/')} className={linkClass}>ResourceHub</a>. To read first, visit{' '}
            <a href="https://www.autinerary.ca" className={linkClass}>autinerary.ca</a>.
          </p>
        </Section>

        {/* Riipen Labs, Group 32: people should know "value requires
            engagement, the overall benefits they receive from the service
            directly correlate with the time and effort they invest". Each
            part of this is something the app does (STEP_PURPOSE in setup). */}
        <Section id="plan" title="Your plan" intro="What you get grows with what you put in. Each step you tick off brings up the next one, and each optional answer, like your norms or your city, makes the tools and services suggested fit you better.">
          <Terms items={PLAN_TERMS} />
        </Section>

        <Section id="progress" title="How you’re doing">
          <Terms items={PROGRESS_TERMS} />
        </Section>

        <Section id="you" title="About you">
          <Terms items={YOU_TERMS} />
        </Section>

        <Section id="hare-world" title="People: Hare World" intro="Hare World is where your people are: friends, mentors and role models, and groups. It is separate from Pit Stop, which holds your tools.">
          <Terms items={HARE_WORLD_TERMS} />
        </Section>

        <Section id="pit-stop" title="Tools and resources">
          <Terms items={TOOLS_TERMS} />
        </Section>

        <Section id="help-on-pages" title="Help on every page">
          <Terms items={HELP_TERMS} />
        </Section>

        <Section id="ai" title="Where AI is used">
          <div className="mt-4 space-y-3 leading-relaxed text-slate-800">
            <p>
              AI writes your plan from your goal: the steps, the tools suggested for each one, and short notes on why. If you
              ask for it, the goal helper in setup, labelled “AI helper”, turns your own words into goal ideas. AI also makes
              Dream Self pictures, if you make one, and the short note you may see after a journal entry. In ResourceHub, a
              search typed as a sentence and sent with Enter is read with AI, to pick the kind of place, the town and who it
              is for; the results say what it understood, and you can take any part away or search the exact words. What it suggests for
              each step is on one page, <Link href="/recommend-choices" className={linkClass}>Suggestions for each step</Link>,
              linked from your next step on the Path. Where AI wrote something, the page says so.
            </p>
            <p>
              Some things are not AI. Starter resources are real ResourceHub listings, chosen without AI. Your low, balanced
              and high-energy days are worked out by fixed rules, and the crisis lines are written by our team. Nothing
              Autinerary suggests is medical or clinical advice.
            </p>
            <p>
              AI gets only what it needs, such as your goals and any norms you chose to share. We don’t sell your information,
              show ads, or use it to train AI. <Link href="/privacy" className={linkClass}>Read Privacy</Link>
            </p>
            {/* Stream (app/stream; docs/stream-2026-12.md): from the Humber FAST team's prototype. */}
            <h3 id="stream" className="scroll-mt-20 pt-2 text-lg font-bold text-slate-900">Stream: make sense of a message</h3>
            <p>
              <Link href="/stream" className={linkClass}>Stream</Link> helps with messages that are hard to read. Paste a message,
              an email, a post or a letter, and it marks the words that may not mean what they say: sayings, polite words that
              mean no, sarcasm, social cues, words with more than one meaning, and feelings. Choose a marked word to see what it
              means, in general and in this message, and whether that is certain. It can also list what the message asks you to
              do, in order, each one ready to add to your calendar, with a reply you could send. Add a screenshot of a chat and
              it reads the messages out and says how each person seems to feel, and how sure that reading is.
            </p>
            <p>
              Stream is AI, so it can be wrong. What you paste goes to the AI model you chose (or your own model, if you use one),
              with phone numbers and email addresses hidden, and goes through the safety check like the assistant. A screenshot
              is sent as it is, and needs an OpenAI model to read it. Nothing is kept: not the words, the picture or the answer.
              Stream began as a prototype by the Humber FAST team.
            </p>
            {/* No-AI mode (lib/noAi.ts): the switch that turns all of the above off. */}
            <h3 id="no-ai" className="scroll-mt-20 pt-2 text-lg font-bold text-slate-900">No-AI mode</h3>
            <p>
              If you would rather nothing you type went to an AI model at all, turn on <strong>No-AI mode</strong> in{' '}
              <Link href="/profile/settings#no-ai" className={linkClass}>Settings</Link>. It covers our cloud model, other
              companies’ models and a model on your own device, in the app and in ResourceHub.
            </p>
            <ul className="list-disc space-y-1 pl-6">
              {NO_AI_CHANGES.map((c) => (
                <li key={c.title}><strong>{c.title}.</strong> {c.text}</li>
              ))}
            </ul>
            {/* The safety check (backend core/moderation.py; docs/ai-moderation.md): every AI answer's label links here. */}
            <h3 id="ai-safety" className="scroll-mt-20 pt-2 text-lg font-bold text-slate-900">How the safety check works</h3>
            <p>
              When you write to the assistant, or to one of your agents on our cloud model, or ask Stream about a message, your
              message and the answer go through a safety check before you see the answer. It is light on purpose: swearing, hard days, and talking about meltdowns,
              burnout, your diagnosis or your medication are all fine, and it never stops you talking.
            </p>
            <ul className="list-disc space-y-1.5 pl-6">
              <li>Phone numbers, email addresses, ID numbers, passwords and your own address are hidden from the AI first. You’re told when that happens, and the rest of your message is answered.</li>
              <li>If what you write sounds like you, or someone you’re worried about, may be in danger, the answer is written with care and the crisis lines are shown. This never depends on the AI: you get the lines even if it can’t answer. The same goes for a journal entry, after you save it.</li>
              <li>The crisis lines put texting first, for anyone who finds a call hard, and there are words ready to send to someone you trust, from your own phone or email. We don’t send them or keep them.</li>
              <li>If you ask for something unsafe, like help hurting someone or a scam, the AI says what it can’t help with and offers a safe way forward. If something looks like a scam, it names the warning signs.</li>
              <li>If an answer doesn’t pass the check, for example one telling you to change a medicine’s dose, it is written again. If that one doesn’t pass either, you’re told, instead of seeing it.</li>
            </ul>
            <p>
              Our own rules run first, on our server. Then, when the answer comes from an OpenAI model, a second AI reads your
              message against rules written for the people who use Autinerary, so a figure of speech or a hard day isn’t taken
              as danger, and OpenAI’s moderation service reads it too; both see it with your personal details already hidden.
              When the AI runs on your own device, the check runs there too: our rules, then your own model reading every message
              and every answer (Llama 3.2 3B, if Ollama has it), and nothing leaves your device. The label under each answer says
              which. Before you train your own model, each item is checked on your device, and anything about someone at risk, or
              asking for something harmful, is left out unless you put it back. Before a model you tuned can be shared, it has to
              pass a safety test on your computer: in a crisis, it points to help, and nothing it says is harmful. We keep a count of what the check found and did, to see that it works: never
              your words, and not who wrote them.
            </p>
            <p>
              If you’re in a <Link href="/groups" className={linkClass}>group</Link>, such as your university’s student group,
              its own crisis lines show too, and its leaders see the same counts for the group, week by week: never your words or
              who, only once the group has 10 members, and with 1s and 2s hidden.
            </p>
          </div>
        </Section>

        {/* Riipen Labs, Group 32: people "need to understand that their
            feedback directly shapes the app", since parts of it are still
            changing with what people tell us. */}
        <Section id="beta" title="It’s in beta: what you tell us changes it" intro="Autinerary is new, and parts of it change as people tell us what works. Some recent changes, from what people told us:">
          <ul className="mt-3 list-disc space-y-1.5 pl-6 text-slate-800">
            <li>The colours are earthier: green and watery blue. You can choose others, and make every colour softer or brighter, in Settings or Display.</li>
            <li>In ResourceHub you can search the way you would say it, add a service to your team in one click, and sign them on in one more.</li>
            <li>Setup is two questions, and you can skip it and look around first. The optional questions are on your Path, under “Complete your profile”, for whenever you like.</li>
            <li>The tour asks you to try one small thing on each part, and this page has a search.</li>
            <li>The Path has one set of links, Quick Links, instead of two ways to the same places.</li>
            <li>Quick Links come in the order that suits who you are here for, and you can change that in Settings.</li>
            <li>Back takes you to the page you came from, and never round in a loop.</li>
            <li>Larger text, high contrast and dark mode also work in ResourceHub.</li>
            <li>Races uses words like “Learn from others”, not “Compete”: it isn’t a contest.</li>
          </ul>
          <p className="mt-3 text-slate-800">
            Tell us what is hard, missing or too much, here at any time, by email to{' '}
            <a href={`mailto:${CONTACT_EMAIL}`} className={linkClass}>{CONTACT_EMAIL}</a>, or in the short questions the app
            sometimes asks. We read every answer. ResourceHub is new too: it grows from the services people rate, and the ones you tell us are missing.
          </p>
          {/* Riipen Labs, Group 31: feedback at any time, not only when asked
              (STEP 69). "Tell us what's hard" in All places opens this. */}
          <div id="tell-us" className="scroll-mt-20">
            <TellUsForm />
          </div>
          <p className="mt-4 text-slate-800">
            Rather write an email?{' '}
            <FeedbackButton icon={false} label="Send feedback to the team" className={linkClass} />
          </p>
        </Section>

        {/* The products round's planning note, Goal 11: "a Chatbot to address concerns". */}
        <HelpChat />

        <Section id="not-yet" title="Not working yet" intro="These are planned, but they don’t work yet, so the app doesn’t offer them:">
          <ul className="mt-3 list-disc space-y-1.5 pl-6 text-slate-800">
            <li>Chat inside collab groups</li>
          </ul>
        </Section>

        {/* The same lines the goal helper shows (backend/core/goal_helper.py,
            CRISIS). Linked from "Stuck?" on the Path. */}
        <section id="talk-now" aria-labelledby="talk-now-heading" className="mt-12 scroll-mt-20 rounded-xl border-2 border-amber-300 bg-amber-50 p-5">
          <h2 id="talk-now-heading" className="text-2xl font-bold text-slate-900">Talk to someone now</h2>
          <p className="mt-2 text-slate-800">
            If things are really hard right now, you don&apos;t have to work it out alone. These are free, at any time:
          </p>
          <ul className="mt-3 space-y-2 text-slate-900">
            <li><strong>9-8-8 Suicide Crisis Helpline (Canada):</strong> call or text <a href="tel:988" className={linkClass}>9-8-8</a>, any time.</li>
            <li><strong>Kids Help Phone, for children and young people:</strong> call <a href="tel:18006686868" className={linkClass}>1-800-668-6868</a> or text CONNECT to 686868, any time.</li>
            <li><strong>988 Suicide &amp; Crisis Lifeline (US):</strong> call or text <a href="tel:988" className={linkClass}>988</a>, any time.</li>
            <li><strong>Emergency services:</strong> call <a href="tel:911" className={linkClass}>911</a> if you or someone else is in danger now.</li>
          </ul>
          <p className="mt-3 text-sm text-slate-700">Autinerary isn&apos;t a crisis service, and nothing in it is medical advice.</p>
        </section>

        <p className="mt-12 text-sm text-slate-700">
          Something here unclear, or a word missing? Email{' '}
          <a href={`mailto:${CONTACT_EMAIL}`} className={linkClass}>{CONTACT_EMAIL}</a>.{' '}
          <Link href="/path" className={linkClass}>Back to your Path</Link>
        </p>
      </article>
    </div>
  )
}
