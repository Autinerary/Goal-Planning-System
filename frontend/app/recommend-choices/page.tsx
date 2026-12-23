'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, ArrowRight, Clock, Compass, Star } from 'lucide-react'
import { costLabel, costRank, type PlanTool } from '@/lib/milestoneTools'
import { CrewButton, useCrew } from '../crew/Crew'
import AgentInsightsBanner from '../components/AgentInsightsBanner'
import { useAgentPath } from '../context/AgentPathContext'
import LifeAreasNote from '../components/LifeAreasNote'

const sorts = { cost: 'Free first', rating: 'Highest rated', reviews: 'Most reviewed', name: 'Name' }
type Sort = keyof typeof sorts
const reviews = (tool: PlanTool) => Number.isSafeInteger(tool.reviews) && tool.reviews! > 0 ? tool.reviews! : 0
const rating = (tool: PlanTool) => reviews(tool) && typeof tool.rating === 'number' && tool.rating > 0 && tool.rating <= 5 ? tool.rating : null

// Apply the same free-first ordering to manually added tools too. Never
// mutate the saved list or change which resource Scout is discussing.
function sorted(tools: PlanTool[], sort: Sort) {
  if (sort === 'cost') return [...tools].sort((a, b) => {
    const [groupA, priceA] = costRank(a), [groupB, priceB] = costRank(b)
    return groupA - groupB || priceA - priceB
  })
  return [...tools].sort((a, b) => sort === 'rating' ? (rating(b) ?? -1) - (rating(a) ?? -1)
    : sort === 'reviews' ? reviews(b) - reviews(a) : a.name.localeCompare(b.name))
}

function Choice({ tool }: { tool: PlanTool }) {
  const score = rating(tool)
  return <li className="py-4">
    <h3 className="text-lg font-bold" data-no-i18n="true">{tool.name}</h3>
    {tool.description && <p className="mt-1 max-w-prose text-slate-700" data-no-i18n="true">{tool.description}</p>}
    <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-700">
      <strong>{costLabel(tool) ?? 'Cost not listed'}</strong>
      {score === null ? <span>Not yet rated</span> : <span className="flex items-center gap-1">
        <Star size={16} aria-hidden="true" /> {score.toFixed(1)} out of 5 · {reviews(tool).toLocaleString()} {reviews(tool) === 1 ? 'review' : 'reviews'}
      </span>}
      {tool.estimatedTime != null && Number.isFinite(tool.estimatedTime) && tool.estimatedTime > 0 &&
        <span className="flex items-center gap-1"><Clock size={16} aria-hidden="true" />{tool.estimatedTime} min estimated</span>}
    </div>
  </li>
}

export default function RecommendChoicesPage() {
  const router = useRouter()
  const crew = useCrew()
  const { loading, error, refresh } = useAgentPath()
  const [selected, setSelected] = useState('')
  const [sort, setSort] = useState<Sort>('cost')
  // Two goals can have identically named steps. Only saved IDs identify them.
  const steps = crew?.goals.flatMap(g => g.steps.filter(m => m.tools.length)) ?? []
  const current = steps.find(m => m.id === selected)
  const shown = current ? [current] : steps
  const field = 'min-h-[44px] w-full min-w-0 rounded-lg border border-slate-400 bg-white px-3 text-base font-normal'
  return <div className="plan-shell max-w-5xl space-y-5 py-6 text-slate-900">
    <header className="trail-heading space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => router.back()} className="crew-call" aria-label="Back"><ArrowLeft size={18} aria-hidden="true" /></button>
        <h1 className="plan-title mr-auto">Suggestions for each step</h1>
        <CrewButton id="tool_recommendation" stepId={current?.id} />
      </div>
      <p>Compare the tools and services on your path.</p>
      <p className="text-sm text-slate-700">Your plan can include AI suggestions. Ratings come from community reviews.{' '}
        <Link href="/help#ai" className="font-medium text-indigo-800 underline underline-offset-2">How Autinerary uses AI</Link>
      </p>
      <AgentInsightsBanner agent="tool_recommendation" />
    </header>
    {error ? <p role="alert">Couldn’t load your suggestions. <button className="crew-call" onClick={() => void refresh()}>Try again</button></p>
      : loading && !steps.length ? <p role="status">Checking your path…</p>
      : !steps.length ? <p>No suggestions for these steps yet.</p>
      : <div className="flex flex-wrap gap-3">
        <label className="min-w-0 flex-[2_1_14rem] font-semibold">Step
          <select value={current?.id || ''} className={field} onChange={e => setSelected(e.target.value)}>
            <option value="">All steps</option>
            {steps.map(m => <option key={m.id} value={m.id}>{m.goal ? `${m.goal} · ` : ''}{m.name}</option>)}
          </select>
        </label>
        <label className="min-w-0 flex-[1_1_10rem] font-semibold">Sort by
          <select value={sort} className={field} onChange={e => setSort(e.target.value as Sort)}>
            {Object.entries(sorts).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
      </div>}
    {shown.map(step => <section className="surface rounded-2xl p-4 sm:p-6" key={step.id}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          {step.goal && <p className="crew-fine" data-no-i18n="true">{step.goal}</p>}
          <h2 className="flex items-center gap-2 text-xl font-bold" data-no-i18n="true"><Compass className="shrink-0 text-indigo-700" size={21} aria-hidden="true" />{step.name}</h2>
        </div>
        <Link href={`/milestones/${encodeURIComponent(step.id)}`} className="crew-call" aria-label={`View details for ${step.name}`}>Open step <ArrowRight size={16} aria-hidden="true" /></Link>
      </div>
      <ul className="divide-y divide-slate-200">{sorted(step.tools, sort).map(tool => <Choice key={tool.id} tool={tool} />)}</ul>
    </section>)}
    {crew && <LifeAreasNote view={crew.plan.areas} onReveal={crew.reveal} />}
  </div>
}