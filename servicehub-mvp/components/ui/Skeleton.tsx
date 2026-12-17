'use client'

interface SkeletonProps {
  className?: string
  variant?: 'text' | 'card' | 'circle'
}

export default function Skeleton({ className = '', variant = 'text' }: SkeletonProps) {
  const baseClasses = 'animate-pulse bg-gray-200'
  
  const variantClasses = {
    text: 'h-4 rounded',
    card: 'h-48 rounded-lg',
    circle: 'h-12 w-12 rounded-full',
  }

  return (
    <div
      className={`${baseClasses} ${variantClasses[variant]} ${className}`}
      role="status"
      aria-label="Loading"
    >
      <span className="sr-only">Loading...</span>
    </div>
  )
}

export function HomeListSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" role="status" aria-label="Loading resources">
      {[0, 1, 2].map(i => <ResourceCardSkeleton key={i} />)}
    </div>
  )
}

export function ResourceCardSkeleton() {
  return (
    <div className="hub-sheet p-4" aria-hidden="true">
      <div className="listing-cover -mx-4 -mt-4 mb-4 rounded-t-2xl bg-slate-200" />
      <div className="flex items-center justify-between mb-4">
        <div className="h-5 bg-gray-200 rounded w-24"></div>
      </div>
      <div className="h-6 bg-gray-200 rounded w-3/4 mb-2"></div>
      <div className="h-4 bg-gray-200 rounded w-full mb-2"></div>
      <div className="h-4 bg-gray-200 rounded w-2/3 mb-4"></div>
      <div className="flex items-center space-x-4 mb-4">
        <div className="h-4 bg-gray-200 rounded w-16"></div>
        <div className="h-4 bg-gray-200 rounded w-20"></div>
      </div>
      <div className="h-4 bg-gray-200 rounded w-32"></div>
    </div>
  )
}
