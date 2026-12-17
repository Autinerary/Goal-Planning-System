import type { PlaceKey } from '@/lib/places'

export const pathPaper: Record<PlaceKey, string> = {
  races: '#e2ecff', pitstop: '#ffebcd', hareworld: '#e0f1e4', journal: '#ece3f9',
  tidbits: '#e9e2f7', resourcehub: '#dcf1ea', pathmarket: '#ffead0', starter: '#fbe4d6',
  family: '#fbe2df', help: '#dcecfb', kits: '#ffedc9',
}

export default function PathArt({ place, className = '' }: { place: PlaceKey; className?: string }) {
  return (
    <svg viewBox="0 0 96 76" className={`keep-colors shrink-0 ${className}`} fill="none" stroke="#34374a"
      strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <use href={`/brand/path-kit.svg#${place}`} />
    </svg>
  )
}