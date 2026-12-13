import type { ReactNode } from 'react'
import NoAiGate from '@/app/components/NoAiGate'

/** No-AI mode (lib/noAi.ts): these pages are AI all the way through, so the mode shows a note in their place. */
export default function Layout({ children }: { children: ReactNode }) {
  return <NoAiGate title="The assistant is off" needs="The assistant needs one, so it is switched off for your account.">{children}</NoAiGate>
}
