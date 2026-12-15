'use client'

/**
 * Stepping stones: the first view of Races (December 2026). Every step of the plan is a cloud to step on, on one
 * path from where you started up to Cloud 9, your Dream Self; you stand on the step you're on, and you can say a
 * step is done right here. lib/steppingStones.ts says where things go and why.
 *
 * It is drawn in the hand of Autinerary's own logo (components/brand/BrandCloud.tsx): a step done is a cloud in
 * full colour, a step you can take is a white cloud with the ink outline, and a step that isn't open yet is the
 * logo's dashes: "not yet". No coins, lives, streaks or timers: finishing a step is the only thing that moves you.
 * The final art is George's to draw (the team's design plan); each piece here is one he can draw over.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { ArrowRight, CalendarPlus, Check, ChevronDown, ChevronUp, Lock } from 'lucide-react'
import { areaOf } from '@/lib/lifeAreas'
import { layoutStones, smoothPath, skyClouds, percentDone, progressWords, MAP_W, SIZES, type CloudedArea, type Stone } from '@/lib/steppingStones'
import { BRAND, CLOUD_D, CLOUD_H, CLOUD_W, CloudMark, Sparkle, Twinkle } from '../components/brand/BrandCloud'
import { displayFont, DISPLAY_FAMILY } from '../fonts'

export interface SteppingStep {
  id: string
  name: string
  dimension?: string
  category?: string
  dimensionLabel?: string
  goal?: string
}

interface SteppingStonesProps {
  steps: SteppingStep[]
  completedIds: Set<string>
  /** Areas not open yet (one life area first): still under the clouds. */
  clouded?: CloudedArea[]
  /** "Show all areas now". */
  onReveal?: () => void
  day?: boolean
  /** The person's character, about 44 px, for the step they're on. */
  character?: ReactNode
  /** Their Dream Self, about 64 px, on Cloud 9. */
  dreamSelf?: ReactNode
  dreamText?: string
  /** Avoidance and Suggestions: what to avoid or try, per step. */
  notes?: Record<string, { tone: 'avoid' | 'tip'; items: string[] }>
  /** Open the step's own page. */
  onOpen: (id: string) => void
  /** Say a step is done, or not done after all. */
  onToggle: (id: string, name: string) => void
  onAddGoal?: () => void
  /** "Capture this moment" for a step just done (Hare World Social), when it can be offered. */
  onCapture?: (id: string, name: string) => void
  /** "Help someone" at a step just done, unless they asked not to be shown it. */
  onHelp?: (id: string, name: string) => void
  /** Each race (a goal) and how far it has come, 0 to 100: shown at the side when the stage is wide. */
  races?: { name: string; progress: number }[]
}

const INK = BRAND.ink
const NIGHT = BRAND.night

/** Each life area's colours, in the logo's manner: a fill from one to the other, top to bottom. */
export const AREA_LOOK: Record<string, { from: string; to: string; text: string; nightText: string }> = {
  // The logo's own blue to violet.
  education: { from: '#4c8cff', to: '#b565ff', text: '#3730a3', nightText: '#c7d2fe' },
  workplace: { from: '#ffb648', to: '#ff7d5c', text: '#9a3412', nightText: '#fed7aa' },
  relationships: { from: '#ff86b8', to: '#c45cff', text: '#9d174d', nightText: '#fbcfe8' },
  health: { from: '#3bd6b0', to: '#3f97ff', text: '#0f5f56', nightText: '#a7f3d0' },
  other: { from: '#7c8cff', to: '#b06bff', text: '#4338ca', nightText: '#c7d2fe' },
}
const lookOf = (area: string) => AREA_LOOK[area] || AREA_LOOK.other

const reducedMotion = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.reduceMotion === 'on')

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** The cloud's body inside CloudMark's box (which has room for the outline): its width, and how far off centre. */
const BODY = 100 / 118
const BODY_OFF = 0.042

export default function SteppingStones({
  steps,
  completedIds,
  clouded = [],
  onReveal,
  day = true,
  character,
  dreamSelf,
  dreamText,
  notes,
  onOpen,
  onToggle,
  onAddGoal,
  onCapture,
  onHelp,
  races = [],
}: SteppingStonesProps) {
  const path = useMemo(
    () => steps.map((m) => ({ id: m.id, name: m.name, area: areaOf(m) || 'other', label: m.dimensionLabel || '', goal: m.goal || '' })),
    [steps],
  )
  const layout = useMemo(
    () => layoutStones(path, completedIds, clouded, { gap: notes ? SIZES.gapNotes : SIZES.gap }),
    [path, completedIds, clouded, notes],
  )
  const { height, stones, lands, current } = layout
  const sky = useMemo(() => skyClouds(layout), [layout])
  const walkedD = useMemo(() => smoothPath(layout.trail.slice(0, layout.travelled)), [layout.trail, layout.travelled])
  const aheadD = useMemo(() => smoothPath(layout.trail.slice(Math.max(0, layout.travelled - 1))), [layout.trail, layout.travelled])
  const here = current >= 0 ? stones[current] : null
  const n = stones.length
  const pct = (x: number, y: number) => ({ left: `${(x / MAP_W) * 100}%`, top: `${(y / height) * 100}%` })

  // Scale: the map is laid out 400 wide and stretched to its column.
  const scrollRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  useEffect(() => {
    const el = canvasRef.current
    if (!el) return
    const measure = () => setScale(el.clientWidth / MAP_W || 1)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // How tall the stage is: what is left of the first screen under everything above it, so the step in hand (the
  // card at the bottom) is in sight without scrolling; never more than fits under the sticky bars once you scroll to
  // it, and never too short to show a few steps.
  const [stageH, setStageH] = useState<number | null>(null)
  const [wide, setWide] = useState(false)
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const fit = () => {
      const vh = window.innerHeight
      const top = el.getBoundingClientRect().top + window.scrollY
      const root = getComputedStyle(document.documentElement)
      const bars = (parseFloat(root.getPropertyValue('--nav-h')) || 0) + (parseFloat(root.getPropertyValue('--page-header-h')) || 0)
      const underBars = vh - bars - 20
      const firstScreen = vh - top - 14
      setStageH(Math.round(clamp(Math.min(firstScreen, underBars), Math.min(440, underBars), 900)))
      // Room beside the path's column (560 px) for the races, without touching a step's name.
      setWide(el.clientWidth >= 840)
    }
    fit()
    window.addEventListener('resize', fit)
    // What is above comes and goes (the terms notice, the note about areas): measure again when the page settles.
    const ro = new ResizeObserver(fit)
    ro.observe(document.body)
    return () => {
      window.removeEventListener('resize', fit)
      ro.disconnect()
    }
  }, [])

  const scrollToY = (y: number, smooth: boolean) => {
    const box = scrollRef.current
    const canvas = canvasRef.current
    if (!box || !canvas) return
    const s = canvas.clientWidth / MAP_W
    // A little above the middle: the card at the bottom covers the lowest part.
    box.scrollTo({ top: Math.max(0, canvas.offsetTop + y * s - box.clientHeight * 0.44), behavior: smooth && !reducedMotion() ? 'smooth' : 'auto' })
  }
  // Open at your step, and stay there while the plan finishes loading (its steps, which areas are open and what's
  // done all arrive separately), until you scroll the map yourself. A step you finish here brings it back to you.
  const follow = useRef(true)
  const acted = useRef<string | null>(null)
  useEffect(() => {
    const box = scrollRef.current
    if (!box) return
    const mine = () => { follow.current = false }
    box.addEventListener('wheel', mine, { passive: true })
    box.addEventListener('touchmove', mine, { passive: true })
    box.addEventListener('keydown', mine)
    return () => {
      box.removeEventListener('wheel', mine)
      box.removeEventListener('touchmove', mine)
      box.removeEventListener('keydown', mine)
    }
  }, [])
  const arrived = useRef(false)
  useEffect(() => {
    if (!follow.current || !n) return
    const smooth = arrived.current
    const id = requestAnimationFrame(() => {
      scrollToY(here ? here.y : 0, smooth)
      arrived.current = true
    })
    return () => cancelAnimationFrame(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [here?.id, height, scale, n, stageH])

  // The step the card is about: the one you chose, or the one you're on.
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const sel: Stone | null = stones.find((s) => s.id === selectedId && s.state !== 'locked') || here || null
  const choose = (s: Stone, byKeyboard: boolean) => {
    setSelectedId(s.id)
    // By keyboard, go to the card: its buttons would be a long way down the tab order otherwise.
    if (byKeyboard) requestAnimationFrame(() => cardRef.current?.focus())
  }

  // A step finished here: a few sparkles on its cloud, the words for a screen reader, and you move on.
  const [burst, setBurst] = useState<string | null>(null)
  const [said, setSaid] = useState('')
  // The step just finished here, for a little while: "Step 5 done" (or "Education: every step done" after an area's
  // last step), with what the other views ask straight after a step offered beside it instead.
  const [justDone, setJustDone] = useState<{ id: string; name: string; n: number; area: string; areaDone: string | null } | null>(null)
  const hop = useRef(false)
  useEffect(() => {
    const id = acted.current
    if (!id) return
    const s = stones.find((x) => x.id === id)
    if (!s) { acted.current = null; return }
    if (s.state !== 'done') {
      // Taken back ("Not done after all").
      acted.current = null
      setSaid(`Step ${s.n} is not done.`)
      return
    }
    acted.current = null
    hop.current = true
    setBurst(id)
    setSelectedId(null)
    const land = lands[s.land]
    const areaDone = land && land.done === land.steps ? land.label || 'This area' : null
    setJustDone({ id: s.id, name: s.name, n: s.n, area: s.area, areaDone })
    setSaid(
      `Step ${s.n} done.` +
      (areaDone ? ` ${areaDone}: every step done.` : '') +
      (here ? ` Next is step ${here.n}: ${here.name}.` : ' Every step is done: you reached Cloud 9.'),
    )
    const t = setTimeout(() => setBurst(null), 1200)
    const t2 = setTimeout(() => setJustDone((j) => (j?.id === s.id ? null : j)), 20000)
    return () => { clearTimeout(t); clearTimeout(t2) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [completedIds])
  const toggle = (s: Stone) => {
    setJustDone(null)
    acted.current = s.id
    if (s.state !== 'done') follow.current = true
    onToggle(s.id, s.name)
  }

  const doneCount = layout.doneCount
  const ink = day ? INK : '#ffffff'
  const soft = day ? '#5c5b68' : 'rgba(255,255,255,.78)'
  const paper = day ? '#ffffff' : '#231758'
  const line = day ? 'rgba(38,37,43,.16)' : 'rgba(255,255,255,.22)'
  const stoneW = Math.round(clamp(94 * scale, 80, 122))
  const hereW = Math.round(clamp(110 * scale, 94, 142))
  const firstClouded = lands.find((b) => b.clouded)?.index
  const hereLook = here ? lookOf(here.area) : lookOf('education')
  const selLook = sel ? lookOf(sel.area) : hereLook

  // Where you stand: on the top of your cloud (its tallest bump is a little left of its middle).
  const bodyW = hereW * BODY
  const stand = here
    ? { ...pct(here.x, here.y), dx: -bodyW * (0.5 - 37.86 / CLOUD_W) - hereW * BODY_OFF, dy: -bodyW * (CLOUD_H / 2 / CLOUD_W) + 7 }
    : { ...pct(MAP_W / 2, 0), dx: 0, dy: 0 }

  return (
    <section
      aria-label={`Stepping stones: your ${n} ${n === 1 ? 'step' : 'steps'} on one path, from the start up to Cloud 9. ${progressWords(layout)}.`}
      className={`keep-colors w-full ${displayFont.variable}`}
      data-stepping-stones
      data-day={day ? 'day' : 'night'}
    >
      <style>{`
        @keyframes ssPulse{0%{transform:scale(.86);opacity:.55}70%{transform:scale(1.35);opacity:0}100%{transform:scale(1.35);opacity:0}}
        .ss-pulse{animation:ssPulse 2.6s ease-out infinite}
        @keyframes ssBob{0%,100%{transform:translateY(0)}50%{transform:translateY(-4px)}}
        .ss-bob{animation:ssBob 3.6s ease-in-out infinite}
        @keyframes ssHop{0%{transform:translateY(0) scale(1)}35%{transform:translateY(-30px) scale(1.04,.98)}70%{transform:translateY(0) scale(1.05,.94)}100%{transform:translateY(0) scale(1)}}
        .ss-hop{animation:ssHop .72s cubic-bezier(.3,.7,.3,1) 1}
        @keyframes ssBurst{0%{transform:translate(0,0) scale(.2);opacity:0}25%{opacity:1}100%{transform:translate(var(--bx),var(--by)) scale(1);opacity:0}}
        .ss-burst{animation:ssBurst 1s cubic-bezier(.2,.7,.3,1) 1 both}
        @keyframes ssDrift{0%,100%{transform:translateX(0)}50%{transform:translateX(14px)}}
        .ss-drift{animation:ssDrift 46s ease-in-out infinite}
        .ss-move{transition:left .7s cubic-bezier(.3,.7,.2,1),top .7s cubic-bezier(.3,.7,.2,1)}
        .ss-press{transition:transform .12s ease}
        .ss-press:active{transform:translateY(3px)}
      `}</style>

      <div
        ref={scrollRef}
        tabIndex={-1}
        className="relative overflow-y-auto overflow-x-hidden rounded-[28px] focus:outline-none"
        style={{
          // Measured (stageH); until then, a height that fits under the app's bar and the page's header.
          height: stageH ?? 'min(880px, max(440px, calc(100dvh - var(--nav-h, 0px) - var(--page-header-h, 0px) - 92px)))',
          scrollMarginTop: 'calc(var(--nav-h, 0px) + var(--page-header-h, 0px) + 12px)',
          border: `2px solid ${day ? INK : 'rgba(255,255,255,.55)'}`,
          boxShadow: day ? `0 5px 0 ${INK}` : '0 5px 0 rgba(255,255,255,.3)',
          background: day ? '#eef0ff' : NIGHT,
          overscrollBehavior: 'contain',
        }}
      >
        <div
          className="relative"
          style={{
            background: day
              ? 'linear-gradient(180deg,#fff4e0 0%,#fbeefc 14%,#f1eeff 38%,#e9efff 72%,#e2ecff 100%)'
              : `linear-gradient(180deg,#3a2a86 0%,#2a1c6b 16%,#1d1252 44%,${NIGHT} 100%)`,
          }}
        >
          {/* Where you are, up and down, and the areas as one thin strip. */}
          <div className="sticky top-0 z-30 backdrop-blur" style={{ background: day ? 'rgba(255,255,255,.92)' : 'rgba(21,6,46,.88)', color: ink }} data-part="top-bar">
            <div className="flex items-center gap-2 px-3 py-2">
              <svg viewBox="0 0 36 36" width="30" height="30" className="shrink-0" aria-hidden="true" focusable="false">
                <circle cx="18" cy="18" r="14.5" fill="none" stroke={line} strokeWidth="4" />
                <circle cx="18" cy="18" r="14.5" fill="none" stroke={hereLook.to} strokeWidth="4" strokeLinecap="round" pathLength={100} strokeDasharray={`${percentDone(layout)} 100`} transform="rotate(-90 18 18)" />
              </svg>
              <p className="min-w-0 truncate text-sm font-bold tabular-nums">
                {progressWords(layout)}
                <span className="sr-only">, {doneCount} done</span>
              </p>
              {/* A star for each step done: the same number, as something collected. */}
              <span className="mr-auto inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold tabular-nums" style={{ border: `1.5px solid ${line}` }} aria-hidden="true" title={`${doneCount} ${doneCount === 1 ? 'star' : 'stars'}: one for each step done`} data-stars={doneCount}>
                <Sparkle size={13} fill={BRAND.star} ink={ink} />{doneCount}
              </span>
              <button
                type="button"
                onClick={() => scrollToY(0, true)}
                className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-full px-2.5 text-xs font-bold focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                style={{ border: `1.5px solid ${ink}`, color: ink, background: 'transparent' }}
              >
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />Cloud 9
              </button>
              {n > 0 && (
                <button
                  type="button"
                  onClick={() => { follow.current = true; scrollToY(here ? here.y : 0, true) }}
                  className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-full px-2.5 text-xs font-bold focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                  style={{ background: day ? INK : '#ffffff', color: day ? '#ffffff' : NIGHT, border: `1.5px solid ${day ? INK : '#ffffff'}` }}
                >
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />My step
                </button>
              )}
            </div>
            <div className="flex h-[6px] gap-[3px]" style={{ background: paper }} aria-hidden="true">
              {lands.map((b) => {
                const look = lookOf(b.area)
                return (
                  <span key={b.index} className="relative h-full" style={{ flexGrow: b.steps, background: day ? 'rgba(38,37,43,.13)' : 'rgba(255,255,255,.18)' }}>
                    <span className="absolute inset-y-0 left-0" style={{ width: `${b.steps ? (b.done / b.steps) * 100 : 0}%`, background: `linear-gradient(90deg, ${look.from}, ${look.to})` }} />
                  </span>
                )
              })}
            </div>
          </div>

          {wide && races.length > 0 && (
            <div className="pointer-events-none sticky top-[4.25rem] z-20 h-0" data-part="races">
              <div className="pointer-events-auto absolute left-4 top-0 w-[11.5rem] rounded-2xl px-3.5 py-3" style={{ background: paper, color: ink, border: `1.5px solid ${day ? INK : 'rgba(255,255,255,.7)'}` }}>
                <h3 className="text-base font-semibold leading-none" style={{ fontFamily: DISPLAY_FAMILY }}>Your races</h3>
                <ul className="mt-2.5 space-y-2.5">
                  {races.slice(0, 5).map((r) => (
                    <li key={r.name}>
                      <p className="flex items-baseline justify-between gap-2 text-xs font-bold leading-snug">
                        <span className="min-w-0 break-words">{r.name}</span>
                        <span className="shrink-0 tabular-nums" style={{ color: soft }}>{Math.round(r.progress)}%</span>
                      </p>
                      <span className="mt-1 block h-1.5 overflow-hidden rounded-full" style={{ background: day ? 'rgba(38,37,43,.13)' : 'rgba(255,255,255,.18)' }} aria-hidden="true">
                        <span className="block h-full rounded-full" style={{ width: `${clamp(r.progress, 0, 100)}%`, background: `linear-gradient(90deg, ${BRAND.blue}, ${BRAND.magenta})` }} />
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          <div ref={canvasRef} className="relative mx-auto w-full max-w-[560px]" style={{ aspectRatio: `${MAP_W} / ${height}` }}>
            {/* The sky and the path. */}
            <svg viewBox={`0 0 ${MAP_W} ${height}`} className="absolute inset-0 h-full w-full" style={{ overflow: 'visible' }} aria-hidden="true" focusable="false">
              <defs>
                <radialGradient id="ss-sun" cx="0.5" cy="0.5" r="0.5">
                  <stop offset="0" stopColor={day ? '#ffd98a' : '#b9a4ff'} stopOpacity={day ? 0.75 : 0.42} />
                  <stop offset="0.55" stopColor={day ? '#ffd98a' : '#b9a4ff'} stopOpacity={day ? 0.24 : 0.14} />
                  <stop offset="1" stopColor={day ? '#ffd98a' : '#b9a4ff'} stopOpacity="0" />
                </radialGradient>
              </defs>
              <circle cx={MAP_W / 2} cy={SIZES.summit * 0.42} r={SIZES.summit * 0.62} fill="url(#ss-sun)" />

              {/* Quiet clouds at the edges: the logo's shape, with no outline, further away. */}
              <g className="pref-gamify" data-part="sky">
                {sky.map((c, i) => (
                  <g key={i} className={i % 3 === 0 ? 'pref-gamify-motion ss-drift' : undefined} style={{ animationDelay: `${-i * 5}s` }}>
                    <path d={CLOUD_D} transform={`translate(${c.x - c.w / 2} ${c.y}) scale(${c.w / CLOUD_W})`} fill="#ffffff" fillOpacity={day ? 0.4 + c.depth * 0.4 : 0.04 + c.depth * 0.07} />
                  </g>
                ))}
              </g>

              {/* The path: drawn in where you've walked, the logo's dashes where you haven't. */}
              <g data-part="path" fill="none" strokeLinecap="round" strokeLinejoin="round">
                <path d={aheadD} stroke={ink} strokeOpacity={day ? 0.4 : 0.5} strokeWidth="2.2" strokeDasharray="5 7" />
                {layout.travelled > 1 && <path d={walkedD} stroke={ink} strokeWidth="4.4" strokeDasharray="0.1 9.4" />}
              </g>
            </svg>

            {/* A few of the logo's sparkles in the sky. */}
            <div className="pref-gamify pointer-events-none absolute inset-0" aria-hidden="true">
              {sky.filter((_, i) => i % 2 === 0).map((c, i) => (
                <Twinkle key={i} size={16 + (i % 3) * 5} color={[BRAND.blue, BRAND.violet, BRAND.magenta][i % 3]} className="absolute" style={{ ...pct(clamp(c.x + (c.x < MAP_W / 2 ? 34 : -34), 14, MAP_W - 14), c.y - 26), opacity: day ? 0.9 : 0.75 }} />
              ))}
            </div>

            {/* Cloud 9: the logo itself, with your Dream Self on it. */}
            <div className="absolute left-1/2 z-10 w-[78%] max-w-[23rem] -translate-x-1/2 text-center" style={{ top: `${(26 / height) * 100}%` }} data-part="cloud-9">
              <div className="relative mx-auto" style={{ width: 'min(64%, 236px)' }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={day ? '/brand/autinerary-cloud.png' : '/brand/autinerary-cloud-white.png'} alt="" width={709} height={709} decoding="async" className="block h-auto w-full" />
                {dreamSelf && (
                  <span className="pointer-events-none absolute left-[41%] top-[31%] -translate-x-1/2 -translate-y-full" aria-hidden="true">
                    <span className="pref-gamify-motion ss-bob block overflow-hidden rounded-full bg-white" style={{ border: `2.5px solid ${INK}`, boxShadow: `3px 3px 0 ${BRAND.star}` }}>{dreamSelf}</span>
                  </span>
                )}
                {/* Every step done: you, beside your Dream Self, on the cloud's other bump. */}
                {!here && n > 0 && character && (
                  <span className="pointer-events-none absolute left-[66%] top-[38%] -translate-x-1/2 -translate-y-full" aria-hidden="true" data-you-arrived>
                    <span className="pref-gamify-motion ss-bob block overflow-hidden rounded-full bg-white" style={{ border: `2.5px solid ${INK}`, boxShadow: `3px 3px 0 ${BRAND.magenta}`, animationDelay: '-1.4s' }}>{character}</span>
                  </span>
                )}
              </div>
              <h3 className="-mt-3 text-[1.75rem] font-semibold leading-none" style={{ fontFamily: DISPLAY_FAMILY, color: ink }}>Cloud 9</h3>
              <p className="mx-auto mt-1.5 max-w-[19rem] text-sm leading-snug" style={{ color: ink }}>
                {dreamText ? <>Your Dream Self: {dreamText}</> : 'Your Dream Self, at the end of the path.'}
              </p>
              <Link href="/ideal-self" className="mt-1 inline-block rounded px-1 text-sm font-bold underline underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500" style={{ color: day ? '#3730a3' : '#ddd6fe' }}>
                See your Dream Self
              </Link>
            </div>
            {/* Each area's marker, where the path comes into it. */}
            {lands.filter((b) => !b.clouded).map((b) => {
              const look = lookOf(b.area)
              return (
                <div
                  key={`mark${b.index}`}
                  className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-1/2"
                  style={pct(b.markerX, b.y1)}
                  data-land={b.area}
                >
                  <p className="flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[0.6875rem] font-bold" style={{ background: paper, color: ink, border: `1.5px ${b.locked ? 'dashed' : 'solid'} ${day ? INK : 'rgba(255,255,255,.7)'}` }}>
                    {b.locked
                      ? <Lock className="h-3 w-3" aria-hidden="true" />
                      : <span className="h-2.5 w-2.5 rounded-full" style={{ background: `linear-gradient(180deg, ${look.from}, ${look.to})` }} aria-hidden="true" />}
                    <span className="uppercase tracking-wide">{b.label || 'Your plan'}</span>
                    <span className="tabular-nums" style={{ color: soft }}>{b.done}/{b.steps}</span>
                  </p>
                </div>
              )
            })}

            {/* Areas still under the clouds. */}
            {lands.filter((b) => b.clouded).map((b) => {
              const look = lookOf(b.area)
              const mid = (b.y0 + b.y1) / 2
              return (
                <div key={`cloud${b.index}`} data-land={b.area} data-clouded>
                  <div className="pref-gamify pointer-events-none absolute inset-x-0 z-10" style={{ top: `${((mid - 76) / height) * 100}%` }} aria-hidden="true">
                    <span className="absolute left-[4%]"><CloudMark width={Math.round(150 * scale)} look="pale" ink={ink} paleFill={day ? '#ffffff' : '#2b1e6b'} stroke={2} /></span>
                    <span className="absolute right-[2%] top-6"><CloudMark width={Math.round(170 * scale)} look="pale" ink={ink} paleFill={day ? '#ffffff' : '#2b1e6b'} stroke={2} /></span>
                  </div>
                  <div className="absolute left-1/2 z-20 w-[82%] max-w-[19rem] -translate-x-1/2 -translate-y-1/2 rounded-2xl px-3.5 py-2.5 text-center" style={{ top: `${(mid / height) * 100}%`, background: paper, color: ink, border: `1.5px dashed ${day ? INK : 'rgba(255,255,255,.7)'}` }}>
                    <p className="text-sm font-bold">
                      {b.label} <span className="font-normal" style={{ color: soft }}>· {b.steps} {b.steps === 1 ? 'step' : 'steps'}</span>
                    </p>
                    <p className="text-xs" style={{ color: soft }}>Still under the clouds. It opens when you finish your first step.</p>
                    {onReveal && b.index === firstClouded && (
                      <button type="button" onClick={onReveal} className="ss-press mt-2 min-h-[36px] rounded-full px-3.5 text-xs font-bold focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500" style={{ background: day ? INK : '#ffffff', color: day ? '#ffffff' : NIGHT, boxShadow: `0 3px 0 ${look.to}` }}>
                        Show all areas now
                      </button>
                    )}
                  </div>
                </div>
              )
            })}

            {/* Where you started, and the Pit Stop. */}
            <div className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-1/2" style={pct(layout.start[0], layout.start[1])} data-part="start">
              <span className="relative block" style={{ transform: `translateX(${-BODY_OFF * 100}%)` }}>
                <CloudMark width={Math.round(128 * scale)} look="pale" ink={ink} paleFill={day ? '#ffffff' : '#2b1e6b'} stroke={2.2} />
                <span className="absolute inset-0 grid place-items-center pt-2 text-xs font-bold uppercase tracking-wide" style={{ color: ink }}>Start</span>
              </span>
            </div>
            <Link
              href="/pit-stop"
              className="absolute z-10 -translate-x-1/2 rounded-full px-3 py-1.5 text-xs font-bold focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
              style={{ ...pct(layout.start[0], layout.start[1] + 62), background: paper, color: ink, border: `1.5px solid ${day ? INK : 'rgba(255,255,255,.7)'}` }}
            >
              Pit Stop: tools for your steps
            </Link>

            {n === 0 && (
              <p className="absolute left-1/2 top-1/2 z-20 w-[80%] max-w-[18rem] -translate-x-1/2 -translate-y-1/2 rounded-2xl px-4 py-3 text-center text-sm" style={{ background: paper, color: ink, border: `1.5px solid ${day ? INK : 'rgba(255,255,255,.7)'}` }}>
                Your steps will be here once your plan is ready.
              </p>
            )}

            {/* The stones. */}
            {stones.map((s) => {
              const look = lookOf(s.area)
              const isHere = s.state === 'current'
              const done = s.state === 'done'
              const locked = s.state === 'locked'
              const chosen = sel?.id === s.id
              const w = isHere ? hereW : stoneW
              const note = notes?.[s.id]
              const room = (s.side === 'right' ? MAP_W - s.x : s.x) * scale - (w * BODY) / 2 - 16
              const labelW = Math.round(clamp(room, 92, 164))
              const lockedBy = here?.label || 'the area you are in'
              return (
                <button
                  key={s.id}
                  type="button"
                  data-stone-id={s.id}
                  data-state={s.state}
                  data-step={s.n}
                  disabled={locked}
                  aria-current={isHere ? 'step' : undefined}
                  aria-pressed={locked ? undefined : chosen}
                  onClick={(e) => !locked && choose(s, e.detail === 0)}
                  title={locked ? `Opens when you finish ${lockedBy}` : undefined}
                  className={`group absolute -translate-x-1/2 -translate-y-1/2 rounded-[40%] focus:outline-none focus-visible:ring-4 focus-visible:ring-sky-500 focus-visible:ring-offset-2 ${isHere ? 'z-20' : 'z-10'} ${locked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                  style={pct(s.x, s.y)}
                >
                  <span className="sr-only">
                    {`Step ${s.n}, ${done ? 'done' : isHere ? 'you are here' : locked ? `opens when you finish ${lockedBy}` : 'open'}: ${s.name}`}
                  </span>
                  {isHere && (
                    <span className="pref-gamify-motion ss-pulse pointer-events-none absolute inset-[-14%] rounded-[50%]" style={{ background: `radial-gradient(closest-side, ${look.to}66, ${look.to}00)` }} aria-hidden="true" />
                  )}
                  <span className={`relative block transition-transform duration-150 ${locked ? '' : 'group-hover:-translate-y-1 group-active:translate-y-0.5'}`} style={{ transform: undefined }} aria-hidden="true">
                    <span className="block" style={{ transform: `translateX(${-BODY_OFF * 100}%)` }}>
                      <CloudMark
                        width={w}
                        look={done || isHere ? 'filled' : locked ? 'outline' : 'pale'}
                        from={day || !done ? look.from : '#ffffff'}
                        to={day || !done ? look.to : '#e9e4ff'}
                        ink={locked ? (day ? 'rgba(38,37,43,.5)' : 'rgba(255,255,255,.5)') : ink}
                        paleFill={day ? '#ffffff' : '#2b1e6b'}
                        stroke={isHere ? 2.8 : 2.2}
                        dashes={isHere}
                      />
                    </span>
                    {/* Not colour alone: a tick, a number or a padlock. */}
                    <span className="absolute inset-0 grid place-items-center pt-[9%]">
                      {done ? (
                        <span className="grid h-6 w-6 place-items-center rounded-full bg-white" style={{ border: `2px solid ${INK}` }}>
                          <Check className="h-3.5 w-3.5" style={{ color: INK }} strokeWidth={3.5} />
                        </span>
                      ) : locked ? (
                        <Lock className="h-4 w-4" style={{ color: soft }} />
                      ) : isHere ? null : (
                        <span className="text-sm font-bold tabular-nums" style={{ color: ink }}>{s.n}</span>
                      )}
                    </span>
                    {done && <Sparkle size={Math.round(w * 0.2)} fill={look.from} ink={day ? INK : '#ffffff'} className="pref-gamify absolute" style={{ right: '4%', top: '-10%' }} />}
                    {burst === s.id && (
                      <span className="pref-gamify pointer-events-none absolute inset-0">
                        {[[-46, -40], [44, -46], [-58, 6], [60, 2], [0, -62]].map(([bx, by], i) => (
                          <span key={i} className="ss-burst absolute left-1/2 top-1/2" style={{ ['--bx' as string]: `${bx}px`, ['--by' as string]: `${by}px`, animationDelay: `${i * 50}ms` }}>
                            <Sparkle size={16 + (i % 2) * 6} fill={[look.from, look.to, BRAND.star][i % 3]} ink={day ? INK : '#ffffff'} />
                          </span>
                        ))}
                      </span>
                    )}
                  </span>
                  <span
                    className={`absolute top-1/2 -translate-y-1/2 rounded-xl px-2.5 py-1.5 text-left text-xs leading-snug ${s.side === 'left' ? 'right-[calc(100%+2px)]' : 'left-[calc(100%-4px)]'}`}
                    style={{
                      width: labelW,
                      background: locked ? 'transparent' : paper,
                      color: locked || done ? soft : ink,
                      border: locked ? '1.5px solid transparent' : chosen ? `2px solid ${ink}` : `1.5px solid ${line}`,
                      boxShadow: chosen && !locked ? `3px 3px 0 ${look.to}` : undefined,
                    }}
                    aria-hidden="true"
                  >
                    <span className="line-clamp-2 font-bold">{s.name}</span>
                    {note?.items.length ? (
                      <span className={`mt-1 block space-y-0.5 font-medium ${note.tone === 'avoid' ? 'text-red-700' : 'text-green-800'}`} data-step-notes={note.tone}>
                        <span className="block font-bold">{note.tone === 'avoid' ? 'Avoid:' : 'Try:'}</span>
                        {note.items.slice(0, 3).map((item) => <span key={item} className="block">• {item}</span>)}
                      </span>
                    ) : null}
                    <span className="mt-0.5 block text-[0.6875rem] font-bold" style={{ color: locked ? soft : day ? look.text : look.nightText }}>
                      {done ? 'Done' : locked ? `After ${lockedBy}` : isHere ? 'You are here' : s.n === (here?.n ?? 0) + 1 ? 'Up next' : `Step ${s.n}`}
                    </span>
                  </span>
                  {/* The same notes, for a screen reader (the label beside the cloud is for the eye). */}
                  {note?.items.length ? <span className="sr-only">{`. ${note.tone === 'avoid' ? 'Avoid' : 'Try'}: ${note.items.slice(0, 3).join('; ')}`}</span> : null}
                </button>
              )
            })}

            {/* You, standing on your cloud. */}
            {here && character && (
              <div className="ss-move pointer-events-none absolute z-20" style={{ left: stand.left, top: stand.top }} aria-hidden="true" data-you>
                <div style={{ transform: `translate(calc(-50% + ${stand.dx}px), calc(-100% + ${stand.dy}px))` }}>
                  <div key={here.id} className={hop.current ? 'ss-hop' : undefined}>
                    <span className="pref-gamify-motion ss-bob block overflow-hidden rounded-full bg-white" style={{ border: `2.5px solid ${INK}`, boxShadow: `3px 3px 0 ${hereLook.to}` }}>
                      {character}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* The step in hand: what it is, and "I did this". */}
          <div className="pointer-events-none sticky bottom-0 z-30 px-3 pb-3 pt-8" style={{ background: `linear-gradient(180deg, transparent, ${day ? 'rgba(226,236,255,.92)' : 'rgba(21,6,46,.92)'} 55%)` }}>
            {justDone && (
              <div className="pointer-events-auto mx-auto mb-2 flex w-fit max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-[20px] px-4 py-1.5" style={{ background: paper, color: ink, border: `2px solid ${day ? INK : '#ffffff'}`, boxShadow: `0 3px 0 ${lookOf(justDone.area).to}` }} data-step-done={justDone.id}>
                <p className="flex items-center gap-2 text-sm font-semibold" style={{ fontFamily: DISPLAY_FAMILY }}>
                  <Sparkle size={16} fill={lookOf(justDone.area).from} ink={ink} />
                  {justDone.areaDone ? `${justDone.areaDone}: every step done` : `Step ${justDone.n} done`}
                </p>
                {onCapture && (
                  <button type="button" onClick={() => onCapture(justDone.id, justDone.name)} className="min-h-[32px] rounded px-1 text-xs font-bold underline underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500" style={{ color: ink }}>
                    Capture this moment
                  </button>
                )}
                {onHelp && (
                  <button type="button" onClick={() => onHelp(justDone.id, justDone.name)} className="min-h-[32px] rounded px-1 text-xs font-bold underline underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500" style={{ color: ink }}>
                    Help someone at this step
                  </button>
                )}
              </div>
            )}
            <div
              ref={cardRef}
              tabIndex={-1}
              role="group"
              aria-label={sel ? `Step ${sel.n}: ${sel.name}` : 'Your path'}
              className="pointer-events-auto mx-auto w-full max-w-[32rem] rounded-[22px] px-4 py-3.5 focus:outline-none focus-visible:ring-4 focus-visible:ring-sky-500"
              style={{ background: paper, color: ink, border: `2px solid ${day ? INK : '#ffffff'}`, boxShadow: `0 4px 0 ${day ? INK : 'rgba(255,255,255,.35)'}` }}
              data-step-card={sel?.id || 'none'}
            >
              {sel ? (
                <>
                  <p className="flex items-center gap-1.5 text-[0.6875rem] font-bold">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: `linear-gradient(180deg, ${selLook.from}, ${selLook.to})` }} aria-hidden="true" />
                    <span className="uppercase tracking-wide" style={{ color: day ? selLook.text : selLook.nightText }}>{sel.label || 'Your plan'}</span>
                    {sel.goal && <span className="min-w-0 truncate font-normal" style={{ color: soft }}>· {sel.goal}</span>}
                    <span className="ml-auto shrink-0 tabular-nums" style={{ color: soft }}>Step {sel.n} of {n}</span>
                  </p>
                  <h3 className="mt-1 text-lg font-bold leading-snug">{sel.name}</h3>
                  <div className="mt-3 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 sm:justify-start">
                    {sel.state === 'done' ? (
                      <span className="inline-flex min-h-[44px] items-center gap-1.5 rounded-2xl px-3.5 text-sm font-bold" style={{ border: `2px solid ${day ? INK : '#ffffff'}` }}>
                        <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" />Done
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => toggle(sel)}
                        className="ss-press inline-flex min-h-[44px] items-center gap-1.5 rounded-2xl px-4 text-sm font-bold focus:outline-none focus-visible:ring-4 focus-visible:ring-sky-500"
                        style={{ background: day ? INK : '#ffffff', color: day ? '#ffffff' : NIGHT, boxShadow: `0 4px 0 ${selLook.to}` }}
                        data-did-this
                      >
                        <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" />I did this
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpen(sel.id)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-2xl px-3.5 text-sm font-bold focus:outline-none focus-visible:ring-4 focus-visible:ring-sky-500"
                      style={{ border: `2px solid ${day ? INK : '#ffffff'}`, color: ink, background: 'transparent' }}
                    >
                      Open step<ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                    {sel.state === 'done' ? (
                      <button type="button" onClick={() => toggle(sel)} className="min-h-[44px] rounded-xl px-2 text-sm font-semibold underline underline-offset-2 focus:outline-none focus-visible:ring-4 focus-visible:ring-sky-500" style={{ color: ink }}>
                        Not done after all
                      </button>
                    ) : (
                      <Link
                        href={`/calendar?suggestion=${encodeURIComponent(sel.name)}&from=${encodeURIComponent('Your path')}`}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-2 text-sm font-semibold underline underline-offset-2 focus:outline-none focus-visible:ring-4 focus-visible:ring-sky-500"
                        style={{ color: ink }}
                      >
                        <CalendarPlus className="h-4 w-4" aria-hidden="true" />Add to my calendar
                      </Link>
                    )}
                  </div>
                </>
              ) : n > 0 ? (
                <>
                  <h3 className="text-xl font-semibold leading-snug" style={{ fontFamily: DISPLAY_FAMILY }}>You reached Cloud 9.</h3>
                  <p className="mt-1 text-sm" style={{ color: soft }}>Every step of your plan is done.</p>
                  {onAddGoal && (
                    <button type="button" onClick={onAddGoal} className="ss-press mt-3 inline-flex min-h-[44px] items-center rounded-2xl px-4 text-sm font-bold focus:outline-none focus-visible:ring-4 focus-visible:ring-sky-500" style={{ background: day ? INK : '#ffffff', color: day ? '#ffffff' : NIGHT, boxShadow: `0 4px 0 ${BRAND.magenta}` }}>
                      Add another goal
                    </button>
                  )}
                </>
              ) : (
                <p className="text-sm" style={{ color: soft }}>No steps yet.</p>
              )}
            </div>
          </div>
        </div>
      </div>
      <p className="sr-only" role="status" aria-live="polite">{said}</p>
    </section>
  )
}
