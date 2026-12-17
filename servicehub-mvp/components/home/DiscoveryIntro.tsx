import Link from 'next/link'
import { ArrowUpRight, Search } from 'lucide-react'
import CategoryFilterButton from '@/components/search/CategoryFilterButton'
import FieldGuide, { paper } from '@/components/ui/FieldGuide'

// These are direct links into the existing campus, life-area and tag filters.
// The Education filter's URL is still "afterschool" (lib/search/lifeAreas).
const entryPoints = [
  { picture: 'books', label: 'Students', detail: 'Near campus', href: '/campus' },
  { picture: 'school', label: 'Schools & boards', detail: 'Learning support', href: '/search?lifeAreas=afterschool' },
  { picture: 'work', label: 'Workplaces', detail: 'Jobs and training', href: '/search?lifeAreas=workplace' },
  { picture: 'family', label: 'Families', detail: 'Parent support', href: '/search?tags=parent_support' },
] as const

export default function DiscoveryIntro({ name, shortWaits }: { name?: string; shortWaits: number }) {
  return (
    <section aria-labelledby="hub-home-title" className="discovery">
      <div className="hub-shell py-5 sm:py-7">
        <div className="discovery-hero">
          <div className="discovery-heading">
            <p className="mb-2 font-bold text-indigo-800">{name ? `Welcome, ${name}` : 'ResourceHub by Autinerary'}</p>
            <h1 id="hub-home-title" className="hub-heading text-indigo-950">What support <em className="text-indigo-700">do you need?</em></h1>
            <p id="hub-search-tip" className="mt-3 leading-snug text-slate-700 sm:text-lg">Find services and tools nearby or online. Compare costs and reviews.</p>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img alt="" src="/neighbourhood.svg" width="720" height="380" className="discovery-map" />
          <div className="discovery-search">
            <form action="/search" method="get" role="search" className="hub-form">
              <label htmlFor="hero-search" className="sr-only">Search for places and services</label>
              <input type="hidden" name="ai" value="1" />
              <input id="hero-search" className="hub-input sm:text-lg" type="search" name="q" placeholder="Job coaching in Waterloo" aria-describedby="hub-search-tip" />
              <button type="submit" className="hub-action px-2 min-[400px]:px-4"><Search className="hidden min-[400px]:block" size={18} aria-hidden="true" /> Search</button>
              <CategoryFilterButton />
            </form>
            <nav aria-label="Cost and availability" className="mt-1 flex flex-wrap gap-x-5 text-sm font-bold text-indigo-800">
              <Link href="/search?cost=free" className="inline-flex min-h-[44px] items-center underline underline-offset-4">Free services</Link>
              <Link href="/search?tags=funding" className="inline-flex min-h-[44px] items-center underline underline-offset-4">Funding</Link>
              {shortWaits > 0 && <Link href="/search?wait=short" className="inline-flex min-h-[44px] items-center underline underline-offset-4">Short waits</Link>}
            </nav>
          </div>
        </div>
        <nav aria-label="Places to start" className="discovery-paths grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
          {entryPoints.map(({ picture, label, detail, href }) => (
            <Link key={href} href={href} style={{ backgroundColor: paper[picture] }} className="guide-tile group">
              <FieldGuide picture={picture} className="guide-icon keep-colors" />
              <span className="min-w-0"><strong className="block group-hover:underline">{label}</strong><span className="guide-detail text-sm">{detail}</span></span>
              <ArrowUpRight size={16} className="guide-arrow" aria-hidden="true" />
            </Link>
          ))}
        </nav>
      </div>
    </section>
  )
}