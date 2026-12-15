import { Fraunces } from 'next/font/google'

/**
 * The display face: Fraunces, a soft old-style serif, for the few large lines that carry a page (the front page's
 * headline, "Cloud 9" on Races). Everything people read at length stays in Atkinson Hyperlegible (app/layout.tsx),
 * which was chosen for legibility. Self-hosted at build time by next/font, like the body face, and loaded only on
 * the pages that import this file.
 */
export const displayFont = Fraunces({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-display',
  axes: ['opsz', 'SOFT'],
  fallback: ['Georgia', 'Times New Roman', 'serif'],
})

/** For a `style`: the display face, softened, with the page's serif fallback. */
export const DISPLAY_FAMILY = 'var(--font-display), Georgia, "Times New Roman", serif'
