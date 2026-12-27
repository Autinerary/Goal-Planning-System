import type { SourceCard } from '@/lib/chatLookup'
import { goHubHref } from '@/lib/serviceHub'

export default function SourceCards({ cards }: { cards: SourceCard[] }) {
  return <div className="space-y-2 text-sm">
    {cards.map(card => <a key={card.id} className="block break-words rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-slate-900" href={goHubHref(`/resources/${encodeURIComponent(card.id)}`)}>
      <span className="block text-xs">ResourceHub · {card.from}</span>
      <strong className="underline" data-no-i18n="true">{card.name}</strong>
      <span className="block">{card.cost}</span>
      {card.note && <span className="block font-medium text-amber-900">{card.note}</span>}
    </a>)}
    <a href={goHubHref('/search')} className="underline">Search ResourceHub</a>
  </div>
}