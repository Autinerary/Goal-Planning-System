import { useId, type CSSProperties } from 'react'

/**
 * Autinerary's cloud, as shapes the app can draw with.
 *
 * The logo (public/brand/autinerary-cloud.png, the one on autinerary.ca: "our uplifting cloud logo") is a cloud
 * filled blue to violet, with an ink outline printed a little off to the left, a few dashed strokes round it and
 * small four-point sparkles. Everything here is traced from it, so what the app draws (the stepping stones on Races,
 * the front page) is in the brand's own hand instead of a style made up for the occasion:
 *
 *   CLOUD_D     the logo's silhouette, in a box 100 wide and CLOUD_H tall (traced, December 2026)
 *   INK_SHIFT   how far the outline sits off the fill (the logo's 32 px of 560)
 *   DASHES      the logo's three dashed strokes, in the same box
 *   STAR_D      the site's hand-drawn star (qstar.svg), in a box 44 wide
 *
 * The final art for the game is George's to draw (the team's design plan): these are the pieces to draw over.
 */

export const CLOUD_W = 100
export const CLOUD_H = 59.82
export const CLOUD_D =
  'M14.29 59.82 C13.04 59.31 8.99 58.6 6.79 56.79 C4.59 54.98 2.2 51.73 1.07 48.93 C-0.06 46.13 -0.24 43.16 0 40 C0.24 36.84 1.22 32.92 2.5 30 C3.78 27.08 5.75 24.58 7.68 22.5 C9.62 20.42 13.04 18.33 14.11 17.5 C14.38 16.84 14.91 15 15.71 13.57 C16.51 12.14 17.68 10.39 18.93 8.93 C20.18 7.47 21.37 6.1 23.21 4.82 C25.05 3.54 27.56 2.05 30 1.25 C32.44 0.45 35.18 0 37.86 0 C40.54 0 43.57 0.45 46.07 1.25 C48.57 2.05 51.02 3.54 52.86 4.82 C54.7 6.1 56.19 7.98 57.14 8.93 C58.09 9.88 58.33 10.27 58.57 10.54 C59.46 10.36 61.79 9.34 63.93 9.46 C66.07 9.58 69.2 10.24 71.43 11.25 C73.66 12.26 75.77 14.14 77.32 15.54 C78.87 16.94 79.85 18.39 80.71 19.64 C81.57 20.89 82.2 22.47 82.5 23.04 C83.39 23.52 85.87 24.73 87.86 25.89 C89.85 27.05 92.58 28.18 94.46 30 C96.33 31.82 98.19 34.56 99.11 36.79 C100.03 39.02 100.24 40.95 100 43.39 C99.76 45.83 98.81 49.11 97.68 51.43 C96.55 53.75 94.91 55.92 93.21 57.32 C91.51 58.72 88.45 59.4 87.5 59.82 Z'

/** The outline is printed off to the left and a touch up, as on the logo. */
export const INK_SHIFT: [number, number] = [-5.7, -0.6]

/** The logo's dashed strokes: outside the left lobe, over the right bump, under the right corner. */
export const DASHES = [
  'M-9.6 49.5 C-12 41 -10.6 31.5 -5.4 24 C-3 20.6 0 17.8 3.4 15.8',
  'M58.6 6.4 C65.5 4.6 73.6 6.6 79.6 12 C82.6 14.8 84.8 18 86.2 21.4',
  'M77.6 62.6 C84.6 62.9 92 61.2 97.4 55.6',
]

export const STAR_D =
  'M15.4932 1.99106C17.7807 8.21445 18.982 20.5348 42.1317 15.2377C28.9027 21.6795 26.4781 31.4086 29.8175 41.5534C26.7371 34.0983 24.9821 24.8377 1.54344 30.61C22.7498 21.5077 17.6814 8.4455 15.4932 1.99106Z'

/** The logo's own colours, and the ink of its outline. */
export const BRAND = {
  blue: '#4c8cff',
  violet: '#b565ff',
  magenta: '#cb5cff',
  star: '#8cb5f9',
  ink: '#26252b',
  /** The deep night the white logo sits on. */
  night: '#15062e',
} as const

export type CloudLook = 'filled' | 'pale' | 'outline'

/**
 * One cloud, drawn like the logo: a fill, and the ink outline a little off it.
 *
 *   filled   the full colour (a step done, the step you're on, the logo itself)
 *   pale     white with the outline (a step you can take)
 *   outline  dashed outline only (a step that isn't open yet): the logo's dashes, meaning "not yet"
 *
 * `width` is in CSS pixels; `stroke` too, so a small cloud keeps a line you can see. Decorative: its meaning is in
 * the words beside it.
 */
export function CloudMark({
  width,
  look = 'filled',
  from = BRAND.blue,
  to = BRAND.magenta,
  ink = BRAND.ink,
  paleFill = '#ffffff',
  stroke = 2.2,
  dashes = false,
  className = '',
}: {
  width: number
  look?: CloudLook
  from?: string
  to?: string
  ink?: string
  paleFill?: string
  stroke?: number
  /** The logo's three dashed strokes round it. */
  dashes?: boolean
  className?: string
}) {
  const id = 'bc' + useId().replace(/[^a-zA-Z0-9]/g, '')
  // Room in the box for the shifted outline, its stroke and the dashes.
  const pad = { l: 14, t: 5, r: 4, b: 5 }
  const vbW = CLOUD_W + pad.l + pad.r
  const vbH = CLOUD_H + pad.t + pad.b
  const sw = (stroke * vbW) / width
  return (
    <svg
      viewBox={`${-pad.l} ${-pad.t} ${vbW} ${vbH}`}
      width={width}
      height={(width * vbH) / vbW}
      className={className}
      aria-hidden="true"
      focusable="false"
      style={{ overflow: 'visible', display: 'block' }}
    >
      {look === 'filled' && (
        <>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={from} />
              <stop offset="1" stopColor={to} />
            </linearGradient>
          </defs>
          <path d={CLOUD_D} fill={`url(#${id})`} />
        </>
      )}
      {look === 'pale' && <path d={CLOUD_D} fill={paleFill} />}
      <path
        d={CLOUD_D}
        transform={look === 'outline' ? undefined : `translate(${INK_SHIFT[0]} ${INK_SHIFT[1]})`}
        fill="none"
        stroke={ink}
        strokeWidth={sw}
        strokeLinejoin="round"
        strokeLinecap="round"
        strokeDasharray={look === 'outline' ? `${sw * 2.1} ${sw * 2.4}` : undefined}
      />
      {dashes && DASHES.map((d) => (
        <path key={d} d={d} fill="none" stroke={ink} strokeWidth={sw} strokeLinecap="round" strokeDasharray={`${sw * 2.1} ${sw * 2.6}`} />
      ))}
    </svg>
  )
}

/** The site's hand-drawn star. Decorative. */
export function Sparkle({ size = 18, fill = BRAND.star, ink = BRAND.ink, className = '', style }: { size?: number; fill?: string; ink?: string; className?: string; style?: CSSProperties }) {
  return (
    <svg viewBox="0 0 44 44" width={size} height={size} className={className} style={{ overflow: 'visible', ...style }} aria-hidden="true" focusable="false">
      <path d={STAR_D} fill={fill} stroke={ink} strokeWidth={(2.2 * 44) / size} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}

/** The logo's other sparkle: a small outlined diamond with four dashes round it. Decorative. */
export function Twinkle({ size = 22, color = BRAND.blue, className = '', style }: { size?: number; color?: string; className?: string; style?: CSSProperties }) {
  const sw = (1.8 * 40) / size
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} className={className} style={style} aria-hidden="true" focusable="false">
      <path d="M20 10.5 C21 15.6 23.4 18.4 29 20 C23.4 21.6 21 24.4 20 29.5 C19 24.4 16.6 21.6 11 20 C16.6 18.4 19 15.6 20 10.5 Z" fill="none" stroke={color} strokeWidth={sw} strokeLinejoin="round" />
      <path d="M20 2.5 V6 M20 34 V37.5 M2.5 20 H6 M34 20 H37.5" stroke={color} strokeWidth={sw} strokeLinecap="round" />
    </svg>
  )
}
