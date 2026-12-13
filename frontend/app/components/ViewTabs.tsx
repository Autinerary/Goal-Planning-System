'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Map, Flag, Milestone, CalendarDays, CheckSquare, GitCompare, Home, Users, Search, ExternalLink, Sun, type LucideIcon } from 'lucide-react'
import { useDisclosure } from '@/lib/disclosure'
import { useParentView } from '@/lib/useParentView'
import { PARENT_TABS, parentTabFor, parentTabsShownOn, type ParentTabKey } from '@/lib/parentView'
import { TODAY_TABS, todayTabFor, todayTabsShownOn, type TodayTabKey } from '@/lib/todayView'
import { useTodayView } from '../context/useTodayView'
import { goHubHref } from '@/lib/serviceHub'

/**
 * ViewTabs — the "Tabs flow" navigation across the five main screens.
 *
 * Lets the user jump straight to any section (Path → Races → Milestones →
 * Calendar → Task) instead of spamming the browser back button. Mounted once
 * in the root layout; it renders itself only on the flow routes.
 */

// What each tab is, for Help (data-info). Races and Milestones used to share
// "a detailed view of your plan" (Riipen Labs, Groups 34 and 36).
const TABS = [
  { href: '/path', label: 'Path', Icon: Map, info: 'your overall plan and your next step' },
  { href: '/races', label: 'Races', Icon: Flag, info: 'each goal as a race, made of small steps called milestones' },
  { href: '/milestones', label: 'Milestones', Icon: Milestone, info: 'every small step of your races, in one list' },
  { href: '/calendar', label: 'Calendar', Icon: CalendarDays, info: 'your week, with lighter or fuller days to choose from' },
  { href: '/tasks', label: 'Task', Icon: CheckSquare, info: "today's small things to do" },
] as const

// Routes where the flow bar should appear. /tasks/<id> also counts as "Task".
// /paths/compare is included so the bar (and the Compare toggle) show there too.
const FLOW_PREFIXES = ['/path', '/races', '/milestones', '/calendar', '/tasks', '/paths/compare']

export default function ViewTabs() {
  const pathname = usePathname()
  const { isSimple } = useDisclosure()
  const parent = useParentView()
  const today = useTodayView()
  if (!pathname) return null

  // The parent view (lib/parentView.ts): four tabs instead of the plan's five.
  if (parent.on) {
    return parentTabsShownOn(pathname)
      ? <PlaceTabs tabs={PARENT_TABS} icons={PARENT_ICONS} active={parentTabFor(pathname)} label="Parent view" attr="parent" />
      : null
  }
  // The Today view (lib/todayView.ts): Today, My Path, Calendar and Resources.
  if (today.on) {
    return todayTabsShownOn(pathname)
      ? <PlaceTabs tabs={TODAY_TABS} icons={TODAY_ICONS} active={todayTabFor(pathname)} label="Today view" attr="today" />
      : null
  }

  const onFlowRoute = FLOW_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/'))
  if (!onFlowRoute) return null

  const activeIndex = TABS.findIndex((t) => pathname === t.href || pathname.startsWith(t.href + '/'))
  const visibleTabs = TABS.filter(tab => !isSimple || ['/path', '/calendar', '/tasks'].includes(tab.href) || pathname === tab.href || pathname.startsWith(tab.href + '/'))

  return (
    <div className="border-b border-white/50 surface-veil">
      <div className="max-w-5xl mx-auto px-2 sm:px-4">
        {/* "Your plan": these are the pages of your plan, apart from the app's
            menu above (Riipen Labs, Group 32: no clear difference between the
            primary menu and the secondary navigation). */}
        <nav className="flex items-center gap-1 overflow-x-auto py-2 no-scrollbar" aria-label="Your plan">
          <span className="mr-1 shrink-0 text-xs font-bold uppercase tracking-wide text-slate-700" aria-hidden="true">Your plan</span>
          {visibleTabs.map((tab, i) => {
            const isActive = pathname === tab.href || pathname.startsWith(tab.href + '/')
            const isDone = activeIndex > -1 && TABS.indexOf(tab) < activeIndex
            return (
              <div key={tab.href} className="flex items-center flex-shrink-0">
                <Link
                  href={tab.href}
                  data-info={`Opens ${tab.label}: ${tab.info}.`}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-all whitespace-nowrap ${
                    isActive
                      ? 'bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white shadow'
                      : isDone
                        ? 'text-slate-700 hover:bg-white/70'
                        : 'text-slate-700 hover:bg-white/70'
                  }`}
                >
                  <tab.Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </Link>
                {i < visibleTabs.length - 1 && (
                  <span className="mx-0.5 text-slate-600 select-none" aria-hidden="true">›</span>
                )}
              </div>
            )
          })}

          {/* Compare — its own toggle, separated from the linear flow (Odosa) */}
          {(!isSimple || pathname.startsWith('/paths/compare')) && <>
          <span className="mx-1 h-4 w-px bg-slate-300 flex-shrink-0" aria-hidden="true" />
          <Link
            href="/paths/compare"
            aria-current={pathname.startsWith('/paths/compare') ? 'page' : undefined}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-all whitespace-nowrap flex-shrink-0 ${
              pathname.startsWith('/paths/compare')
                ? 'bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white shadow'
                : 'text-slate-700 hover:bg-white/70'
            }`}
          >
            <GitCompare className="w-3.5 h-3.5" />
            <span>Compare</span>
          </Link>
          </>}
        </nav>
      </div>
    </div>
  )
}

const PARENT_ICONS: Record<ParentTabKey, LucideIcon> = { home: Home, calendar: CalendarDays, family: Users, resources: Search }
const TODAY_ICONS: Record<TodayTabKey, LucideIcon> = { today: Sun, path: Map, calendar: CalendarDays, resources: Search }

interface PlaceTab { key: string; label: string; href: string; hub?: boolean; info: string }

/**
 * Four tabs for a simpler view of the app: the parent view's (Home, Calendar,
 * Family, Resources) and the Today view's (Today, My Path, Calendar,
 * Resources). A little larger than the plan's and with no arrows between
 * them, since they are places rather than steps in a flow. Resources opens
 * ResourceHub in a new tab, signed in, as the Quick Links do. On phones the
 * four share the width, each icon over its name, so all four show from 320 px
 * wide without scrolling sideways; from 640 px they are pills in a row.
 */
function PlaceTabs({ tabs, icons, active, label, attr }: { tabs: readonly PlaceTab[]; icons: Record<string, LucideIcon>; active: string | null; label: string; attr: 'parent' | 'today' }) {
  return (
    <div className="border-b border-white/50 surface-veil" {...{ [`data-${attr}-tabs`]: '' }}>
      <div className="max-w-5xl mx-auto px-2 sm:px-4">
        <nav className="grid grid-cols-4 gap-1 py-1.5 sm:flex sm:items-center sm:py-2" aria-label={label}>
          {tabs.map((tab) => {
            const Icon = icons[tab.key]
            const isActive = active === tab.key
            const cls = `flex min-w-0 flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-xl px-1 py-1.5 text-xs font-semibold transition-all min-[360px]:text-sm sm:flex-shrink-0 sm:flex-row sm:gap-1.5 sm:rounded-full sm:px-3 sm:py-2 ${
              isActive ? 'bg-indigo-600 text-white shadow hover:bg-indigo-700 active:bg-indigo-800' : 'text-slate-700 hover:bg-white/70'
            }`
            return tab.hub ? (
              <a
                key={tab.key}
                href={goHubHref(tab.href)}
                target="_blank"
                rel="noopener noreferrer"
                data-info={`Opens ${tab.label}: ${tab.info}.`}
                className={cls}
              >
                {/* The new-tab mark sits by the icon on phones and after the name from 640 px. */}
                <span className="flex items-center gap-0.5">
                  <Icon className="h-5 w-5 sm:h-4 sm:w-4" aria-hidden="true" />
                  <ExternalLink className="h-3 w-3 sm:hidden" aria-hidden="true" />
                </span>
                <span>{tab.label}</span>
                <ExternalLink className="hidden h-3.5 w-3.5 sm:block" aria-hidden="true" />
                <span className="sr-only"> (opens ResourceHub in a new tab)</span>
              </a>
            ) : (
              <Link
                key={tab.key}
                href={tab.href}
                aria-current={isActive ? 'page' : undefined}
                data-info={`Opens ${tab.label}: ${tab.info}.`}
                className={cls}
              >
                <Icon className="h-5 w-5 sm:h-4 sm:w-4" aria-hidden="true" />
                <span>{tab.label}</span>
              </Link>
            )
          })}
        </nav>
      </div>
    </div>
  )
}
