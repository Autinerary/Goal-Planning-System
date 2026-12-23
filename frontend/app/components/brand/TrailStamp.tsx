// Small wayfinding drawings for Hurtle. Text labels stay visible alongside
// them, including with illustrations off and in forced colours.
const drawings = {
  '/path': <>
    <path fill="#72cddb" d="M3 28q0-6 19-6t19 6q0 7-19 7T3 28Z" />
    <path fill="#ffe4a3" d="M6 25q4-6 10-7 3-7 9-4l12 8q3 7-14 8T6 25Z" />
    <path fill="#73be82" d="M10 22q8-9 15-8l10 6q-1 7-15 6l-10-2Z" />
    <path fill="#fdf9df" d="m19 19 2-10h6l2 10Z" /><path fill="#ee7455" d="m18 10 6-6 6 6Z" />
    <path d="M24 15v3m-9-3v6" /><circle cx="15" cy="13" r="4" fill="#389e68" />
  </>,
  '/races': <>
    <path fill="#9edbad" d="M3 30q4-7 18-7t20 7q-19 8-38 0Z" />
    <path d="m15 29 3-24" /><path fill="#f47657" d="M18 7c10-4 12 6 21 3l-5 5 4 5c-8 4-13-6-21-3Z" />
    <path stroke="#fff8d2" d="m22 9 1 5m4-4 1 5" />
  </>,
  '/milestones': <>
    <path d="M9 31Q15 20 25 22T32 9" strokeDasharray="2 4" />
    <ellipse fill="#83cbaa" cx="10" cy="30" rx="7" ry="4" />
    <ellipse fill="#ffcc79" cx="25" cy="21" rx="7" ry="4" />
    <path fill="#ef7d57" d="M33 19c-2-2-7-6-7-10a7 7 0 0 1 14 0c0 4-5 8-7 10Z" />
    <circle fill="#fff" cx="33" cy="9" r="2.5" />
  </>,
  '/calendar': <>
    <rect x="7" y="7" width="30" height="26" rx="4" fill="#fff8dc" />
    <path d="M7 15v-4q0-4 4-4h22q4 0 4 4v4Z" fill="#78bcec" />
    <path d="M15 4v6m14-6v6M13 21h2m5 0h2m-9 6h2m5 0h2" />
    <circle fill="#ffd36b" cx="31" cy="25" r="7" /><path d="M31 21v4l3 1" />
  </>,
  '/tasks': <>
    <rect x="9" y="6" width="26" height="28" rx="3" fill="#ffe4a3" />
    <path d="M15 18h14M15 24h7" /><rect x="16" y="3" width="12" height="7" rx="2" fill="#ffc08f" />
    <circle fill="#80d3a6" cx="32" cy="26" r="9" /><path d="m28 26 3 3 5-6" />
  </>,
  '/paths/compare': <>
    <path fill="#ffdaa0" d="M4 10 16 5l12 5 12-5v23l-12 5-12-5-12 5Z" />
    <path d="M16 5v23m12-18v23"/><path d="m8 24 12-8 11 7 6-10" strokeDasharray="2 4" />
    <circle cx="9" cy="23" r="3" fill="#65bd96" /><circle cx="36" cy="14" r="3" fill="#ee765a" />
  </>,
  library: <>
    <path fill="#ffe1ab" d="M8 16h28v16H8Z" /><path fill="#ed8b5d" d="m4 16 18-12 18 12Z" />
    <path d="M6 32h32m-25-5v-7m18 7v-7" /><path fill="#72b7c1" d="M19 32V22h6v10Z" />
  </>,
  bridge: <>
    <path d="M5 30q4-3 8 0t8 0 8 0 8 0" stroke="#269aaf" />
    <path fill="#ffbf80" d="M3 20q18-17 38 0v6Q21 9 3 26Z" /><path d="M8 10v17m28-17v17M17 6v10m10-10v10" />
  </>,
  lighthouse: <>
    <path fill="#fff5d0" d="m14 33 4-21h8l4 21Z" /><path fill="#ef785e" d="m17 19-1 6h12l-1-6Z" />
    <path fill="#ffd05f" d="M17 8h10v6H17Z" /><path d="M13 33h18M15 14h14M15 8l7-6 7 6Z" fill="#ef785e" />
    <path stroke="#b97900" d="m5 7 6 2m-6 6 6-2m28-6-6 2m6 6-6-2" />
  </>,
}

export default function TrailStamp({ place }: { place: keyof typeof drawings }) {
  return <svg className="trail-stamp keep-colors" width="38" height="32" viewBox="0 0 44 38" aria-hidden="true"
    focusable="false" fill="none" stroke="#213b46" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
    {drawings[place]}
  </svg>
}