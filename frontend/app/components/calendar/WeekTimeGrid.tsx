'use client'

import { useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { format, isSameDay, isToday } from 'date-fns'
import {
  layoutDayColumn, minutesToTime, occurrencesInRange, toISODate, weekDays,
  type CalendarTask, type Occurrence,
} from '@/lib/calendarModel'

const PX_PER_MINUTE = 0.9
const SNAP_MINUTES = 15
/** A block is at least 24 px tall (WCAG 2.5.8), so lanes are worked out at that length too. */
const MIN_BLOCK_MINUTES = Math.ceil(24 / PX_PER_MINUTE)

interface WeekTimeGridProps {
  tasks: CalendarTask[]
  anchorDate: Date
  /** Hours shown. Outside this range events are still reachable via Day view. */
  startHour?: number
  endHour?: number
  /** fromDateISO: the date of the occurrence moved, so one week of a weekly task can move on its own. */
  onMove?: (taskId: string, newDateISO: string, newTime: string, fromDateISO?: string) => void
  onSelect?: (task: CalendarTask) => void
  renderDayIdentity?: (date: Date) => ReactNode
  /** 7 for the week of anchorDate, 1 for anchorDate alone (the Day view). */
  dayCount?: 1 | 7
}

/**
 * Google-Calendar-style week grid: real dates across the top, hours down the
 * side, and every task drawn as a block positioned and sized by its actual
 * start time and duration.
 *
 * This is only possible now that tasks carry real dates and a numeric
 * duration — the old model had a weekday name and a display string like
 * "1 hr", which cannot place or size anything.
 *
 * Recurring tasks (the weekly template the agents generate) still appear on
 * every matching weekday, and are marked so it's clear they repeat rather
 * than being a one-off someone scheduled.
 */
export default function WeekTimeGrid({
  tasks,
  anchorDate,
  startHour = 6,
  endHour = 23,
  onMove,
  onSelect,
  renderDayIdentity,
  dayCount = 7,
}: WeekTimeGridProps) {
  const days = useMemo(
    () => (dayCount === 1 ? [new Date(anchorDate.getFullYear(), anchorDate.getMonth(), anchorDate.getDate())] : weekDays(anchorDate)),
    [anchorDate, dayCount],
  )
  const n = days.length
  const gridStartMin = startHour * 60
  const gridEndMin = endHour * 60
  const gridHeight = (gridEndMin - gridStartMin) * PX_PER_MINUTE

  const occurrences = useMemo(
    () => occurrencesInRange(tasks, days[0], days[days.length - 1]),
    [tasks, days]
  )

  // The occurrence being moved: by pointer, or by keyboard (arrow keys, then
  // Enter). Keyed by task AND date, so dragging one week of a weekly task
  // moves that block only, not every copy of it on screen.
  const [drag, setDrag] = useState<{
    key: string
    taskId: string
    fromISO: string
    fromDayIndex: number
    fromMinutes: number
    dayIndex: number
    startMinutes: number
    keyboard?: boolean
  } | null>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  // Said to screen readers while a block is moved with the keyboard.
  const [announcement, setAnnouncement] = useState('')
  const hintId = useId()

  // Where the pointer went down, and whether it has travelled far enough to
  // count as a drag. Without this a plain click fires onMove with the block's
  // CURRENT position — a pointless write that also silently converts a
  // recurring agent task into a dated one just by clicking it.
  const pressRef = useRef<{ x: number; y: number; moved: boolean; task: CalendarTask } | null>(null)
  // When a pointer last went down on a block. The click that follows a press is the pointer's, already handled on
  // release; any other click (Enter or Space, or a screen reader's) opens the block.
  const lastPress = useRef(0)

  const hours = Array.from({ length: endHour - startHour }, (_, i) => startHour + i)
  const occKey = (occ: Occurrence) => `${occ.task.id}-${toISODate(occ.date)}`
  const startFor = (occ: Occurrence, dayIndex: number, keyboard = false) => ({
    key: occKey(occ),
    taskId: occ.task.id,
    fromISO: toISODate(occ.date),
    fromDayIndex: dayIndex,
    fromMinutes: occ.startMinutes,
    dayIndex,
    startMinutes: occ.startMinutes,
    keyboard,
  })
  // Saves a move, unless it ended where it started.
  const commit = (d: NonNullable<typeof drag>) => {
    if (d.dayIndex === d.fromDayIndex && d.startMinutes === d.fromMinutes) return false
    onMove?.(d.taskId, toISODate(days[d.dayIndex]), minutesToTime(d.startMinutes), d.fromISO)
    return true
  }

  const beginDrag = (e: React.PointerEvent, occ: Occurrence, dayIndex: number) => {
    // Capture on the element receiving the events, or pointerup never fires
    // and the block is left stranded mid-drag.
    e.currentTarget.setPointerCapture(e.pointerId)
    lastPress.current = Date.now()
    pressRef.current = { x: e.clientX, y: e.clientY, moved: false, task: occ.task }
    if (onMove) {
      setDrag(startFor(occ, dayIndex))
    }
  }

  // Time Blocks with the keyboard (bug audit, 17 November 2026: only a mouse
  // or a finger could use them). Enter opens a block; the arrow keys move it a
  // day or 15 minutes at a time, then Enter saves the move and Escape cancels.
  const onBlockKey = (e: React.KeyboardEvent, occ: Occurrence, dayIndex: number) => {
    if (!onMove) return
    const moving = drag?.keyboard && drag.key === occKey(occ) ? drag : null
    const step: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -SNAP_MINUTES], ArrowDown: [0, SNAP_MINUTES] }
    if (Object.prototype.hasOwnProperty.call(step, e.key)) {
      e.preventDefault()
      const [dayStep, minutes] = step[e.key]
      const from = moving || startFor(occ, dayIndex, true)
      const next = {
        ...from,
        dayIndex: Math.max(0, Math.min(n - 1, from.dayIndex + dayStep)),
        startMinutes: Math.max(gridStartMin, Math.min(gridEndMin - SNAP_MINUTES, from.startMinutes + minutes)),
      }
      setDrag(next)
      setAnnouncement(`${occ.task.name}: ${format(days[next.dayIndex], 'EEEE d MMMM')}, ${minutesToTime(next.startMinutes)}. Enter to save, Escape to cancel.`)
      return
    }
    if (!moving) return
    if (e.key === 'Enter') {
      e.preventDefault()
      setDrag(null)
      setAnnouncement(commit(moving) ? `Moved to ${format(days[moving.dayIndex], 'EEEE d MMMM')}, ${minutesToTime(moving.startMinutes)}.` : 'Not moved.')
    } else if (e.key === 'Escape') {
      e.preventDefault()
      setDrag(null)
      setAnnouncement('Not moved.')
    }
  }

  const moveDrag = (e: React.PointerEvent) => {
    const press = pressRef.current
    if (!press) return

    // 5px of slop, so a slightly shaky tap still opens the task rather than
    // nudging it a few minutes and saving.
    if (!press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 5) {
      press.moved = true
    }
    if (!press.moved || !drag || !bodyRef.current) return

    const rect = bodyRef.current.getBoundingClientRect()
    const colWidth = rect.width / n

    const rawDay = Math.floor((e.clientX - rect.left) / colWidth)
    const dayIndex = Math.max(0, Math.min(n - 1, rawDay))

    const rawMin = gridStartMin + (e.clientY - rect.top) / PX_PER_MINUTE
    const snapped = Math.round(rawMin / SNAP_MINUTES) * SNAP_MINUTES
    const startMinutes = Math.max(gridStartMin, Math.min(gridEndMin - SNAP_MINUTES, snapped))

    setDrag({ ...drag, dayIndex, startMinutes })
  }

  const endDrag = () => {
    const press = pressRef.current
    pressRef.current = null

    // A press that never travelled is a click: open the task. Only an actual
    // drag writes a new date/time.
    if (press && !press.moved) {
      setDrag(null)
      onSelect?.(press.task)
      return
    }
    if (drag && !drag.keyboard) commit(drag)
    setDrag(null)
  }

  return (
    <div className="max-w-full overflow-x-auto" tabIndex={0} aria-label={n === 1 ? 'Day calendar' : 'Weekly calendar'}>
    <div className={`${n === 1 ? '' : 'min-w-[640px] '}rounded-lg border border-slate-200 bg-white overflow-hidden`}>
      {/* Day headers — real dates, not just weekday names. */}
      <div className="grid border-b border-slate-200" style={{ gridTemplateColumns: `56px repeat(${n}, 1fr)` }}>
        <div className="border-r border-slate-200" />
        {days.map((d) => (
          <div
            key={d.toISOString()}
            className={`px-2 py-2 text-center border-r border-slate-200 last:border-r-0 ${
              isToday(d) ? 'bg-cyan-50' : ''
            }`}
          >
            <div className="text-[0.6875rem] font-semibold text-slate-600 uppercase">{format(d, n === 1 ? 'EEEE' : 'EEE')}</div>
            <div className={`text-lg font-bold ${isToday(d) ? 'text-cyan-700' : 'text-slate-800'}`}>
              {format(d, 'd')}
            </div>
            {renderDayIdentity?.(d)}
          </div>
        ))}
      </div>

      <div className="relative overflow-y-auto" style={{ maxHeight: '60vh' }}>
        <div className="grid" style={{ gridTemplateColumns: `56px repeat(${n}, 1fr)` }}>
          {/* Hour gutter */}
          <div className="border-r border-slate-200">
            {hours.map((h) => (
              <div
                key={h}
                className="text-[0.625rem] text-slate-600 text-right pr-2 -translate-y-1.5"
                style={{ height: 60 * PX_PER_MINUTE }}
              >
                {format(new Date(2000, 0, 1, h), 'h a')}
              </div>
            ))}
          </div>

          {/* The day columns, drawn as one surface so a drag can cross them */}
          <div
            ref={bodyRef}
            className="relative"
            style={{ height: gridHeight, touchAction: 'none', gridColumn: `span ${n} / span ${n}` }}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            {/* Hour lines */}
            {hours.map((h, i) => (
              <div
                key={h}
                className="absolute left-0 right-0 border-t border-slate-100"
                style={{ top: i * 60 * PX_PER_MINUTE }}
              />
            ))}
            {/* Column separators */}
            {Array.from({ length: n - 1 }, (_, i) => (
              <div
                key={i}
                className="absolute top-0 bottom-0 border-r border-slate-100"
                style={{ left: `${((i + 1) / n) * 100}%` }}
              />
            ))}

            {days.map((day, dayIndex) => {
              const dayOccs = occurrences.filter((o) => isSameDay(o.date, day))
              // Laid out at the length drawn, so short tasks sit side by side
              // instead of covering each other.
              const laid = layoutDayColumn(dayOccs.map((o) => ({ ...o, durationMinutes: Math.max(o.durationMinutes, MIN_BLOCK_MINUTES) })))

              return laid.map((occ) => {
                const dragging = drag?.key === occKey(occ)
                const effDay = dragging ? drag!.dayIndex : dayIndex
                const effStart = dragging ? drag!.startMinutes : occ.startMinutes

                const top = (effStart - gridStartMin) * PX_PER_MINUTE
                const height = occ.durationMinutes * PX_PER_MINUTE
                const colPct = 100 / n
                const left = effDay * colPct + (occ.lane / occ.lanes) * colPct
                const width = colPct / occ.lanes

                return (
                  <button
                    key={`${occ.task.id}-${day.toISOString()}`}
                    type="button"
                    onPointerDown={(e) => beginDrag(e, occ, dayIndex)}
                    // Enter or Space (or a screen reader) opens it; a mouse or
                    // finger opens it on release (endDrag), so its click is skipped.
                    onClick={() => { if (Date.now() - lastPress.current > 1000 && !(dragging && drag?.keyboard)) onSelect?.(occ.task) }}
                    onKeyDown={(e) => onBlockKey(e, occ, dayIndex)}
                    onBlur={() => { if (dragging && drag?.keyboard) { setDrag(null); setAnnouncement('Not moved.') } }}
                    aria-label={`${occ.conflict ? 'No free slot: ' : occ.needsReview ? 'Check time: ' : ''}${occ.task.name}, ${format(days[effDay], 'EEEE d MMMM')}, ${minutesToTime(effStart)}${occ.recurring ? ', every week' : ''}`}
                    aria-describedby={onMove ? hintId : undefined}
                    title={`${occ.task.name} · ${minutesToTime(effStart)}${occ.recurring ? ' · repeats weekly' : ''}${onSelect ? '. Click to open, drag to move' : ''}`}
                    className={`absolute text-left rounded-lg px-1.5 py-1 overflow-hidden border transition-shadow ${
                      dragging ? 'shadow-lg z-20 opacity-90' : 'z-10 hover:shadow-md'
                    } ${
                      occ.task.completed
                        ? 'bg-slate-100 border-slate-300 text-slate-600 line-through'
                        : occ.task.priority === 'high' || occ.task.priority === 'essential'
                        ? 'bg-rose-100 border-rose-300 text-rose-900'
                        : occ.recurring
                        ? 'bg-violet-100 border-violet-300 text-violet-900'
                        : 'bg-cyan-100 border-cyan-300 text-cyan-900'
                    }`}
                    style={{
                      top, height,
                      left: `calc(${left}% + 2px)`,
                      width: `calc(${width}% - 4px)`,
                      cursor: onMove ? 'grab' : 'pointer',
                    }}
                  >
                    <span className="block text-[0.625rem] font-bold leading-tight line-clamp-2">
                      {occ.conflict ? 'Conflict: ' : occ.needsReview ? 'Check time: ' : ''}<span translate="no">{occ.task.name}</span>
                    </span>
                    {height > 34 && (
                      <span className="block text-[0.5625rem]">
                        {minutesToTime(effStart)}{occ.recurring ? ' · weekly' : ''}
                      </span>
                    )}
                  </button>
                )
              })
            })}
          </div>
        </div>
      </div>
    </div>
    {onMove && (
      <p id={hintId} className="sr-only">
        Enter opens it. To move it, use the arrow keys: left and right for the day, up and down for the time. Then Enter saves, and Escape cancels.
      </p>
    )}
    <p aria-live="polite" className="sr-only">{announcement}</p>
    </div>
  )
}
