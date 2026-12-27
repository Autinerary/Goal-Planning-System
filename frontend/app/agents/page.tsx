'use client'

/**
 * The island crew opens a conversation first. The optional notes underneath
 * are real contributions to this person's plan, not character biographies.
 *
 * Their own agents: agents a person builds to look at their plan their way (lib/agents.ts). Kept in this browser; each runs on
 * their device with their own model, or on our cloud model, as they choose; each sees only what they allow. They can
 * talk with one, have it look at their plan, or ask it about a step (app/components/AskMyAgents.tsx); and, once
 * sharing is on (unless SHARED_AGENTS=off; STEP 97), share one (SharePanel) or try others' (app/agents/community).
 */
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Agent, STARTERS, agentFile, agentFromFile, agentFromStarter, lensWords, loadAgents, personData, saveAgents, withAgent } from '@/lib/agents'
import { insightMessage } from '@/lib/agentInsights'
import { SavedSetup, SetupResult, draftAgent, loadSetup, planLink, saveSetup } from '@/lib/agentSetup'
import { planCrew } from '@/lib/island/team.js'
import { Portrait, useCrew } from '../crew/Crew'
import { MySharedAgent, agentLinkFor, listMySharedAgents, sharedAgentsStatus, takeDownSharedAgent } from '@/lib/sharedAgents'
import { useAgentPath } from '../context/AgentPathContext'
import AgentForm from './AgentForm'
import AgentSetup from './AgentSetup'
import { AgentPlanReview, AgentTalk } from './AgentTalk'
import SharePanel, { freshToken } from './SharePanel'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000'
const VISIBILITY_WORDS = { everyone: 'shared with everyone', people: 'shared with people you picked', link: 'shared by link' }

type Open = { id: string; panel: 'talk' | 'plan' | 'share' } | null

function BuiltInCard({ agent, said, forYou }: { agent: typeof planCrew[number]; said: string | null; forYou?: string }) {
  const crew = useCrew()
  return (
    <li data-built-in={agent.id}>
      <button type="button" data-bot={agent.id} aria-haspopup="dialog" disabled={!crew?.available}
        onClick={() => crew?.open(agent.id)}>
        {!crew?.plain && <Portrait id={agent.id} size={64} />}
        <span><b>{agent.name}</b>{agent.job}</span>
        <span className="crew-invite">{crew?.manual ? 'Open actions' : 'Chat now'}</span>
      </button>
      {(forYou || said) && (
        <details>
          <summary>On your plan<span className="sr-only"> with {agent.name}</span></summary>
          {forYou && <p data-for-you data-no-i18n="true">{forYou}</p>}
          {said && <p data-no-i18n="true">{said}</p>}
        </details>
      )}
    </li>
  )
}

export default function AgentsPage() {
  const crew = useCrew()
  // Discard the previous person's drafts, open panels and pending reviews.
  return <Directory key={crew?.userId} />
}

function Directory() {
  const agentPath = useAgentPath()
  const crew = useCrew()
  const { payload, pathPlanning } = agentPath
  // What each built-in agent said on this person's plan, from the plan itself (as its banners elsewhere show it).
  const slices = {
    path_planning: agentPath.pathPlanning, pattern_recognition: agentPath.patternRecognition,
    tool_recommendation: agentPath.toolRecommendation, reflection_analysis: agentPath.reflectionAnalysis,
    adaptation: agentPath.adaptation, calendar_optimization: agentPath.calendarOptimization,
  }
  const [agents, setAgents] = useState<Agent[]>([])
  const [loaded, setLoaded] = useState(false)
  const [editing, setEditing] = useState<Agent | null>(null)
  const [setup, setSetup] = useState<SavedSetup | null>(null)
  const [drafted, setDrafted] = useState(false)
  const [open, setOpen] = useState<Open>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [sharing, setSharing] = useState(false)
  const [shared, setShared] = useState<MySharedAgent[]>([])
  const [origin, setOrigin] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  const data = personData(payload, pathPlanning)

  const refreshShared = async () => {
    const token = await freshToken()
    if (token) listMySharedAgents(API_URL, token).then((r) => setShared(r.agents)).catch(() => {})
  }

  useEffect(() => {
    setSetup(loadSetup())
    setAgents(loadAgents())
    setLoaded(true)
    setOrigin(window.location.origin)
    sharedAgentsStatus(API_URL).then((s) => {
      setSharing(s.enabled)
      if (s.enabled) refreshShared()
    }).catch(() => {})
  }, [])

  // Shared, changed or taken down from its panel: kept with the agent here, and the list of shared ones again.
  const sharedChanged = (agent: Agent) => {
    keep(withAgent(agents, agent))
    refreshShared()
  }

  const takeDown = async (item: MySharedAgent) => {
    const token = await freshToken()
    if (!token || !window.confirm(`Take ${item.name} down? People who added it to their own agents keep their copy.`)) return
    try {
      await takeDownSharedAgent(API_URL, token, item.id)
      keep(agents.map((a) => (a.sharedId === item.id ? { ...a, sharedId: null } : a)))
      refreshShared()
      setNotice(`Took ${item.name} down.`)
    } catch (e: any) {
      setNotice(e?.message || String(e))
    }
  }

  const keep = (next: Agent[]) => {
    setAgents(next)
    saveAgents(next)
  }

  const save = (agent: Agent) => {
    const next = withAgent(agents, agent)
    keep(next)
    setEditing(null)
    setNotice(`Saved ${agent.name}.`)
    setDrafted(false)
  }

  // Show the returned setup immediately, with no staged progress animation.
  const setUp = (asked: string, result: SetupResult) => {
    setSetup(saveSetup(asked, result))
    if (result.seventh) {
      setEditing(draftAgent(result.seventh))
      setDrafted(true)
    }
    setNotice(result.seventh
      ? 'The crew’s suggestions are ready. Check the new agent below before saving.'
      : 'Check each crew member’s suggestions under “On your plan”.')
  }

  const remove = (agent: Agent) => {
    if (!window.confirm(`Remove ${agent.name} from this browser? If you haven't saved it as a file, it's gone.`)) return
    keep(agents.filter((a) => a.id !== agent.id))
    if (open?.id === agent.id) setOpen(null)
    setNotice(`Removed ${agent.name}.`)
  }

  const download = (agent: Agent) => {
    const url = URL.createObjectURL(new Blob([agentFile(agent)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `${agent.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'agent'}.agent.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const openFile = async (file: File | null) => {
    if (!file) return
    const made = agentFromFile(await file.text())
    if ('error' in made) return setNotice(made.error)
    setEditing(made)
    setNotice(`Opened ${made.name}. Check it, then save it.`)
  }

  // A new agent: empty, seeing nothing, on the device. It gets its id when it's saved (cleanAgent).
  const blank = () => setEditing({ id: '', name: '', purpose: '', instructions: '', lens: [], sees: [], runsOn: 'device', createdAt: '', updatedAt: '', from: null, sharedId: null })

  return (
    <div className="crew-directory plan-shell mx-auto py-8 space-y-6">
      <header className="space-y-2">
        <h1 className="plan-title">Your island crew</h1>
        <p>Choose a robot to talk, check a step or plan your day. You review changes before they’re saved.</p>
      </header>
      <ol className="crew-cards" aria-label="Island crew">
        {planCrew.map(agent => <BuiltInCard key={agent.id} agent={agent} said={insightMessage(agent.id, slices[agent.id])}
          forYou={setup?.forYou?.[agent.id]} />)}
      </ol>

      <h2 className="text-xl font-bold">My agents</h2>
      <p className="crew-fine">Make your own helpers here. You decide what they can see and where they answer. Their settings stay in this browser.</p>
      {crew?.available && !crew.manual && <AgentSetup key={crew.scope} onResult={setUp} />}

      {notice && <p role="status" data-phrases className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{notice}</p>}
      {setup?.goal && (
        <p className="text-sm text-slate-700">
          Your goal: “{setup.goal.text}”. <Link href={planLink(setup.goal)} className="font-medium underline">Make a plan for it</Link>
        </p>
      )}

      {editing ? (
        <AgentForm key={editing.id || (drafted ? `draft-${setup?.at}` : 'new')} agent={editing} onSave={save}
          onCancel={() => { setEditing(null); setDrafted(false) }}
          heading={drafted ? 'Check your new agent' : undefined}
          note={drafted ? 'Written with AI from what you typed. Check every part and change anything, then save it.' : undefined} />
      ) : (
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={blank} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white">Build an agent</button>
          <button type="button" onClick={() => fileInput.current?.click()} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium">Open an agent file</button>
          <input ref={fileInput} type="file" accept=".json,application/json" className="hidden" aria-label="Agent file"
            onChange={(e) => { openFile(e.target.files?.[0] || null); e.target.value = '' }} />
        </div>
      )}

      {loaded && agents.length > 0 && <section aria-label="Agents you added" className="space-y-4">
        <ol className="space-y-4">
          {agents.map(agent => (
              <li key={`${crew?.scope}:${agent.id}:${agent.updatedAt}`} className="rounded-xl border border-indigo-200 p-4 space-y-3" data-mine={agent.id}>
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 translate="no" className="text-lg font-semibold text-slate-900">{agent.name}</h3>
                    <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-medium text-indigo-800">
                      {agent.from?.kind === 'community' ? 'Added from Community agents' : 'Yours'}
                    </span>
                  </div>
                  {agent.purpose && <p translate="no" className="text-sm text-slate-700">{agent.purpose}</p>}
                  <p className="text-xs text-slate-500">
                    {agent.runsOn === 'cloud' ? 'Answers online' : 'Answers on this device'}
                    {agent.lens.length > 0 && ` · looks through: ${lensWords(agent.lens)}`}
                    {agent.from?.kind === 'starter' && ` · started from Autinerary’s “${agent.from.name}”`}
                    {agent.from?.kind === 'file' && ' · opened from a file'}
                    {agent.from?.kind === 'community' && ` · added from Community agents (“${agent.from.name}”)`}
                    {agent.sharedId && ' · shared'}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 text-sm">
                  <button type="button" aria-expanded={open?.id === agent.id && open.panel === 'talk'}
                    onClick={() => setOpen(open?.id === agent.id && open.panel === 'talk' ? null : { id: agent.id, panel: 'talk' })}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium">Talk</button>
                  <button type="button" aria-expanded={open?.id === agent.id && open.panel === 'plan'}
                    onClick={() => setOpen(open?.id === agent.id && open.panel === 'plan' ? null : { id: agent.id, panel: 'plan' })}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium">Look at my plan</button>
                  {sharing && (
                    <button type="button" aria-expanded={open?.id === agent.id && open.panel === 'share'}
                      onClick={() => setOpen(open?.id === agent.id && open.panel === 'share' ? null : { id: agent.id, panel: 'share' })}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium">{agent.sharedId ? 'Shared' : 'Share'}</button>
                  )}
                  <button type="button" onClick={() => setEditing(agent)} className="rounded-lg px-3 py-1.5 text-slate-700 underline">Change</button>
                  <button type="button" onClick={() => download(agent)} className="rounded-lg px-3 py-1.5 text-slate-700 underline">Save as a file</button>
                  <button type="button" onClick={() => remove(agent)} className="rounded-lg px-3 py-1.5 text-red-700 underline">Remove</button>
                </div>
                {open?.id === agent.id && open.panel === 'talk' && <AgentTalk agent={agent} data={data} />}
                {open?.id === agent.id && open.panel === 'plan' && <AgentPlanReview agent={agent} data={data} />}
                {open?.id === agent.id && open.panel === 'share' && <SharePanel agent={agent} onShared={sharedChanged} onTakenDown={sharedChanged} />}
              </li>
            ))}
        </ol>
        <p className="text-sm text-slate-600">
          You can also ask your agents about one step, on that step’s page. <Link href="/milestones" className="underline">Your steps</Link>
        </p>
      </section>}

      {sharing && shared.length > 0 && (
        <section aria-labelledby="shared-heading" className="space-y-2 text-sm text-slate-700">
          <h2 id="shared-heading" className="text-lg font-semibold text-slate-900">Agents you’ve shared</h2>
          <ul className="space-y-2">
            {shared.map((item) => (
              <li key={item.id} className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span data-no-i18n="true" className="font-medium">{item.name}</span>
                  <span className="text-xs text-slate-500">{item.status === 'approved' ? VISIBILITY_WORDS[item.visibility] : item.status === 'removed' ? 'taken down by a moderator' : item.status}</span>
                  <button type="button" onClick={() => takeDown(item)} className="text-xs text-red-700 underline">Take it down</button>
                </div>
                {item.visibility === 'people' && item.people.length > 0 && <p className="text-xs text-slate-600">With {item.people.map((p) => p.name).join(', ')}</p>}
                {item.linkKey && <p className="text-xs text-slate-600 break-all">Link: <code className="font-mono">{agentLinkFor(origin, item.linkKey)}</code></p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {sharing && (
        <p className="rounded-lg bg-indigo-50 p-3 text-sm text-slate-800">
          <Link href="/agents/community" className="font-medium underline">Community agents</Link>: agents other people built
          and shared. Try one on your plan to see it the way they see things, or add it to yours.
        </p>
      )}

      {!editing && (
        <section aria-labelledby="starters-heading" className="space-y-3">
          <h2 id="starters-heading" className="text-lg font-semibold text-slate-900">Start from one of ours</h2>
          <p className="text-sm text-slate-600">Starters written by the Autinerary team. Change anything before you save it.</p>
          <ul className="grid gap-3 sm:grid-cols-2">
            {STARTERS.map((s) => (
              <li key={s.id} className="rounded-xl border border-slate-200 p-3 space-y-2">
                <p data-no-i18n="true" className="font-medium text-slate-900">{s.name}</p>
                <p className="text-sm text-slate-700">{s.purpose}</p>
                <button type="button" onClick={() => setEditing(agentFromStarter(s))} className="text-sm text-cyan-700 underline">Start from this</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="text-xs text-slate-500">
        Agents write with AI, from your instructions. They can be wrong, and they are not medical or clinical advice.
      </p>
    </div>
  )
}
