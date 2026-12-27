'use client'

import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import ChatNext from './ChatNext'
import type { NextMove } from '@/lib/chatLookup'
import { placeText, savedLocation } from '@/lib/savedLocation'

/** For a step no service fits, somewhere to go from here: a message to send and other places to look, for the town
 * on the person's profile. Worked out in the browser. Loaded only then, because most steps have services. */
export default function StepNext({ step }: { step: string }) {
  const who = useAuth().supabaseUser?.id
  const [next, setNext] = useState<NextMove>()
  useEffect(() => {
    let live = true
    Promise.all([import('@/lib/search/nextSteps'), who ? savedLocation(who) : null])
      .then(([{ nextForStep }, place]) => { if (live) setNext(nextForStep(step, place ? placeText(place) : '')) }, () => {})
    return () => { live = false }
  }, [step, who])
  return next && (next.message || next.links.length > 0) ? <ChatNext next={next} t={text => text} /> : null
}
