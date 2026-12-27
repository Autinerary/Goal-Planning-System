'use client'

import { useNoAi } from '@/lib/useNoAi'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Mic, MicOff, Volume2, VolumeX, X, ChevronLeft, ChevronRight, Hand, Signpost, ShoppingCart, Flame, type LucideIcon, Map as MapIcon } from 'lucide-react'
import { loadPreferences } from '@/lib/preferences'
import { speakAll } from '@/lib/speech'
import { introCommand, listenFor } from '@/lib/voiceCommands'

/**
 * First-run introduction overlay (Eliyana: "a microphone button would be a good
 * addition for the first steps/introduction to the app").
 *
 * A short scripted walkthrough that ALSO:
 *  - narrates each step aloud via the Web Speech API (SpeechSynthesis / TTS),
 *    toggleable, and
 *  - offers a microphone button for hands-free voice commands
 *    ("next", "back", "skip", "start") via SpeechRecognition.
 *
 * Both speech features degrade gracefully: where the browser lacks support
 * (e.g. Firefox / older Safari for recognition) the control is disabled with a
 * tooltip and the on-screen buttons still drive the whole flow. Shows once,
 * gated by a localStorage flag. Mount on the first post-onboarding screen.
 */

const SEEN_KEY = 'autinerary_intro_seen'

interface Step {
  /** A plain icon (Riipen Labs, Group 18: the emoji read as generic). */
  icon: LucideIcon
  title: string
  body: string
}

const STEPS: Step[] = [
  {
    icon: Hand,
    title: 'Welcome to your journey',
    body: "Here's a quick tour. You can tap Next, or press the microphone and say 'next' to go hands-free.",
  },
  {
    icon: MapIcon,
    title: 'Your Path',
    body: 'All your goals live on one map as races. This is your home base. Start simple, and more appears as you go.',
  },
  {
    icon: Signpost,
    title: 'Milestones',
    body: 'Each milestone pairs the tools you use with the norms they help with. Rate what helps as you go.',
  },
  {
    icon: ShoppingCart,
    title: 'The Pit Stop',
    body: 'Your cart of tools and supports. Add what helps, skip the rest.',
  },
  {
    icon: Flame,
    title: 'Active days',
    body: 'Each day you visit counts, even if you take a break in between. Finish a task to grow your island garden.',
  },
]

/** Minimal shape of the browser SpeechRecognition we use (typed loosely). */
type SpeechRecognitionLike = {
  lang: string
  continuous: boolean
  interimResults: boolean
  start: () => void
  stop: () => void
  onresult: ((e: any) => void) | null
  onend: (() => void) | null
  onerror: (() => void) | null
}

export default function FirstRunIntro() {
  const [visible, setVisible] = useState(false)
  const [step, setStep] = useState(0)
  const [ttsOn, setTtsOn] = useState(true)
  const [listening, setListening] = useState(false)

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window
  // Not in No-AI mode (lib/noAi.ts): the browser sends what it hears to its maker's speech service.
  const noAi = useNoAi()
  const sttSupported =
    !noAi &&
    typeof window !== 'undefined' &&
    ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition)

  // Opened on request, not by itself. The app tour (InteractiveDemo) is the
  // one first-run tour; when both opened on their own on the first visit to
  // the Path, a brand-new user got two walkthroughs stacked on top of each
  // other, and skipping one left the other in place (found in a live
  // end-to-end test). The app tour's first card offers this voice-guided
  // version instead: "Prefer it read aloud?"
  useEffect(() => {
    const open = () => {
      setStep(0)
      setVisible(true)
    }
    window.addEventListener('autinerary:start-voice-intro', open)
    return () => window.removeEventListener('autinerary:start-voice-intro', open)
  }, [])

  const stopSpeaking = useCallback(() => {
    try {
      if (ttsSupported) window.speechSynthesis.cancel()
    } catch {
      /* ignore */
    }
  }, [ttsSupported])

  const stopListening = useCallback(() => {
    try {
      recognitionRef.current?.stop()
    } catch {
      /* ignore */
    }
    setListening(false)
  }, [])

  const finish = useCallback(() => {
    stopSpeaking()
    stopListening()
    try {
      localStorage.setItem(SEEN_KEY, '1')
    } catch {
      /* ignore */
    }
    setVisible(false)
  }, [stopSpeaking, stopListening])

  const go = useCallback(
    (dir: 1 | -1) => {
      setStep((s) => Math.min(STEPS.length - 1, Math.max(0, s + dir)))
    },
    []
  )

  // Narrate the current step when it changes (if TTS is on).
  useEffect(() => {
    if (!visible || !ttsOn || !ttsSupported) return
    const { title, body } = STEPS[step]
    try {
      speakAll([title, body])
    } catch {
      /* ignore */
    }
    return () => stopSpeaking()
  }, [visible, step, ttsOn, ttsSupported, stopSpeaking])

  // Stop everything if unmounted.
  useEffect(() => () => {
    stopSpeaking()
    stopListening()
  }, [stopSpeaking, stopListening])

  const handleVoiceCommand = useCallback(
    (transcript: string) => {
      const command = introCommand(transcript, loadPreferences().language)
      if (command === 'skip') finish()
      else if (command) go(command === 'next' ? 1 : -1)
    },
    [go, finish]
  )

  const toggleListening = useCallback(() => {
    if (!sttSupported) return
    if (listening) {
      stopListening()
      return
    }
    try {
      const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
      const rec: SpeechRecognitionLike = new Ctor()
      rec.lang = listenFor(loadPreferences().language, navigator.languages)
      rec.continuous = false
      rec.interimResults = false
      rec.onresult = (e: any) => {
        const transcript = e?.results?.[0]?.[0]?.transcript || ''
        handleVoiceCommand(transcript)
      }
      rec.onend = () => setListening(false)
      rec.onerror = () => setListening(false)
      recognitionRef.current = rec
      rec.start()
      setListening(true)
    } catch {
      setListening(false)
    }
  }, [sttSupported, listening, stopListening, handleVoiceCommand])

  if (!visible) return null

  const current = STEPS[step]
  const isLast = step === STEPS.length - 1

  return (
    /* Same two fixes as InteractiveDemo: the overlay scrolls so a tall card
       stays reachable at 100% zoom, and the whole-page blur is gone. */
    <div className="fixed inset-0 z-[55] flex items-center justify-center overflow-y-auto bg-slate-900/50 p-4">
      <div className="relative my-auto w-full max-w-md max-h-[calc(100vh-2rem)] overflow-y-auto bg-white rounded-2xl shadow-2xl p-6 sm:p-8">
        {/* Skip */}
        <button
          onClick={finish}
          className="absolute top-4 right-4 p-1.5 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100"
          aria-label="Skip intro"
          title="Skip"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="text-center">
          <current.icon className="mx-auto mb-3 h-12 w-12 text-indigo-700" aria-hidden="true" />
          <h2 className="text-2xl font-bold text-slate-800 mb-2">{current.title}</h2>
          <p className="text-slate-600">{current.body}</p>
        </div>

        {/* Voice controls */}
        <div className="mt-6 flex items-center justify-center gap-3">
          <button
            onClick={toggleListening}
            disabled={!sttSupported}
            title={
              sttSupported
                ? listening
                  ? 'Listening… say "next", "back", or "skip"'
                  : 'Tap and speak a command'
                : 'Voice commands aren’t supported in this browser'
            }
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold border-2 transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
              listening
                ? 'bg-red-50 border-red-300 text-red-600 animate-pulse'
                : 'bg-cyan-50 border-cyan-300 text-cyan-700 hover:bg-cyan-100'
            }`}
          >
            {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            {listening ? 'Listening…' : 'Voice'}
          </button>

          <button
            onClick={() => {
              if (ttsOn) stopSpeaking()
              setTtsOn((v) => !v)
            }}
            disabled={!ttsSupported}
            title={ttsSupported ? (ttsOn ? 'Mute narration' : 'Read aloud') : 'Narration isn’t supported in this browser'}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold border border-slate-200 text-slate-600 hover:bg-slate-50 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {ttsOn && ttsSupported ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            {ttsOn ? 'Narrating' : 'Muted'}
          </button>
        </div>

        {/* Progress dots */}
        <div className="mt-6 flex items-center justify-center gap-1.5">
          {STEPS.map((_, i) => (
            <span
              key={i}
              className={`h-1.5 rounded-full transition-all ${i === step ? 'w-5 bg-cyan-500' : 'w-1.5 bg-slate-300'}`}
            />
          ))}
        </div>

        {/* Nav */}
        <div className="mt-6 flex items-center justify-between gap-3">
          <button
            onClick={() => go(-1)}
            disabled={step === 0}
            className="inline-flex items-center gap-1 px-3 py-2 text-sm font-medium text-slate-500 hover:text-slate-800 disabled:opacity-30"
          >
            <ChevronLeft className="w-4 h-4" /> Back
          </button>
          <button onClick={finish} className="text-xs text-slate-400 hover:text-slate-600 underline">
            Skip tour
          </button>
          <button
            onClick={() => (isLast ? finish() : go(1))}
            className="inline-flex items-center gap-1 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white text-sm font-semibold hover:shadow-lg transition-all"
          >
            {isLast ? 'Start exploring' : 'Next'}
            {!isLast && <ChevronRight className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </div>
  )
}
