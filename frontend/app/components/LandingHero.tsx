'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowDown, ArrowRight } from 'lucide-react'
import PublicDisplay from './PublicDisplay'
import { BRAND, CLOUD_D, CLOUD_H, CLOUD_W, DASHES, INK_SHIFT, STAR_D } from './brand/BrandCloud'
import { displayFont, DISPLAY_FAMILY } from '../fonts'

/**
 * The front page's first screen (December 2026): one calm sky, one headline, one first step, and the app's own
 * stepping stones rising to Cloud 9, so what a visitor sees first is what they'll find inside (app/races).
 *
 * The words and the two buttons are the ones Riipen Labs' reviews led to (app/page.tsx says why): what Autinerary
 * does before any ask, "Find starter resources" as the one primary step, and the account one click away. What
 * changed is the look: the night sky of the white logo instead of a panel over a photo, a large serif headline,
 * and the brand's own cloud, dashes and star (components/brand/BrandCloud.tsx). White on this sky is about 15:1.
 *
 * The phrase in the headline changes twice and then rests ("your energy", "your pace", "how you work"): under five
 * seconds in all, never looping, and not at all for anyone who asked for less motion. The whole sentence is always
 * there for a screen reader.
 */

const PHRASES = ['your energy', 'your pace', 'how you work']
const LAST = PHRASES.length - 1

const calm = () =>
  typeof window === 'undefined' ||
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ||
  document.documentElement.dataset.reduceMotion === 'on'

/** A cloud in the picture, in its own units: where its middle is, how wide, and how it is drawn. */
function PictureCloud({ cx, cy, w, look, id }: { cx: number; cy: number; w: number; look: 'done' | 'here' | 'next'; id: string }) {
  const s = w / CLOUD_W
  const sw = 2.4 / s
  return (
    <g transform={`translate(${cx - w / 2} ${cy - (CLOUD_H * s) / 2}) scale(${s})`}>
      {look === 'here' && <ellipse cx="50" cy="32" rx="74" ry="48" fill={`url(#${id}-glow)`} />}
      <path d={CLOUD_D} fill={look === 'done' ? '#ffffff' : look === 'here' ? `url(#${id}-brand)` : 'rgba(255,255,255,.07)'} />
      <path
        d={CLOUD_D}
        transform={look === 'next' ? undefined : `translate(${INK_SHIFT[0]} ${INK_SHIFT[1]})`}
        fill="none"
        stroke="#ffffff"
        strokeOpacity={look === 'done' ? 0.6 : look === 'here' ? 1 : 0.7}
        strokeWidth={sw}
        strokeLinejoin="round"
        strokeLinecap="round"
        strokeDasharray={look === 'next' ? `${sw * 2.1} ${sw * 2.4}` : undefined}
      />
      {look === 'here' && DASHES.map((d) => (
        <path key={d} d={d} fill="none" stroke="#ffffff" strokeWidth={sw} strokeLinecap="round" strokeDasharray={`${sw * 2.1} ${sw * 2.6}`} />
      ))}
      {look === 'done' && (
        <g transform="translate(78 -12) scale(0.55)">
          <path d={STAR_D} fill={BRAND.star} stroke="#ffffff" strokeWidth="3.6" strokeLinejoin="round" />
        </g>
      )}
    </g>
  )
}

export default function LandingHero({ serviceHubUrl }: { serviceHubUrl: string }) {
  // The phrase: the last one until the page is alive, then the short sequence, once.
  const [at, setAt] = useState(LAST)
  useEffect(() => {
    if (calm()) return
    setAt(0)
    const timers = PHRASES.slice(1).map((_, i) => setTimeout(() => setAt(i + 1), 1400 * (i + 1)))
    return () => timers.forEach(clearTimeout)
  }, [])

  const id = 'lh'
  // The picture's path, in its own 520 by 610 space: the start, four steps, Cloud 9.
  const walked = 'M 58 590 C 78 566, 96 544, 126 528 C 174 504, 226 486, 262 456 C 276 418, 214 380, 160 356'
  const ahead = 'M 160 356 C 196 312, 262 306, 318 286 C 352 270, 366 244, 366 214'

  return (
    <div className="relative" data-landing-hero>
    <div
      className={`keep-colors relative isolate overflow-hidden text-white ${displayFont.variable}`}
      style={{
        background: [
          'radial-gradient(900px 520px at 82% 6%, rgba(143,107,255,.42), transparent 62%)',
          'radial-gradient(760px 460px at 4% 96%, rgba(76,140,255,.26), transparent 62%)',
          `linear-gradient(180deg, ${BRAND.night} 0%, #1c0f47 52%, #251663 100%)`,
        ].join(','),
      }}
    >
      <style>{`
        @keyframes lhIn{from{opacity:0;transform:translateY(.28em);filter:blur(6px)}to{opacity:1;transform:none;filter:none}}
        .lh-in{animation:lhIn .5s cubic-bezier(.2,.7,.2,1) both}
        @keyframes lhBob{0%,100%{transform:translateY(0)}50%{transform:translateY(-5px)}}
        .lh-bob{animation:lhBob 4s ease-in-out infinite}
        .lh-press{transition:transform .12s ease, box-shadow .12s ease}
        .lh-press:active{transform:translateY(3px)}
      `}</style>

      {/* The logo's dashes, scattered very faintly: the sky has a little of the brand's hand in it. */}
      <svg className="pointer-events-none absolute inset-0 -z-10 h-full w-full" aria-hidden="true" focusable="false">
        <defs>
          <pattern id={`${id}-dashes`} width="220" height="200" patternUnits="userSpaceOnUse" patternTransform="rotate(-8)">
            <g fill="none" stroke="#ffffff" strokeOpacity=".09" strokeWidth="1.6" strokeLinecap="round">
              <path d="M18 30 l9 -4" /><path d="M120 22 l-7 6" /><path d="M176 96 l10 2" /><path d="M64 118 l4 9" /><path d="M150 168 l-9 3" /><path d="M24 176 l8 -5" />
            </g>
            <g fill="#ffffff" fillOpacity=".16"><circle cx="92" cy="64" r="1.3" /><circle cx="200" cy="40" r="1" /><circle cx="40" cy="92" r="1" /><circle cx="118" cy="140" r="1.2" /></g>
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#${id}-dashes)`} />
      </svg>

      {/* Top bar: the brand, beta, Display, and sign-in as a quiet link, so it does not compete with the first step. */}
      <header className="relative z-10">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-5 py-4">
          <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/autinerary-cloud-white.png" alt="" width={709} height={709} className="-my-2 h-11 w-11" />
            <span className="text-xl font-semibold tracking-tight" style={{ fontFamily: DISPLAY_FAMILY }}>Autinerary</span>
            <span className="rounded-full border border-white/45 px-2 py-0.5 text-xs font-semibold text-white">Beta</span>
          </div>
          <div className="flex items-center gap-3">
            <PublicDisplay className="[&>button]:border-white/40 [&>button]:bg-white/10 [&>button]:text-white hover:[&>button]:border-white/70 hover:[&>button]:bg-white/20 hover:[&>button]:text-white max-sm:[&>button]:gap-0 max-sm:[&>button]:px-2.5 max-sm:[&>button]:text-[0px]" />
            <Link href="/login" className="whitespace-nowrap rounded text-sm font-semibold text-white underline underline-offset-4 focus:outline-none focus-visible:ring-4 focus-visible:ring-sky-300">
              Sign in
            </Link>
          </div>
        </div>
      </header>

      <section className="relative z-10 mx-auto grid max-w-6xl items-center gap-x-10 gap-y-8 px-5 pb-24 pt-8 md:pt-12 lg:grid-cols-[1.08fr_.92fr] lg:pb-28 lg:pt-14" aria-labelledby="hero-heading">
        <div>
          <Link
            href="/help#stream"
            className="inline-flex max-w-full items-center gap-2 rounded-full border border-white/30 bg-white/10 px-3.5 py-1.5 text-sm text-white backdrop-blur transition-colors hover:bg-white/15 focus:outline-none focus-visible:ring-4 focus-visible:ring-sky-300"
          >
            <span className="rounded-full bg-white px-2 py-0.5 text-xs font-bold" style={{ color: BRAND.night }}>New</span>
            <span className="min-w-0 truncate">Stream makes sense of a hard message</span>
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </Link>

          <h1 id="hero-heading" className="mt-6 font-medium leading-[1.03] tracking-[-0.02em]" style={{ fontFamily: DISPLAY_FAMILY, fontSize: 'clamp(2.6rem, 6.2vw, 4.6rem)' }}>
            <span className="sr-only">A life plan built around how you work.</span>
            <span aria-hidden="true">
              <span className="block">A life plan</span>
              <span className="block">built around</span>
              <span className="block pb-[0.12em]">
                <span key={at} className="lh-in inline-block italic" style={{ backgroundImage: 'linear-gradient(92deg, #a9c8ff 0%, #c9b3ff 48%, #f0b6ff 100%)', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}>
                  {PHRASES[at]}
                </span>
                <span>.</span>
              </span>
            </span>
          </h1>

          <p className="mt-6 max-w-xl text-lg leading-relaxed text-white/90 md:text-xl">
            Autinerary turns your goals into small, clear steps, schedules them around your energy, and points you to
            tools and services rated by people with similar norms.
          </p>
          <p className="mt-3 max-w-xl text-base text-white/80">Made for neurodivergent adults and the people who support them.</p>

          <div className="mt-8 flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
            <a
              href="#start"
              className="lh-press inline-flex items-center justify-center gap-2 rounded-2xl bg-white px-6 py-4 text-lg font-bold focus:outline-none focus-visible:ring-4 focus-visible:ring-sky-300"
              style={{ color: BRAND.night, boxShadow: `0 5px 0 ${BRAND.violet}` }}
            >
              Find starter resources
              <ArrowDown className="h-5 w-5" aria-hidden="true" />
            </a>
            <Link
              href="/signup"
              className="inline-flex items-center justify-center gap-2 rounded-2xl border-2 border-white px-6 py-3.5 text-lg font-bold text-white transition-colors hover:bg-white/10 focus:outline-none focus-visible:ring-4 focus-visible:ring-sky-300"
            >
              Create your free account
            </Link>
          </div>
          <p className="mt-4 text-sm text-white/80">Free during the beta · No credit card · For adults 18+ · We never sell your information</p>
          <p className="mt-2 text-sm">
            <a href={`${serviceHubUrl}/search`} className="font-semibold text-white underline underline-offset-2">Explore services</a>
            <span aria-hidden="true" className="text-white/50"> · </span>
            <a href="#how" className="font-semibold text-white underline underline-offset-2">Learn what to expect</a>
            <span aria-hidden="true" className="text-white/50"> · </span>
            <Link href="/parents" className="font-semibold text-white underline underline-offset-2">For parents</Link>
          </p>
        </div>

        {/* The picture: a plan as stepping stones, up to Cloud 9. It is what Races looks like inside. */}
        <div
          role="img"
          aria-label="A plan drawn as stepping stones: small clouds on a dotted path, two of them done with a star, one marked You are here, rising to a large cloud called Cloud 9."
          className="relative mx-auto w-full max-w-[25rem] lg:max-w-[32rem]"
          data-hero-picture
        >
          {/* Cloud 9: the white logo itself, and its glow, under the drawing. Placed in the drawing's own 520 by 610
              space: the logo is 330 wide at (200, -52). */}
          <span className="pointer-events-none absolute rounded-full" style={{ left: '30%', top: '-15.1%', width: '80.8%', aspectRatio: '1', background: 'radial-gradient(closest-side, rgba(199,176,255,.5), rgba(199,176,255,0))' }} aria-hidden="true" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/autinerary-cloud-white.png" alt="" width={709} height={709} decoding="async" className="pointer-events-none absolute h-auto" style={{ left: '38.46%', top: '-8.52%', width: '63.46%' }} />
          <svg viewBox="0 0 520 610" className="relative block h-auto w-full" style={{ overflow: 'visible' }} aria-hidden="true" focusable="false">
            <defs>
              <linearGradient id={`${id}-brand`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor={BRAND.blue} />
                <stop offset="1" stopColor={BRAND.magenta} />
              </linearGradient>
              <radialGradient id={`${id}-glow`}>
                <stop offset="0" stopColor="#b98cff" stopOpacity=".55" />
                <stop offset="1" stopColor="#b98cff" stopOpacity="0" />
              </radialGradient>
            </defs>
            {/* The path: dots where it has been walked, the logo's dashes where it has not. */}
            <path d={ahead} fill="none" stroke="#ffffff" strokeOpacity=".6" strokeWidth="2.6" strokeLinecap="round" strokeDasharray="6 9" />
            <path d={walked} fill="none" stroke="#ffffff" strokeWidth="5.4" strokeLinecap="round" strokeDasharray="0.1 12" />
            <PictureCloud id={id} cx={126} cy={528} w={102} look="done" />
            <PictureCloud id={id} cx={262} cy={456} w={102} look="done" />
            <PictureCloud id={id} cx={318} cy={286} w={96} look="next" />
            <PictureCloud id={id} cx={160} cy={356} w={130} look="here" />
            {/* You: a small token on your cloud, with the site's star on it. */}
            <g className="lh-bob" style={{ transformBox: 'fill-box', transformOrigin: 'center' }}>
              <circle cx="144" cy="302" r="22" fill={BRAND.violet} transform="translate(3.5 3.5)" />
              <circle cx="144" cy="302" r="22" fill="#ffffff" stroke={BRAND.ink} strokeWidth="2.6" />
              <g transform="translate(130.5 288.5) scale(0.62)">
                <path d={STAR_D} fill={BRAND.star} stroke={BRAND.ink} strokeWidth="3.4" strokeLinejoin="round" />
              </g>
            </g>
          </svg>
          {/* What the picture says, in the app's own words. */}
          <span className="absolute rounded-full bg-white px-2.5 py-1 text-xs font-bold shadow-sm" style={{ left: '45%', top: '56.4%', color: BRAND.night, boxShadow: `3px 3px 0 ${BRAND.violet}` }} aria-hidden="true">You are here</span>
          <span className="absolute rounded-full border border-white/40 bg-white/10 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur" style={{ left: '63%', top: '72.6%' }} aria-hidden="true">Done</span>
          <span className="absolute rounded-full border border-white/40 bg-white/10 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur" style={{ left: '73%', top: '44.8%' }} aria-hidden="true">Up next</span>
          <span className="absolute text-white" style={{ right: '1%', top: '-2%' }} aria-hidden="true">
            <span className="block text-right text-2xl font-medium leading-none" style={{ fontFamily: DISPLAY_FAMILY }}>Cloud 9</span>
            <span className="block text-right text-xs text-white/80">your Dream Self</span>
          </span>
        </div>
      </section>

    </div>
      {/* The bottom edge: a bank of white cloud, so the page below comes out of the sky. It is the page's white, not
          the sky's: in dark mode it turns dark with the page under it. */}
      <svg viewBox="0 0 1200 70" preserveAspectRatio="none" className="pointer-events-none absolute inset-x-0 bottom-[-1px] z-10 block h-[52px] w-full md:h-[70px]" aria-hidden="true" focusable="false">
        <path
          fill="#ffffff"
          d="M0 70 L0 44 C30 22 78 20 104 40 C128 12 196 8 226 36 C262 14 320 18 344 42 C380 16 452 10 486 40 C520 20 574 22 598 44 C636 12 712 8 746 38 C782 18 838 22 862 44 C900 14 972 10 1006 40 C1040 22 1094 24 1118 44 C1144 28 1178 28 1200 40 L1200 70 Z"
        />
      </svg>
    </div>
  )
}
