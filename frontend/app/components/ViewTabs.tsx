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
import TrailStamp from './brand/TrailStamp'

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
  { href: '/tasks', label: 'Tasks', Icon: CheckSquare, info: "today's small things to do" },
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

  const visibleTabs = TABS.filter(tab => !isSimple || ['/path', '/calendar', '/tasks'].includes(tab.href) || pathname === tab.href || pathname.startsWith(tab.href + '/'))
  const showCompare = !isSimple || pathname.startsWith('/paths/compare')
  const count = visibleTabs.length + Number(showCompare)

  return (
    <div className="trail-rail border-b border-slate-200 bg-white">
      <div className="plan-shell plan-bar">
        {/* "Your plan": these are the pages of your plan, apart from the app's
            menu above (Riipen Labs, Group 32: no clear difference between the
            primary menu and the secondary navigation). */}
        <nav className={`plan-tabs grid ${count === 4 ? 'grid-cols-2 min-[400px]:grid-cols-4' : 'grid-cols-3'} md:flex md:flex-wrap md:items-center`} data-count={count} aria-label="Your plan">
          <span className="mr-4 hidden text-sm font-bold text-slate-600 lg:inline" aria-hidden="true">Your plan</span>
          {visibleTabs.map(tab => {
            const isActive = pathname === tab.href || pathname.startsWith(tab.href + '/')
            return (
              <Link
                key={tab.href}
                href={tab.href}
                data-info={`Opens ${tab.label}: ${tab.info}.`}
                aria-current={isActive ? 'page' : undefined}
              >
                <TrailStamp place={tab.href} />
                <tab.Icon className="trail-plain" size={17} aria-hidden="true" />
                <span>{tab.label}</span>
              </Link>
            )
          })}

          {/* Compare — its own toggle, separated from the linear flow (Odosa) */}
          {showCompare && (
            <Link
              href="/paths/compare"
              aria-current={pathname.startsWith('/paths/compare') ? 'page' : undefined}
              className="md:ml-auto"
            >
              <TrailStamp place="/paths/compare" />
              <GitCompare className="trail-plain" size={17} aria-hidden="true" />
              <span>Compare</span>
            </Link>
          )}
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
 * wide without scrolling sideways; on wider screens they use the same rail as the full view.
 */
function PlaceTabs({ tabs, icons, active, label, attr }: { tabs: readonly PlaceTab[]; icons: Record<string, LucideIcon>; active: string | null; label: string; attr: 'parent' | 'today' }) {
  return (
    <div className="border-b border-slate-200 bg-white" {...{ [`data-${attr}-tabs`]: '' }}>
      <div className="plan-shell plan-bar">
        <nav className="plan-tabs grid grid-cols-4 md:flex md:flex-wrap md:items-center" data-places aria-label={label}>
          {tabs.map((tab) => {
            const Icon = icons[tab.key]
            const isActive = active === tab.key
            return tab.hub ? (
              <a
                key={tab.key}
                href={goHubHref(tab.href)}
                target="_blank"
                rel="noopener noreferrer"
                data-info={`Opens ${tab.label}: ${tab.info}.`}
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
