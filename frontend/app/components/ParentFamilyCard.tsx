'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Plus, ChevronRight, Loader2 } from 'lucide-react'
import { computeAge } from '@/lib/age'
import PathArt from './brand/PathArt'

interface Child {
  id: string
  name: string
  dateOfBirth: string | null
  hasCompletedOnboarding: boolean
  hasPath: boolean
}

/**
 * "Your family" on the parent view's Home (lib/parentView.ts): the children
 * whose accounts you manage, from the Family page, each a click from their
 * page there (how their plan is going, read-only); with none yet, how to add
 * one. Replaces the "Planning for someone else?" card, which only pointed to
 * the Family page.
 */
export default function ParentFamilyCard() {
  const [children, setChildren] = useState<Child[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let live = true
    fetch('/api/family/children', { cache: 'no-store', credentials: 'include' })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status))
        return res.json()
      })
      .then((j) => { if (live) setChildren(Array.isArray(j?.children) ? j.children : []) })
      .catch(() => { if (live) setFailed(true) })
    return () => { live = false }
  }, [])

  return (
    <section aria-labelledby="your-family-heading" className="mb-6 rounded-2xl border border-slate-200 bg-[#fffcf4] p-4 sm:p-5" data-parent-family>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="your-family-heading" className="flex items-center gap-2 text-lg font-bold text-slate-900">
          <PathArt place="family" className="w-12" />
          Your family
        </h2>
        {children && children.length > 0 && (
          <Link href="/family" className="text-sm font-medium text-indigo-800 underline underline-offset-2 hover:text-indigo-950">
            Add another child
          </Link>
        )}
      </div>

      {failed ? (
        <p className="mt-2 text-sm text-slate-700">
          Your children’s accounts are on the{' '}
          <Link href="/family" className="font-medium text-indigo-800 underline underline-offset-2 hover:text-indigo-950">Family page</Link>.
        </p>
      ) : children === null ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-slate-600">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading your family…
        </p>
      ) : children.length === 0 ? (
        <>
          <p className="mt-2 text-sm text-slate-700">
            Manage an account for a child under 18 and follow their plan here.
          </p>
          <Link
            href="/family"
            className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> Add your child
          </Link>
        </>
      ) : (
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {children.map((c) => {
            const age = c.dateOfBirth ? computeAge(c.dateOfBirth) : null
            const status = c.hasPath ? 'Has a plan' : c.hasCompletedOnboarding ? 'Set up, no plan yet' : 'Not set up yet'
            return (
              <li key={c.id}>
                <Link
                  href={`/family/${encodeURIComponent(c.id)}`}
                  className="flex h-full items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 hover:border-indigo-400 hover:bg-indigo-50"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-lg font-bold text-indigo-800">
                      {(c.name || '?').charAt(0).toUpperCase()}
                    </span>
                    <span className="min-w-0">
                      <span className="block font-bold text-slate-900">
                        {c.name}{age != null ? `, ${age}` : ''}
                      </span>
                      <span className="block text-sm text-slate-700">{status}</span>
                    </span>
                  </span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-slate-500" aria-hidden="true" />
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
