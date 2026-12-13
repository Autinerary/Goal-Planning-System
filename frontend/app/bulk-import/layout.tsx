import type { ReactNode } from 'react'
import NoAiGate from '@/app/components/NoAiGate'

/** No-AI mode (lib/noAi.ts): these pages are AI all the way through, so the mode shows a note in their place. */
export default function Layout({ children }: { children: ReactNode }) {
  return <NoAiGate title="Reading a pasted list is off" needs="Sorting a pasted list needs one. You can still add things one at a time.">{children}</NoAiGate>
}
