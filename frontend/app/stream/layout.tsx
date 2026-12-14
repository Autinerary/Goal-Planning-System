import type { ReactNode } from 'react'
import NoAiGate from '@/app/components/NoAiGate'

/** No-AI mode (lib/noAi.ts): Stream is an AI model reading a message, so the mode shows a note in its place. */
export default function Layout({ children }: { children: ReactNode }) {
  return <NoAiGate title="Stream is off" needs="Stream needs one to read a message, so it is switched off for your account.">{children}</NoAiGate>
}
