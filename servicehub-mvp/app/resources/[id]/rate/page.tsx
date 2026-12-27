'use client'

import { Suspense, useState, useEffect, useRef } from 'react'
import { useRouter, useParams, useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import Navbar from '@/components/layout/Navbar'
import Footer from '@/components/layout/Footer'
import Breadcrumbs from '@/components/layout/Breadcrumbs'
import StarRating from '@/components/ratings/StarRating'
import BarrierRatingInput from '@/components/ratings/BarrierRatingInput'
import ImageUpload from '@/components/ratings/ImageUpload'
import { ToastContainer } from '@/components/ui/Toast'
import type { Toast } from '@/components/ui/Toast'
import { ArrowLeft, Save, Camera } from 'lucide-react'
import Link from 'next/link'
import type { Resource, UserBarrier, Rating } from '@/types/database'
import type { BarrierScores } from '@/types/database'
import type { RatingAccess } from '@/lib/ratings/access'
import RatingAccessPanel from '@/components/resources/detail/RatingAccessPanel'
import RulesDialog, { useCommunityRules } from '@/components/community/RulesDialog'
import { WAIT_BUCKETS, isWaitBucket } from '@/lib/waits'

const MAX_COMMENT_LENGTH = 500

export default function RateResourcePage() {
  return (
    <Suspense fallback={null}>
      <RateResourceContent />
    </Suspense>
  )
}

function RateResourceContent() {
  const params = useParams()
  const router = useRouter()
  const searchParams = useSearchParams()
  const resourceId = params.id as string
  const proofRequired = searchParams?.get('proof') === 'required'

  const [resource, setResource] = useState<Resource | null>(null)
  const [userBarriers, setUserBarriers] = useState<UserBarrier[]>([])
  const [existingRating, setExistingRating] = useState<Rating | null>(null)
  const [loading, setLoading] = useState(true)
  // Why the resource couldn't be loaded. Shown in the page, with the navbar:
  // it used to be a toast on a blank page (bug audit, 17 November 2026, item 33).
  const [loadError, setLoadError] = useState('')
  // Saved, but held for a quick review before it shows on the listing. Said
  // here in the page: a toast and a move to the listing implied it was live.
  const [savedForReview, setSavedForReview] = useState(false)
  const savedPanel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (savedForReview) savedPanel.current?.focus()
  }, [savedForReview])

  // Form state
  const [overallRating, setOverallRating] = useState(0)
  const [barrierRatings, setBarrierRatings] = useState<{
    [key: string]: { enabled: boolean; rating: number }
  }>({})
  const [comment, setComment] = useState('')
  // How long they waited (the 5Qs report: wait times; STEP 83). Optional.
  const [waitBucket, setWaitBucket] = useState('')
  // The community rules, before a first rating (the Tidbits round, Goal 2).
  const rules = useCommunityRules()
  const [rulesOpen, setRulesOpen] = useState(false)
  const [rulesSeen, setRulesSeen] = useState(false)
  const [images, setImages] = useState<File[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [toasts, setToasts] = useState<Toast[]>([])
  // Whether they may rate (Goal 5): in their team, recommended, or used before.
  const [access, setAccess] = useState<RatingAccess | null>(null)
  const checkAccess = () =>
    fetch(`/api/resources/${resourceId}/rating-access`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setAccess(j?.access || null))
      .catch(() => {})
  useEffect(() => {
    if (resourceId) void checkAccess()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resourceId])

  // Fetch data
  useEffect(() => {
    async function fetchData() {
      try {
        const supabase = createClient()
        const {
          data: { user },
        } = await supabase.auth.getUser()

        if (!user) {
          router.push('/login')
          return
        }

        // Fetch all data from API
        const response = await fetch(`/api/resources/${resourceId}/rate`)
        if (!response.ok) {
          if (response.status === 404) {
            addToast('Resource not found', 'error')
            router.push('/search')
            return
          }
          throw new Error('Failed to fetch resource data')
        }

        const data = await response.json()
        setResource(data.resource)
        setUserBarriers(data.barriers || [])

        // Load existing rating if it exists
        if (data.existingRating) {
          const rating = data.existingRating
          setExistingRating(rating)
          setOverallRating(rating.overall_score)
          setComment(rating.comment || '')
          if (isWaitBucket((rating as any).wait_bucket)) setWaitBucket((rating as any).wait_bucket)

          // Load barrier ratings if they exist
          if (rating.barrier_scores && data.barriers) {
            const scores = rating.barrier_scores as BarrierScores
            const barrierRatingsMap: {
              [key: string]: { enabled: boolean; rating: number }
            } = {}

            data.barriers.forEach((barrier: UserBarrier) => {
              const barrierKey = `${barrier.barrier_category}:${barrier.barrier_type}`
              const score = scores[barrier.barrier_type] || scores[barrier.barrier_category]
              if (score) {
                barrierRatingsMap[barrierKey] = { enabled: true, rating: score }
              }
            })

            setBarrierRatings(barrierRatingsMap)
          }
        }
      } catch (error) {
        console.error('Error fetching data:', error)
        setLoadError('This resource couldn’t be loaded just now. Please try again in a moment.')
      } finally {
        setLoading(false)
      }
    }

    if (resourceId) {
      fetchData()
    }
  }, [resourceId, router])

  const addToast = (message: string, type: Toast['type'] = 'info') => {
    const id = Math.random().toString(36).substring(7)
    setToasts((prev) => [...prev, { id, message, type, duration: 5000 }])
  }

  const removeToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }

  const handleBarrierRatingChange = (barrierKey: string, enabled: boolean, rating: number) => {
    setBarrierRatings((prev) => ({
      ...prev,
      [barrierKey]: { enabled, rating },
    }))
  }

  const sanitizeInput = (text: string): string => {
    // Basic sanitization - remove potentially harmful characters
    return text.replace(/<[^>]*>/g, '').trim()
  }

  const uploadImages = async (resourceId: string, userId: string): Promise<string[]> => {
    if (images.length === 0) return []

    const uploadedUrls: string[] = []

    try {
      for (let i = 0; i < images.length; i++) {
        const image = images[i]
        const formData = new FormData()
        formData.append('file', image)
        formData.append('resourceId', resourceId)
        formData.append('index', i.toString())

        const response = await fetch('/api/storage/upload', {
          method: 'POST',
          body: formData,
        })

        if (!response.ok) {
          const data = await response.json()
          throw new Error(data.error || `Failed to upload image ${i + 1}`)
        }

        const data = await response.json()
        uploadedUrls.push(data.url)
      }
    } catch (error: any) {
      // Clean up uploaded images if any failed
      // Note: In production, you might want to implement cleanup for uploaded images
      throw error
    }

    return uploadedUrls
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    // The community rules, before a first rating (the Tidbits round, Goal 2).
    if (rules.needed && !existingRating) {
      setRulesOpen(true)
      return
    }

    if (overallRating === 0) {
      addToast('Please select an overall rating', 'error')
      return
    }

    if (proofRequired && images.length === 0) {
      addToast('Please upload at least one photo as proof of going', 'error')
      return
    }

    const sanitizedComment = sanitizeInput(comment)
    if (sanitizedComment.length > MAX_COMMENT_LENGTH) {
      addToast(`Comment must be ${MAX_COMMENT_LENGTH} characters or less`, 'error')
      return
    }

    setSubmitting(true)

    try {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()

      if (!user) {
        addToast('You must be logged in to submit a rating', 'error')
        router.push('/login')
        return
      }

      // Build barrier scores from enabled barriers
      const barrierScores: BarrierScores = {}
      Object.entries(barrierRatings).forEach(([barrierKey, data]) => {
        if (data.enabled && data.rating > 0) {
          const [, barrierType] = barrierKey.split(':')
          barrierScores[barrierType] = data.rating
        }
      })

      // Upload images if any
      let imageUrls: string[] = []
      if (images.length > 0) {
        try {
          imageUrls = await uploadImages(resourceId, user.id)
        } catch (error: any) {
          addToast(error.message || 'Failed to upload images', 'error')
          setSubmitting(false)
          return
        }
      }

      // Submit rating
      const response = await fetch(`/api/resources/${resourceId}/ratings`, {
        method: existingRating ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          overall_score: overallRating,
          barrier_scores: Object.keys(barrierScores).length > 0 ? barrierScores : undefined,
          comment: sanitizedComment || undefined,
          image_urls: imageUrls.length > 0 ? imageUrls : undefined,
          wait_bucket: waitBucket || undefined,
        }),
      })

      if (!response.ok) {
        const data = await response.json()
        throw new Error(data.error || 'Failed to submit rating')
      }

      const result = await response.json().catch(() => null)
      // flag_for_review: waiting for a moderator (the route reports a held
      // rating this way), so it isn't on the listing yet.
      if (result?.validation?.decision === 'flag_for_review' || result?.held === true || result?.pending_review === true) {
        setSavedForReview(true)
        return
      }

      addToast(
        existingRating ? 'Rating updated successfully!' : 'Rating submitted successfully!',
        'success'
      )

      // Redirect after short delay
      setTimeout(() => {
        router.push(`/resources/${resourceId}`)
      }, 1000)
    } catch (error: any) {
      console.error('Error submitting rating:', error)
      addToast(error.message || 'Failed to submit rating. Please try again.', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col">
        <Navbar />
        <main className="flex-1 flex items-center justify-center">
          <div className="animate-pulse text-gray-600">Loading...</div>
        </main>
        <Footer />
      </div>
    )
  }

  if (!resource) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col">
        <Navbar />
        <main className="flex-1">
          <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
            {loadError ? (
              <div role="alert" className="rounded-lg border border-gray-200 bg-white p-6">
                <h1 className="text-xl font-semibold text-gray-900">The rating page didn’t open</h1>
                <p className="mt-2 text-gray-700">{loadError}</p>
                <div className="mt-4 flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
                  >
                    Try again
                  </button>
                  <Link href={`/resources/${resourceId}`} className="text-sm font-medium text-blue-700 underline underline-offset-2">
                    Back to the listing
                  </Link>
                </div>
              </div>
            ) : (
              // On the way to sign-in or to search.
              <p className="text-gray-600">One moment…</p>
            )}
          </div>
        </main>
        <Footer />
      </div>
    )
  }

  if (access && access.signed_in && !access.can_rate) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col">
        <Navbar />
        <main className="flex-1">
          <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
            <Link href={`/resources/${resource.id}`} className="inline-flex items-center gap-2 text-sm text-gray-700 hover:text-gray-900">
              <ArrowLeft className="w-4 h-4" aria-hidden="true" /> Back to {resource.name}
            </Link>
            <h1 className="mt-4 text-2xl font-bold text-gray-900">Rate {resource.name}</h1>
            <div className="mt-4 rounded-lg border border-gray-200 bg-white">
              <RatingAccessPanel resourceId={resource.id} resourceName={resource.name} access={access} onCanRate={() => void checkAccess()} />
            </div>
          </div>
        </main>
        <Footer />
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <Navbar />

      <main className="flex-1">
        <ToastContainer toasts={toasts} onRemove={removeToast} />
        <RulesDialog
          open={rulesOpen || (rules.needed && !existingRating && !loading && !rulesSeen)}
          reason="rating"
          onClose={() => {
            setRulesOpen(false)
            setRulesSeen(true)
          }}
          onAgree={async () => {
            const ok = await rules.accept()
            if (ok) {
              setRulesOpen(false)
              setRulesSeen(true)
            }
            return ok
          }}
        />

        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <Breadcrumbs
            items={[
              { label: 'Home', href: '/' },
              { label: 'Search', href: '/search' },
              { label: resource.category, href: `/search?categories=${resource.category}` },
              { label: resource.name, href: `/resources/${resource.id}` },
              { label: existingRating ? 'Edit Rating' : 'Rate Resource', href: '#' },
            ]}
          />

          <div className="mt-6 mb-6">
            <Link
              href={`/resources/${resource.id}`}
              className="inline-flex items-center gap-2 text-sm text-gray-600 hover:text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 rounded"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              Back to {resource.name}
            </Link>
          </div>

          <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6 sm:p-8">
            <div className="mb-6">
              <h1 className="text-2xl font-bold text-gray-900 mb-2">
                {existingRating ? 'Edit Your Rating' : 'Rate This Resource'}
              </h1>
              <p className="text-gray-600" data-no-i18n="true">{resource.name}</p>
            </div>

            {savedForReview ? (
              <div
                ref={savedPanel}
                tabIndex={-1}
                role="status"
                className="rounded-lg border border-blue-200 bg-blue-50 p-5 text-gray-900 outline-none"
              >
                <p className="font-semibold">Thanks, your rating is saved.</p>
                <p className="mt-1 text-gray-800">
                  {`It isn’t on ${resource.name}’s page yet. It shows there once it has had a quick review.`}
                </p>
                <Link
                  href={`/resources/${resource.id}`}
                  className="mt-4 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
                >
                  <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                  Back to {resource.name}
                </Link>
              </div>
            ) : (
            <>
            {proofRequired && (
              <div className="mb-6 flex items-start gap-3 p-4 bg-gradient-to-r from-blue-50 to-purple-50 border border-blue-200 rounded-lg">
                <Camera className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" aria-hidden="true" />
                <div className="text-sm text-gray-800">
                  <p className="font-semibold text-blue-900">Proof of going required</p>
                  <p className="mt-1">
                    Since this is a completed resource, please attach at least one photo as proof (a sign, receipt, room, event badge, etc.). This helps keep ratings authentic for everyone.
                  </p>
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-8">
              {/* Overall Rating */}
              <div>
                <StarRating
                  value={overallRating}
                  onChange={setOverallRating}
                  required
                  label="Overall Rating"
                  size="lg"
                />
              </div>

              {/* Barrier Ratings */}
              {userBarriers.length > 0 && (
                <div>
                  <BarrierRatingInput
                    barriers={userBarriers}
                    values={barrierRatings}
                    onChange={handleBarrierRatingChange}
                  />
                </div>
              )}

              {/* How long they waited: for services, not articles. */}
              {resource.category !== 'commentary' && (
                <div>
                  <label htmlFor="wait" className="block text-sm font-medium text-gray-900 mb-1">
                    How long did you wait? <span className="text-gray-700 text-xs">(Optional)</span>
                  </label>
                  <p className="mb-2 text-xs text-gray-700">From first contacting them to the service starting. It helps the next family plan.</p>
                  <select
                    id="wait"
                    value={waitBucket}
                    onChange={(e) => setWaitBucket(e.target.value)}
                    className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 sm:w-72"
                  >
                    <option value="">I&apos;d rather not say</option>
                    {WAIT_BUCKETS.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Comment */}
              <div>
                <label htmlFor="comment" className="block text-sm font-medium text-gray-900 mb-2">
                  Your Review <span className="text-gray-500 text-xs">(Optional)</span>
                </label>
                <textarea
                  id="comment"
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  rows={6}
                  maxLength={MAX_COMMENT_LENGTH}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  placeholder="Share your experience with this resource..."
                />
                <div className="mt-1 flex items-center justify-between text-xs text-gray-500">
                  <span>
                    {comment.length}/{MAX_COMMENT_LENGTH} characters
                  </span>
                  {comment.length >= MAX_COMMENT_LENGTH && (
                    <span className="text-red-600">Maximum length reached</span>
                  )}
                </div>
              </div>

              {/* Image Upload */}
              <div>
                {proofRequired && (
                  <p className="mb-2 text-sm font-medium text-gray-900">
                    Photo proof <span className="text-red-600">*</span>
                  </p>
                )}
                <ImageUpload images={images} onChange={setImages} maxImages={2} maxSizeKB={500} />
                {proofRequired && images.length === 0 && (
                  <p className="mt-2 text-xs text-red-600">At least one photo is required to submit this rating.</p>
                )}
              </div>

              {/* Form Actions */}
              <div className="flex items-center justify-end gap-3 pt-6 border-t border-gray-200">
                <Link
                  href={`/resources/${resource.id}`}
                  className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  Cancel
                </Link>
                <button
                  type="submit"
                  disabled={submitting || overallRating === 0 || (proofRequired && images.length === 0)}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Save className="w-4 h-4" aria-hidden="true" />
                  {submitting
                    ? 'Submitting...'
                    : existingRating
                    ? 'Update Rating'
                    : 'Submit Rating'}
                </button>
              </div>
            </form>
            </>
            )}
          </div>
        </div>
      </main>

      <Footer />
    </div>
  )
}