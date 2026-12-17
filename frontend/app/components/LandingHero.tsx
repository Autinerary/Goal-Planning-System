import Link from 'next/link'
import { ArrowDown, ArrowUpRight, Check } from 'lucide-react'
import PublicDisplay from './PublicDisplay'
import { displayFont } from '../fonts'

/** A single, clearly labelled example uses the same route language as Races. */
function ExamplePlan() {
  return (
    <figure data-hero-picture className="surface-raised mx-auto w-full max-w-[34rem] overflow-hidden rounded-2xl">
      <div className="relative" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/campus.svg" alt="" width="600" height="240" className="block h-auto w-full" />
        <svg className="pref-gamify keep-colors absolute inset-0 w-full" viewBox="0 0 600 240" fill="none">
          <path d="M105 168Q143 197 205 186T345 156Q414 158 429 121T502 92" stroke="#fffbe8" strokeWidth="11" />
          <path d="M105 168Q143 197 205 186T345 156Q414 158 429 121T502 92" stroke="#3b405d" strokeDasharray="1 10" strokeLinecap="round" strokeWidth="4" />
          <g strokeWidth="5">
            <circle cx="105" cy="168" r="25" stroke="white" fill="#146147" />
            <path d="m94 168 8 8 15-17" stroke="white" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="345" cy="156" r="31" stroke="#413269" fill="#ffdc74" />
            <circle cx="345" cy="156" r="23" fill="#6744a3" />
            <circle cx="502" cy="92" r="25" stroke="white" fill="#433665" />
          </g>
          <g textAnchor="middle" fill="white" fontSize="32" fontWeight="bold"><text x="345" y="167">2</text><text x="502" y="103">3</text></g>
        </svg>
      </div>
      <figcaption className="px-5 pb-5 pt-4 sm:px-7 sm:pb-6 sm:pt-5">
        <p className="mb-1 text-sm font-bold text-indigo-700">Example plan</p>
        <h2 className="text-xl font-bold tracking-tight sm:text-2xl">Apply for a summer job</h2>
        <ol className="mt-4 space-y-3">
          {['Choose a job posting', 'Update my résumé for this role', 'Ask a mentor for feedback'].map((step, i) => (
            <li key={step} className="relative flex items-center gap-3">
              {i < 2 && <span aria-hidden="true" className="absolute bottom-[-1.1rem] left-3.5 top-4 w-px bg-slate-300" />}
              <span aria-hidden="true" className={`relative grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 text-sm font-bold ${i === 0 ? 'border-indigo-700 bg-indigo-700 text-white' : i === 1 ? 'border-indigo-700 bg-white text-indigo-800 ring-4 ring-indigo-100' : 'border-slate-300 bg-white text-slate-600'}`}>
                {i === 0 ? <Check size={17} /> : i + 1}
              </span>
              <span className={i === 1 ? 'font-bold text-indigo-900' : 'text-slate-600'}>
                {i === 0 && <span className="sr-only">Done: </span>}{i === 1 && <span className="sr-only">Next: </span>}{step}
              </span>
            </li>
          ))}
        </ol>
      </figcaption>
    </figure>
  )
}

export default function LandingHero({ serviceHubUrl }: { serviceHubUrl: string }) {
  return (
    <div data-landing-hero className={displayFont.variable}>
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-8 sm:py-3 lg:px-12">
          <div className="flex items-center gap-1 sm:gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/autinerary-cloud.png" alt="" width="44" height="44" className="w-7 min-[375px]:w-9 sm:w-11" />
            <span className="font-bold tracking-tight min-[375px]:text-lg sm:text-xl">Autinerary</span>
            <span className="hidden text-sm text-slate-600 sm:inline">Beta</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 text-sm font-bold sm:gap-x-6">
            <a href="#how" className="hidden py-3 hover:text-indigo-700 md:block">How it works</a>
            <Link href="/parents" className="hidden py-3 hover:text-indigo-700 md:block">For parents</Link>
            <PublicDisplay className="[&>button]:min-h-[44px] max-sm:[&>button]:justify-center max-sm:[&>button]:gap-1 max-sm:[&>button]:px-1.5 max-[374px]:[&_button[data-tour=display]_svg]:hidden" />
            <Link href="/login" className="inline-flex min-h-[44px] items-center text-base text-indigo-800 hover:underline">Sign in</Link>
          </div>
        </div>
      </header>
      <section aria-labelledby="hero-heading" className="mx-auto grid max-w-7xl items-center gap-8 px-5 py-8 sm:px-8 sm:py-12 lg:grid-cols-[1.02fr_.98fr] lg:gap-12 lg:px-12 lg:py-14">
        <div className="min-w-0">
          <p className="mb-4 text-base font-bold text-indigo-800">Hurtle &amp; ResourceHub</p>
          <h1 id="hero-heading" className="landing-heading text-[clamp(2.5rem,5.2vw,4.625rem)] font-medium leading-[1.06] tracking-[-.035em] text-indigo-950">
            A plan that fits <em className="block text-indigo-700">your week.</em>
          </h1>
          <p className="mt-5 max-w-lg text-lg leading-relaxed text-slate-700 sm:text-xl">
            Break a goal into steps, plan around your energy and find services that can help.
          </p>
          <p className="mt-3 max-w-lg leading-relaxed text-slate-700">Made for neurodivergent adults and the people who support them.</p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <a href="#start" className="plan-action">Find starter resources <ArrowDown size={17} aria-hidden="true" /></a>
            <Link href="/signup" className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-400 bg-white px-4 py-2.5 font-bold text-indigo-900 hover:border-indigo-600">Create your free account</Link>
          </div>
          <p className="mt-4 text-sm leading-relaxed text-slate-600">Free during beta · No credit card · Adults 18+<br />We never sell your information.</p>
          <nav className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm font-bold text-indigo-800" aria-label="Explore Autinerary">
            <a href={`${serviceHubUrl}/search`} className="inline-flex min-h-[44px] items-center gap-1 hover:underline">Explore services <ArrowUpRight size={16} aria-hidden="true" /></a>
            <a href="#how" className="inline-flex min-h-[44px] items-center hover:underline md:hidden">How it works</a>
            <Link href="/parents" className="inline-flex min-h-[44px] items-center hover:underline md:hidden">For parents</Link>
            <Link href="/help#stream" className="inline-flex min-h-[44px] items-center hover:underline">Understand a message with Stream</Link>
          </nav>
        </div>
        <ExamplePlan />
      </section>
    </div>
  )
}