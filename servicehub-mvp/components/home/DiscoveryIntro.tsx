import Link from 'next/link'
import { Fraunces } from 'next/font/google'
import { ArrowUpRight, Briefcase, GraduationCap, HeartHandshake, School, Search } from 'lucide-react'
import CategoryFilterButton from '@/components/search/CategoryFilterButton'

const displayFont = Fraunces({
  subsets: ['latin'], display: 'swap', variable: '--font-display',
  axes: ['opsz', 'SOFT'], fallback: ['Georgia', 'Times New Roman', 'serif'],
})

// These are direct links into the existing campus, life-area and tag filters.
// The Education filter's URL is still "afterschool" (lib/search/lifeAreas).
const entryPoints = [
  { icon: GraduationCap, label: 'Students', detail: 'Places near campus', href: '/campus' },
  { icon: School, label: 'Schools & boards', detail: 'Learning support', href: '/search?lifeAreas=afterschool' },
  { icon: Briefcase, label: 'Workplaces', detail: 'Jobs and training', href: '/search?lifeAreas=workplace' },
  { icon: HeartHandshake, label: 'Families', detail: 'Support for parents', href: '/search?tags=parent_support' },
]

export default function DiscoveryIntro({ name, shortWaits }: { name?: string; shortWaits: number }) {
  return (
    <section aria-labelledby="hub-home-title" className={`${displayFont.variable} border-b border-slate-200`}>
      <div className="hub-shell py-6 sm:py-9 lg:py-10">
        <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <p className="mb-2 font-bold text-indigo-800">{name ? `Welcome, ${name}` : 'ResourceHub by Autinerary'}</p>
            <h1 id="hub-home-title" className="hub-heading text-[clamp(2.125rem,4vw,3.65rem)] font-medium leading-[1.08] tracking-[-.035em] text-indigo-950">What support do you need?</h1>
            <p className="mt-3 max-w-2xl text-lg leading-snug text-slate-700">Find local and online services. Compare costs and read reviews from people who used them.</p>
            <form action="/search" method="get" role="search" className="hub-form mt-6">
              <label htmlFor="hero-search" className="sr-only">Search for places and services</label>
              <input type="hidden" name="ai" value="1" />
              <input id="hero-search" className="hub-input sm:text-lg" type="search" name="q" placeholder="Job coaching in Waterloo" aria-describedby="hub-search-tip" />
              <button type="submit" className="hub-action px-2 min-[400px]:px-4"><Search className="hidden min-[400px]:block" size={18} aria-hidden="true" /> Search</button>
              <CategoryFilterButton />
            </form>
            <p id="hub-search-tip" className="mt-2 text-sm text-slate-600">Use your own words. You can filter the results.</p>
            <nav aria-label="Cost and availability" className="mt-2 flex flex-wrap gap-x-5 text-sm font-bold text-indigo-800">
              <Link href="/search?cost=free" className="inline-flex items-center hover:underline">Free services</Link>
              <Link href="/search?tags=funding" className="inline-flex items-center hover:underline">Funding</Link>
              {shortWaits > 0 && <Link href="/search?wait=short" className="inline-flex items-center hover:underline">Short waits</Link>}
            </nav>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img alt="" src="/neighbourhood.svg" width="440" height="274" className="hidden w-full max-w-[30rem] justify-self-end lg:block" />
        </div>
        <nav aria-label="Places to start" className="hub-sheet mt-4 grid divide-y divide-slate-200 min-[480px]:grid-cols-2 min-[480px]:divide-y-0 lg:mt-6 lg:grid-cols-4 lg:divide-x">
          {entryPoints.map(({ icon: Icon, label, detail, href }) => (
            <Link key={href} href={href} className="group flex items-center gap-3 rounded-xl p-3 hover:bg-indigo-50 sm:p-4 xl:p-5">
              <Icon className="shrink-0 text-indigo-700" size={24} aria-hidden="true" />
              <span className="min-w-0"><strong className="block text-indigo-950 group-hover:underline">{label}</strong><span className="block text-sm text-slate-600">{detail}</span></span>
              <ArrowUpRight size={16} className="ml-auto shrink-0 text-indigo-700" aria-hidden="true" />
            </Link>
          ))}
        </nav>
      </div>
    </section>
  )
}