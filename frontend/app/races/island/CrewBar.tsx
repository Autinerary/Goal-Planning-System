'use client'

/**
 * The six agents across the top of the island, like a game's party: each one's robot, what it's doing (done, waiting
 * on you, ready, paused), the model behind it and its power level (lib/island/agentPower.ts: the thinking effort set
 * in Settings > Models). Choosing one opens its card, where the power can be changed.
 */
import { Check, Pause, Zap } from 'lucide-react'
import { ISLAND_AGENTS, STATUS_WORDS, type AgentNote } from '@/lib/island/agents'
import type { AgentPower } from '@/lib/island/agentPower'
import RobotPortrait from './RobotPortrait'

/** The model in a word or two, for the chip. */
export function chipModel(p: AgentPower | undefined): string {
  if (!p) return ''
  if (p.kind === 'embedding') return 'Embeddings'
  if (p.kind === 'rules') return 'No model'
  return p.short
}

export function PowerPips({ power, big = false }: { power: AgentPower | undefined; big?: boolean }) {
  if (!power || power.power === 0) return null
  return (
    <span className="isl-pips" data-big={big || undefined} aria-hidden="true">
      <Zap size={big ? 15 : 11} strokeWidth={2.6} />
      {[1, 2, 3].map((n) => <i key={n} data-on={power.power >= n || undefined} />)}
    </span>
  )
}

export function StatusBadge({ status }: { status: AgentNote['status'] | undefined }) {
  if (status === 'done') return <span className="isl-badge" data-badge="done" aria-hidden="true"><Check size={10} strokeWidth={3.6} /></span>
  if (status === 'waiting') return <span className="isl-badge" data-badge="waiting" aria-hidden="true">!</span>
  if (status === 'paused') return <span className="isl-badge" data-badge="paused" aria-hidden="true"><Pause size={9} strokeWidth={3.6} /></span>
  return null
}

/** What a chip says to a screen reader. */
export function crewLabel(i: number, note: AgentNote | undefined, p: AgentPower | undefined): string {
  const a = ISLAND_AGENTS[i]
  const status = note ? STATUS_WORDS[note.status] : ''
  const model = p ? `Model: ${p.model}${p.maker ? `, ${p.maker}` : ''}.` : ''
  const power = p ? (p.power ? `Power level: ${p.powerWord}.` : `${p.powerWord}.`) : ''
  return [`${a.name}, your ${a.plain} agent.`, status && `${status}.`, model, power].filter(Boolean).join(' ')
}

export default function CrewBar({ notes, powers, selected, onMeet }: {
  notes: AgentNote[]
  powers: AgentPower[]
  selected: number | null
  onMeet: (agent: number) => void
}) {
  return (
    <div className="isl-crew" role="group" aria-label="Your agents: what each is doing, its model and its power level">
      {ISLAND_AGENTS.map((a, i) => {
        const note = notes[i]
        const p = powers[i]
        return (
          <button key={a.key} type="button" className="isl-crew-chip" data-crew={a.key} data-status={note?.status}
            aria-pressed={selected === i} aria-label={crewLabel(i, note, p)} title={`${a.name}: ${p?.model ?? ''}${p?.power ? ` · power ${p.powerWord}` : ''}`}
            onClick={() => onMeet(i)} style={{ ['--paint' as string]: a.paint }}>
            <span className="isl-crew-face"><RobotPortrait agent={i} size={34} /><StatusBadge status={note?.status} /></span>
            <span className="isl-crew-words">
              <b>{a.name}</b>
              <span className="isl-crew-line"><span className="isl-crew-model">{chipModel(p)}</span><PowerPips power={p} /></span>
            </span>
            {/* On a narrow bar only the robot and its power show (the words are still read out). */}
            <PowerPips power={p} />
          </button>
        )
      })}
    </div>
  )
}
