'use client'

import { useState, useEffect, useRef, Suspense } from 'react'
import { noAiOn } from '@/lib/noAi'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { Zap, Battery, BatteryLow, X, Check, Calendar, ArrowLeft, Download, Upload, Settings2 } from 'lucide-react'
import AgentInsightsBanner from '../components/AgentInsightsBanner'
import ScheduleFeedback from '../components/ScheduleFeedback'
import { useAgentPath } from '../context/AgentPathContext'
import { useAuth } from '../context/AuthContext'
import { buildIcs, downloadIcs, parseIcs } from '../../lib/ics'
import { readCompletedProgress, type ProgressMilestone } from '../../lib/raceProgress'
import { bucketsFrom, suggestedStartHour } from '@/lib/patterns'
import TimingReview from '../components/calendar/TimingReview'
import { cleanEdits, toolsFromRecs, visibleTools } from '@/lib/milestoneTools'
import { CrewButton, useProgressRevision } from '../crew/Crew'
import { playTaskCompleteSound } from '../../lib/taskSound'
import WeatherLayer from '../components/calendar/WeatherLayer'
import DayCards from '../components/calendar/DayCards'
import GardenReceipt, { useGardenReceipt } from '../components/GardenReceipt'
import { useTaskPresentation } from '../components/TaskCompanions'
import Analysis from '../components/calendar/Analysis'
import { forecastOn, useForecast } from '../components/calendar/useForecast'
import { ENERGY_LABEL, dateKey, energyForKind, paceForKind, recordEnergy, setDayTheme, themeOfKind, type DayTheme } from '@/lib/dayTheme'
import PhotoScheduleImport from '../components/PhotoScheduleImport'
import WeekTimeGrid from '../components/calendar/WeekTimeGrid'
import MonthGrid from '../components/calendar/MonthGrid'
import GamificationSettings, { useGamification } from '../components/GamificationSettings'
import { animalForDay, themeForDate, ANIMAL_COLORS, WEEKDAYS, type GamificationPreferences } from '@/lib/gamification'
import { minutesToTime, movedOccurrenceId, occurrencesInRange, oneTimeWhen, parseDurationString, planTiming, startHour, weekDays, weekdayOfISO, type CalendarTask as DatedTask } from '@/lib/calendarModel'
import { addDays, addMonths, format as fmtDate } from 'date-fns'
import { useCalendarHistory } from '@/lib/calendarHistory'
import { Undo2, Redo2, ListChecks, Clock, BarChart3 } from 'lucide-react'
import { toast } from '../components/Toaster'
import { LOW_ENERGY_TRIED_KEY } from '../components/StarterChecklist'
import { usePreferences } from '../context/usePreferences'
import { loadPreferences } from '@/lib/preferences'
import { doneThisWeek, taskChange, weekKey } from '@/lib/planTaskDone'
import { calendarIdeas } from '@/lib/calendarIdeas'
import { validTaskId, weekdayOf } from '@/lib/taskDay'
// Scenario-specific task data
const scenarioData = {
  worst: {
    description: "Essentials only - for low energy days",
    icon: BatteryLow,
    days: [
      {
        name: 'Monday',
        theme: 'Gentle Start',
        typeOfDay: 'Recovery Day',
        motivation: "Just showing up counts",
        tasks: [
          { id: 'w1', time: '10:00', name: 'One small win', duration: '15 min', priority: 'essential' },
        ]
      },
      {
        name: 'Tuesday',
        theme: 'Minimum Viable',
        typeOfDay: 'Low Energy',
        motivation: "Progress over perfection",
        tasks: [
          { id: 'w2', time: '11:00', name: 'Essential task only', duration: '20 min', priority: 'essential' },
        ]
      },
      {
        name: 'Wednesday',
        theme: 'Rest & Reset',
        typeOfDay: 'Recovery',
        motivation: "Rest is productive",
        tasks: [
          { id: 'w3', time: '14:00', name: 'Self-care check-in', duration: '10 min', priority: 'essential' },
        ]
      },
      {
        name: 'Thursday',
        theme: 'Gentle Progress',
        typeOfDay: 'Low Energy',
        motivation: "Small steps matter",
        tasks: [
          { id: 'w4', time: '10:00', name: 'Quick review', duration: '15 min', priority: 'essential' },
        ]
      },
      {
        name: 'Friday',
        theme: 'Soft Close',
        typeOfDay: 'Wind Down',
        motivation: "You made it through",
        tasks: [
          { id: 'w5', time: '11:00', name: 'Week reflection', duration: '10 min', priority: 'essential' },
        ]
      },
    ]
  },
  average: {
    description: "Sustainable pace - balanced workload",
    icon: Battery,
    days: [
      {
        name: 'Monday',
        theme: 'Fresh Start',
        typeOfDay: 'Planning Day',
        motivation: "New week, new opportunities",
        tasks: [
          { id: 'a1', time: '9:00', name: 'Week planning session', duration: '30 min', priority: 'high' },
          { id: 'a2', time: '10:00', name: 'Priority task #1', duration: '45 min', priority: 'high' },
          { id: 'a3', time: '14:00', name: 'Review materials', duration: '30 min', priority: 'medium' },
        ]
      },
      {
        name: 'Tuesday',
        theme: 'Deep Work',
        typeOfDay: 'Focus Day',
        motivation: "Channel your focus",
        tasks: [
          { id: 'a4', time: '9:00', name: 'Deep work block', duration: '1 hr', priority: 'high' },
          { id: 'a5', time: '11:00', name: 'Skill practice', duration: '45 min', priority: 'medium' },
          { id: 'a6', time: '15:00', name: 'Light admin', duration: '30 min', priority: 'low' },
        ]
      },
      {
        name: 'Wednesday',
        theme: 'Momentum',
        typeOfDay: 'Progress Day',
        motivation: "Keep the momentum",
        tasks: [
          { id: 'a7', time: '9:00', name: 'Continue project', duration: '1 hr', priority: 'high' },
          { id: 'a8', time: '14:00', name: 'Mid-week check-in', duration: '20 min', priority: 'medium' },
        ]
      },
      {
        name: 'Thursday',
        theme: 'Connection',
        typeOfDay: 'Collaboration Day',
        motivation: "Reach out and connect",
        tasks: [
          { id: 'a9', time: '10:00', name: 'Study group / meeting', duration: '1 hr', priority: 'high' },
          { id: 'a10', time: '14:00', name: 'Follow-up tasks', duration: '30 min', priority: 'medium' },
        ]
      },
      {
        name: 'Friday',
        theme: 'Completion',
        typeOfDay: 'Wrap-up Day',
        motivation: "Finish strong",
        tasks: [
          { id: 'a11', time: '9:00', name: 'Complete open items', duration: '1 hr', priority: 'high' },
          { id: 'a12', time: '14:00', name: 'Week review & celebrate', duration: '30 min', priority: 'medium' },
        ]
      },
    ]
  },
  best: {
    description: "Full schedule - for high energy days",
    icon: Zap,
    days: [
      {
        name: 'Monday',
        theme: 'Power Start',
        typeOfDay: 'High Energy',
        motivation: "Seize the day!",
        tasks: [
          { id: 'b1', time: '8:00', name: 'Morning exercise', duration: '30 min', priority: 'wellness' },
          { id: 'b2', time: '9:00', name: 'Strategic planning', duration: '45 min', priority: 'high' },
          { id: 'b3', time: '10:00', name: 'Priority project work', duration: '1.5 hr', priority: 'high' },
          { id: 'b4', time: '12:00', name: 'Lunch + walk', duration: '45 min', priority: 'wellness' },
          { id: 'b5', time: '14:00', name: 'Skill development', duration: '1 hr', priority: 'growth' },
          { id: 'b6', time: '16:00', name: 'Admin & emails', duration: '30 min', priority: 'medium' },
        ]
      },
      {
        name: 'Tuesday',
        theme: 'Deep Dive',
        typeOfDay: 'Hyperfocus Day',
        motivation: "Dive deep into what matters",
        tasks: [
          { id: 'b7', time: '8:00', name: 'Mindfulness practice', duration: '15 min', priority: 'wellness' },
          { id: 'b8', time: '9:00', name: 'Deep work session 1', duration: '2 hr', priority: 'high' },
          { id: 'b9', time: '11:30', name: 'Movement break', duration: '15 min', priority: 'wellness' },
          { id: 'b10', time: '12:00', name: 'Lunch', duration: '30 min', priority: 'wellness' },
          { id: 'b11', time: '13:00', name: 'Deep work session 2', duration: '1.5 hr', priority: 'high' },
          { id: 'b12', time: '15:00', name: 'Creative project', duration: '1 hr', priority: 'growth' },
          { id: 'b13', time: '16:30', name: 'Review & plan tomorrow', duration: '30 min', priority: 'medium' },
        ]
      },
      {
        name: 'Wednesday',
        theme: 'Full Throttle',
        typeOfDay: 'Peak Performance',
        motivation: "You're unstoppable",
        tasks: [
          { id: 'b14', time: '8:00', name: 'Energizing workout', duration: '45 min', priority: 'wellness' },
          { id: 'b15', time: '9:00', name: 'High-priority deliverable', duration: '2 hr', priority: 'high' },
          { id: 'b16', time: '11:30', name: 'Quick break + snack', duration: '15 min', priority: 'wellness' },
          { id: 'b17', time: '12:00', name: 'Collaboration meeting', duration: '1 hr', priority: 'high' },
          { id: 'b18', time: '14:00', name: 'Action items follow-up', duration: '1 hr', priority: 'high' },
          { id: 'b19', time: '15:30', name: 'Learning new skill', duration: '1 hr', priority: 'growth' },
        ]
      },
      {
        name: 'Thursday',
        theme: 'Connection Day',
        typeOfDay: 'Social + Work',
        motivation: "Connect and create",
        tasks: [
          { id: 'b20', time: '8:00', name: 'Morning routine', duration: '30 min', priority: 'wellness' },
          { id: 'b21', time: '9:00', name: 'Team/study session', duration: '1.5 hr', priority: 'high' },
          { id: 'b22', time: '11:00', name: 'Individual work', duration: '1 hr', priority: 'high' },
          { id: 'b23', time: '12:30', name: 'Lunch with peer/mentor', duration: '1 hr', priority: 'growth' },
          { id: 'b24', time: '14:00', name: 'Project continuation', duration: '1.5 hr', priority: 'high' },
          { id: 'b25', time: '16:00', name: 'Networking/outreach', duration: '30 min', priority: 'growth' },
        ]
      },
      {
        name: 'Friday',
        theme: 'Victory Lap',
        typeOfDay: 'Achievement Day',
        motivation: "Celebrate your wins!",
        tasks: [
          { id: 'b26', time: '8:00', name: 'Light exercise', duration: '30 min', priority: 'wellness' },
          { id: 'b27', time: '9:00', name: 'Complete final items', duration: '1.5 hr', priority: 'high' },
          { id: 'b28', time: '11:00', name: 'Week achievement review', duration: '30 min', priority: 'medium' },
          { id: 'b29', time: '12:00', name: 'Reward lunch', duration: '1 hr', priority: 'wellness' },
          { id: 'b30', time: '14:00', name: 'Creative/fun project', duration: '1 hr', priority: 'growth' },
          { id: 'b31', time: '15:30', name: 'Plan next week', duration: '30 min', priority: 'medium' },
          { id: 'b32', time: '16:30', name: 'Early finish - self-care', duration: 'rest of day', priority: 'wellness' },
        ]
      },
    ]
  }
}

const priorityColors: Record<string, string> = {
  essential: 'bg-red-100 border-red-300',
  high: 'bg-orange-100 border-orange-300',
  medium: 'bg-yellow-100 border-yellow-300',
  low: 'bg-green-100 border-green-300',
  wellness: 'bg-blue-100 border-blue-300',
  growth: 'bg-purple-100 border-purple-300',
}

const ENERGY_KEY = 'autinerary_calendar_energy'
const PERIOD_KEY = 'autinerary_calendar_period'

function CalendarContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  // List View, Time Blocks or Analysis. The Week and Month buttons that sat
  // beside them are gone (Odosa, October 2026): Day, Week and Month under the
  // energy options choose the dates now, for both views. Old links still work.
  const rawView = searchParams.get('view') || 'list'
  const viewType: 'list' | 'timeblock' | 'analysis' = rawView === 'timeblock' || rawView === 'analysis' ? rawView : 'list'
  const comparisonType = searchParams.get('comparison') || 'day' // 'day' or 'week'
  const suggestionParam = searchParams.get('suggestion')
  const fromParam = searchParams.get('from')
  // A suggestion with its own day (and time) is added once, on that day (Stream's tasks: lib/stream.ts).
  const dateParam = searchParams.get('date')
  const timeParam = searchParams.get('time')
  const [scenario, setScenario] = useState<'worst' | 'average' | 'best'>('average')
  // Day / Week / Month period (Odosa). 'day' shows one day; 'week'/'month' show
  // the full pattern (month adds a note that it repeats weekly).
  const [period, setPeriod] = useState<'day' | 'week' | 'month'>('week')
  // An energy level chosen today wins over one matched to the weather.
  const [energyChosenToday, setEnergyChosenToday] = useState(false)
  // Ticks on the plan's own tasks, saved with the account (lib/planTaskDone.ts).
  // They were kept in memory only, so coming back to the calendar undid them,
  // and so did the energy level and the period below (Riipen Labs, Group 34:
  // "Calendar resets"). The energy level holds for the rest of the day: it is
  // how today feels. The period is a view choice, kept on this device.
  const { supabaseUser, isLoading: authLoading } = useAuth()
  const { prefs, update: updatePreferences, confirmTiming, confirmTask, weekly, weeklyFailed, retryWeekly, synced, chatAllowed } = usePreferences(supabaseUser?.id)
  const { plain, quiet } = useTaskPresentation(prefs, !authLoading && synced && chatAllowed !== null)
  const agentCompletedTasks = doneThisWeek(weekly?.planTaskDone)
  useEffect(() => {
    try {
      const energy = JSON.parse(localStorage.getItem(ENERGY_KEY) || 'null')
      if (energy?.day === new Date().toDateString() && ['worst', 'average', 'best'].includes(energy.scenario)) {
        setScenario(energy.scenario)
        setEnergyChosenToday(true)
      }
      const savedPeriod = localStorage.getItem(PERIOD_KEY)
      if (savedPeriod === 'day' || savedPeriod === 'week' || savedPeriod === 'month') setPeriod(savedPeriod)
    } catch {}
  }, [])
  const chooseScenario = (next: 'worst' | 'average' | 'best') => {
    setScenario(next)
    setEnergyChosenToday(true)
    try { localStorage.setItem(ENERGY_KEY, JSON.stringify({ scenario: next, day: new Date().toDateString() })) } catch {}
    // Kept with the account, a day at a time, for Analysis.
    updatePreferences({ energyByDay: recordEnergy(loadPreferences().energyByDay, next) })
  }
  const choosePeriod = (next: 'day' | 'week' | 'month') => {
    setPeriod(next)
    try { localStorage.setItem(PERIOD_KEY, next) } catch {}
  }
  const isSignedIn = Boolean(supabaseUser)
  const [showAddTask, setShowAddTask] = useState(false)
  const [pickedTime, setPickedTime] = useState('')
  const [suggestionTime, setSuggestionTime] = useState('')
  const [showPhotoImport, setShowPhotoImport] = useState(false)
  // Which week/month the real-date views are looking at.
  const [anchorDate, setAnchorDate] = useState<Date>(() => new Date())
  // Real dates + numeric durations, straight from the server. The local
  // `addedTasks` state is deliberately NOT the source here: it only carries a
  // weekday name, so it cannot answer "what is on the 14th".
  const history = useCalendarHistory(supabaseUser?.id, authLoading)
  const { value: gamification } = useGamification()
  // The local forecast (once turned on, on this device), today's Sunny Day or
  // Grey Day, and the energy level matched to the weather for people who ask
  // for that (Customize animals and themes).
  const weather = useForecast()
  const todayKey = dateKey(new Date())
  const todayForecast = forecastOn(weather.forecast, todayKey)
  const themes: Record<string, DayTheme> = prefs.dayThemes || {}
  const todayTheme: DayTheme | null = themes[todayKey] || null
  const chooseTheme = (date: string, theme: DayTheme | null) => updatePreferences({ dayThemes: setDayTheme(loadPreferences().dayThemes, date, theme) })
  const energyFromWeather = Boolean(gamification.energyFromWeather && todayForecast && !energyChosenToday)
  const todayKind = todayForecast?.kind
  useEffect(() => {
    if (energyFromWeather && todayKind) setScenario(energyForKind(todayKind))
  }, [energyFromWeather, todayKind])
  const addedTasks = history.tasks
  // Real connections for the mentor/role-model comparison (no fake schedules).
  const [realConnections, setRealConnections] = useState<Record<string, any[]>>({ friends: [], mentors: [], rolemodels: [] })
  useEffect(() => {
    let cancelled = false
    fetch('/api/connections', { credentials: 'include', cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(j => { if (!cancelled && j?.connections) setRealConnections(j.connections) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])
  const [showSuggestionModal, setShowSuggestionModal] = useState(false)
  const [pendingSuggestion, setPendingSuggestion] = useState<{suggestion: string, from: string, date?: string | null, time?: string | null} | null>(null)
  const [showComparison, setShowComparison] = useState(false)
  const [showCustomize, setShowCustomize] = useState(false)
  const importInputRef = useRef<HTMLInputElement>(null)
  const [progress, setProgress] = useState<{ owner: string; ids: Set<string>; dates: Date[] }>()
  const ownProgress = progress?.owner === supabaseUser?.id ? progress : undefined
  const completedMilestoneIds = ownProgress?.ids ?? new Set<string>()
  const progressRevision = useProgressRevision()

  // Real "current milestone" — first incomplete milestone in agent order
  // (Odosa: header badge was hardcoded and never updated).
  useEffect(() => {
    const owner = supabaseUser?.id
    if (!owner) return
    let cancelled = false
    readCompletedProgress(owner).then(data => { if (!cancelled) setProgress({ owner, ...data }) }).catch(() => {})
    return () => { cancelled = true }
  }, [supabaseUser?.id, progressRevision])

  const buckets = bucketsFrom({ doneHours: weekly?.doneHours, milestonesDone: ownProgress?.dates,
    ownDone: addedTasks.flatMap(t => t.completed && t.completedAt ? [new Date(t.completedAt)] : []) })
  const timing = planTiming(prefs.planTiming)
  const suggestion = suggestedStartHour(buckets, scenario === 'worst')
  const hour = startHour(timing.start, suggestion.hour)
  const defaultTime = minutesToTime(hour * 60)

  // Pull the live calendar-optimization scenarios from the agent payload.
  const { calendarOptimization, pathPlanning, payload, toolRecommendation } = useAgentPath()
  const agentScenarios = calendarOptimization?.scenarios as
    | { best_case?: any; worst_case?: any; average_case?: any }
    | undefined

  // Real "current milestone" — first milestone (in agent order) not yet
  // completed. Falls back to the race name, then a generic label, so the
  // header badge always reflects actual progress instead of a fixed string.
  const currentMilestone = (() => {
    const milestones = (payload?.milestones || pathPlanning?.milestones || []) as ProgressMilestone[]
    return milestones.find((m: any) => !completedMilestoneIds.has(m.id)) as any
  })()
  const currentMilestoneName = currentMilestone?.name || currentMilestone?.title || payload?.races?.[0]?.name || 'Getting started'
  // Ideas for a free slot (lib/calendarIdeas.ts), from the milestone you're on.
  const currentTool = currentMilestone?.id ? visibleTools(toolsFromRecs(toolRecommendation?.recommendations?.[currentMilestone.id], currentMilestone),
    cleanEdits((payload as any)?.toolEdits?.[currentMilestone.id]))[0]?.name : null
  const ideas = calendarIdeas({ milestoneName: currentMilestone ? currentMilestoneName : null, toolName: currentTool, energy: scenario, dayTheme: todayTheme || (todayForecast ? themeOfKind(todayForecast.kind) : null) })

  const scenarioKeyMap = { worst: 'worst_case', average: 'average_case', best: 'best_case' } as const
  const agentScenario = agentScenarios?.[scenarioKeyMap[scenario]]

  const buildAgentScenarioData = () => {
    if (!agentScenario?.days?.length) return null
    // "2026-11-16" is that calendar day. new Date() read it as midnight UTC,
    // the evening before anywhere west of UTC, so in Toronto every planned day
    // showed one weekday early (bug audit, 17 November 2026; lib/taskDay.ts).
    const formatMinutes = (m: number | undefined) => {
      if (!m) return '30 min'
      if (m >= 60) {
        const h = Math.floor(m / 60)
        const rem = m % 60
        return rem ? `${h} hr ${rem} min` : `${h} hr`
      }
      return `${m} min`
    }
    const days = agentScenario.days.map((d: any) => {
      const tasks = (d.tasks || []).map((t: any) => {
        const explicit = String(t.time || t.startTime || t.start_time || '').trim().match(/^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/)
        const dur = Number(t.adjustedDuration || t.estimatedDuration) || 30
        return {
          id: t.id,
          time: explicit ? `${explicit[1].padStart(2, '0')}:${explicit[2]}` : defaultTime,
          flexible: explicit ? undefined : { hour, breaks: timing.breaks },
          name: t.name || t.title,
          duration: formatMinutes(dur),
          priority: t.priority || 'medium',
        }
      })
      return {
        name: weekdayOf(d) || 'Day',
        // Per-day theme from the agent. The old fallback reached into the
        // mock's FIRST day and stamped that one theme across the whole week —
        // the same defect that was in `motivation` directly below.
        // The scenario's name ("Average Case") is not a theme, and every day
        // was labelled "Focus Day": show only what the agent said about the day.
        theme: (d as any).theme || '',
        typeOfDay: d.type || '',
        // Was `scenarioData[scenario].days[0]?.motivation` unconditionally —
        // it never consulted the agent at all, so every day of every week
        // showed the same mock line ("Just showing up counts"). Use what the
        // agent produced for THIS day; show nothing rather than a stand-in.
        motivation: (d as any).motivation || agentScenario.motivation || '',
        tasks,
      }
    })
    return {
      description: agentScenario.description || scenarioData[scenario].description,
      icon: scenarioData[scenario].icon,
      days,
    }
  }

  // Real agent schedule only. Without it, keep the scenario chrome (icon/labels)
  // but no fake days — the schedule area shows an honest empty state.
  const agentData = buildAgentScenarioData()
  const hasAgentSchedule = !!agentData
  const extraDays = [...new Set(addedTasks.map(task => task.day))]
    .filter(day => !agentData?.days.some((entry: any) => entry.name === day))
    .sort((first, second) => WEEKDAYS.indexOf(first) - WEEKDAYS.indexOf(second))
    .map(name => ({ name, theme: '', typeOfDay: '', motivation: '', tasks: [] }))
  const currentData: any = { ...(agentData || scenarioData[scenario]), days: [...(agentData?.days || []), ...extraDays] }
  const ScenarioIcon = currentData.icon

  // The plan's weekly pattern, by weekday: each date shows its weekday's day
  // type and motivation, and its tasks.
  const _allDays: any[] = currentData.days || []

  // Old links (?view=week, ?view=month) open that period instead.
  useEffect(() => {
    if (rawView !== 'week' && rawView !== 'month') return
    choosePeriod(rawView)
    const params = new URLSearchParams(searchParams.toString())
    params.set('view', rawView === 'week' ? 'timeblock' : 'list')
    params.set('comparison', comparisonType)
    router.replace(`/calendar?${params}`, { scroll: false })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawView])

  // Back and forward a day, a week or a month, and the dates on screen.
  const step = (dir: 1 | -1) => setAnchorDate(period === 'month' ? addMonths(anchorDate, dir) : addDays(anchorDate, dir * (period === 'day' ? 1 : 7)))
  const shownDates = period === 'day' ? [anchorDate] : weekDays(anchorDate)
  const periodLabel = period === 'month'
    ? fmtDate(anchorDate, 'MMMM yyyy')
    : period === 'day'
    ? fmtDate(anchorDate, 'EEEE d MMMM yyyy')
    : `${fmtDate(shownDates[0], 'd MMM')} to ${fmtDate(shownDates[6], 'd MMM yyyy')}`
  const renderDayIdentity = (date: Date) => {
    const weekday = WEEKDAYS[(date.getDay() + 6) % 7]
    const day = _allDays.find((entry: any) => entry.name === weekday)
    // Fast and slow day animals follow the weather, for people who asked.
    const f = gamification.energyFromWeather ? forecastOn(weather.forecast, dateKey(date)) : null
    return <CalendarDayIdentity value={gamification} date={date} weekday={weekday} fallbackTheme={day?.theme || ''} dayType={day?.typeOfDay || ''} pace={f ? paceForKind(f.kind) : undefined} />
  }

  // Check for pending suggestion on mount or when params change
  useEffect(() => {
    if (suggestionParam && fromParam) {
      setSuggestionTime('')
      setPendingSuggestion({ suggestion: suggestionParam, from: fromParam, ...oneTimeWhen(dateParam, timeParam) })
      setShowSuggestionModal(true)
      // Clear URL params
      router.replace('/calendar?view=' + viewType + '&comparison=' + comparisonType, { scroll: false })
    } else {
      // Check localStorage for pending suggestions
      const pending = localStorage.getItem('pendingCalendarSuggestions')
      if (pending) {
        try {
          const suggestions = JSON.parse(pending)
          if (suggestions.length > 0) {
            const latest = suggestions[suggestions.length - 1]
            setSuggestionTime('')
            setPendingSuggestion({ suggestion: latest.suggestion, from: latest.from })
            setShowSuggestionModal(true)
            // Remove from pending
            localStorage.removeItem('pendingCalendarSuggestions')
          }
        } catch (e) {
          console.error('Error parsing pending suggestions:', e)
        }
      }
    }
  }, [suggestionParam, fromParam, dateParam, timeParam, router, viewType, comparisonType])

  const receipt = useGardenReceipt(JSON.stringify([supabaseUser?.id, payload?.id, payload?.generatedAt, weekKey(),
    viewType, period, scenario, dateKey(anchorDate), showComparison]), id => {
    const task = addedTasks.find(t => t.id === id)
    return task ? !!task.completed : agentCompletedTasks.has(id)
  })
  const [receiptDay, setReceiptDay] = useState('')
  const toggleTask = async (taskId: string, day: string) => {
    if (!history.ready) { toast.error('Check your calendar connection before ticking a task.'); return }
    const added = addedTasks.find(task => task.id === taskId)
    if (!added && (!weekly || !datedTasks.some(t => t.id === taskId))) { toast.error('Task progress unavailable. Please reload.'); return }
    const done = added ? !added.completed : !agentCompletedTasks.has(taskId)
    const result = added ? await history.complete(taskId, done) : await confirmTask(taskChange(taskId, done))
    if (result === 'failed' && !added) toast.error('Task change not confirmed. Please try again.')
    if (result === 'saved' && receipt.show(done ? taskId : undefined)) {
      setReceiptDay(day)
      if (!quiet) playTaskCompleteSound()
    }
  }

  /**
   * Add a task the user typed themselves (Chi: "can we add the ability to add
   * tasks to the calendar?"). Same persistence path as suggestions —
   * localStorage always, plus Supabase when signed in.
   */
  const addTaskToCalendar = (task: {
    name: string
    day: string
    time: string
    duration: string
    priority: string
  }) => {
    const taskId = `user_${Date.now()}`
    const newTask = { id: taskId, ...task, from: 'You' }

    return history.change([...addedTasks, { ...newTask, scenario }])
  }

  // "Move this to <day> instead" from the rain banner. Only touches
  // addedTasks, the user's own additions — agent-scheduled tasks for the
  // rainy day stay put, since silently rewriting the plan the agents built
  // is a bigger claim than a weather nudge should make.

  // Everything the real-date views draw: server rows (which may carry a real
  // date) plus the agent's weekly template, which genuinely has no dates and
  // so is expanded as a weekly recurrence.
  const datedTasks: DatedTask[] = addedTasks.map(t => ({
    id: t.id,
    name: t.name,
    day: t.day || 'Monday',
    time: t.time || defaultTime,
    scheduledDate: t.scheduledDate || null,
    durationMinutes: t.durationMinutes ?? parseDurationString(t.duration),
    priority: t.priority || 'medium',
    source: t.from,
    completed: Boolean(t.completed),
  }))
  const personalIds = new Set(datedTasks.map(t => t.id))
  for (const day of currentData.days) {
    for (const task of day.tasks || []) {
      if (!validTaskId(task?.id) || typeof task.name !== 'string' || !task.name.trim() || personalIds.has(task.id)) continue
      datedTasks.push({
        id: task.id,
        name: task.name,
        day: String(day.name),
        time: task.time,
        flexible: task.flexible,
        scheduledDate: null,
        durationMinutes: parseDurationString(task.duration),
        priority: task.priority || 'medium',
        completed: agentCompletedTasks.has(task.id),
        completedWeek: weekly?.planTaskDone[task.id],
      })
    }
  }

  // Drag-to-reschedule on the week grid. Writes the real date server-side and
  // updates locally so the block doesn't snap back while the request is in
  // flight. A one-time task moves. One week's occurrence of a weekly task (the
  // plan's or your own) moves on its own, as a copy for that week
  // (movedOccurrenceId, lib/calendarModel.ts), and the weekly task stays in
  // every other week: it used to become a one-time task, gone from them all.
  const rescheduleTask = (taskId: string, newDateISO: string, newTime: string, fromDateISO?: string) => {
    const agent = datedTasks.find((t) => t.id === taskId)
    if (!agent) return
    const existing = addedTasks.find(task => task.id === taskId)
    if (!existing && !weekly) { toast.error('Check saved tasks before moving this occurrence.'); return }
    if (!agent.scheduledDate && fromDateISO && (existing ? existing.completed : agent.completedWeek === weekKey(new Date(`${fromDateISO}T12:00:00`)))) {
      toast.info('Reopen the task before moving this occurrence. Its saved tick hasn’t changed.')
      return
    }
    const day = new Date(`${newDateISO}T12:00:00`).toLocaleDateString('en', { weekday: 'long' })
    const id = !agent.scheduledDate && fromDateISO ? movedOccurrenceId(taskId, fromDateISO) : taskId
    if (!validTaskId(id)) { toast.error('This occurrence cannot be moved. The original task is unchanged.'); return }
    const before = addedTasks.find(task => task.id === id)
    const moved = { ...existing, ...before, id, day, time: newTime, scheduledDate: newDateISO, durationMinutes: agent.durationMinutes, name: agent.name, duration: before?.duration || existing?.duration || `${agent.durationMinutes || 30} min`, priority: agent.priority, scenario }
    void history.change(before ? addedTasks.map(task => task.id === id ? moved : task) : [...addedTasks, moved])
  }

  const moveDayTasks = async (fromDay: string, toDay: string) => {
    if (!addedTasks.some(task => task.day === fromDay && !task.scheduledDate)) return true
    return history.change(addedTasks.map(task => task.day === fromDay && !task.scheduledDate ? { ...task, day: toDay } : task))
  }

  // From PhotoScheduleImport, after the user has confirmed/edited the
  // extracted rows. Mirrors addSuggestionToCalendar's persistence exactly —
  // localStorage always, Supabase fire-and-forget when signed in — so a
  // photo-imported task is indistinguishable from a manually typed one.
  const addPhotoEventsToCalendar = (events: { name: string; day: string; time: string; date?: string | null }[]) => {
    const created = events.map((e, i) => ({
      id: `photo_${Date.now()}_${i}`,
      day: e.day,
      time: e.time,
      name: e.name,
      duration: '30 min',
      priority: 'medium',
      from: 'Photo import',
      scheduledDate: e.date ?? null,
    }))

    return history.change([...addedTasks, ...created.map(task => ({ ...task, scenario, durationMinutes: 30 }))]).then(saved => { if (saved) setShowPhotoImport(false); return saved })
  }

  const addSuggestionToCalendar = (suggestion: string, from: string, selectedDay: string, selectedTime: string, onceOn?: string | null) => {
    // Generate task ID
    const taskId = `suggestion_${Date.now()}`
    
    // Parse suggestion to determine duration and priority
    let duration = '30 min'
    let priority = 'medium'
    
    if (suggestion.toLowerCase().includes('body double') || suggestion.toLowerCase().includes('together')) {
      duration = '1 hr'
      priority = 'high'
    } else if (suggestion.toLowerCase().includes('break') || suggestion.toLowerCase().includes('step')) {
      duration = '15 min'
      priority = 'medium'
    } else if (suggestion.toLowerCase().includes('pomodoro') || suggestion.toLowerCase().includes('technique')) {
      duration = '25 min'
      priority = 'high'
    }
    
    // Create task name from suggestion
    const taskName = suggestion.length > 50 ? suggestion.substring(0, 50) + '...' : suggestion
    
    const newTask = {
      id: taskId,
      day: onceOn ? weekdayOfISO(onceOn) : selectedDay,
      time: selectedTime,
      name: taskName,
      duration: duration,
      priority: priority,
      from: from,
      // Once, on that day; without it, every week on the day chosen.
      ...(onceOn ? { scheduledDate: onceOn } : {}),
    }
    
    void history.change([...addedTasks, { ...newTask, scenario }]).then(saved => {
      if (saved) { setShowSuggestionModal(false); setPendingSuggestion(null) }
    })
    
  }

  // Export the whole week (scenario tasks + user-added tasks) to an .ics file
  // that Google Calendar, Outlook, Apple Calendar, etc. can import.
  const handleExportIcs = () => {
    const week = weekDays(anchorDate)
    const projected = occurrencesInRange(datedTasks, week[0], week[6])
    if (projected.some(o => o.conflict)) toast.info('Tasks without a free time are not included in this export.')
    const all = projected.filter(o => !o.conflict).map(o => ({
      ...o.task, scheduledDate: dateKey(o.date), time: minutesToTime(o.startMinutes), duration: `${o.durationMinutes} min`,
    }))
    if (all.length === 0) {
      toast.info('Nothing to export yet. Add some tasks first.')
      return
    }
    const ics = buildIcs(all, 'My Journey')
    downloadIcs(ics, 'my-journey.ics')
  }

  // Import events from an external .ics file (Google Calendar, Outlook, …) and
  // add them as calendar tasks.
  const handleImportIcs = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (e.target) e.target.value = '' // allow re-importing the same file
    if (!file) return
    try {
      const text = await file.text()
      const parsed = parseIcs(text)
      if (parsed.length === 0) {
        toast.error('No events found in that file.')
        return
      }
      const imported = parsed.map((t, i) => ({
        id: `import_${Date.now()}_${i}`,
        scheduledDate: t.scheduledDate,
        day: t.day,
        time: t.time,
        name: t.name,
        duration: t.duration || '30 min',
        priority: t.priority || 'medium',
        from: 'Imported (.ics)',
      }))
      await history.change([...addedTasks, ...imported.map(task => ({ ...task, scenario }))])
    } catch (err) {
      console.error('Failed to import .ics file:', err)
      toast.error('Sorry, that file could not be read as a calendar (.ics) file.')
    }
  }


  return (
    // A Sunny Day or a Grey Day chosen for today colours the Calendar too.
    <div
      data-today-theme={todayTheme || 'none'}
      className={`relative min-h-screen pb-10 pt-5 sm:pt-7 ${
        todayTheme === 'sunny' ? 'bg-gradient-to-b from-amber-100 via-yellow-50 to-sky-100' : todayTheme === 'grey' ? 'bg-gradient-to-b from-slate-200 via-slate-100 to-slate-200' : ''
      }`}
    >
      <style>{`@keyframes turtlePeek{0%,100%{transform:translateY(0)}50%{transform:translateY(-8px)}} @keyframes scrollUnfurl{from{max-height:0;opacity:0}to{max-height:2000px;opacity:1}} .turtle-peek{animation:turtlePeek 1s ease-in-out}`}</style>
      <div className="plan-shell relative z-10">
        {showPhotoImport && (
          <PhotoScheduleImport
            onClose={() => setShowPhotoImport(false)}
            onConfirm={addPhotoEventsToCalendar}
          />
        )}

        {/* Suggestion Modal */}
        {/* Add-your-own-task modal (Chi) */}
        {showAddTask && (
          <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4 overlay-scroll" onClick={() => setShowAddTask(false)}>
            <div className="bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl" onClick={(e) => e.stopPropagation()}>
              <h3 className="text-lg font-bold text-slate-800 mb-4">Add a task</h3>
              <form
                onSubmit={async (e) => {
                  e.preventDefault()
                  const f = new FormData(e.currentTarget as HTMLFormElement)
                  const name = String(f.get('name') || '').trim()
                  if (!name) return
                  const saved = await addTaskToCalendar({
                    name,
                    day: String(f.get('day') || 'Monday'),
                    time: String(f.get('time') || defaultTime),
                    duration: String(f.get('duration') || 'Not sure yet'),
                    priority: String(f.get('priority') || 'medium'),
                  })
                  if (saved) setShowAddTask(false)
                }}
                className="space-y-4"
              >
                <div>
                  <label htmlFor="add-task-name" className="block text-sm font-medium text-slate-700 mb-1">Task</label>
                  <input
                    id="add-task-name"
                    name="name"
                    autoFocus
                    required
                    maxLength={120}
                    placeholder="e.g. Call the pharmacy"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-cyan-500 text-slate-800"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="add-task-day" className="block text-sm font-medium text-slate-700 mb-1">Day</label>
                    <select id="add-task-day" name="day" defaultValue={fmtDate(anchorDate, 'EEEE')} className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-cyan-500 text-slate-800">
                      {WEEKDAYS.map(day => (
                        <option key={day} value={day}>{day}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="add-task-time" className="block text-sm font-medium text-slate-700 mb-1">Time</label>
                    <select id="add-task-time" name="time" value={pickedTime || defaultTime} onChange={e => setPickedTime(e.target.value)} size={1} className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-cyan-500 text-slate-800">
                      {Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}:00`).map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    {/* Nobody has to know how long it will take (Riipen Labs,
                        Group 23: "allow flexible task entry for users who may
                        not know the exact duration at the start"). Unknown
                        lengths are drawn as half an hour on the time grid. */}
                    <label htmlFor="add-task-duration" className="block text-sm font-medium text-slate-700 mb-1">How long?</label>
                    <select id="add-task-duration" name="duration" defaultValue="Not sure yet" className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-cyan-500 text-slate-800">
                      {['Not sure yet', '15 min', '30 min', '45 min', '1 hr', '1.5 hr', '2 hr'].map((d) => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="add-task-priority" className="block text-sm font-medium text-slate-700 mb-1">Priority</label>
                    <select id="add-task-priority" name="priority" defaultValue="medium" className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-cyan-500 text-slate-800">
                      {['essential', 'high', 'medium', 'low'].map((pr) => (
                        <option key={pr} value={pr} className="capitalize">{pr}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex gap-3 pt-2">
                  <button type="button" onClick={() => setShowAddTask(false)} className="flex-1 px-4 py-2 border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50">
                    Cancel
                  </button>
                  <button type="submit" disabled={history.busy} className="flex-1 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white font-semibold disabled:opacity-40">
                    Add task
                  </button>
                </div>
                {history.error && <p role="alert" className="text-sm text-red-700">{history.error}</p>}
              </form>
            </div>
          </div>
        )}

        {showCustomize && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4" onClick={() => setShowCustomize(false)}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
                <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <Settings2 className="h-5 w-5 text-indigo-600" aria-hidden="true" />
                  Customize animals and themes
                </h2>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={() => setShowCustomize(false)}
                  className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
              <div className="px-6 py-5">
                <GamificationSettings />
              </div>
            </div>
          </div>
        )}

        {showSuggestionModal && pendingSuggestion && (
          <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 overlay-scroll">
            <div className="rounded-2xl p-6 max-w-md w-full mx-4 surface">
              <div className="flex items-center justify-between mb-6">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-gradient-to-r from-purple-500/30 to-pink-500/30 rounded-lg">
                    <Calendar className="w-6 h-6 text-purple-600" />
                  </div>
                  <h3 className="text-2xl font-bold text-slate-800">Add to Calendar</h3>
                </div>
                <button 
                  onClick={() => {
                    setShowSuggestionModal(false)
                    setPendingSuggestion(null)
                  }} 
                  aria-label="Close"
                  className="p-2 hover:bg-slate-100 rounded-lg text-slate-800 transition-colors"
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
              
              <div className="space-y-6">
                <div className="p-4 bg-gradient-to-r from-purple-500/20 to-pink-500/20 border border-purple-300 rounded-xl backdrop-blur-sm">
                  <div className="text-sm font-semibold text-purple-700 mb-2">{pendingSuggestion.from}</div>
                  <div className="text-sm text-slate-800">{pendingSuggestion.suggestion}</div>
                </div>
                
                {pendingSuggestion.date ? (
                  <div className="space-y-2">
                    <label htmlFor="suggestion-date" className="block text-sm font-medium text-slate-700">Date (added once):</label>
                    <input
                      id="suggestion-date"
                      type="date"
                      required
                      className="w-full px-4 py-3 rounded-lg focus:outline-none focus:border-purple-500 text-slate-800 surface"
                      defaultValue={pendingSuggestion.date}
                    />
                  </div>
                ) : (
                <div className="space-y-2">
                  <label htmlFor="suggestion-day" className="block text-sm font-medium text-slate-700">Select Day:</label>
                  {/* Every day of the week, plan or no plan: it listed only the
                      plan's days, so with no schedule there was no day to pick
                      and Add failed. */}
                  <select
                    id="suggestion-day"
                    className="w-full px-4 py-3 rounded-lg focus:outline-none focus:border-purple-500 text-slate-800 surface"
                    defaultValue={currentData.days[0]?.name || fmtDate(anchorDate, 'EEEE')}
                  >
                    {WEEKDAYS.map((day) => (
                      <option key={day} value={day} className="bg-white text-slate-800">{day}</option>
                    ))}
                  </select>
                </div>
                )}
                
                <div className="space-y-2">
                  <label htmlFor="suggestion-time" className="block text-sm font-medium text-slate-700">Select Time:</label>
                  <select
                    id="suggestion-time"
                    size={8}
                    className="w-full px-4 py-2 rounded-lg focus:outline-none focus:border-purple-500 text-slate-800 max-h-56 overflow-y-auto surface"
                    value={suggestionTime || pendingSuggestion.time || defaultTime}
                    onChange={e => setSuggestionTime(e.target.value)}
                  >
                    {/* Full 24-hour clock, hour by hour, scrollable (Odosa); and the suggestion's own time, when it
                        isn't on the hour (2:30 PM in a message). */}
                    {Array.from(new Set([...Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}:00`), ...(pendingSuggestion.time ? [pendingSuggestion.time] : [])])).sort().map(time => (
                      <option key={time} value={time} className="bg-white text-slate-800">{time}</option>
                    ))}
                  </select>
                </div>
                
                <div className="flex gap-3 pt-2">
                  <button
                    onClick={() => {
                      setShowSuggestionModal(false)
                      setPendingSuggestion(null)
                    }}
                    className="flex-1 px-4 py-3 text-slate-800 rounded-lg hover:bg-slate-50 transition-all surface"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => {
                      const daySelect = document.getElementById('suggestion-day') as HTMLSelectElement | null
                      const dateInput = document.getElementById('suggestion-date') as HTMLInputElement | null
                      const timeSelect = document.getElementById('suggestion-time') as HTMLSelectElement
                      const onceOn = dateInput ? oneTimeWhen(dateInput.value, null).date : null
                      if (dateInput && !onceOn) { dateInput.focus(); dateInput.reportValidity(); return }
                      if ((daySelect || onceOn) && timeSelect) {
                        addSuggestionToCalendar(
                          pendingSuggestion.suggestion,
                          pendingSuggestion.from,
                          daySelect?.value || '',
                          timeSelect.value,
                          onceOn
                        )
                      }
                    }}
                    className="flex-1 px-4 py-3 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white rounded-lg hover:shadow-lg hover:shadow-purple-500/50 transition-all flex items-center justify-center gap-2 font-semibold"
                  >
                    <Check className="w-5 h-5" />
                    Add to Calendar
                  </button>
                </div>
                {/* Why it wasn't added, here: it failed with nothing said. */}
                {history.error && <p role="alert" className="text-sm text-red-700">{history.error}</p>}
              </div>
          </div>
        </div>
      )}
        {/* Header */}
        <div className="mb-6">
          <button onClick={() => router.back()} className="group mb-2 inline-flex min-h-[44px] items-center gap-1.5 font-medium text-slate-600 hover:text-slate-900">
            <ArrowLeft className="w-4 h-4 group-hover:-translate-x-1 transition-transform" />
            Back
          </button>
          <div className="trail-heading">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 sm:flex-1">
                <h1 className="plan-title">Your calendar</h1>
                <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-slate-700">
                  <span><b>Goal:</b> {payload?.races?.[0]?.name || payload?.userProfile?.goals?.[0] || 'Your first race'}</span>
                  {currentMilestoneName && <span><b>Milestone:</b> {currentMilestoneName}</span>}
                </div>
              </div>
              <div className="flex max-w-full flex-wrap items-center gap-2">
                <CrewButton id="calendar_optimization" action="agenda">My next 7 days</CrewButton>
                <button
                  type="button"
                  onClick={() => setShowCustomize(true)}
                  aria-label="Customize animals and themes"
                  title="Customize animals and themes"
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:border-indigo-500"
                >
                  <Settings2 className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => { setPickedTime(''); setShowAddTask(true) }}
                  className="plan-action"
                >
                  + Add task
                </button>
              </div>
            </div>
          </div>
          <AgentInsightsBanner agent="calendar_optimization" />
        </div>

        {/* How are you feeling today? */}
        <div className="mb-5 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
          <p className="mb-3 text-sm font-semibold text-slate-700">How are you feeling today?</p>
          <div className="grid grid-cols-1 gap-2 min-[440px]:grid-cols-3 sm:gap-3" role="group" aria-label="Energy today" data-tour="calendar-energy">
            <button
              type="button"
              aria-pressed={scenario === 'worst'}
              onClick={() => { chooseScenario('worst'); try { localStorage.setItem(LOW_ENERGY_TRIED_KEY, '1') } catch {} }}
              className={`flex flex-col items-center gap-1.5 rounded-xl border-2 px-3 py-3 text-sm transition-all ${
                scenario === 'worst'
                  ? 'border-red-300 bg-red-50 text-red-800 shadow-sm'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-red-200 hover:bg-red-50/50'
              }`}
            >
              <BatteryLow className="h-5 w-5" aria-hidden="true" />
              <span className="font-semibold">Low</span>
              <span className="text-xs text-slate-500">Essentials only</span>
            </button>
            <button
              type="button"
              aria-pressed={scenario === 'average'}
              onClick={() => chooseScenario('average')}
              className={`flex flex-col items-center gap-1.5 rounded-xl border-2 px-3 py-3 text-sm transition-all ${
                scenario === 'average'
                  ? 'border-amber-300 bg-amber-50 text-amber-800 shadow-sm'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-amber-200 hover:bg-amber-50/50'
              }`}
            >
              <Battery className="h-5 w-5" aria-hidden="true" />
              <span className="font-semibold">Balanced</span>
              <span className="text-xs text-slate-500">Steady pace</span>
            </button>
            <button
              type="button"
              aria-pressed={scenario === 'best'}
              onClick={() => chooseScenario('best')}
              className={`flex flex-col items-center gap-1.5 rounded-xl border-2 px-3 py-3 text-sm transition-all ${
                scenario === 'best'
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 shadow-sm'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-emerald-200 hover:bg-emerald-50/50'
              }`}
            >
              <Zap className="h-5 w-5" aria-hidden="true" />
              <span className="font-semibold">High</span>
              <span className="text-xs text-slate-500">Full schedule</span>
            </button>
          </div>
        </div>

        {isSignedIn && hasAgentSchedule && (!weekly || weeklyFailed) && <p role="status">
          {weeklyFailed ? <>{weekly ? 'Showing last saved task progress.' : 'Task progress unavailable.'} <button className="underline" onClick={retryWeekly}>Check again</button></> : 'Checking saved tasks…'}
        </p>}
        {isSignedIn && synced && history.ready && (hasAgentSchedule || searchParams.get('review') === 'afternoon') && (
          <TimingReview key={supabaseUser?.id} current={timing} suggestion={suggestion} tasks={datedTasks}
            afternoon={searchParams.get('review') === 'afternoon'} save={confirmTiming}
            close={() => {
              const params = new URLSearchParams(searchParams.toString())
              params.delete('review')
              router.replace(params.size ? `/calendar?${params}` : '/calendar', { scroll: false })
            }} />
        )}
        {searchParams.get('review') === 'afternoon' && !authLoading && (!isSignedIn || (!history.ready && history.error)) && (
          <p role="status">{isSignedIn ? 'Calendar unavailable. No timing changes were made.' : 'Sign in to review and save your task times.'}</p>
        )}

        {/* Controls: view type, period, undo/redo, import/export */}
        <div className="mb-6 space-y-3 [&_button]:min-h-[44px] [&_button]:min-w-[44px]">
          {/* Row 1: view tabs + undo/redo + import/export */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap rounded-xl border border-slate-200 bg-white p-1 shadow-sm" role="group" aria-label="View" data-tour="calendar-view">
              {([
                { id: 'list', label: 'List', Icon: ListChecks },
                { id: 'timeblock', label: 'Time Blocks', Icon: Clock },
                { id: 'analysis', label: 'Analysis', Icon: BarChart3 },
              ] as const).map((v) => (
                <button
                  key={v.id}
                  type="button"
                  aria-pressed={viewType === v.id}
                  onClick={() => router.replace(`/calendar?view=${v.id}&comparison=${comparisonType}`)}
                  className={`inline-flex flex-auto items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                    viewType === v.id
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  <v.Icon aria-hidden="true" size={17} /> {v.label}
                </button>
              ))}
            </div>

            <div className="ml-auto flex max-w-full flex-wrap items-center gap-1.5">
              <button type="button" title="Undo" aria-label="Undo calendar change" disabled={!history.canUndo || history.busy} onClick={() => history.undo()} className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:text-slate-900 disabled:opacity-40 transition-colors"><Undo2 className="h-4 w-4" /></button>
              <button type="button" title="Redo" aria-label="Redo calendar change" disabled={!history.canRedo || history.busy} onClick={() => history.redo()} className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:text-slate-900 disabled:opacity-40 transition-colors"><Redo2 className="h-4 w-4" /></button>
              {history.busy && !history.error && <span role="status" className="text-xs text-slate-500">{history.ready ? 'Saving…' : 'Loading…'}</span>}
              {history.error && <span role="alert" className="max-w-xs text-xs text-red-700">{history.error}</span>}
              <input ref={importInputRef} type="file" accept=".ics,text/calendar" onChange={handleImportIcs} className="hidden" />
              <button onClick={() => importInputRef.current?.click()} title="Import .ics" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 transition-colors flex items-center gap-1.5">
                <Upload className="w-3.5 h-3.5" /> Import
              </button>
              <button onClick={handleExportIcs} title="Export .ics" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 transition-colors flex items-center gap-1.5">
                <Download className="w-3.5 h-3.5" /> Export
              </button>
            </div>
          </div>

          {/* Row 2: period + compare + photo */}
          <div className="flex flex-wrap items-center gap-3">
            {viewType !== 'analysis' && (
              <div className="flex flex-wrap rounded-xl border border-slate-200 bg-white p-1 shadow-sm" role="group" aria-labelledby="period-label">
                <span id="period-label" className="sr-only">Show</span>
                {([
                  { id: 'day', label: 'Day' },
                  { id: 'week', label: 'Week' },
                  { id: 'month', label: 'Month' },
                ] as const).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={period === p.id}
                    onClick={() => choosePeriod(p.id)}
                    className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-all ${
                      period === p.id
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            )}

            {/* Compare toggle */}
            <button
              onClick={() => setShowComparison(!showComparison)}
              className={`rounded-xl border px-3 py-2 text-sm font-medium transition-all ${
                showComparison
                  ? 'border-purple-300 bg-purple-50 text-purple-800'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              👥 Compare
            </button>
            {showComparison && (
              <div className="flex gap-1.5">
                <button onClick={() => router.replace(`/calendar?view=${viewType}&comparison=day`)} className={`rounded-lg border px-3 py-1.5 text-sm font-medium transition-all ${comparisonType === 'day' ? 'border-purple-300 bg-purple-50 text-purple-800' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}>Day</button>
                <button onClick={() => router.replace(`/calendar?view=${viewType}&comparison=week`)} className={`rounded-lg border px-3 py-1.5 text-sm font-medium transition-all ${comparisonType === 'week' ? 'border-purple-300 bg-purple-50 text-purple-800' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}>Week</button>
              </div>
            )}

            <button onClick={() => setShowPhotoImport(true)} className="ml-auto rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 transition-colors">
              📷 From photo
            </button>
          </div>
        </div>
        {energyFromWeather && todayForecast && (
          <p className="mb-3 text-sm text-slate-700" data-energy-from-weather-note>
            {ENERGY_LABEL[energyForKind(todayForecast.kind)]}, matched to today’s weather ({todayForecast.label.toLowerCase()}). Choose another any time.
          </p>
        )}

        {/* Weather layer */}
        <WeatherLayer
          today={todayKey}
          themes={themes}
          onChoose={chooseTheme}
          forecast={weather.forecast}
          status={weather.status}
          prefs={weather.prefs}
          save={weather.save}
          hasOwnTasksOn={(weekday) => addedTasks.some((task) => task.day === weekday && !task.scheduledDate)}
          onMoveOwnTasks={history.busy ? undefined : (from, to) => { void moveDayTasks(from, to) }}
        />

        {/* Period toggle — Day / Week / Month (Odosa: under the energy
            options). It chooses the dates for List View and Time Blocks. */}
        <div className="flex flex-wrap items-center gap-2 mb-8">
          {viewType !== 'analysis' && (
            <div role="group" aria-labelledby="period-label" className="flex flex-wrap items-center gap-2">
              <span id="period-label" className="text-sm font-medium text-slate-700 mr-1">Show:</span>
              {([
                { id: 'day', label: 'Day' },
                { id: 'week', label: 'Week' },
                { id: 'month', label: 'Month' },
              ] as const).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={period === p.id}
                  onClick={() => choosePeriod(p.id)}
                  className={`px-4 py-2 rounded-lg font-medium text-sm transition-all ${
                    period === p.id
                      ? 'bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white shadow'
                      : 'surface text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          )}
          {/* Add your own task (Chi) */}
          {/* Not in No-AI mode (lib/noAi.ts): the photo is read by a model. */}
          {!noAiOn(prefs) && (
          <button
            onClick={() => setShowPhotoImport(true)}
            className="ml-auto px-4 py-2 rounded-lg font-medium text-sm border border-cyan-300 text-cyan-700 hover:bg-cyan-50 transition-all"
          >
            📷 Add from photo
          </button>
          )}
        </div>


        {/* Ideas for a free slot (Riipen Labs, Group 34: "allow the calendar
            to suggest relevant activities"). */}
        {ideas.length > 0 && (
          <details className="mb-6 rounded-2xl p-4 surface">
            <summary className="cursor-pointer font-semibold text-slate-800">Ideas for your week</summary>
            <p className="mt-1 text-sm text-slate-600">From the milestone you’re on and today’s energy level. Add one to a free slot.</p>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
              {ideas.map((idea) => (
                <li key={idea.text} className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
                  <span>
                    <span className="block text-sm font-medium text-slate-900">{idea.text}</span>
                    <span className="block text-xs text-slate-600">{idea.why}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => { setPendingSuggestion({ suggestion: idea.text, from: `An idea: ${idea.why.toLowerCase()}` }); setShowSuggestionModal(true) }}
                    aria-label={`Add to calendar: ${idea.text}`}
                    className="shrink-0 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    Add
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}

        <div className="rounded-2xl p-3 sm:p-6 md:p-8 surface">
          {viewType === 'analysis' ? (
            <Analysis buckets={buckets} energyByDay={prefs.energyByDay} />
          ) : (
          <>
          {/* Scenario Info Banner */}
          <div className={`mb-6 flex items-center gap-3 rounded-xl border px-4 py-3 ${
            scenario === 'worst' ? 'border-red-200 bg-red-50' :
            scenario === 'average' ? 'border-amber-200 bg-amber-50' :
            'border-emerald-200 bg-emerald-50'
          }`}>
            <ScenarioIcon className={`w-5 h-5 shrink-0 ${
              scenario === 'worst' ? 'text-red-600' :
              scenario === 'average' ? 'text-amber-600' :
              'text-emerald-600'
            }`} aria-hidden="true" />
            <div>
              <span className={`text-sm font-semibold ${
                scenario === 'worst' ? 'text-red-800' :
                scenario === 'average' ? 'text-amber-800' :
                'text-emerald-800'
              }`}>{scenario === 'worst' ? 'Low energy' : scenario === 'average' ? 'Balanced' : 'High energy'} day</span>
              <span className="ml-2 text-sm text-slate-600">{currentData.description}</span>
            </div>
          </div>

          {history.ready && !hasAgentSchedule && addedTasks.length === 0 && (
            <div className="mb-4 text-center py-8 px-4 border-2 border-dashed border-slate-200 rounded-xl">
              <p className="text-sm text-slate-700 mb-3">No activities yet. Add a task, import a calendar, or make your plan: two questions, about two minutes.</p>
              <Link href="/onboarding" className="text-sm font-semibold text-cyan-800 underline underline-offset-2">Make my plan →</Link>
            </div>
          )}

          {/* Real dates for the Day, the Week and the Month, in both views. */}
          <div className="space-y-4" data-period={period}>
            <nav aria-label={`Change the ${period}`} className="flex flex-wrap items-center justify-between gap-2 [&_button]:min-h-[44px]">
              <button type="button" onClick={() => step(-1)} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors">
                ← Prev
              </button>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900" aria-live="polite" data-period-label>{periodLabel}</h2>
                <button type="button" onClick={() => setAnchorDate(new Date())} className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 transition-colors">
                  Today
                </button>
              </div>
              <button type="button" onClick={() => step(1)} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors">
                Next →
              </button>
            </nav>

            {period === 'month' ? (
              <MonthGrid
                tasks={datedTasks}
                month={anchorDate}
                renderDayIdentity={renderDayIdentity}
                onSelectDay={(d) => { setAnchorDate(d); choosePeriod('day') }}
                onSelectTask={(task) =>
                  router.push(`/tasks/${encodeURIComponent(task.id)}?name=${encodeURIComponent(task.name)}`)
                }
              />
            ) : viewType === 'timeblock' ? (
              <WeekTimeGrid
                tasks={datedTasks}
                anchorDate={anchorDate}
                dayCount={period === 'day' ? 1 : 7}
                onMove={history.busy ? undefined : rescheduleTask}
                renderDayIdentity={renderDayIdentity}
                onSelect={(task) =>
                  router.push(`/tasks/${encodeURIComponent(task.id)}?name=${encodeURIComponent(task.name)}`)
                }
              />
            ) : (
              <DayCards
                dates={shownDates}
                tasks={datedTasks}
                templateDays={_allDays}
                ownTaskIds={new Set(addedTasks.map((task) => task.id))}
                planDone={weekly?.planTaskDone}
                toggleTask={toggleTask}
                receiptFor={(id, day) => receipt.id === id && receiptDay === day ? <GardenReceipt plain={plain} quiet={quiet} /> : null}
                onOpen={(task) => router.push(`/tasks/${encodeURIComponent(task.id)}?name=${encodeURIComponent(task.name)}`)}
                renderIdentity={renderDayIdentity}
                forecastFor={(date) => forecastOn(weather.forecast, date)}
                themes={themes}
              />
            )}

            <p className="text-xs text-slate-700">
              Purple: your plan, every week. Blue: on that date only. {viewType === 'timeblock' && period !== 'month' ? 'Drag a block to move it, or use the arrow keys on it; ' : ''}Open a task to start it.
            </p>
          </div>
          </>
          )}

          {/* "Did this schedule work for you?": once per generated schedule, off
              unless NEXT_PUBLIC_SCHEDULE_FEEDBACK_ENABLED (Calendar Optimization, STEP 72). */}
          {hasAgentSchedule && <ScheduleFeedback pathId={payload?.id} />}

          {/* COMPARISON — real connections only; no fabricated schedules. A linked
              mentor/role model's actual shared day lives on their friend page. */}
          {showComparison && (
            <div className="mt-8 pt-6 border-t-2 border-purple-200">
              <h3 className="font-bold mb-4 text-lg text-slate-800 flex items-center gap-2">
                <span className="text-purple-600">👥</span> Compare with your people
              </h3>
              {(() => {
                const mentorish = [...(realConnections.mentors || []), ...(realConnections.rolemodels || [])]
                const linked = mentorish.filter((p: any) => p.target_user_id)
                if (mentorish.length === 0) {
                  return (
                    <div className="bg-purple-50 border border-purple-200 rounded-lg p-6 text-center">
                      <p className="text-sm text-slate-600 mb-3">No mentors or role models connected yet. Comparisons use your real connections&apos; shared schedules.</p>
                      <Link href="/hare-world" className="text-sm font-semibold text-purple-600 underline underline-offset-2">Find your people →</Link>
                    </div>
                  )
                }
                return (
                  <div className="space-y-2">
                    {linked.map((p: any) => (
                      <Link key={p.id} href={`/friend/${p.target_user_id}`} className="flex items-center justify-between gap-3 p-3 rounded-lg bg-white/70 border border-purple-200 hover:border-purple-400 hover:shadow-sm transition-all">
                        <span className="text-sm font-medium text-slate-800">{p.icon && p.icon !== '👤' ? p.icon : '🧑'} {p.name}{p.role ? ` · ${p.role}` : ''}</span>
                        <span className="text-xs font-semibold text-purple-600">View their schedule →</span>
                      </Link>
                    ))}
                    {linked.length === 0 && (
                      <p className="text-sm text-slate-500">Your saved {mentorish.length === 1 ? 'contact isn\u2019t' : 'contacts aren\u2019t'} linked to app accounts yet, so there&apos;s no shared schedule to show.</p>
                    )}
                  </div>
                )
              })()}
            </div>
          )}


        {/* Journal Button */}
          <div className="mt-8 text-center">
            <Link 
              href="/reflection?contextType=calendar"
              className="inline-flex items-center gap-2 px-6 py-3 bg-gradient-to-r from-amber-500 to-orange-500 text-white rounded-xl font-semibold hover:shadow-lg hover:shadow-amber-200/50 transition-all"
            >
              <Calendar className="w-5 h-5" />
              Journal / Reflection
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}

function CalendarDayIdentity({ value, date: selectedDate, weekday, fallbackTheme, dayType, pace: weatherPace }: { value: GamificationPreferences; date?: Date; weekday: string; fallbackTheme: string; dayType: string; pace?: 'fast' | 'slow' | 'unknown' }) {
  const date = selectedDate ? new Date(selectedDate) : new Date()
  if (!selectedDate) {
    const offset = (WEEKDAYS.indexOf(weekday) - (date.getDay() + 6) % 7 + 7) % 7
    date.setDate(date.getDate() + offset)
  }
  const pace = weatherPace && weatherPace !== 'unknown' ? weatherPace : /slow|low|rest|recovery|gentle/i.test(dayType) ? 'slow' : /fast|high|focus|work|busy/i.test(dayType) ? 'fast' : 'unknown'
  const animal = animalForDay(value, date, pace)
  const theme = themeForDate(value, date) || fallbackTheme
  return <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs font-normal text-blue-700">
    {/* keep-colors: the tint is an inline filter, which overrides dark mode's turn-back for pictures (globals.css) */}
    {animal && <span className="keep-colors inline-flex max-w-full"><img src={`/spirit-animals/${animal.type}.png`} alt={`${weekday}: ${animal.color} ${animal.type}`} width={32} height={32} style={{ maxWidth: '100%', filter: `hue-rotate(${ANIMAL_COLORS[animal.color]}deg)` }} /></span>}
    {theme && <span className="min-w-0 max-w-full [overflow-wrap:anywhere]">{theme}</span>}
  </div>
}

export default function CalendarView() {
  return (
    <Suspense fallback={<div className="p-8">Loading calendar...</div>}>
      <CalendarContent />
    </Suspense>
  )
}
