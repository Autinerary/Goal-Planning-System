/**
 * The pieces the island map (IslandMap.tsx) is drawn with, in the brand's Cloud Valley hand
 * (public/brand/cloud-valley.svg, the stepping stones' scenery): pastel land with a cream rim and dust, mauve rock
 * underneath with lighter and darker facets, the same teal pines, crystals, flowers and puffs, the observatory from
 * the same picture, and the stepping stones' area colours. Nothing is a picture from elsewhere; George's final art
 * can replace any piece one at a time.
 *
 * Decorative only: every step, island and agent drawn here also has a real button and words (IslandMap, the card).
 */
import { CLOUD_D, CLOUD_H, CLOUD_W, DASHES, INK_SHIFT, STAR_D } from '@/app/components/brand/BrandCloud'
import { coast, rockDepth, SAG, SQUASH, UNIT, type Frame } from '@/lib/island/flat'
import { dice, type BuildKind, type Isle, type PropKind, type Span } from '@/lib/island/world'

export type P = [number, number]

/** The stepping stones' area colours (app/races/races.css), so an island and its stops match the other views. */
export const AREA_INK: Record<string, { territory: string; ledge: string; wash: string }> = {
  education: { territory: '#225eaf', ledge: '#173c75', wash: '#b7dcff' },
  workplace: { territory: '#a34922', ledge: '#723017', wash: '#ffdb94' },
  relationships: { territory: '#993765', ledge: '#692850', wash: '#ffb6da' },
  health: { territory: '#087359', ledge: '#09503e', wash: '#a3edc8' },
}
export const OTHER_INK = { territory: '#68409d', ledge: '#402761', wash: '#f0dcff' }
export const inkFor = (area: string | null | undefined) => (area && AREA_INK[area]) || OTHER_INK

const f1 = (v: number) => Math.round(v * 10) / 10
const pt = ([x, y]: P) => `${f1(x)} ${f1(y)}`

/** A smooth line through points (Catmull–Rom as Béziers); closed for a coast. */
export function smooth(points: P[], closed: boolean): string {
  const n = points.length
  if (n < 2) return ''
  const at = (i: number) => (closed ? points[(i + n) % n] : points[Math.max(0, Math.min(n - 1, i))])
  let d = `M${pt(points[0])}`
  const last = closed ? n : n - 1
  for (let i = 0; i < last; i++) {
    const p0 = at(i - 1)
    const p1 = at(i)
    const p2 = at(i + 1)
    const p3 = at(i + 2)
    const c1: P = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]
    const c2: P = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
    d += `C${pt(c1)} ${pt(c2)} ${pt(p2)}`
  }
  return closed ? `${d}Z` : d
}

/** The gradients, pattern and puff every piece shares, under one prefix so two maps never mix. */
export function MapDefs({ id }: { id: string }) {
  return (
    <defs>
      <linearGradient id={`${id}-land`} x1=".1" y1="0" x2=".78" y2="1">
        <stop stopColor="#ffe2c8" /><stop offset=".44" stopColor="#fae1ea" /><stop offset="1" stopColor="#dbd3f6" />
      </linearGradient>
      <linearGradient id={`${id}-rock`} x1="0" y1="0" x2=".2" y2="1">
        <stop stopColor="#937a93" /><stop offset="1" stopColor="#756898" />
      </linearGradient>
      <linearGradient id={`${id}-glass`} x1="0" y1="0" x2="1" y2=".8">
        <stop stopColor="#f2ffea" /><stop offset=".52" stopColor="#72e8e5" /><stop offset="1" stopColor="#498bce" />
      </linearGradient>
      <linearGradient id={`${id}-cloud`} x1="0" y1="0" x2="1" y2="1">
        <stop stopColor="#4c8cff" /><stop offset=".55" stopColor="#b565ff" /><stop offset="1" stopColor="#cb5cff" />
      </linearGradient>
      <radialGradient id={`${id}-glow`}>
        <stop stopColor="#fff6c2" /><stop offset=".55" stopColor="#ffe98a" stopOpacity=".55" /><stop offset="1" stopColor="#ffe98a" stopOpacity="0" />
      </radialGradient>
      <pattern id={`${id}-dust`} width="130" height="90" patternUnits="userSpaceOnUse">
        <path d="M13 70l8-1m67-42h3m-11 4h2" stroke="#c188a7" strokeWidth="3" strokeLinecap="round" opacity=".14" />
        <path d="M39 18h4m45 58h7" stroke="white" opacity=".6" strokeLinecap="round" strokeWidth="3" />
        <circle cx="116" cy="55" r="1.8" fill="white" opacity=".72" />
      </pattern>
      <path id={`${id}-puff`} d="M0 0q-4-18 18-18c-1-31 51-42 62-8 19-13 37 0 36 14q21-2 24 12Z" />
    </defs>
  )
}

/** The front edge's height at x (the coast's south half runs east to west). */
function edgeAt(front: P[], x: number): number {
  for (let i = 1; i < front.length; i++) {
    const [ax, ay] = front[i - 1]
    const [bx, by] = front[i]
    if ((x <= ax && x >= bx) || (x >= ax && x <= bx)) return ax === bx ? ay : ay + ((by - ay) * (x - ax)) / (bx - ax)
  }
  return front[0][1]
}

/** An island: the rock hanging under it, its land with the cream rim, its area's wash, the dust. */
export function IslandGround({ isle, f, id, wash, faded }: { isle: Isle; f: Frame; id: string; wash: string; faded?: boolean }) {
  const n = 56
  const top = coast(isle, f, n)
  // Angles 0 to π: east, round the south (towards you), to the west.
  const front = top.slice(0, n / 2 + 1)
  const east = front[0]
  const west = front[front.length - 1]
  const depth = rockDepth(isle)
  const roll = dice(Math.round(isle.seed * 1000) + 17)
  const cuts = 7
  const bottom: P[] = []
  for (let i = 1; i < cuts; i++) {
    const t = i / cuts
    const x = west[0] + (east[0] - west[0]) * t + (roll() - 0.5) * 14
    const k = Math.sin(Math.PI * t) ** 1.15
    bottom.push([x, edgeAt(front, x) + depth * (0.3 + 0.7 * k) * (0.84 + roll() * 0.28)])
  }
  // The tip hangs a little to one side of the middle, as rocks do.
  const tip = 2 + Math.floor(roll() * 2)
  bottom[tip] = [bottom[tip][0], bottom[tip][1] + depth * 0.32]
  const body = `M${pt(east)}${front.slice(1).map((p) => `L${pt(p)}`).join('')}${bottom.map((p) => `L${pt(p)}`).join('')}Z`
  const quarter = front[Math.round(front.length * 0.78)]
  const threeQ = front[Math.round(front.length * 0.22)]
  const light = `M${pt(west)}L${pt(bottom[0])}L${pt(bottom[1])}L${pt(quarter)}Z`
  const dark = `M${pt(east)}L${pt(bottom[cuts - 2])}L${pt(bottom[cuts - 3])}L${pt(threeQ)}Z`
  const seam = `M${pt([bottom[tip][0] - 6, edgeAt(front, bottom[tip][0]) + 10])}L${pt([bottom[tip][0] + 4, bottom[tip][1] - depth * 0.35])}`
  const land = smooth(top, true)
  const inner = smooth(coast(isle, f, n, -1.25), true)
  return (
    <g opacity={faded ? 0.92 : 1}>
      <path d={body} fill={`url(#${id}-rock)`} />
      <path d={light} fill="#ad8e9c" opacity=".85" />
      <path d={dark} fill="#5e547f" opacity=".75" />
      <path d={seam} stroke="#ffffff" strokeOpacity=".16" strokeWidth="5" strokeLinecap="round" />
      <path d={land} fill={`url(#${id}-land)`} stroke="#fff6db" strokeWidth="9" strokeLinejoin="round" />
      <path d={inner} fill={wash} opacity={faded ? 0.25 : 0.45} />
      <path d={land} fill={`url(#${id}-dust)`} />
    </g>
  )
}

/** A rope bridge between two floating islands: it hangs, with planks, posts and a rope each side. */
export function RopeBridge({ span, f }: { span: Span; f: Frame }) {
  const dx = span.b[0] - span.a[0]
  const dz = span.b[1] - span.a[1]
  const length = Math.hypot(dx, dz)
  const sag = SAG * length
  const half = 0.62
  const off = (side: number): P => [(-dz / length) * half * side * UNIT, (dx / length) * half * side * UNIT * SQUASH]
  const a: P = [f.x(span.a[0]), f.y(span.a[1])]
  const b: P = [f.x(span.b[0]), f.y(span.b[1])]
  const at = (t: number, side: number, lift = 0): P => {
    const o = off(side)
    return [a[0] + (b[0] - a[0]) * t + o[0], a[1] + (b[1] - a[1]) * t + o[1] + sag * 4 * t * (1 - t) - lift]
  }
  const steps = Math.max(6, Math.round((length * UNIT) / 10))
  const edge = (side: number, lift = 0) => Array.from({ length: steps + 1 }, (_, i) => at(i / steps, side, lift))
  const north = edge(-1)
  const south = edge(1)
  const deck = `M${north.map(pt).join('L')}L${[...south].reverse().map(pt).join('L')}Z`
  const planks = Array.from({ length: steps - 1 }, (_, i) => `M${pt(north[i + 1])}L${pt(south[i + 1])}`).join('')
  const posts = [0, 0.25, 0.5, 0.75, 1]
  const rail = (side: number) => smooth(posts.map((t) => at(t, side, 15)), false)
  const stakes = (side: number) => posts.map((t) => `M${pt(at(t, side))}L${pt(at(t, side, 16))}`).join('')
  return (
    <g>
      <path d={stakes(-1)} stroke="#6d4e57" strokeWidth="3" strokeLinecap="round" />
      <path d={rail(-1)} stroke="#7b5a4a" strokeWidth="2.2" fill="none" />
      <path d={deck} fill="#d3a676" stroke="#8c6250" strokeWidth="2" strokeLinejoin="round" />
      <path d={planks} stroke="#9a6d55" strokeWidth="1.6" />
      <path d={stakes(1)} stroke="#6d4e57" strokeWidth="3.4" strokeLinecap="round" />
      <path d={rail(1)} stroke="#7b5a4a" strokeWidth="2.6" fill="none" />
    </g>
  )
}

/** A footpath: a cream way with the stepping stones' dotted line along it. */
export function Footpath({ points }: { points: P[] }) {
  const d = smooth(points, false)
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} stroke="#fff9ec" strokeWidth="15" opacity=".92" />
      <path d={d} stroke="#9c86b5" strokeWidth="3.6" strokeDasharray="0.1 10" />
    </g>
  )
}

/** The ground a step is built on: a cream plot, dashed while it waits, lilac while it's locked. */
export function Plot({ x, y, state }: { x: number; y: number; state: 'done' | 'current' | 'open' | 'locked' }) {
  const rx = 1.2 * UNIT
  const ry = rx * SQUASH
  const fill = state === 'locked' ? '#ece6f3' : state === 'done' ? '#f6e7cf' : '#fff3d9'
  const stroke = state === 'locked' ? '#c9bddb' : state === 'current' ? '#e0a948' : '#d8bb94'
  return (
    <g>
      <ellipse cx={x} cy={y} rx={rx} ry={ry} fill={fill} stroke={stroke} strokeWidth={state === 'current' ? 3 : 2}
        strokeDasharray={state === 'done' ? undefined : '6 5'} />
      {state === 'current' && <ellipse cx={x} cy={y} rx={rx + 7} ry={ry + 4.5} fill="none" stroke="#ffda67" strokeWidth="2" opacity=".8" />}
    </g>
  )
}

/** The home island's court, where the agents meet. */
export function Court({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <ellipse cx={x} cy={y} rx={2.35 * UNIT} ry={2.35 * UNIT * SQUASH} fill="#fff0c4" stroke="#ffffef" strokeWidth="4" />
      <ellipse cx={x} cy={y} rx={1.3 * UNIT} ry={1.3 * UNIT * SQUASH} fill="none" stroke="#f2d79a" strokeWidth="2" strokeDasharray="0.1 8" strokeLinecap="round" />
    </g>
  )
}

/** Puffs over an island that hasn't opened yet. */
export function CloudCover({ isle, f, id }: { isle: Isle; f: Frame; id: string }) {
  const cx = f.x(isle.x)
  const cy = f.y(isle.z)
  const w = isle.rx * UNIT
  const puffs: [number, number, number][] = [[-0.95, 0.1, 1.25], [-0.15, -0.35, 1.55], [0.55, 0.05, 1.3], [-0.5, 0.55, 1.1], [0.3, 0.6, 1.2]]
  return (
    <g>
      {puffs.map(([px, py, s], i) => (
        <use key={`s${i}`} href={`#${id}-puff`} fill="#dfe8f6" transform={`translate(${f1(cx + px * w - 70 * s * 0.5)} ${f1(cy + py * w * SQUASH + 10)}) scale(${s * 0.62})`} />
      ))}
      {puffs.map(([px, py, s], i) => (
        <use key={i} href={`#${id}-puff`} fill="#fffdf7" transform={`translate(${f1(cx + px * w - 70 * s * 0.5)} ${f1(cy + py * w * SQUASH)}) scale(${s * 0.62})`} />
      ))}
    </g>
  )
}

// ---- Upright things, each its own small picture, standing on its point (bottom centre) ------------------------------

/** Cloud Valley's pine, in three shades. */
export function Pine({ look }: { look: number }) {
  const [dark, light] = [['#508785', '#84c8a8'], ['#3f7473', '#73b99a'], ['#4f7c94', '#8cc4c8']][look % 3]
  return (
    <svg viewBox="-17 -57 34 63" width="34" height="63" aria-hidden="true">
      <ellipse rx="15" ry="4.5" fill="#4d6477" opacity=".18" />
      <path d="M0 0v-23" stroke="#6d4e57" strokeLinecap="round" strokeWidth="4" />
      <path d="M-15-12l9-15h-6L0-55l12 28H6l9 15q-13 6-30 0Z" fill={dark} />
      <path d="M-15-12l9-15h-6L0-55v47Z" fill={light} />
      <path d="M-6-27l6-8 6 8M-10-17l6-7" stroke="#f9ffce" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  )
}

/** Cloud Valley's crystal. */
export function Crystal({ id }: { id: string }) {
  return (
    <svg viewBox="-25 -46 50 56" width="50" height="56" aria-hidden="true">
      <ellipse cy="4" rx="22" ry="8" fill="#715fa2" opacity=".18" />
      <path d="M0 3l-12-9-1-21L0-44l11 17-1 22Z" fill={`url(#${id}-glass)`} stroke="#fff9d6" strokeWidth="3" strokeLinejoin="round" />
      <path d="M0 2l-3-25L0-43l10 17Z" fill="#33bdcc" /><path d="M-12-26l9 3 3-20Z" fill="white" />
      <path d="M-2 6l-14-2-7-20 14 5Zm6-2 9-18 11-6-4 17Z" fill={`url(#${id}-glass)`} stroke="#fff8d7" strokeWidth="2" />
    </svg>
  )
}

/** Cloud Valley's flowers, in three colours. */
export function Flowers({ look }: { look: number }) {
  const [a, b, c] = [['#f2a352', '#ffbd64', '#fff1ba'], ['#ef7f9e', '#ffadc4', '#fff1ba'], ['#9d8cf0', '#c4b8ff', '#fffbe0']][look % 3]
  return (
    <svg viewBox="-10 -19 24 24" width="24" height="24" aria-hidden="true">
      <path d="M0 2l-5-9m5 9 7-13M2 3l9-4" stroke="#699a88" strokeWidth="3" strokeLinecap="round" />
      <circle cx="-5" cy="-9" r="4" fill={a} /><circle cx="8" cy="-12" r="5" fill={b} /><circle cx="10" cy="-1" r="3" fill={c} />
    </svg>
  )
}

const SHADOW = <ellipse cy="1" rx="30" ry="7.5" fill="#4d6477" opacity=".18" />

/** What a finished step builds, in cream walls and its area's colour. */
export function Building({ kind, roof, ledge }: { kind: BuildKind; roof: string; ledge: string }) {
  let body: JSX.Element
  switch (kind) {
    case 'hall':
      body = (
        <>
          <path d="M-25 0V-29H25V0Z" fill="#fffdf0" /><path d="M9 0V-29H25V0Z" fill="#f2dcc7" />
          <path d="M-19-4V-25M-7-4V-25M5-4V-25M17-4V-25" stroke="#e6d2b9" strokeWidth="4.2" strokeLinecap="round" />
          <path d="M-30-29L0-49 30-29Z" fill={roof} /><path d="M0-49L30-29H8Z" fill={ledge} opacity=".45" />
          <path d="M-30-29H30" stroke="#fff6db" strokeWidth="3.2" strokeLinecap="round" />
          <path d="M-5 0v-11a5 5 0 0 1 10 0V0Z" fill="#675487" /><path d="M-28 0H28" stroke="#e6d2b9" strokeWidth="3" />
          <circle cy="-37" r="3.6" fill="#fff6db" />
        </>
      )
      break
    case 'cottage':
      body = (
        <>
          <path d="M-20 0V-24H20V0Z" fill="#fffdf0" /><path d="M4 0V-24H20V0Z" fill="#f2dcc7" />
          <rect x="9" y="-46" width="6" height="14" fill="#b193a0" />
          <path d="M-26-21L0-44 26-21Z" fill={roof} /><path d="M0-44L26-21H6Z" fill={ledge} opacity=".45" />
          <path d="M-26-21H26" stroke="#fff6db" strokeWidth="3" strokeLinecap="round" />
          <path d="M-12 0v-12h8V0Z" fill="#675487" /><rect x="7" y="-17" width="8" height="8" rx="2" fill="#62b9cd" />
        </>
      )
      break
    case 'lighthouse':
      body = (
        <>
          <path d="M-10 0L-6-46H6L10 0Z" fill="#fffdf0" /><path d="M2 0L2-46H6L10 0Z" fill="#f2dcc7" />
          <path d="M-9.2-11H9.2M-8-25H8M-7-37H7" stroke={roof} strokeWidth="5.4" />
          <rect x="-8" y="-56" width="16" height="10" rx="2.5" fill="#ffefaf" stroke="#fffbe4" strokeWidth="2" />
          <path d="M-10-56L0-65 10-56Z" fill={ledge} />
          <path d="M-3.5 0v-7a3.5 3.5 0 0 1 7 0V0Z" fill="#675487" />
        </>
      )
      break
    case 'gazebo':
      body = (
        <>
          <ellipse cy="-2" rx="23" ry="6.5" fill="#e6d2b9" />
          <path d="M-18-3V-25M18-3V-25M-7-1V-26M7-1V-26" stroke="#fffdf0" strokeWidth="3.6" strokeLinecap="round" />
          <path d="M-24-25Q0-52 24-25Z" fill="#6172ba" /><path d="M-15-31q8-12 18-13" stroke="#96aceb" strokeWidth="4" strokeLinecap="round" fill="none" />
          <path d="M-24-25Q0-20 24-25" stroke={roof} strokeWidth="3.4" fill="none" strokeLinecap="round" />
          <circle cy="-42" r="3.2" fill="#ffda67" />
        </>
      )
      break
    case 'windmill':
      body = (
        <>
          <path d="M-12 0L-7-35H7L12 0Z" fill="#fffdf0" /><path d="M2 0L2-35H7L12 0Z" fill="#f2dcc7" />
          <path d="M-9-35Q0-46 9-35Z" fill={roof} />
          <path d="M-4 0v-9a4 4 0 0 1 8 0V0Z" fill="#675487" />
          <g className="isl-sails" transform="translate(0 -36)">
            {[0, 90, 180, 270].map((r) => (
              <path key={r} transform={`rotate(${r + 20})`} d="M-1.6 0L-4.5-25H4.5L1.6 0Z" fill="#fbefdf" stroke="#b193a0" strokeWidth="1.4" />
            ))}
            <circle r="3" fill={ledge} />
          </g>
        </>
      )
      break
    default:
      body = (
        <>
          <ellipse cy="-6" rx="25" ry="9.5" fill="#6fb597" /><ellipse cy="-9" rx="19" ry="6.5" fill="#afd8ad" />
          <path d="M-8-7V-22a8 8 0 0 1 16 0V-7" stroke={roof} strokeWidth="3.2" fill="none" strokeLinecap="round" />
          <circle cx="-16" cy="-12" r="3.2" fill="#ffbd64" /><circle cx="15" cy="-13" r="3.6" fill="#ef7f9e" />
          <circle cx="11" cy="-4" r="2.6" fill="#fff1ba" /><circle cx="-12" cy="-3" r="2.6" fill="#c4b8ff" />
        </>
      )
  }
  return (
    <svg viewBox="-32 -68 64 74" width="64" height="74" aria-hidden="true">
      {SHADOW}
      {body}
    </svg>
  )
}

/** A step that isn't built yet: the stepping stones' little flag on the one you're on, stakes on the others. */
export function SiteMarker({ state, roof }: { state: 'current' | 'open' | 'locked'; roof: string }) {
  if (state === 'current') {
    return (
      <svg viewBox="-16 -40 32 44" width="32" height="44" aria-hidden="true">
        <path d="M-2 0V-36" stroke="#6d4e57" strokeWidth="3" strokeLinecap="round" />
        <path d="M-1-36q9 5 16 1l-2 10q-7 4-14-1Z" fill="#ffda67" stroke="#362749" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    )
  }
  return (
    <svg viewBox="-18 -18 36 22" width="36" height="22" aria-hidden="true">
      <path d="M-13 0v-12M13 0v-12M-13-9h26" stroke={state === 'locked' ? '#a89bbd' : '#b98a6a'} strokeWidth="2.6" strokeLinecap="round" />
      {state === 'open' && <path d="M-13-9l26 0" stroke={roof} strokeWidth="1.6" strokeDasharray="3 3" />}
    </svg>
  )
}

/** Each agent's prop on the home island. The observatory is Cloud Valley's own. */
export function PropArt({ kind }: { kind: PropKind }) {
  switch (kind) {
    case 'observatory':
      return (
        <svg viewBox="-42 -114 84 120" width="84" height="120" aria-hidden="true">
          <g transform="translate(-750 -127)">
            <ellipse cx="750" cy="128" rx="44" ry="11" fill="#4d6477" opacity=".18" />
            <ellipse cx="752" cy="123" rx="40" ry="11" fill="#dbbc98" />
            <path d="M714 80v38q37 22 73-2V79Z" fill="#fffdf0" /><path d="M768 88l19-7v36l-19 8Z" fill="#eec49f" />
            <path d="M711 85a39 39 0 0 1 78 0q-39 15-78 0" fill="#6172ba" />
            <path d="M717 72a38 38 0 0 1 36-26q-23 11-23 33Z" fill="#96aceb" />
            <path d="M711 85q39 14 78 0M750 47V20" stroke="#4c5488" strokeWidth="5" strokeLinecap="round" />
            <path d="M752 17q14 10 32 5l-4 17q-12 6-28-5Z" fill="#27b3b8" />
            <path d="M740 127v-16a9 9 0 0 1 18 0v16Z" fill="#675487" /><circle cx="724" cy="104" r="6" fill="#62b9cd" />
          </g>
        </svg>
      )
    case 'board':
      return (
        <svg viewBox="-26 -50 52 54" width="52" height="54" aria-hidden="true">
          <ellipse cy="1" rx="20" ry="4.5" fill="#4d6477" opacity=".18" />
          <path d="M-14 0l4-22M14 0l-4-22" stroke="#8c6250" strokeWidth="3.4" strokeLinecap="round" />
          <rect x="-20" y="-46" width="40" height="28" rx="4" fill="#fffdf0" stroke="#efa32b" strokeWidth="3" />
          <path d="M-13-38h14M-13-31h20M-13-24h9" stroke="#6172ba" strokeWidth="2.6" strokeLinecap="round" />
          <circle cx="12" cy="-26" r="3" fill="#ec795e" /><circle cx="14" cy="-40" r="2.6" fill="#ffda67" />
        </svg>
      )
    case 'stall':
      return (
        <svg viewBox="-30 -50 60 54" width="60" height="54" aria-hidden="true">
          <ellipse cy="1" rx="27" ry="5.5" fill="#4d6477" opacity=".18" />
          <path d="M-22 0V-30M22 0V-30" stroke="#8c6250" strokeWidth="3.4" strokeLinecap="round" />
          <rect x="-24" y="-16" width="48" height="16" rx="2.5" fill="#d3a676" /><path d="M-24-12H24" stroke="#9a6d55" strokeWidth="1.6" />
          <path d="M-27-30h54l-4 9h-46Z" fill="#fffdf0" />
          <path d="M-21-30l-3 9h7l2-9Zm14 0-1 9h7l0-9Zm14 0 1 9h7l-2-9Z" fill="#62b66a" />
          <path d="M-27-30l6-12h42l6 12Z" fill="#62b66a" /><path d="M-15-42l-2 12m14-12v12m14-12 2 12" stroke="#fffdf0" strokeWidth="5" />
          <rect x="-17" y="-24" width="9" height="8" rx="1.5" fill="#fff8d6" stroke="#275e4d" strokeWidth="1.6" />
          <rect x="6" y="-25" width="11" height="9" rx="1.5" fill="#ffc347" stroke="#ae5a17" strokeWidth="1.6" />
        </svg>
      )
    case 'clock':
      return (
        <svg viewBox="-16 -58 32 62" width="32" height="62" aria-hidden="true">
          <ellipse cy="1" rx="11" ry="3.5" fill="#4d6477" opacity=".18" />
          <path d="M0 0v-38" stroke="#2f5d7c" strokeWidth="4" strokeLinecap="round" />
          <path d="M-6 0h12" stroke="#2f5d7c" strokeWidth="4" strokeLinecap="round" />
          <circle cy="-44" r="12" fill="#fff6cb" stroke="#438be2" strokeWidth="3.2" />
          <path d="M0-50v6l4 3" stroke="#1b5576" strokeWidth="2.4" strokeLinecap="round" fill="none" />
        </svg>
      )
    case 'bench':
      return (
        <svg viewBox="-26 -30 52 34" width="52" height="34" aria-hidden="true">
          <ellipse cy="1" rx="23" ry="4.5" fill="#4d6477" opacity=".18" />
          <path d="M-18 0v-11M18 0v-11" stroke="#6d4e57" strokeWidth="3.2" strokeLinecap="round" />
          <rect x="-22" y="-14" width="44" height="5" rx="2" fill="#c4906a" /><rect x="-22" y="-25" width="44" height="6" rx="2" fill="#d9a77d" />
          <rect x="4" y="-20" width="12" height="7" rx="1.2" fill="#ac7be4" /><path d="M10-20v7" stroke="#fffdf0" strokeWidth="1.2" />
        </svg>
      )
    default:
      return (
        <svg viewBox="-28 -38 56 42" width="56" height="42" aria-hidden="true">
          <ellipse cy="1" rx="25" ry="5" fill="#4d6477" opacity=".18" />
          <path d="M-20 0v-17M20 0v-17" stroke="#6d4e57" strokeWidth="3.4" strokeLinecap="round" />
          <rect x="-24" y="-21" width="48" height="6" rx="2" fill="#c4906a" />
          <path d="M-14-21l8-10m2 0q-4 5 1 6t5-4" stroke="#1b4052" strokeWidth="3" strokeLinecap="round" fill="none" />
          <circle cx="12" cy="-27" r="5" fill="none" stroke="#f17154" strokeWidth="3" /><circle cx="12" cy="-27" r="1.6" fill="#f17154" />
        </svg>
      )
  }
}

/** The Dream Self's island: Cloud 9, the brand's own cloud and star, lit when every step is done. */
export function CloudNine({ id, lit }: { id: string; lit: boolean }) {
  const s = 1.15
  return (
    <svg viewBox="-70 -118 140 124" width="140" height="124" aria-hidden="true" className="isl-cloud9" data-lit={lit || undefined}>
      {lit && <circle cy="-58" r="64" fill={`url(#${id}-glow)`} />}
      <ellipse cy="1" rx="44" ry="8" fill="#4d6477" opacity=".16" />
      <path d="M-5 0v-28" stroke="#b193a0" strokeWidth="5" strokeLinecap="round" />
      <path d="M5 0v-24" stroke="#9e82a0" strokeWidth="4" strokeLinecap="round" />
      <g transform={`translate(${-CLOUD_W * s * 0.5} ${-CLOUD_H * s - 24}) scale(${s})`}>
        <path d={CLOUD_D} fill={lit ? `url(#${id}-cloud)` : '#fffdf7'} />
        <path d={CLOUD_D} transform={`translate(${INK_SHIFT[0]} ${INK_SHIFT[1]})`} fill="none" stroke="#26252b" strokeWidth={2.4 / s} strokeLinejoin="round" />
        {DASHES.map((d) => <path key={d} d={d} fill="none" stroke="#26252b" strokeWidth={2 / s} strokeLinecap="round" strokeDasharray="5 4" />)}
        <text x="50" y="44" textAnchor="middle" fontFamily="Georgia, 'Times New Roman', serif" fontWeight="700" fontSize="27" fill={lit ? '#fffdf7' : '#7b6aa8'}>9</text>
      </g>
      <g transform={`translate(26 -108) scale(.62)`}><path d={STAR_D} fill={lit ? '#ffda67' : '#fffef0'} stroke={lit ? '#c8930e' : '#b9b3d6'} strokeWidth="2.4" /></g>
    </svg>
  )
}

/**
 * An agent's robot on the map: the one in its portrait (RobotPortrait.tsx), standing, with its tool. The tool moves
 * while it works (island.css), and nothing moves for reduced motion.
 */
export function MapRobot({ agent, paint }: { agent: number; paint: string }) {
  const tool = [
    // Explorer: binoculars at the visor.
    <g key="t" className="isl-tool"><circle cx="-4.5" cy="-29" r="4.4" fill="#17364a" /><circle cx="4.5" cy="-29" r="4.4" fill="#17364a" /><circle cx="-4.5" cy="-29" r="1.8" fill="#95fff2" /><circle cx="4.5" cy="-29" r="1.8" fill="#95fff2" /></g>,
    // Architect: a hard hat.
    <g key="t" className="isl-tool"><path d="M-11-37Q-10-47 0-47T11-37M-14-37H14" stroke="#ae5a17" strokeWidth="2.2" fill="#ffc347" strokeLinecap="round" /><path d="M0-46v5" stroke="#fff7c1" strokeWidth="2.6" /></g>,
    // Scout: a parcel of picks.
    <g key="t" className="isl-tool"><rect x="5" y="-17" width="12" height="10" rx="1.6" fill="#fff8d6" stroke="#275e4d" strokeWidth="1.8" /><path d="M11-17v10" stroke="#62b66a" strokeWidth="2" /></g>,
    // Timekeeper: a pocket clock.
    <g key="t" className="isl-tool"><circle cx="13" cy="-11" r="5.6" fill="#fff6cb" stroke="#1b5576" strokeWidth="1.8" /><path d="M13-14v3l2.4 1.4" stroke="#1b5576" strokeWidth="1.4" fill="none" strokeLinecap="round" /></g>,
    // Observer: a magnifying glass.
    <g key="t" className="isl-tool" fill="none" stroke="#ffc156" strokeWidth="2.4"><circle cx="13" cy="-15" r="4.6" /><path d="M16-11.5l3.5 4.5" strokeLinecap="round" /></g>,
    // Engineer: a wrench.
    <g key="t" className="isl-tool"><path d="M11-6l5-11m-2.5-3q-3.5 5 1.5 5.5t4.5-3.5" stroke="#1b4052" fill="none" strokeWidth="3.2" strokeLinecap="round" /></g>,
  ][agent]
  return (
    <svg viewBox="-20 -50 40 54" width="40" height="54" aria-hidden="true" className="isl-robot">
      <ellipse cy="1.5" rx="11" ry="3.2" fill="#4d6477" opacity=".22" />
      <g className="isl-robot-body">
        <path className="isl-leg-l" d="M-4.5-1v-7" stroke="#173646" strokeWidth="4.2" strokeLinecap="round" />
        <path className="isl-leg-r" d="M4.5-1v-7" stroke="#173646" strokeWidth="4.2" strokeLinecap="round" />
        <path d="M-10-15l-4.5 6.5M10-15l4.5 6.5" stroke="#173646" strokeWidth="3.4" strokeLinecap="round" />
        <rect x="-9.5" y="-20" width="19" height="14.5" rx="6.5" fill="#173646" />
        <rect x="-7.5" y="-18.6" width="15" height="11.8" rx="5" fill={paint} />
        <rect x="-15" y="-34" width="4" height="7" rx="2" fill={paint} /><rect x="11" y="-34" width="4" height="7" rx="2" fill={paint} />
        <rect x="-12.5" y="-39" width="25" height="19" rx="8.5" fill="#fff8dc" />
        <rect x="-9.5" y="-35.5" width="19" height="12.5" rx="5.5" fill="#163447" />
        <path className="isl-eyes" d="M-4-31.4v3.4M4-31.4v3.4" stroke="#9ffff3" strokeWidth="2.8" strokeLinecap="round" />
        <path d="M0-39v-5" stroke="#183549" strokeWidth="2" />
        <circle cy="-45.5" r="2.4" fill="#fff7dc" stroke={paint} strokeWidth="1.4" />
        {tool}
      </g>
    </svg>
  )
}
