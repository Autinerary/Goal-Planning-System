'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, GitCompare, Trash2, Target, X } from 'lucide-react'
import {
  loadSnapshots,
  deleteSnapshot,
  snapshotOverallProgress,
  type PathSnapshot,
} from '@/lib/pathSnapshots'
import { listServerPaths, fetchServerPath } from '@/lib/serverPaths'
import { useAuth } from '../../context/AuthContext'

// Saved snapshots and server plans both use zero for missing progress. Unlike
// a live count of completed steps, those zeros cannot support a comparison.
const recorded = (value: number) => Number.isFinite(value) && value > 0 && value <= 100

function averageProgress(path: PathSnapshot | null) {
  if (!path?.data.races.length || !path.data.races.every(r => recorded(r.progress))) return null
  return snapshotOverallProgress(path)
}

export default function ComparePathsPage() {
  const router = useRouter()
  const { supabaseUser } = useAuth()
  const [snapshots, setSnapshots] = useState<PathSnapshot[]>([])
  const [leftId, setLeftId] = useState<string>('')
  const [rightId, setRightId] = useState<string>('')

  useEffect(() => {
    const loadLocal = () => {
      const snaps = loadSnapshots()
      setSnapshots((prev) => {
        // Keep any server-loaded snapshots (prefixed 'server:') already present.
        const serverOnes = prev.filter((s) => s.id.startsWith('server:'))
        const merged = [...serverOnes, ...snaps]
        setLeftId((p) => p || merged[0]?.id || '')
        setRightId((p) => p || merged[1]?.id || '')
        return merged
      })
    }
    loadLocal()
    window.addEventListener('autinerary:snapshots', loadLocal)
    return () => window.removeEventListener('autinerary:snapshots', loadLocal)
  }, [])

  // Pull the user's server-saved paths so they show up cross-device.
  useEffect(() => {
    if (!supabaseUser?.id) return
    let cancelled = false
    ;(async () => {
      const summaries = await listServerPaths(supabaseUser.id)
      const full = await Promise.all(
        summaries.map(async (s) => {
          const payload = await fetchServerPath(s.pathId)
          if (!payload) return null
          const snap: PathSnapshot = {
            id: `server:${s.pathId}`,
            name: s.label + (s.isActive ? ' (active)' : ''),
            createdAt: s.generatedAt || '',
            data: {
              ultimateDream: payload.userProfile?.ultimateDream,
              races: (payload.races || []).map((r: any) => ({
                id: r.id,
                name: r.name || r.goal,
                progress: r.progress ?? 0,
                category: r.category,
              })),
              milestones: payload.milestones || [],
              goals: payload.userProfile?.goals || [],
            },
          }
          return snap
        })
      )
      if (cancelled) return
      const serverSnaps = full.filter(Boolean) as PathSnapshot[]
      setSnapshots((prev) => {
        const localOnes = prev.filter((s) => !s.id.startsWith('server:'))
        const merged = [...serverSnaps, ...localOnes]
        setLeftId((p) => p || merged[0]?.id || '')
        setRightId((p) => p || merged[1]?.id || '')
        return merged
      })
    })()
    return () => { cancelled = true }
  }, [supabaseUser?.id])

  const left = snapshots.find((s) => s.id === leftId) || null
  const right = snapshots.find((s) => s.id === rightId) || null
  const leftProgress = averageProgress(left)
  const rightProgress = averageProgress(right)

  const handleDelete = (id: string) => {
    // Server paths are managed from the Path switcher, not deleted here — just
    // hide from this comparison. Local snapshots are removed from storage.
    if (!id.startsWith('server:')) {
      deleteSnapshot(id)
    }
    setSnapshots((prev) => {
      const remaining = prev.filter((s) => s.id !== id)
      if (leftId === id) setLeftId(remaining[0]?.id || '')
      if (rightId === id) setRightId(remaining[1]?.id || remaining[0]?.id || '')
      return remaining
    })
  }

  return (
    <div className="plan-shell min-h-screen pb-10 pt-5 sm:pt-7">
      <header className="flex items-center gap-3">
        <button onClick={() => router.back()} aria-label="Back" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-slate-300 bg-white hover:border-indigo-500"><ArrowLeft size={20} aria-hidden="true" /></button>
        <h1 className="plan-title">Compare paths</h1>
      </header>

      <div className="py-4">
        <p className="mb-6 max-w-prose text-slate-700">
          Choose two paths to compare goals and recorded progress. Snapshots are kept on this device.
        </p>

        {snapshots.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
            <GitCompare className="w-12 h-12 mx-auto mb-4 text-slate-300" />
            <p className="text-slate-700 font-medium mb-1">No saved paths yet</p>
            <p className="text-sm text-slate-500 mb-4">
              On your path, choose <strong>More</strong>, then <strong>Save snapshot</strong> to keep a version here.
            </p>
            <button onClick={() => router.push('/path')} className="plan-action">
              Go to Path
            </button>
          </div>
        ) : (
          <>
            {/* Selectors */}
            <div className="mb-4 grid gap-4 sm:grid-cols-2">
              <PathSelect label="Path A" value={leftId} onChange={setLeftId} snapshots={snapshots} />
              <PathSelect label="Path B" value={rightId} onChange={setRightId} snapshots={snapshots} />
            </div>

            {/* Side-by-side */}
            <div className="grid gap-4 sm:grid-cols-2">
              <SnapshotColumn snapshot={left} overall={leftProgress} onDelete={handleDelete} />
              <SnapshotColumn snapshot={right} overall={rightProgress} onDelete={handleDelete} />
            </div>

            {/* Quick verdict */}
            {left && right && left.id !== right.id && leftProgress !== null && rightProgress !== null && (
              <div className="mt-5 rounded-xl bg-indigo-50 p-4 text-indigo-950">
                <strong>At a glance: </strong>
                {leftProgress === rightProgress
                  ? 'Both paths have the same average goal progress.'
                  : `${leftProgress > rightProgress ? left.name : right.name} has higher average goal progress.`}{' '}
                {left.data.races.length !== right.data.races.length &&
                  `${left.data.races.length > right.data.races.length ? left.name : right.name} has more goals.`}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

function PathSelect({ label, value, onChange, snapshots }: {
  label: string
  value: string
  onChange: (id: string) => void
  snapshots: PathSnapshot[]
}) {
  return (
    <label className="block min-w-0">
      <span className="text-sm font-bold text-slate-700">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 min-h-[44px] w-full min-w-0 truncate rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-800"
      >
        <option value="">Choose a path</option>
        {snapshots.map((s) => (
          <option data-no-i18n="true" key={s.id} value={s.id}>{s.name}</option>
        ))}
      </select>
    </label>
  )
}

function SnapshotColumn({ snapshot, onDelete, overall }: {
  snapshot: PathSnapshot | null
  onDelete: (id: string) => void
  overall: number | null
}) {
  if (!snapshot) {
    return (
      <div className="bg-white/60 border border-dashed border-slate-300 rounded-2xl p-6 text-center text-sm text-slate-600 flex items-center justify-center min-h-[200px]">
        Select a path to compare
      </div>
    )
  }
  const server = snapshot.id.startsWith('server:')
  const action = server ? 'Hide from comparison' : 'Delete snapshot'
  const Icon = server ? X : Trash2
  const created = Date.parse(snapshot.createdAt)

  return (
    <section className="surface min-w-0 rounded-2xl p-5 sm:p-6">
      <div className="mb-4 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 data-no-i18n="true" className="text-lg font-bold leading-tight">{snapshot.name}</h2>
          <p className="mt-1 text-sm text-slate-600">
            {server ? 'Saved path' : 'Snapshot on this device'}
            {Number.isFinite(created) && ` · ${new Date(created).toLocaleDateString()}`}
          </p>
        </div>
        <button type="button" onClick={() => onDelete(snapshot.id)} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-slate-700 hover:bg-slate-100" title={action} aria-label={`${action}: ${snapshot.name}`}>
          <Icon size={18} aria-hidden="true" />
        </button>
      </div>

      {snapshot.data.ultimateDream && (
        <p className="mb-4 rounded-lg bg-indigo-50 px-3 py-2 text-indigo-950">{snapshot.data.ultimateDream}</p>
      )}

      {overall !== null && (
        <div className="mb-4">
          <div className="mb-2 flex flex-wrap justify-between gap-x-2 text-sm font-bold">
            <span>Average goal progress</span>
            <span>{overall}%</span>
          </div>
          <progress className="block h-2 w-full" value={overall} max={100} aria-label={`Average goal progress: ${snapshot.name}`} />
        </div>
      )}
      <h3 className="flex items-center gap-2 font-bold">
        <Target size={17} className="text-indigo-700" aria-hidden="true" /> Goals
      </h3>
      {snapshot.data.races.length === 0 && <p className="mt-2 text-slate-600">No goals listed.</p>}
      <ul className="divide-y divide-slate-200">
        {snapshot.data.races.map((r, i) => (
          <li key={r.id || i} className="py-3">
            <div className="flex items-baseline justify-between gap-3 text-slate-800">
              <span data-no-i18n="true">{r.name}</span>
              {recorded(r.progress) && <strong className="shrink-0 text-sm tabular-nums">{r.progress}%</strong>}
            </div>
            {recorded(r.progress) && <progress className="mt-2 block h-2 w-full" value={r.progress} max={100} data-no-i18n="true" aria-label={r.name} />}
          </li>
        ))}
      </ul>
    </section>
  )
}
