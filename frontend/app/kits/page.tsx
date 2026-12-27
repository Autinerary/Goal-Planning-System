import Link from 'next/link'
import type { Metadata } from 'next'
import PublicLanguage from '../components/PublicLanguage'
import { STARTER_KITS, kitScopeLabel, type StarterKit } from '@/lib/starterKits'

export const metadata: Metadata = {
  title: 'Starter kits · Autinerary',
  description: 'Prepare questions about support wherever you live, or choose a guide for a particular place or institution. No account needed.',
}

const linkClass = 'font-medium text-indigo-800 underline underline-offset-2 hover:text-indigo-950'

function KitList({ scope }: { scope: StarterKit['scope'] }) {
  return (
    <ul className="mt-4 space-y-3">
      {STARTER_KITS.filter((kit) => kit.scope === scope).map((kit) => (
        <li key={kit.id} className="rounded-xl border border-emerald-300 bg-emerald-50 p-5">
          <p className="mb-1 text-sm font-semibold text-emerald-800">{kitScopeLabel(kit)}</p>
          <Link href={`/kits/${kit.id}`} className={`text-lg ${linkClass}`}>{kit.title}</Link>
          <p className="mt-1 text-slate-800">{kit.summary}</p>
          <p className="mt-1 text-sm text-slate-700">{kit.steps.length} steps · {kit.forWhom}</p>
        </li>
      ))}
    </ul>
  )
}

/** Public, including when arriving from setup's “Skip to resources”. */
export default function KitsPage() {
  return (
    <main className="mx-auto max-w-3xl break-words px-4 py-8 md:py-12">
      <PublicLanguage />
      <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">Starter kits</h1>
      <p className="mt-2 text-slate-800">Start with one small step. No account, location or AI needed.</p>
      <KitList scope="worldwide" />
      <details className="mt-6 rounded-xl border border-slate-300 p-4">
        <summary className="cursor-pointer font-semibold text-indigo-800">Browse local guides (optional)</summary>
        <p className="mt-2 text-sm text-slate-800">Choose a guide only if the place or institution fits your situation. Each one links to its official sources.</p>
        <KitList scope="local" />
      </details>
      <p className="mt-6 text-sm text-slate-800">
        Looking for something else? <Link href="/start" className={linkClass}>Find starter resources for what you need today</Link>, or{' '}
        <Link href="/help#talk-now" className={linkClass}>get help right now</Link>.
      </p>
    </main>
  )
}
