'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { HomeList } from '@/lib/homeLists'
import { useLanguage } from '@/components/layout/Language'

/** Only the selected list is rendered on the server. Avoid prefetching
 * unseen lists, especially personal suggestions. Back restores the choice. */
export default function SectionCarousel({ available, active }: { available: HomeList[]; active: HomeList }) {
  const router = useRouter()
  const { t } = useLanguage()
  const index = available.findIndex(item => item.id === active.id)
  const href = (id: string) => `/?collection=${id}`
  const go = (id: string) => router.push(href(id), { scroll: false })
  return (
    <nav className="flex items-center gap-2 border-b border-slate-300 py-2" aria-label={t('Browse resource lists')}>
      <div className="hidden flex-1 flex-wrap gap-2 lg:flex">
        {available.slice(0, 3).map(item => (
          <Link key={item.id} href={href(item.id)} scroll={false} prefetch={false}
            aria-current={active.id === item.id ? 'page' : undefined}
            className="inline-flex min-h-[44px] items-center rounded-xl px-4 font-bold text-slate-700 hover:bg-indigo-50 aria-[current]:bg-indigo-100 aria-[current]:text-indigo-950">
            {t(item.title)}
          </Link>
        ))}
      </div>
      <select className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-2 font-bold text-indigo-900 lg:hidden"
        aria-label={t('Resource list')} value={active.id} onChange={e => go(e.target.value)}>
        {available.map(item => <option value={item.id} key={item.id}>{t(item.title)}</option>)}
      </select>
      <select className="hidden min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 font-bold text-indigo-900 lg:block"
        aria-label={t('More resource lists')} value={index < 3 ? '' : active.id} onChange={e => go(e.target.value)}>
        <option disabled value="">{t('More lists')}</option>
        {available.slice(3).map(item => <option value={item.id} key={item.id}>{t(item.title)}</option>)}
      </select>
      <button type="button" aria-label={t('Previous section')} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl hover:bg-indigo-50 disabled:opacity-40" disabled={index === 0} onClick={() => go(available[index - 1].id)}><ChevronLeft size={20} aria-hidden="true" /></button>
      <button type="button" aria-label={t('Next section')} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl hover:bg-indigo-50 disabled:opacity-40" disabled={index === available.length - 1} onClick={() => go(available[index + 1].id)}><ChevronRight size={20} aria-hidden="true" /></button>
      <span className="sr-only" role="status">{t(active.title)}</span>
    </nav>
  )
}