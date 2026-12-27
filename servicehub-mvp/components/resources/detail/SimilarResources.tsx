import Link from 'next/link'
import { getRatingsByResource } from '@/lib/supabase/queries'
import type { Resource } from '@/types/database'
import { Star, ChevronRight } from 'lucide-react'

interface SimilarResourcesProps {
  resources: Resource[]
}

export default async function SimilarResources({ resources }: SimilarResourcesProps) {
  const preview = resources.slice(0, 3)

  const previewWithRatings = await Promise.all(
    preview.map(async (resource) => {
      const ratings = await getRatingsByResource(resource.id)
      const averageRating =
        ratings.length > 0
          ? ratings.reduce((sum, r) => sum + r.overall_score, 0) / ratings.length
          : 0
      return { ...resource, averageRating, ratingCount: ratings.length }
    })
  )

  if (previewWithRatings.length === 0) return null

  const category = resources[0]?.category || ''

  return (
    <section className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-base font-semibold text-gray-900">Similar resources</h2>
        <Link
          href={`/search?categories=${encodeURIComponent(category)}`}
          className="flex items-center gap-1 text-sm font-medium text-blue-600 hover:text-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 rounded"
        >
          See all
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      <ul className="divide-y divide-gray-100">
        {previewWithRatings.map((resource: any) => (
          <li key={resource.id}>
            <Link
              href={resource.kind === 'product' ? `/shop/${resource.id}` : `/resources/${resource.id}`}
              className="flex items-center justify-between gap-3 py-3 hover:bg-gray-50 -mx-2 px-2 rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-gray-900 truncate" data-no-i18n="true">{resource.name}</p>
                <p className="text-xs text-gray-500 capitalize mt-0.5">{resource.category}</p>
              </div>
              {resource.averageRating > 0 && (
                <span className="shrink-0 flex items-center gap-1 text-xs text-gray-600">
                  <Star className="h-3 w-3 fill-yellow-400 text-yellow-400" aria-hidden="true" />
                  {resource.averageRating.toFixed(1)}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}