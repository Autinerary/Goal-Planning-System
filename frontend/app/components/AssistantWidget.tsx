'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import dynamic from 'next/dynamic'
import { MessageCircle, ListChecks } from 'lucide-react'
import type { AgentKey } from '@/lib/agentInsights'
import { member, Portrait, useCrew, type Crew } from '../crew/Crew'

const CrewChat = dynamic(() => import('../crew/CrewChat'), { ssr: false })
const stations: Record<string, AgentKey> = {
  path: 'path_planning', races: 'path_planning', calendar: 'calendar_optimization',
  milestones: 'tool_recommendation', reflection: 'reflection_analysis', tasks: 'adaptation',
  'recommend-choices': 'tool_recommendation', stats: 'reflection_analysis',
}

function Launcher({ crew, station }: { crew: Crew; station: string }) {
  const [visited, setVisited] = useState(false)
  const id = stations[station] || 'pattern_recognition'
  const bot = member(id)
  const Icon = crew.manual ? ListChecks : MessageCircle
  // Keep in-memory threads mounted when the dialog closes, not before the
  // first visit. No chat code, requests or WebGL needed to draw this button.
  useEffect(() => { if (crew.visit) setVisited(true) }, [crew.visit])
  return <>
    <button type="button" className="crew-launch" data-bot={id} aria-haspopup="dialog" aria-expanded={!!crew.visit}
      aria-label={crew.manual ? 'Planning actions' : `Chat with ${bot.name} and the crew`} onClick={() => crew.open(id)}>
      {crew.plain ? <Icon size={23} aria-hidden="true" /> : <Portrait id={id} size={44} />}
      <span>{crew.manual ? 'Actions' : bot.name}</span>
    </button>
    {(visited || crew.visit) && <CrewChat crew={crew} />}
  </>
}

export default function AssistantWidget() {
  const crew = useCrew()
  const path = usePathname()
  if (!crew?.available || path === '/assistant') return null
  return <Launcher key={crew.scope} crew={crew} station={path.split('/')[1]} />
}