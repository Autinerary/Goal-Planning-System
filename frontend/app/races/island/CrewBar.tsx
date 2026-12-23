'use client'

/** A keyboard-accessible way to talk to the same robots as on the map and in 3D. */
import { Check, Pause, Zap } from 'lucide-react'
import { ISLAND_AGENTS, STATUS_WORDS, agentLabel, type AgentNote } from '@/lib/island/agents'
import type { AgentPower } from '@/lib/island/agentPower'
import RobotPortrait from './RobotPortrait'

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

export default function CrewBar({ notes, selected, onMeet }: {
  notes: AgentNote[]
  selected: number | null
  onMeet: (agent: number) => void
}) {
  return (
    <div className="isl-crew" role="group" aria-label="Talk to your island crew">
      {ISLAND_AGENTS.map((a, i) => {
        const note = notes[i]
        return (
          <button key={a.key} type="button" className="isl-crew-chip" data-crew={a.key} data-status={note?.status}
            aria-pressed={selected === i} aria-label={agentLabel(i, note)} title={`Talk to ${a.name}`}
            onClick={() => onMeet(i)} style={{ ['--paint' as string]: a.paint }}>
            <span className="isl-crew-face"><RobotPortrait agent={i} size={34} /><StatusBadge status={note?.status} /></span>
            <span className="isl-crew-words">
              <b>{a.name}</b>
              {note && <span className="isl-crew-line">{STATUS_WORDS[note.status]}</span>}
            </span>
          </button>
        )
      })}
    </div>
  )
}
