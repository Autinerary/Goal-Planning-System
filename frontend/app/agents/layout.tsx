import type { ReactNode } from 'react'
import NoAiGate from '@/app/components/NoAiGate'

/** No-AI mode (lib/noAi.ts): these pages are AI all the way through, so the mode shows a note in their place. */
export default function Layout({ children }: { children: ReactNode }) {
  return <NoAiGate title="My agents are off" needs="Agents need one, so they are switched off for your account.">{children}</NoAiGate>
}
