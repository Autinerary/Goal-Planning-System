import Link from 'next/link'
import { Check, ChevronRight } from 'lucide-react'

/** A window into the map. The number is the first unfinished step in plan
 * order, not the number completed plus one (steps may be done out of order). */
export default function RoutePostcard({ done, total, next }: { done: number; total: number; next?: number }) {
  return (
    <div className="path-postcard rounded-xl bg-indigo-50">
      <div aria-hidden="true" className="path-vista pref-gamify keep-colors">
        <svg className="absolute inset-0 h-full w-full" viewBox="0 0 400 180" preserveAspectRatio="none" fill="none">
          <path d="M-12 155C105 174 129 37 200 90S333 156 420 68" stroke="white" strokeWidth="10" vectorEffect="non-scaling-stroke" />
          <path d="M-12 155C105 174 129 37 200 90S333 156 420 68" stroke="#454665" strokeWidth="3.5" strokeDasharray="1 9" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
        <span className="postcard-marker">{next ?? <Check size={24} strokeWidth={3} />}</span>
      </div>
      <div className="min-w-0 flex-1 px-4 pb-1 pt-3 text-sm text-indigo-950">
        <p className="font-bold">{done} of {total} steps done</p>
        <progress className="mt-2 block h-2 w-full overflow-hidden rounded-full" aria-label="Plan progress" value={done} max={total} />
        <Link href="/races" className="inline-flex min-h-[44px] items-center gap-1 font-bold text-indigo-800 hover:underline">
          See route in Races <ChevronRight size={16} className="shrink-0" aria-hidden="true" />
        </Link>
      </div>
    </div>
  )
}