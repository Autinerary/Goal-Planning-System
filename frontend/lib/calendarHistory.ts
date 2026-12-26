'use client'

import { useEffect, useRef, useState } from 'react'
import { validTaskId } from './taskDay'

export interface EditableCalendarTask {
  id: string
  name: string
  day: string
  time: string
  duration: string
  priority: string
  from?: string
  scheduledDate?: string | null
  durationMinutes?: number | null
  scenario?: string | null
  completed?: boolean
  completedAt?: string | null
}

export async function syncCalendarChange(before: EditableCalendarTask[], after: EditableCalendarTask[], request: typeof fetch = fetch, owner?: string, signal?: AbortSignal) {
  const previous = new Map(before.map(task => [task.id, task]))
  const next = new Map(after.map(task => [task.id, task]))
  const write = async (id: string, task?: EditableCalendarTask) => {
    const response = await request(task ? '/api/me/calendar' : `/api/me/calendar?client_id=${encodeURIComponent(id)}`, {
      method: task ? 'POST' : 'DELETE', credentials: 'include', headers: { 'Content-Type': 'application/json', ...(owner && { 'x-hurtle-owner': owner }) },
      ...(task ? { body: JSON.stringify({ client_id: task.id, name: task.name, day: task.day, time: task.time, duration: task.duration, priority: task.priority, source: task.from, scenario: task.scenario, scheduled_date: task.scheduledDate ?? null, duration_minutes: task.durationMinutes, completed: task.completed, completed_at: task.completedAt }) } : {}),
    })
    if (!response.ok) throw new Error('Calendar change could not be saved.')
    const receipt = await response.json()
    if ((owner && receipt?.owner !== owner) || (task ? receipt?.task?.client_id !== id ||
        (typeof task.completed === 'boolean' && receipt.task.completed !== task.completed) ||
        (owner && (receipt.task.scheduled_date !== (task.scheduledDate ?? null) || receipt.task.day !== task.day || receipt.task.time !== task.time))
      : receipt?.deleted !== true || (owner && receipt.client_id !== id))) {
      throw new Error('Calendar change not confirmed. Reload before trying again.')
    }
  }
  const changed = [...new Set([...previous.keys(), ...next.keys()])].filter(id => JSON.stringify(previous.get(id)) !== JSON.stringify(next.get(id)))
  // A tick (including undo/redo) must never upsert a deleted appointment or
  // overwrite its time. A task just added here may not yet have a false flag.
  if (owner && changed.length === 1) {
    const id = changed[0]
    const from = previous.get(id), to = next.get(id)
    const fields = (task: EditableCalendarTask) => JSON.stringify({ ...task, completed: undefined, completedAt: undefined })
    if (from && to && !!from.completed !== !!to.completed && fields(from) === fields(to)) {
      return writeCompletion(owner, id, !!to.completed, request, signal)
    }
  }
  const applied: string[] = []
  try {
    for (const id of changed) { await write(id, next.get(id)); applied.push(id) }
  } catch (error) {
    const rollback = await Promise.allSettled(applied.reverse().map(id => write(id, previous.get(id))))
    if (rollback.some(result => result.status === 'rejected')) throw new Error('Some changes may have been saved. Reload the calendar before trying again.')
    throw error
  }
}

export const CALENDAR_PROGRESS_CHANGED = 'hurtle:calendar-progress-changed'

/** A failed lookup cannot safely fall through to the repeating task writer. */
export async function readCalendarTask(owner: string, id: string, signal?: AbortSignal) {
  const response = await fetch('/api/me/calendar', { cache: 'no-store', credentials: 'include', signal })
  const data = response.ok && await response.json()
  if (!owner || data?.owner !== owner || !Array.isArray(data.tasks) || data.tasks.some((t: any) => !validTaskId(t?.client_id))) {
    throw new Error('Calendar unavailable')
  }
  const row = data.tasks.find((t: any) => t.client_id === id)
  if (!row) return null
  if (typeof row.completed !== 'boolean' || typeof row.name !== 'string') throw new Error('Invalid task')
  return { completed: row.completed as boolean, name: row.name as string }
}

async function writeCompletion(owner: string, id: string, completed: boolean, request: typeof fetch, signal?: AbortSignal) {
  if (!owner || !validTaskId(id)) throw new Error('Invalid task')
  const response = await request(`/api/me/calendar/${encodeURIComponent(id)}`, {
    method: 'PATCH', credentials: 'include', signal, headers: { 'Content-Type': 'application/json', 'x-hurtle-owner': owner },
    body: JSON.stringify({ completed }),
  })
  const saved = response.ok && await response.json()
  const at = saved?.task?.completed_at
  if (signal?.aborted || saved?.owner !== owner || saved.ok !== true || typeof saved.changed !== 'boolean' ||
      saved.task?.client_id !== id || saved.task.completed !== completed ||
      (completed && (saved.changed || at !== null) ? typeof at !== 'string' || !Number.isFinite(Date.parse(at)) : at !== null)) {
    throw new Error('Save not confirmed')
  }
  return { id, completed, completedAt: at as string | null, changed: saved.changed as boolean }
}

export async function setCalendarCompletion(owner: string, id: string, completed: boolean, signal?: AbortSignal) {
  const saved = await writeCompletion(owner, id, completed, fetch, signal)
  window.dispatchEvent(new Event(CALENDAR_PROGRESS_CHANGED))
  return saved.changed
}

/** Keep the last verified garden on a transient error, never across accounts. */
export function useCalendarCompletions(owner: string, enabled: boolean) {
  const [snapshot, setSnapshot] = useState<{ owner: string; ids: Set<string> | null; failed: boolean }>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!enabled || !owner) { setSnapshot(undefined); return }
    let epoch = 0
    const read = async () => {
      const run = ++epoch
      try {
        const response = await fetch('/api/me/calendar?completed=1', { cache: 'no-store', credentials: 'include' })
        const data = response.ok && await response.json()
        if (data?.owner !== owner || !Array.isArray(data.ids) || !data.ids.every(validTaskId)) throw new Error('Invalid calendar')
        if (run === epoch) setSnapshot({ owner, ids: new Set(data.ids), failed: false })
      } catch {
        if (run === epoch) setSnapshot(last => ({ owner, ids: last?.owner === owner ? last.ids : null, failed: true }))
      }
    }
    const visible = () => { if (!document.hidden) void read() }
    void read()
    window.addEventListener(CALENDAR_PROGRESS_CHANGED, read)
    window.addEventListener('focus', visible)
    document.addEventListener('visibilitychange', visible)
    return () => {
      epoch++
      window.removeEventListener(CALENDAR_PROGRESS_CHANGED, read)
      window.removeEventListener('focus', visible)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [enabled, owner, attempt])
  const current = enabled && snapshot?.owner === owner ? snapshot : undefined
  return { ids: current?.ids ?? null, failed: !!current?.failed, retry: () => retry(n => n + 1) }
}

// An addition from the crew belongs in every undo snapshot, not just the
// current week. Otherwise undoing an unrelated drag would delete that task.
const calendarListeners = new Set<(owner: string, task: EditableCalendarTask) => void>()
export function calendarTaskSaved(owner: string, task: EditableCalendarTask) {
  calendarListeners.forEach(receive => receive(owner, task))
}

export function useCalendarHistory(userId?: string, authLoading = false) {
  const [tasks, setTasks] = useState<EditableCalendarTask[]>([])
  const [past, setPast] = useState<EditableCalendarTask[][]>([])
  const [future, setFuture] = useState<EditableCalendarTask[][]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  const locked = useRef(false)
  const generation = useRef(0)
  const pending = useRef<AbortController>()
  const owner = useRef<string>()
  const additions = useRef<EditableCalendarTask[]>([])
  const storageKey = `calendarAddedTasks:${userId || 'guest'}`
  const mergeAdditions = () => {
    const incoming = additions.current.splice(0)
    if (!incoming.length) return
    const merge = (items: EditableCalendarTask[]) => [...items.filter(item => !incoming.some(t => t.id === item.id)), ...incoming]
    setTasks(merge)
    setPast(snapshots => snapshots.map(merge))
    setFuture(snapshots => snapshots.map(merge))
  }
  useEffect(() => {
    const current = ++generation.current
    owner.current = storageKey
    additions.current = []
    setReady(false)
    setTasks([])
    setPast([])
    setFuture([])
    setError('')
    locked.current = false
    setBusy(false)
    if (authLoading) return
    let loading = true
    const receive = (owner: string, task: EditableCalendarTask) => {
      if (owner !== userId) return
      additions.current = [...additions.current.filter(t => t.id !== task.id), task]
      if (!locked.current && !loading) mergeAdditions()
    }
    calendarListeners.add(receive)
    const load = async () => {
      try {
        let loaded: EditableCalendarTask[]
        if (userId) {
          const response = await fetch('/api/me/calendar', { cache: 'no-store', credentials: 'include' })
          if (!response.ok) throw new Error('Could not load your calendar. Reload before making changes.')
          const data = await response.json()
          if (data?.owner !== userId || !Array.isArray(data.tasks) || data.tasks.some((task: any) => !validTaskId(task?.client_id))) throw new Error('Calendar response was invalid. Reload before making changes.')
          loaded = data.tasks.map((task: any) => ({ id: task.client_id, name: task.name, day: task.day, time: task.time, duration: task.duration, priority: task.priority, from: task.source, scheduledDate: task.scheduled_date, durationMinutes: task.duration_minutes, scenario: task.scenario, completed: task.completed, completedAt: task.completed_at }))
        } else {
          const saved = JSON.parse(localStorage.getItem(storageKey) || '[]')
          loaded = Array.isArray(saved) ? saved : []
        }
        if (generation.current !== current) return
        setTasks(loaded)
        loading = false
        mergeAdditions()
        setReady(true)
      } catch (failure) {
        if (generation.current !== current) return
        // We can display individually confirmed additions even if we don't
        // have the rest of the calendar. Don't enable edits to a partial list.
        loading = false
        mergeAdditions()
        setError(failure instanceof Error ? failure.message : 'Calendar could not be loaded.')
      }
    }
    void load()
    return () => {
      generation.current += 1
      pending.current?.abort()
      calendarListeners.delete(receive)
    }
  }, [userId, authLoading, storageKey])
  const commit = async (next: EditableCalendarTask[], direction: 'edit' | 'undo' | 'redo' = 'edit') => {
    if (!ready || authLoading || owner.current !== storageKey || locked.current) {
      setError(locked.current ? 'A calendar change is still saving. Please try again when it finishes.' : 'Wait for your calendar to load before making changes.')
      return null
    }
    const current = generation.current
    const controller = new AbortController()
    pending.current = controller
    locked.current = true
    setBusy(true)
    setError('')
    try {
      const tick = userId ? await syncCalendarChange(tasks, next, fetch, userId, controller.signal) : undefined
      if (generation.current !== current) return null
      if (tick) next = next.map(task => task.id === tick.id ? { ...task, completed: tick.completed, completedAt: tick.completedAt } : task)
      // Guest storage is the only copy. A failed write isn't a successful edit.
      if (!userId) localStorage.setItem(storageKey, JSON.stringify(next))
      if (direction === 'undo') { setPast(past.slice(0, -1)); setFuture([...future, tasks]) }
      else if (direction === 'redo') { setFuture(future.slice(0, -1)); setPast([...past, tasks].slice(-30)) }
      else { setPast([...past, tasks].slice(-30)); setFuture([]) }
      setTasks(next)
      if (userId) {
        try { localStorage.setItem(storageKey, JSON.stringify(next)) } catch {}
        window.dispatchEvent(new Event(CALENDAR_PROGRESS_CHANGED))
      }
      return { tick }
    } catch (failure) { if (generation.current === current) setError(failure instanceof Error ? failure.message : 'Calendar change failed.'); return null }
    finally { if (generation.current === current) { pending.current = undefined; locked.current = false; mergeAdditions(); setBusy(false) } }
  }
  const change = async (next: EditableCalendarTask[], direction: 'edit' | 'undo' | 'redo' = 'edit') => !!await commit(next, direction)
  const complete = async (id: string, completed: boolean): Promise<'saved' | 'unchanged' | 'failed'> => {
    const task = tasks.find(t => t.id === id)
    if (!task || !validTaskId(id)) return 'failed'
    if (!!task.completed === completed) return 'unchanged'
    const completedAt = completed && !userId ? new Date().toISOString() : null
    const result = await commit(tasks.map(t => t === task ? { ...t, completed, completedAt } : t))
    if (!result) return 'failed'
    // Local-only edits don't contribute to an account's island.
    return result.tick?.changed ? 'saved' : 'unchanged'
  }
  const current = !authLoading && owner.current === storageKey
  return { tasks: current ? tasks : [], change, complete, ready: current && ready, busy: !current || busy || !ready, error: current ? error : '', canUndo: current && past.length > 0, canRedo: current && future.length > 0,
    undo: () => past.length && change(past[past.length - 1], 'undo'), redo: () => future.length && change(future[future.length - 1], 'redo') }
}