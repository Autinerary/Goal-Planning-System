import type { ReactNode } from 'react'
import NoAiGate from '@/app/components/NoAiGate'

/** No-AI mode (lib/noAi.ts): these pages are AI all the way through, so the mode shows a note in their place. */
export default function Layout({ children }: { children: ReactNode }) {
  return <NoAiGate title="Your own model is off" needs="That includes a model on your own device, and using what you wrote to tune one.">{children}</NoAiGate>
}
