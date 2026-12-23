'use client'

import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useCrew } from '../crew/Crew'
import CrewChat from '../crew/CrewChat'

export default function AssistantPage() {
  const router = useRouter()
  const crew = useCrew()
  const { supabaseUser, isLoading } = useAuth()
  return (
    <div className="plan-shell crew-station">
      <header className="flex flex-wrap items-center gap-3">
        <button type="button" className="crew-call" onClick={() => router.back()} aria-label="Back"><ArrowLeft aria-hidden="true" /></button>
        <h1 className="plan-title">Talk with the crew</h1>
      </header>
      {crew?.available ? <CrewChat key={crew.scope} crew={crew} full /> : !isLoading && !supabaseUser
        ? <Link className="crew-call" href="/login">Sign in to talk with the crew</Link>
        : <p role="status">Checking your chat settings…</p>}
    </div>
  )
}