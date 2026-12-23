'use client'

import { useState, Suspense, useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import axios from 'axios'
import { BACKEND_TIMEOUT_MS, isTimeout } from '@/lib/backendTimeout'
import { MessageSquare, PencilLine, Send, BookOpen, Lightbulb, Target, Brain, Heart, Sun, Moon, Palette, StickyNote } from 'lucide-react'
import BackButton from '../components/BackButton'
import QuickNoteToSelf from '../components/QuickNoteToSelf'
import { playPageTurnSound } from '@/lib/taskSound'
import AgentInsightsBanner from '../components/AgentInsightsBanner'
import { useAgentPath } from '../context/AgentPathContext'
import { useAuth } from '../context/AuthContext'
import { CrewButton } from '../crew/Crew'
import { createClient } from '@/lib/supabase/client'
import { toast } from '../components/Toaster'
import { chooseRoute, withOwnModelOrRules } from '@/lib/ownModelRoute'
import { crisisIn } from '@/lib/aiSafety'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000'

type Theme = 'dark' | 'light' | 'colorful'
type LearningOutcome = '' | 'helped' | 'no_change' | 'made_worse' | 'not_sure'

function ReflectionContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const contextType = searchParams.get('contextType') || 'path'
  const contextId = searchParams.get('contextId') || ''
  const { reflectionAnalysis, adaptation } = useAgentPath()
  const [loading, setLoading] = useState(false)
  const [theme, setTheme] = useState<Theme>('dark')
  const [showThemeMenu, setShowThemeMenu] = useState(false)
  // New Entry, All Entries (its own page) and Quick Note to Self (the team's
  // notes, October 2026). ?mode=write or ?mode=note opens one directly.
  const startMode = searchParams.get('mode')
  const [mode, setMode] = useState<'landing' | 'write' | 'note'>(startMode === 'write' || startMode === 'note' ? startMode : 'landing')
  const [learningOutcome, setLearningOutcome] = useState<LearningOutcome>('')
  const [completionPercent, setCompletionPercent] = useState(50)
  const [answers, setAnswers] = useState({
    q1: '',
    q2: '',
    q3: '',
    q4: '',
    q5: '',
  })

  // Load theme from localStorage
  useEffect(() => {
    const savedTheme = localStorage.getItem('journalTheme') as Theme
    if (savedTheme) {
      setTheme(savedTheme)
    }
  }, [])

  // Save theme to localStorage
  const handleThemeChange = (newTheme: Theme) => {
    setTheme(newTheme)
    localStorage.setItem('journalTheme', newTheme)
    setShowThemeMenu(false)
  }

  /**
   * The thing being reflected on, named.
   *
   * The first question used to read "How was it/today/this period of time?"
   * — three guesses at the subject, separated by slashes, because the copy
   * did not know what the person had opened. It does: contextType is in the
   * URL. A tester suggested exactly this ("maybe a 'How was the thing you
   * are writing about?'"), so the form now names the subject instead of
   * listing possibilities.
   */
  const SUBJECTS: Record<string, string> = {
    path: 'your path',
    race: 'this goal',
    milestone: 'this milestone',
    task: 'this task',
    calendar: 'today',
    imported: 'this entry',
    people: 'things with your people',
  }
  const subject = SUBJECTS[contextType] || 'this'

  const questions = [
    { id: 'q1', text: `How did ${subject} go?`, icon: Lightbulb, color: 'text-amber-500', bg: 'bg-amber-50', border: 'border-amber-200' },
    { id: 'q2', text: 'How well do you think it went?', icon: Target, color: 'text-emerald-500', bg: 'bg-emerald-50', border: 'border-emerald-200' },
    // q3 and q4 were "What would you improve?" and "What could we improve?".
    // Read one after the other those are the same question, and the reader
    // has to spot a single pronoun to tell them apart. One is about their
    // own approach, the other is feedback on the product; say so.
    { id: 'q3', text: 'What would you do differently next time?', icon: Brain, color: 'text-purple-500', bg: 'bg-purple-50', border: 'border-purple-200' },
    { id: 'q4', text: 'What could Autinerary have done better?', icon: MessageSquare, color: 'text-cyan-500', bg: 'bg-cyan-50', border: 'border-cyan-200' },
    { id: 'q5', text: 'Anything else on your mind?', icon: Heart, color: 'text-pink-500', bg: 'bg-pink-50', border: 'border-pink-200' },
  ]

  // Theme configurations
  const themeConfigs = {
    dark: {
      bg: 'bg-slate-800',
      card: 'surface',
      text: 'text-slate-900',
      textSecondary: 'text-slate-700',
    },
    light: {
      bg: 'bg-slate-50',
      card: 'surface',
      text: 'text-slate-900',
      textSecondary: 'text-slate-600',
    },
    colorful: {
      bg: 'bg-gradient-to-br from-pink-100 via-purple-100 to-cyan-100',
      card: 'surface',
      text: 'text-slate-900',
      textSecondary: 'text-slate-700',
    },
  }

  const currentTheme = themeConfigs[theme]

  const handleSubmit = async () => {
    setLoading(true)
    try {
      const supabase = createClient()
      const { data: { session } } = await supabase.auth.getSession()
      const body = {
        contextType,
        contextId: contextId || 'default',
        questions: questions.map((q) => ({
          id: q.id,
          question: q.text,
          answer: answers[q.id as keyof typeof answers] || ''
        })),
        freeFormText: Object.values(answers).join('\n'),
        learningFeedback: learningOutcome ? {
          outcome: learningOutcome,
          completionRate: completionPercent / 100,
          usedToolIds: [],
          pathHelpful: ['path', 'race', 'milestone', 'task'].includes(contextType)
            ? learningOutcome === 'helped'
              ? true
              : learningOutcome === 'made_worse'
                ? false
                : null
            : null,
          calendarHelpful: contextType === 'calendar'
            ? learningOutcome === 'helped'
              ? true
              : learningOutcome === 'made_worse'
                ? false
                : null
            : null,
        } : undefined,
      }
      const post = (extra: { aiReading?: false } = {}) => axios.post(`${API_URL}/api/reflections/`, { ...body, ...extra }, {
        headers: session?.access_token
          ? { Authorization: `Bearer ${session.access_token}` }
          : undefined,
        // Bounded: the backend can take over a minute to wake, and the button
        // used to spin with no end (lib/backendTimeout.ts).
        timeout: BACKEND_TIMEOUT_MS,
      })
      // Read by the person's own model when "Use my own model" is on (lib/ownModelRoute.ts); when it isn't ready the
      // entry is still saved, read only by the agents' rules, and nothing goes to a cloud model.
      const where = await chooseRoute({ ask: false })
      const result: any = await withOwnModelOrRules(where, 'reflection', body, () => post(), () => post({ aiReading: false }))
      // The safety check (backend api/routes/reflections.py), and the browser's own, which needs nothing to answer: an
      // entry that sounds like they may be at risk shows the crisis lines with their entries (lib/aiSafety.ts).
      const care = crisisIn(body.freeFormText) || !!(result?.data?.safety?.care ?? result?.safety?.care)
      // Paper/page-turn cue once the entry is saved (Liam: "for every
      // submission ... a page turning/paper sound to signify it processed").
      playPageTurnSound()
      toast.success(where.route === 'none'
        ? 'Reflection saved without AI. This device wasn’t ready.'
        : 'Reflection saved.')
      // All Entries takes the form's place, so Back from there goes to where
      // the Journal was opened from, not to an empty form or the Path.
      router.replace(`/reflection/history?saved=1${care ? '&care=1' : ''}`)
    } catch (error: any) {
      console.error('Error:', error)
      toast.error(error?.ownModel
        ? 'This device couldn’t finish the reading. Your reflection wasn’t saved, and your text is still here.'
        : isTimeout(error)
          // It may still arrive: look before sending it again, so it isn't saved twice.
          ? 'Saving is taking longer than usual. Your text is still here. In a minute, look in All Entries: if it isn’t there, try again.'
          : 'Could not save your reflection. Your text is still here. Try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className={`relative min-h-screen px-3 py-5 sm:p-7 ${currentTheme.bg}`}>
      {/* Theme Switch Button */}
      <div className="relative z-20 mx-auto mb-3 flex max-w-3xl justify-end">
        <div className="relative">
          <button
            onClick={() => setShowThemeMenu(!showThemeMenu)}
            aria-expanded={showThemeMenu}
            className="surface flex min-h-[44px] items-center gap-2 rounded-lg px-3 text-sm font-bold text-slate-800 hover:border-indigo-500"
            title="Change theme"
          >
            <Palette size={17} aria-hidden="true" /> Journal theme
          </button>
          {showThemeMenu && (
            <div className="absolute top-14 right-0 rounded-xl p-2 min-w-[150px] surface">
              <button
                onClick={() => handleThemeChange('dark')}
                className={`w-full text-left px-4 py-2 rounded-lg mb-1 flex items-center gap-2 ${
                  theme === 'dark' ? 'bg-slate-800 text-white' : 'hover:bg-slate-100 text-slate-700'
                }`}
              >
                <Moon className="w-4 h-4" />
                Dark
              </button>
              <button
                onClick={() => handleThemeChange('light')}
                className={`w-full text-left px-4 py-2 rounded-lg mb-1 flex items-center gap-2 ${
                  theme === 'light' ? 'bg-slate-200 text-slate-800' : 'hover:bg-slate-100 text-slate-700'
                }`}
              >
                <Sun className="w-4 h-4" />
                Light
              </button>
              <button
                onClick={() => handleThemeChange('colorful')}
                className={`w-full text-left px-4 py-2 rounded-lg flex items-center gap-2 ${
                  theme === 'colorful' ? 'bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white' : 'hover:bg-slate-100 text-slate-700'
                }`}
              >
                <Palette className="w-4 h-4" />
                Colorful
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="relative z-10">
      <div className="mx-auto max-w-3xl [overflow-wrap:anywhere]">
        {/* ── Landing Screen: choose new entry or view history ── */}
        {mode === 'landing' ? (
          <div className={`${currentTheme.card} rounded-2xl p-5 sm:p-8`}>
            <BackButton fallback="/path" className="mb-4" />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="plan-title">Journal</h1>
              <CrewButton id="reflection_analysis" />
            </div>
            <p className="mb-6 mt-2 text-slate-700">Write down what worked today or look back at earlier entries.</p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <button
                onClick={() => setMode('write')}
                className="flex flex-col items-start gap-2 rounded-xl border border-indigo-700 bg-indigo-700 p-4 text-left text-white hover:bg-indigo-800"
              >
                <PencilLine size={22} aria-hidden="true" />
                <span className="text-lg font-bold">New entry</span>
                <span className="text-sm">Reflect with guided questions</span>
              </button>

              <Link
                href="/reflection/history"
                className="flex flex-col items-start gap-2 rounded-xl border border-slate-300 p-4 text-indigo-800 hover:border-indigo-600"
              >
                <BookOpen size={22} aria-hidden="true" />
                <span className="text-lg font-bold">All entries</span>
                <span className="text-sm text-slate-700">Read your past journal entries</span>
              </Link>

              <button
                onClick={() => setMode('note')}
                className="flex flex-col items-start gap-2 rounded-xl border border-slate-300 p-4 text-left text-indigo-800 hover:border-indigo-600"
              >
                <StickyNote size={22} aria-hidden="true" />
                <span className="text-lg font-bold">Quick note to self</span>
                <span className="text-sm text-slate-700">A thought to keep for later</span>
              </button>
            </div>
            <div className="crew-notes mt-4">
              <AgentInsightsBanner agent="reflection_analysis" />
              <AgentInsightsBanner agent="adaptation" />
            </div>
            {/* Riipen Labs, Group 34, slide 26: a page about you, beside the journal. */}
            <p className="mt-4 text-center text-sm text-slate-700">
              Want to write about yourself, not just your day?{' '}
              <Link href="/about-me" className="font-medium text-indigo-800 underline underline-offset-2">Open About me</Link>
            </p>
          </div>
        ) : mode === 'note' ? (
        /* ── Quick Note to Self ── */
        <div className={`${currentTheme.card} rounded-2xl p-5 sm:p-8`}>
          <button
            type="button"
            onClick={() => setMode('landing')}
            className="mb-4 inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 shadow-sm hover:bg-slate-50"
          >
            ← Back to the Journal
          </button>
          <QuickNoteToSelf />
        </div>
        ) : (
        /* ── Write Mode: the entry form ── */
        <div className={`${currentTheme.card} rounded-2xl p-5 sm:p-8`}>
          {/* Back to landing */}
          <button
            type="button"
            onClick={() => setMode('landing')}
            className="mb-4 inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 shadow-sm hover:bg-slate-50"
          >
            ← Back to the Journal
          </button>
          <div className="mb-6">
            <h1 className="plan-title">New journal entry</h1>
            <p className={`${currentTheme.textSecondary} mt-2`}>Think about what went well and what you’d change next time.</p>
            {/*
              Removed: "Auto-journal captures your progress as you go".

              A tester asked what it meant, having reasonably assumed it was
              auto-save. It is neither. There is no auto-journal anywhere in
              the codebase — the string was the only trace of it. Promising a
              feature that does not exist is worse than saying nothing,
              especially next to a form someone is about to trust with their
              writing. If auto-capture gets built, this line can come back.
            */}
          </div>

          {/* Questions */}
          {(() => {
            const themes: string[] = (reflectionAnalysis?.keyThemes || reflectionAnalysis?.themes || []) as string[]
            const sentiment: string | undefined = reflectionAnalysis?.overallSentiment || reflectionAnalysis?.sentiment
            const recs: any[] = (adaptation?.recommendations || adaptation?.adjustments || []) as any[]
            const hasAny = (themes && themes.length) || sentiment || (recs && recs.length)
            if (!hasAny) return null
            return (
              <div className={`mb-6 p-4 rounded-xl border-2 ${theme === 'dark' ? 'bg-white/80 border-slate-300 text-slate-800' : 'bg-purple-50 border-purple-200 text-slate-700'}`}>
                <div className="mb-2 flex items-center gap-2 font-bold"><BookOpen size={17} aria-hidden="true" /> AI insights from past reflections</div>
                {sentiment && <div className="text-sm mb-1">Sentiment: <span className="font-semibold capitalize">{sentiment}</span></div>}
                {themes && themes.length > 0 && (
                  <div className="text-sm mb-2">
                    <span className="font-semibold">Recurring themes: </span>
                    {themes.slice(0, 5).join(' · ')}
                  </div>
                )}
                {recs && recs.length > 0 && (
                  <ul className="text-sm list-disc pl-4 space-y-1">
                    {recs.slice(0, 3).map((r: any, i: number) => (
                      <li key={i}>{typeof r === 'string' ? r : (r.description || r.action || r.title)}</li>
                    ))}
                  </ul>
                )}
              </div>
            )
          })()}

          <div className="space-y-6">
            {questions.map((q) => {
              const Icon = q.icon
              return (
                <div key={q.id}>
                  <label htmlFor={`answer-${q.id}`} className={`flex items-center gap-2 ${currentTheme.text} font-medium mb-2`}>
                    <Icon className={`h-5 w-5 shrink-0 ${theme === 'colorful' ? q.color : 'text-indigo-700'}`} aria-hidden="true" />
                    {q.text}
                  </label>
                  <textarea
                    id={`answer-${q.id}`}
                    value={answers[q.id as keyof typeof answers]}
                    onChange={(e) => setAnswers(prev => ({ 
                      ...prev, 
                      [q.id]: e.target.value 
                    }))}
                    className={`min-h-[100px] w-full resize-y rounded-xl border p-4 text-slate-900 placeholder-slate-500 ${theme === 'colorful' ? `${q.bg} ${q.border}` : 'border-slate-300 bg-white'}`}
                    placeholder="Write your thoughts here..."
                  />
                </div>
              )
            })}
          </div>

          <fieldset className={`mt-6 rounded-xl border-2 p-4 ${theme === 'dark' ? 'border-white/20 bg-white/10' : 'border-slate-200 bg-white/70'}`}>
            {/*
              A tester read the old copy and asked: "is this a feedback form,
              or something that is fed into AI? What alternative does it
              bring?" Fair questions that the text did not answer — it said
              "only this direct answer can change future agent behavior",
              which is written for someone who already knows there is a
              learning loop behind it.

              What is actually true, and now what it says: the answer is
              scoped to this user (close_adaptation_loop takes user_id_in),
              it is the only input to that loop, and "Not sure" is recorded
              but carries no reward. Nothing here trains anything for anyone
              else, and the journal text is never scored.
            */}
            <legend className={`px-2 font-semibold ${currentTheme.text}`}>Did this suggestion help you?</legend>
            <p className={`mb-1 text-sm ${currentTheme.textSecondary}`}>
              Optional. This is the one thing that changes what Autinerary suggests to <em>you</em> next
              time: say it helped and you will see more like it, say it made things worse and you will
              see less.
            </p>
            <p className={`mb-3 text-xs ${currentTheme.textSecondary}`}>
              It stays on your account and is not used to train anything for anyone else. What you write
              above is never graded or read as a rating, only this answer counts. &ldquo;Not sure&rdquo;
              is recorded and changes nothing.
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { id: 'helped', label: 'Helped' },
                { id: 'no_change', label: 'No change' },
                { id: 'made_worse', label: 'Made it worse' },
                { id: 'not_sure', label: 'Not sure' },
              ].map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={learningOutcome === option.id}
                  onClick={() => setLearningOutcome(option.id as LearningOutcome)}
                  className={`rounded-lg border-2 px-3 py-2 text-sm font-semibold transition-colors ${
                    learningOutcome === option.id
                      ? 'border-cyan-600 bg-cyan-50 text-cyan-800'
                      : 'border-slate-300 bg-white text-slate-700 hover:border-cyan-400'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            {learningOutcome && learningOutcome !== 'not_sure' && (
              <div className="mt-4">
                <div className={`text-sm font-medium ${currentTheme.text} mb-2`}>
                  How much did you complete? <span className="font-bold text-cyan-700">{completionPercent}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={10}
                  value={completionPercent}
                  aria-label="How much did you complete?"
                  onChange={(event) => setCompletionPercent(Number(event.target.value))}
                  onInput={(event) => setCompletionPercent(Number((event.target as HTMLInputElement).value))}
                  className="block w-full h-2 rounded-full appearance-none cursor-pointer"
                  style={{ background: `linear-gradient(to right, #0891b2 ${completionPercent}%, #e2e8f0 ${completionPercent}%)` }}
                />
                <div className="flex justify-between text-[0.625rem] text-slate-400 mt-1">
                  <span>0%</span><span>100%</span>
                </div>
              </div>
            )}
          </fieldset>

          {/* Removed "(more questions coming soon...)" — a note to ourselves
              that shipped to users, telling them the form is unfinished
              right at the point they are deciding whether to submit it. */}

          {/* Buttons */}
          <div className="flex flex-col sm:flex-row gap-4 mt-8">
            <button
              onClick={handleSubmit}
              disabled={loading}
              className="plan-action flex-1 disabled:opacity-50"
            >
              <Send className="w-5 h-5" />
              {loading ? 'Submitting...' : 'Submit'}
            </button>
            <Link 
              href="/reflection/history"
              className={`flex-1 flex items-center justify-center gap-2 px-6 py-4 ${
                theme === 'dark' 
                  ? 'bg-white/80 text-slate-800 border-slate-300 hover:bg-white' 
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              } rounded-xl font-bold transition-all border-2`}
            >
              <BookOpen className="w-5 h-5" />
              See previous journals
            </Link>
          </div>
        </div>
        )}
      </div>
      </div>
    </div>
  )
}

export default function ReflectionView() {
  const { supabaseUser } = useAuth()
  return (
    <Suspense fallback={<div className="min-h-screen bg-slate-50 flex items-center justify-center">Loading...</div>}>
      <ReflectionContent key={supabaseUser?.id ?? 'signed-out'} />
    </Suspense>
  )
}
