import Link from 'next/link'
import { Search, ClipboardCheck, GraduationCap, Stethoscope, Wallet, HeartHandshake, Coffee, BookOpen, MessagesSquare, ArrowRight } from 'lucide-react'
import ForYou from '@/components/home/ForYou'
import SafePrivate from '@/components/home/SafePrivate'
import ViewSwitch from '@/components/layout/ViewSwitch'
import { PARENT_MORE, PARENT_NEEDS } from '@/lib/parentView'
import { APP_URL } from '@/lib/appSignIn'

const NEED_ICONS: Record<string, typeof Search> = {
  assessment: ClipboardCheck,
  school: GraduationCap,
  therapy: Stethoscope,
  funding: Wallet,
  parents: HeartHandshake,
  respite: Coffee,
}

/**
 * ResourceHub's home page in the parent view (lib/parentView.ts): one search,
 * six things parents come for, places matched to what they told setup, the
 * starter kits and other parents, and how we keep a family's information.
 * Everything else on the usual home page (the carousels, the rating lists,
 * the shop) is one button away: "Show all of ResourceHub".
 *
 * The team, December 2026: a "Simplified View (mainly for Parents)" here as
 * in the app, with Neurture's short, calm pages as the guide.
 */
export default function ParentHome({ userName, shortWaits }: { userName: string; shortWaits: number }) {
  const more = [...PARENT_MORE, ...(shortWaits > 0 ? [{ label: 'Short waits', href: '/search?wait=short' }] : [])]
  return (
    <div data-parent-home>
      <section className="bg-white px-4 py-10 sm:px-6 lg:px-8" aria-labelledby="parent-home-heading">
        <div className="mx-auto max-w-3xl">
          <p className="text-sm font-semibold text-blue-800">Welcome, {userName}</p>
          <h1 id="parent-home-heading" className="mt-1 text-3xl font-bold text-gray-900 sm:text-4xl">
            Find help for your family
          </h1>
          <p className="mt-3 text-lg text-gray-700">
            Services and places, rated by people who used them. Say what you need, or start from one of the six below.
          </p>
          <form action="/search" method="get" className="mt-6 flex flex-col gap-2 sm:flex-row sm:gap-0">
            <label htmlFor="parent-search" className="sr-only">
              Search: say what you need
            </label>
            <input type="hidden" name="ai" value="1" />
            <input
              id="parent-search"
              type="search"
              name="q"
              placeholder="For example, a quiet pool for my son near Kitchener"
              className="flex-1 rounded-lg border border-gray-400 px-4 py-3 text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 sm:rounded-r-none"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center rounded-lg bg-blue-700 px-6 py-3 font-medium text-white hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 sm:rounded-l-none"
            >
              <Search className="mr-2 h-5 w-5" aria-hidden="true" />
              Search
            </button>
          </form>
        </div>
      </section>

      <div className="mx-auto max-w-5xl space-y-10 px-4 py-10 sm:px-6 lg:px-8">
        <section aria-labelledby="parent-needs-heading">
          <h2 id="parent-needs-heading" className="text-xl font-bold text-gray-900">
            What do you need first?
          </h2>
          <ul className="mt-4 grid grid-cols-1 gap-3 min-[520px]:grid-cols-2 lg:grid-cols-3">
            {PARENT_NEEDS.map((need) => {
              const Icon = NEED_ICONS[need.id] || Search
              return (
                <li key={need.id}>
                  <Link
                    href={need.href}
                    className="flex h-full items-center gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm transition-colors hover:border-blue-400 hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50" aria-hidden="true">
                      <Icon className="h-6 w-6 text-blue-700" />
                    </span>
                    <span className="min-w-0">
                      <span className="block font-semibold text-gray-900">{need.label}</span>
                      <span className="block text-sm text-gray-700">{need.hint}</span>
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
          <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-gray-700">
            <span>Also:</span>
            {more.map((m) => (
              <Link key={m.href} href={m.href} className="font-medium text-blue-800 underline underline-offset-2">
                {m.label}
              </Link>
            ))}
          </p>
        </section>

        {/* Places matched to the topic and needs from setup (components/home/ForYou). */}
        <ForYou />

        <section aria-labelledby="parent-more-heading">
          <h2 id="parent-more-heading" className="text-xl font-bold text-gray-900">
            Guides, and other parents
          </h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <a
              href={`${APP_URL}/kits`}
              className="flex items-start gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm transition-colors hover:border-blue-400 hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <BookOpen className="mt-0.5 h-6 w-6 shrink-0 text-blue-700" aria-hidden="true" />
              <span>
                <span className="block font-semibold text-gray-900">Starter kits for Ontario</span>
                <span className="block text-sm text-gray-700">Getting an autism assessment and support at school, step by step.</span>
              </span>
            </a>
            <Link
              href="/community"
              className="flex items-start gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm transition-colors hover:border-blue-400 hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <MessagesSquare className="mt-0.5 h-6 w-6 shrink-0 text-blue-700" aria-hidden="true" />
              <span>
                <span className="block font-semibold text-gray-900">Ask other parents</span>
                <span className="block text-sm text-gray-700">Tidbits: questions and answers from people who have been there.</span>
              </span>
            </Link>
          </div>
        </section>

        <SafePrivate />

        <section aria-labelledby="parent-all-heading" className="rounded-2xl border border-gray-200 bg-white p-5 sm:p-6">
          <h2 id="parent-all-heading" className="text-lg font-bold text-gray-900">
            Looking for something else?
          </h2>
          <p className="mt-1 text-sm text-gray-700">
            This is the parent view. ResourceHub also has a shop, rating lists, art by the community and more.
          </p>
          <ViewSwitch
            to="all"
            info="Shows everything in ResourceHub. You can come back to the parent view from the top bar."
            className="mt-4 inline-flex min-h-[2.75rem] items-center gap-2 rounded-lg border-2 border-blue-700 bg-white px-4 font-semibold text-blue-800 hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
          >
            Show all of ResourceHub
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </ViewSwitch>
        </section>
      </div>
    </div>
  )
}
