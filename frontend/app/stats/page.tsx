'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Activity, ArrowLeft } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import LifeStatsCard from '../components/LifeStatsCard'

export default function StatsBreakdownPage() {
  const router = useRouter()
  const { supabaseUser } = useAuth()
  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-emerald-50/40">
      <header className="sticky z-40 border-b border-slate-200 px-4 py-2 surface-chrome" style={{ top: 'var(--nav-h, 0px)' }}>
        <div className="flex items-center gap-3 max-w-3xl mx-auto">
          <button onClick={() => router.back()} aria-label="Back" className="p-1 rounded-lg hover:bg-slate-100 text-slate-700"><ArrowLeft className="w-5 h-5" aria-hidden="true" /></button>
          <h1 className="text-lg font-bold text-slate-900 flex items-center gap-2"><Activity className="w-5 h-5 text-indigo-600" aria-hidden="true" />Life Stats</h1>
        </div>
      </header>
      <main className="max-w-3xl mx-auto px-4 py-6">
        {supabaseUser ? <LifeStatsCard key={supabaseUser.id} owner={supabaseUser.id} calendar /> : (
          <p className="rounded-xl bg-white p-4"><Link href="/login" className="font-semibold underline">Sign in</Link> to see your activity and mood calendar.</p>
        )}
      </main>
    </div>
  )
}