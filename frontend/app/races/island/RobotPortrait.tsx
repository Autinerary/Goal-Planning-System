import { ISLAND_AGENTS } from '@/lib/island/agents'

/**
 * An agent's portrait, as drawn in the team's Hurtle 3D prototype (public/preview/hurtle-3d.html): the same robot as
 * on the island, with the same tool. Decorative: the agent's name is always written beside it.
 */
const TOOLS = [
  <g key="0"><g fill="#17364a"><circle cx="22" cy="38" r="6" /><circle cx="36" cy="38" r="6" /></g><path stroke="#95fff2" strokeWidth="5" strokeLinecap="round" d="M22 38h.1M36 38h.1" /></g>,
  <g key="1"><path d="M11 19Q12 5 28 5T45 19M8 19H48" stroke="#ae5a17" strokeWidth="3" fill="#ffc347" /><path d="M28 7v7" stroke="#fff7c1" strokeWidth="4" /></g>,
  <path key="2" d="M15 39L28 43 41 39V49L28 52 15 49Z" fill="#fff8d6" stroke="#275e4d" strokeWidth="2" />,
  <g key="3"><circle cx="31" cy="44" r="8" fill="#fff6cb" stroke="#1b5576" strokeWidth="2" /><path d="M31 39v5l4 2" fill="none" stroke="#1b5576" strokeWidth="2" /></g>,
  <g key="4" fill="none" stroke="#ffc156" strokeWidth="3"><circle cx="35" cy="26" r="8" /><path d="M41 32l6 7" /></g>,
  <path key="5" d="M41 49 48 34M46 28q-5 7 2 8t6-5" stroke="#1b4052" fill="none" strokeWidth="5" strokeLinecap="round" />,
]

export default function RobotPortrait({ agent, size = 40, className = '' }: { agent: number; size?: number; className?: string }) {
  const accent = ISLAND_AGENTS[agent]?.paint || '#27b3b8'
  return (
    <svg aria-hidden="true" className={`island-bot keep-colors ${className}`} width={size} height={size} viewBox="0 0 56 56">
      <circle cx="28" cy="28" r="27" fill={accent} />
      <path stroke="#183549" strokeWidth="2.5" d="M28 16V7" />
      <circle cx="28" cy="7" r="3" fill="#fff7dc" />
      <rect x="14" y="36" width="28" height="16" rx="9" fill="#173646" />
      <rect x="17" y="37" width="22" height="14" rx="6" fill={accent} />
      <rect x="6" y="21" width="44" height="13" rx="6" fill="#173646" />
      <rect x="10" y="12" width="36" height="27" rx="12" fill="#fff8dc" />
      <rect x="14" y="17" width="28" height="18" rx="8" fill="#163447" />
      <path d="M22 24v5m12-5v5" strokeWidth="4" stroke="#9ffff3" strokeLinecap="round" />
      {TOOLS[agent]}
    </svg>
  )
}
