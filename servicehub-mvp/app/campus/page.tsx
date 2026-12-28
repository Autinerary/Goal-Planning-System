import Link from 'next/link'
import { ChevronRight, GraduationCap } from 'lucide-react'
import Navbar from '@/components/layout/Navbar'
import Footer from '@/components/layout/Footer'
import { APP_URL } from '@/lib/appSignIn'
import { INSTITUTIONS, campusTown } from '@/lib/campus'

export const metadata = { title: 'Near a college or university | ResourceHub' }

/**
 * Near a college or university (the team's planning note, October 2026:
 * services near universities and colleges, as a partnership package). Every
 * public college and university in Ontario, each with what is near its
 * campuses.
 */
export default function CampusesPage() {
  const groups = [
    { heading: 'Universities', items: INSTITUTIONS.filter((i) => i.kind === 'university') },
    { heading: 'Colleges', items: INSTITUTIONS.filter((i) => i.kind === 'college') },
  ]
  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />
      <main id="main-content" className="flex-1">
        <div className="hub-shell py-6 sm:py-8">
          <div className="flex items-center gap-3 mb-2">
            <GraduationCap className="h-7 w-7 shrink-0 text-indigo-700" aria-hidden="true" />
            <h1 className="hub-title">Near a college or university</h1>
          </div>
          <p className="max-w-2xl text-gray-700">
            Choose an Ontario school to look for study spots, cafés, counselling, doctors, swimming or job programs near campus.
          </p>
          <p className="mt-2 max-w-2xl text-gray-700">
            Campus pages cover Ontario for now. Studying somewhere else?{' '}
            <a href={`${APP_URL}/kits/anywhere`} className="font-semibold text-indigo-800 underline">Use the checklist that works anywhere</a>
          </p>
          {groups.map((g) => (
            <section key={g.heading} aria-labelledby={`campus-${g.heading}`} className="mt-8">
              <h2 id={`campus-${g.heading}`} className="text-xl font-semibold text-gray-900">
                {g.heading}
              </h2>
              <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {g.items.map((i) => (
                  <li key={i.slug}>
                    <Link
                      href={`/campus/${i.slug}`}
                      className="hub-sheet flex h-full items-center justify-between gap-2 px-4 py-3 hover:border-indigo-500"
                    >
                      <span>
                        <strong className="block leading-snug text-slate-900" data-no-i18n="true">{i.name}</strong>
                        <span data-phrases className="mt-1 block text-sm text-slate-600">
                          {i.campuses.length === 1 ? campusTown(i.campuses[0]) || '1 campus' : `${i.campuses.length} campuses`}
                        </span>
                      </span>
                      <ChevronRight size={16} className="shrink-0 text-indigo-700" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <p className="mt-8 text-xs text-gray-600">Campus locations © OpenStreetMap contributors (ODbL).</p>
        </div>
      </main>
      <Footer />
    </div>
  )
}
