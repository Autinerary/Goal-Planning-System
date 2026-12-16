import Link from 'next/link'
import { ChevronRight, Home } from 'lucide-react'
import { Fragment } from 'react'

interface BreadcrumbItem {
  label: string
  href: string
}

interface BreadcrumbsProps {
  items: BreadcrumbItem[]
}

/**
 * Breadcrumb trail.
 *
 * Everything sits in ONE flex row (Odosa: "make sure these tabs are in the
 * same line as the arrows"). Previously each <li> was its own flex container
 * holding the label AND the following chevron, so the icons and the text were
 * aligned in separate contexts — and the gaps stacked, because the list had
 * space-x-2 while the chevrons also carried mx-2. The separators are now
 * siblings of the labels, sharing a single `items-center` baseline, with one
 * `gap` controlling spacing.
 *
 * `leading-none` on the text stops the label's line-height box from sitting
 * taller than the 16px icons, which is what pushed the words above the arrows.
 *
 * Two later fixes, both from the "Home breadcrumb is misaligned" report:
 *
 *  - The house icon was rendered unconditionally, so a trail whose first
 *    crumb is already labelled "Home" showed the icon and the word next to
 *    each other with no separator between them. The icon now stands in for
 *    that crumb rather than doubling it.
 *
 *  - globals.css gives every <a> a 44px minimum touch target. That is the
 *    right default, but the anchors here were plain inline boxes, so a short
 *    label like "Home" sat left-aligned in a 44px-wide box and left a gap
 *    before the chevron that read as misalignment. Making them inline-flex
 *    and centred keeps the target and lines the text up with the arrows.
 */
export default function Breadcrumbs({ items }: BreadcrumbsProps) {
  return (
    <nav
      className="hub-shell min-w-0 py-1"
      aria-label="Breadcrumb"
    >
      <ol className="flex min-w-0 items-center gap-1.5 whitespace-nowrap text-sm text-slate-600 sm:gap-2">
        {items.map((item, index) => {
          const isLast = index === items.length - 1
          // The first crumb carries the house icon instead of being preceded
          // by a loose one. When that crumb is already called "Home" the icon
          // replaces the word rather than sitting beside it.
          const isFirst = index === 0
          const isHome = isFirst && item.label.toLowerCase() === 'home'

          return (
            <Fragment key={item.href}>
              {/* On phones, keep the links in view. The heading below repeats the current page. */}
              <li className={`flex items-center leading-none ${isHome ? 'shrink-0' : 'min-w-0'} ${isLast && index > 1 ? 'max-sm:sr-only' : ''}`}>
                {isLast ? (
                  <span
                    className="block truncate py-1 font-medium text-slate-900"
                    aria-current="page"
                    title={item.label}
                  >
                    {isFirst && <Home className="w-4 h-4 shrink-0" aria-hidden="true" />}
                    {!isHome && item.label}
                  </span>
                ) : (
                  <Link
                    href={item.href}
                    aria-label={isHome ? 'Home' : undefined}
                    // The house alone is 16px wide, and every link's 44px
                    // minimum left it floating in a wide box with a gap before
                    // the arrow (the team's notes, October 2026: "gap here?").
                    // It keeps a 44px tap area, drawn around it instead.
                    className={`inline-flex min-w-0 items-center justify-center gap-1.5 rounded hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-indigo-600 ${
                      isHome ? "relative before:absolute before:-inset-x-3.5 before:inset-y-0 before:content-['']" : ''
                    }`}
                  >
                    {isFirst && <Home className="h-4 w-4 shrink-0" aria-hidden="true" />}
                    {!isHome && <span className="truncate py-1" title={item.label}>{item.label}</span>}
                  </Link>
                )}
              </li>

              {!isLast && (
                <li className={`flex shrink-0 items-center ${index > 0 && index === items.length - 2 ? 'max-sm:hidden' : ''}`} aria-hidden="true">
                  <ChevronRight className="w-4 h-4 shrink-0 text-gray-400" />
                </li>
              )}
            </Fragment>
          )
        })}
      </ol>
    </nav>
  )
}
