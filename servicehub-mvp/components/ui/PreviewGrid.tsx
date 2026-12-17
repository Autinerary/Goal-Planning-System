import type { ReactNode } from 'react'

/** Keep the first few cards readable without losing the rest of a collection.
 * Native disclosure keeps focus on the same control when the list closes. */
export default function PreviewGrid({ children, more }: { children: ReactNode[]; more: string }) {
  const grid = 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3'
  return (
    <>
      <div className={grid}>{children.slice(0, 3)}</div>
      {children.length > 3 && (
        <details className="mt-3">
          <summary className="w-fit cursor-pointer rounded-lg py-3 font-bold text-indigo-800 hover:underline">{more}</summary>
          <div className={grid}>{children.slice(3)}</div>
        </details>
      )}
    </>
  )
}