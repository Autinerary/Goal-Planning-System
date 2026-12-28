import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, MapPin } from 'lucide-react'
import Navbar from '@/components/layout/Navbar'
import Footer from '@/components/layout/Footer'
import { APP_URL } from '@/lib/appSignIn'
import { INSTITUTIONS, NEAR_CAMPUS, campusTown, institution, nearCampusHref } from '@/lib/campus'

export function generateStaticParams() {
  return INSTITUTIONS.map((i) => ({ slug: i.slug }))
}

export function generateMetadata({ params }: { params: { slug: string } }) {
  const i = institution(params.slug)
  return { title: i ? `Near ${i.name} | ResourceHub` : 'Near a campus | ResourceHub' }
}

/** One college or university: for each campus, what is near it, one click each. */
export default function CampusPage({ params }: { params: { slug: string } }) {
  const inst = institution(params.slug)
  if (!inst) notFound()
  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />
      <main id="main-content" className="flex-1">
        <div className="hub-shell max-w-6xl py-5">
          <Link href="/campus" className="mb-4 inline-flex items-center gap-2 text-sm text-gray-700 hover:text-gray-900 underline">
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            All colleges and universities
          </Link>
          <h1 className="hub-title">Near {inst.name}</h1>
          <p className="mt-2 max-w-2xl text-gray-700">
            Choose what you need at your campus. Nearby places appear first.
          </p>
          <p className="mt-2 max-w-2xl text-gray-700">
            Campus pages cover Ontario for now. Studying somewhere else?{' '}
            <a href={`${APP_URL}/kits/anywhere`} className="font-semibold text-indigo-800 underline">Use the checklist that works anywhere</a>
          </p>
          <div className="mt-6 grid gap-4 lg:grid-cols-2">
            {inst.campuses.map((c) => (
              <section key={`${c.lat},${c.lng}`} aria-labelledby={`c-${c.lat}`} className="hub-sheet p-4 only:col-span-full sm:p-5">
                <h2 id={`c-${c.lat}`} className="flex flex-wrap items-center gap-2 text-xl font-bold text-slate-900">
                  <MapPin className="h-5 w-5 text-indigo-700" aria-hidden="true" />
                  {c.name}
                  {campusTown(c) && <span data-phrases className="text-sm font-normal text-gray-600">{campusTown(c)}</span>}
                </h2>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {NEAR_CAMPUS.map((k) => (
                    <li key={k.q}>
                      <Link
                        href={nearCampusHref(c, k.q)}
                        className="inline-flex items-center rounded-lg border border-slate-200 px-3 text-sm font-bold text-indigo-800 hover:bg-indigo-50"
                      >
                        {k.label}
                        <span className="sr-only"> near {c.name}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
          <p className="mt-8 text-xs text-gray-600">Campus locations © OpenStreetMap contributors (ODbL).</p>
        </div>
      </main>
      <Footer />
    </div>
  )
}
