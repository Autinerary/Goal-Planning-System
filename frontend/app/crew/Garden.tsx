import { gardenBeds } from '@/lib/island/garden.js'
import { Flower } from '../components/GardenReceipt'
import type { Crew } from './Crew'

/** The same saved garden on the map, in Walk, and without WebGL. */
export default function Garden({ steps, garden, plain }: { steps: number; garden: Crew['garden']; plain: boolean }) {
  const { tasks, failed, retry } = garden
  const beds = gardenBeds(steps + (tasks ?? 0))
  return <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-950" data-garden>
    {!plain && <svg aria-hidden="true" viewBox="0 0 200 42" className="w-48 max-w-full keep-colors">
      <path d="M2 36 Q45 25 96 34 T198 35 Q148 46 2 36" fill="#6db99a" />
      {beds.map((bed, i) => <g key={i} transform={`translate(${12 + 22 * i} 34)`}>
        <ellipse rx="7" ry="2.5" fill="#43846f" />
        {bed.visible && <Flower {...bed} />}
      </g>)}
    </svg>}
    <div className="min-w-0 flex-1 basis-48">
      <p aria-live="polite"><strong>Island garden</strong> · {steps} {steps === 1 ? 'step' : 'steps'} across goals{tasks !== null && ` · ${tasks} ${tasks === 1 ? 'task' : 'tasks'}`}</p>
      <p>{tasks !== null ? 'Saved steps, this week’s plan tasks and completed Calendar items grow the garden.' : !failed && 'Checking saved tasks…'}</p>
      {failed && <p role="status">{tasks === null ? 'Task progress unavailable.' : 'Showing last saved tasks.'} <button type="button" className="underline" onClick={retry}>Check again</button></p>}
    </div>
  </div>
}