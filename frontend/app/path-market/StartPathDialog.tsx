'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, ExternalLink, Users, X } from 'lucide-react'
import PathResources from '@/app/components/PathResources'
import { goHubHref } from '@/lib/serviceHub'
import { tidbitQuery } from '@/lib/tidbitQuery'
import { PATH_CATEGORIES, type MarketCategory, type MarketModel } from '@/lib/pathMarket'
import { ModelLabels } from './ModelCard'

const AREA = Object.fromEntries(PATH_CATEGORIES.map((a) => [a.id, a])) as Record<string, (typeof PATH_CATEGORIES)[number]>

const AREA_STYLE: Record<string, { border: string; bg: string; badge: string; ring: string }> = {
  education: { border: 'border-violet-200', bg: 'bg-violet-50', badge: 'bg-violet-100 text-violet-900', ring: 'ring-violet-400' },
  career:    { border: 'border-amber-200',  bg: 'bg-amber-50',  badge: 'bg-amber-100 text-amber-900',  ring: 'ring-amber-400'  },
  relationships: { border: 'border-pink-200', bg: 'bg-pink-50', badge: 'bg-pink-100 text-pink-900', ring: 'ring-pink-400' },
  health:    { border: 'border-emerald-200', bg: 'bg-emerald-50', badge: 'bg-emerald-100 text-emerald-900', ring: 'ring-emerald-400' },
  barrier:   { border: 'border-sky-200',    bg: 'bg-sky-50',    badge: 'bg-sky-100 text-sky-900',    ring: 'ring-sky-400'    },
  other:     { border: 'border-slate-200',  bg: 'bg-slate-50',  badge: 'bg-slate-100 text-slate-800', ring: 'ring-slate-400'  },
}
const areaStyle = (id: string) => AREA_STYLE[id] || AREA_STYLE.other

/**
 * "Start this Path" (the team's notes, October 2026): the model's races side
 * by side, like the Race view's multi-race view, to take whole ("suggestions
 * for entire races") or a step at a time ("smaller suggestions for
 * milestones"), with the category's smaller step ideas, the people on the
 * path, resources and related Tidbits (in a new tab). Nothing is chosen for
 * you. Chosen races become goals in setup; chosen steps go with their race
 * for the planner (lib/pathMarket.ts startSeed).
 */
export default function StartPathDialog({
  model,
  categories,
  onClose,
  onStart,
}: {
  model: MarketModel | null
  categories: Record<string, MarketCategory>
  onClose: () => void
  onStart: (model: MarketModel, races: string[], steps: Record<string, string[]>) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [races, setRaces] = useState<string[]>([])
  const [steps, setSteps] = useState<Record<string, string[]>>({})
  // Each idea chosen, and the race it goes with.
  const [ideas, setIdeas] = useState<Record<string, string>>({})

  useEffect(() => {
    setRaces([])
    setSteps({})
    setIdeas({})
    if (model && !dialog.current?.open) dialog.current?.showModal()
    if (!model && dialog.current?.open) dialog.current.close()
  }, [model])

  if (!model) return null
  const first = categories[model.categoryKeys[0]]
  const firstArea = AREA[first?.lifeAreas?.[0] || '']
  const style = areaStyle(firstArea?.id || 'other')

  const toggleRace = (name: string) => {
    if (races.includes(name)) {
      setRaces(races.filter((r) => r !== name))
      setSteps({ ...steps, [name]: [] })
      setIdeas(Object.fromEntries(Object.entries(ideas).filter(([, r]) => r !== name)))
    } else setRaces([...races, name])
  }
  const toggleStep = (race: string, step: string) => {
    const list = steps[race] || []
    const on = list.includes(step)
    setSteps({ ...steps, [race]: on ? list.filter((s) => s !== step) : [...list, step] })
    if (!on && !races.includes(race)) setRaces([...races, race])
  }
  const toggleIdea = (idea: string) => {
    if (idea in ideas) setIdeas(Object.fromEntries(Object.entries(ideas).filter(([k]) => k !== idea)))
    else {
      const race = races[0] || model.races[0]?.name
      if (!race) return
      if (!races.includes(race)) setRaces([...races, race])
      setIdeas({ ...ideas, [idea]: race })
    }
  }
  const start = () => {
    const chosen: Record<string, string[]> = {}
    for (const r of races) chosen[r] = [...(steps[r] || [])]
    for (const [idea, race] of Object.entries(ideas)) if (races.includes(race)) (chosen[race] ||= []).push(idea)
    onStart(model, races, chosen)
  }
  const topics = Array.from(new Set([...model.races.map((r) => tidbitQuery(r.name)), first?.title || ''].filter(Boolean))).slice(0, 4)
  const totalSelected = races.length + Object.keys(ideas).length

  return (
    <dialog
      ref={dialog}
      onCancel={(e) => { e.preventDefault(); onClose() }}
      aria-labelledby="start-path-title"
      className="max-h-[92vh] w-[calc(100%-2rem)] max-w-4xl overflow-hidden rounded-2xl bg-white p-0 shadow-2xl backdrop:bg-black/60"
      data-start-path={model.key}
    >
      <div className="flex h-full max-h-[92vh] flex-col">
        {/* Header */}
        <div className={`shrink-0 border-b ${style.border} ${style.bg} px-6 py-5`}>
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                {first && (
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${style.badge}`}>
                    {first.lifeAreas.map((a) => AREA[a]?.emoji).join('')} {first.title}
                  </span>
                )}
                {model.contributors.length > 0 && (
                  <span className="text-xs text-slate-600">by {model.contributors.join(', ')}</span>
                )}
              </div>
              <h2 data-no-i18n="true" id="start-path-title" className="text-2xl font-bold text-slate-900 leading-tight">{model.name}</h2>
              <p data-no-i18n="true" className="mt-1.5 text-sm text-slate-700 leading-relaxed">{model.description}</p>
              <ModelLabels model={model} categories={categories} className="mt-3" />
            </div>
            <button
              type="button"
              aria-label="Close"
              onClick={onClose}
              className="shrink-0 rounded-xl p-2 text-slate-600 hover:bg-white/60 hover:text-slate-900 transition-colors"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto">
          <div className="px-6 py-5 space-y-8">

            {/* Races */}
            <section>
              <div className="mb-4">
                <h3 className="text-lg font-bold text-slate-900">Races in this path</h3>
                <p className="mt-0.5 text-sm text-slate-600">Take a whole race, or only the steps you want. Nothing is chosen for you.</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-race-columns>
                {model.races.map((race, ri) => {
                  const area = AREA[race.area]
                  const s = areaStyle(race.area)
                  const on = races.includes(race.name)
                  return (
                    <section
                      key={race.name}
                      aria-labelledby={`race-${ri}`}
                      className={`flex flex-col rounded-xl border-2 transition-all ${s.border} ${s.bg} ${on ? `ring-2 ${s.ring} shadow-md` : 'shadow-sm'}`}
                    >
                      {/* Race header */}
                      <label className="flex cursor-pointer items-start gap-3 rounded-t-xl p-4 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-inset has-[:focus-visible]:ring-indigo-700">
                        <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border-2 transition-colors ${
                          on ? 'border-indigo-600 bg-indigo-600' : 'border-slate-400 bg-white'
                        }`}>
                          {on && <Check className="h-3 w-3 text-white" aria-hidden="true" />}
                          <input type="checkbox" checked={on} onChange={() => toggleRace(race.name)} className="sr-only" />
                        </span>
                        <span className="min-w-0">
                          <span data-no-i18n="true" id={`race-${ri}`} className="block font-semibold text-slate-900 leading-snug">{race.name}</span>
                          {area && <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-medium ${s.badge}`}>{area.emoji} {area.label}</span>}
                        </span>
                      </label>

                      {/* Steps */}
                      {race.milestones.length > 0 ? (
                        <div className="border-t border-white/60 px-4 pb-4 pt-3">
                          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-600">Steps</p>
                          <ol className="flex flex-col gap-2" aria-label={`Steps in ${race.name}`}>
                            {race.milestones.map((m, i) => {
                              const stepOn = (steps[race.name] || []).includes(m)
                              return (
                                <li key={m}>
                                  <label className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-indigo-700 ${
                                    stepOn ? 'border-indigo-200 bg-indigo-50 text-indigo-900' : 'border-white bg-white/80 text-slate-800 hover:border-slate-200 hover:bg-white'
                                  }`}>
                                    <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                                      stepOn ? 'border-indigo-600 bg-indigo-600' : 'border-slate-300 bg-white'
                                    }`}>
                                      {stepOn && <Check className="h-2.5 w-2.5 text-white" aria-hidden="true" />}
                                      <input type="checkbox" checked={stepOn} onChange={() => toggleStep(race.name, m)} className="sr-only" />
                                    </span>
                                    <span>
                                      <span className="block text-xs font-semibold text-slate-600">Step {i + 1}</span>
                                      {m}
                                    </span>
                                  </label>
                                </li>
                              )
                            })}
                          </ol>
                        </div>
                      ) : (
                        <p className="border-t border-white/60 px-4 pb-4 pt-3 text-sm text-slate-600">No steps yet — your plan writes them.</p>
                      )}
                    </section>
                  )
                })}
                {model.races.length === 0 && (
                  <p className="col-span-full text-sm text-slate-600">This path has no races yet.</p>
                )}
              </div>
            </section>

            {/* Step ideas */}
            {model.stepIdeas.length > 0 && (
              <section>
                <div className="mb-3">
                  <h3 className="text-lg font-bold text-slate-900">Smaller steps you could add</h3>
                  <p className="mt-0.5 text-sm text-slate-600">Ideas from {first?.title || 'this category'}. Each goes with the race you pick.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {model.stepIdeas.map((idea) => {
                    const on = idea in ideas
                    return (
                      <div key={idea} className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => !model.races.length ? undefined : toggleIdea(idea)}
                          disabled={!model.races.length}
                          aria-pressed={on}
                          className={`inline-flex items-center gap-1.5 rounded-full border-2 px-3 py-1.5 text-sm font-medium transition-all disabled:cursor-not-allowed disabled:opacity-50 ${
                            on
                              ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
                              : 'border-slate-300 bg-white text-slate-800 hover:border-indigo-400 hover:bg-indigo-50'
                          }`}
                        >
                          {on && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                          {idea}
                        </button>
                        {on && races.length > 1 && (
                          <select
                            value={ideas[idea]}
                            onChange={(e) => setIdeas({ ...ideas, [idea]: e.target.value })}
                            className="rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-800"
                            aria-label={`Race for "${idea}"`}
                          >
                            {races.map((r) => <option key={r} value={r}>{r}</option>)}
                          </select>
                        )}
                      </div>
                    )
                  })}
                </div>
              </section>
            )}

            {/* People */}
            {model.people.length > 0 && (
              <section aria-labelledby="path-people">
                <h3 id="path-people" className="mb-3 flex items-center gap-2 text-lg font-bold text-slate-900">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-100">
                    <Users className="h-4 w-4 text-slate-700" aria-hidden="true" />
                  </span>
                  People on this path
                </h3>
                <ul className="grid gap-2 sm:grid-cols-2">
                  {model.people.map((p) => (
                    <li key={p.role} className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                      <span className="block font-semibold text-slate-900">{p.role}</span>
                      {p.note && <span data-no-i18n="true" className="text-sm text-slate-600">{p.note}</span>}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Resources */}
            <PathResources categoryKey={first?.key} />

            {/* Tidbits */}
            {topics.length > 0 && (
              <section>
                <h3 className="mb-3 text-base font-bold text-slate-900">Related Tidbits</h3>
                <div className="flex flex-wrap gap-2">
                  {topics.map((topic) => (
                    <a
                      key={topic}
                      href={goHubHref(`/community?${new URLSearchParams({ q: topic, from: 'path-market' })}`)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-full border border-cyan-200 bg-cyan-50 px-3 py-1.5 text-sm font-medium text-cyan-800 hover:bg-cyan-100 transition-colors"
                    >
                      {topic}
                      <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span className="sr-only">(opens in a new tab)</span>
                    </a>
                  ))}
                </div>
              </section>
            )}

          </div>
        </div>

        {/* Sticky footer CTA */}
        <div className="shrink-0 border-t border-slate-200 bg-white px-6 py-4">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={start}
              className="rounded-xl bg-indigo-700 px-6 py-2.5 font-semibold text-white shadow-sm hover:bg-indigo-800 active:bg-indigo-900 transition-colors"
            >
              {races.length
                ? `Start with ${races.length} ${races.length === 1 ? 'race' : 'races'}${totalSelected > races.length ? ` + ${totalSelected - races.length} steps` : ''}`
                : 'Start this Path'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 font-semibold text-slate-800 hover:bg-slate-50 transition-colors"
            >
              Cancel
            </button>
            <p className="text-sm text-slate-600">Setup comes next — you can change anything there.</p>
          </div>
        </div>
      </div>
    </dialog>
  )
}
