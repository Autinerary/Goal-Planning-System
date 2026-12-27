'use client'

import { useEffect, useRef, useState } from 'react'
import { X, Star } from 'lucide-react'
import { useDialogFocus } from '@/components/ui/useDialogFocus'
import { showToast, toast } from '@/lib/toast'
import { formatErrorForUser } from '@/lib/errors/handler'
import type { BarrierScores } from '@/types/database'
import { TRUST_META, VERIFICATION_META, type RaterTrust, type VerificationMethod } from '@/lib/trust'
import type { RatingAccess } from '@/lib/ratings/access'
import RatingAccessPanel from './RatingAccessPanel'
import { areaName } from '@/lib/ratings/areaNames'

interface AddRatingModalProps {
  resourceId: string
  /** For the proof email's subject, when someone cannot rate yet. */
  resourceName?: string
  onClose: () => void
  /** `held`: saved, but waiting for a quick review before it shows. */
  onRatingAdded: (result?: { held: boolean }) => void
}

// Named as the Rating Breakdown shows them ("Sensory-Friendliness").
const barrierTypes = ['sensory', 'mobility', 'communication', 'cognitive', 'social'].map((key) => ({ key, label: areaName(key) }))

export default function AddRatingModal({ resourceId, resourceName, onClose, onRatingAdded }: AddRatingModalProps) {
  const [overallRating, setOverallRating] = useState(0)
  const [hoveredRating, setHoveredRating] = useState(0)
  const [barrierScores, setBarrierScores] = useState<BarrierScores>({})
  const [comment, setComment] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  // The rater's own diagnostics — shown so they see how their rating is filed.
  const [diagnostics, setDiagnostics] = useState<{ type: string; severity: number; method?: VerificationMethod }[]>([])
  const [trust, setTrust] = useState<RaterTrust | null>(null)
  // Odosa: "you can add & rate a resource more than once". The database has
  // always enforced one rating per (resource, user) — but this modal never
  // checked, so it always said "Add", always POSTed, and the server quietly
  // turned that into an update. Load the existing rating so the UI tells the
  // truth about what pressing the button will do.
  const [existingRating, setExistingRating] = useState<any>(null)
  // Whether they may rate (Goal 5): in their team, recommended, or used before.
  const [access, setAccess] = useState<RatingAccess | null>(null)
  const checkAccess = () =>
    fetch(`/api/resources/${resourceId}/rating-access`, { cache: 'no-store', credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setAccess(j?.access || null))
      .catch(() => {})
  useEffect(() => {
    void checkAccess()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resourceId])
  useEffect(() => {
    fetch(`/api/resources/${resourceId}/ratings`, { cache: 'no-store', credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        const prev = j?.existingRating
        if (!prev) return
        setExistingRating(prev)
        // Prefill, so editing starts from what they actually said last time
        // rather than from a blank form.
        if (typeof prev.overall_score === 'number') setOverallRating(prev.overall_score)
        if (prev.barrier_scores && typeof prev.barrier_scores === 'object') {
          setBarrierScores(prev.barrier_scores)
        }
        if (typeof prev.comment === 'string') setComment(prev.comment)
      })
      .catch(() => {})
  }, [resourceId])

  useEffect(() => {
    // One call covers both: norms (with how each is verified) and the rater's
    // behaviour-derived trust tier. No medical data involved.
    fetch('/api/me/trust', { cache: 'no-store', credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (Array.isArray(j?.norms)) {
          setDiagnostics(j.norms.map((n: any) => ({ type: n.type, severity: n.severity, method: n.method })))
        }
        if (j?.trust) setTrust(j.trust)
      })
      .catch(() => {})
  }, [])
  const featureLabel = (f: string) =>
    ({ autism: 'Autism', adhd: 'ADHD', ocd: 'OCD', bipolar: 'Bipolar', anxiety: 'Anxiety',
       sensory_deaf: 'Deaf / HoH', sensory_blind: 'Blind / Low Vision',
       physical_wheelchair: 'Wheelchair User', physical_mobility: 'Mobility',
       intellectual: 'Intellectual Disability' } as Record<string, string>)[f]
    || f.charAt(0).toUpperCase() + f.slice(1).replace(/_/g, ' ')

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (overallRating === 0) {
      setError('Please select an overall rating')
      return
    }

    setSubmitting(true)
    setError('')

    try {
      const response = await fetch(`/api/resources/${resourceId}/ratings`, {
        method: existingRating ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          overall_score: overallRating,
          barrier_scores: Object.keys(barrierScores).length > 0 ? barrierScores : undefined,
          comment: comment.trim() || undefined,
        }),
      })

      if (!response.ok) {
        const data = await response.json()
        const formattedError = formatErrorForUser(
          new Error(data.error || 'Failed to submit rating')
        )
        throw new Error(formattedError.message)
      }

      const result = await response.json()
      // Waiting for a moderator (the route reports a held rating this way):
      // saved, but not on the page yet. Said plainly, and for long enough to read.
      const held = result.validation?.decision === 'flag_for_review'
      if (held) {
        toast.success(
          existingRating
            ? 'Your changes are saved. They show on this page once they’ve had a quick review.'
            : 'Thanks, your rating is saved. It shows on this page once it has had a quick review.',
          { duration: 7000, position: 'top-right', ariaProps: { role: 'status', 'aria-live': 'polite' } }
        )
      } else {
        showToast.success(existingRating ? 'Rating updated successfully!' : 'Rating submitted successfully!')
      }
      onRatingAdded({ held })
    } catch (error: any) {
      const errorMessage = error.message || 'Failed to submit rating. Please try again.'
      setError(errorMessage)
      showToast.error(errorMessage)
    } finally {
      setSubmitting(false)
    }
  }

  const handleBarrierScoreChange = (barrier: string, score: number) => {
    setBarrierScores((prev) => ({ ...prev, [barrier]: score }))
  }

  // Open whenever it's on screen: Escape closes it, focus moves in, Tab stays
  // inside, and focus goes back to the button that opened it.
  const box = useRef<HTMLDivElement>(null)
  useDialogFocus(true, box, onClose)

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black bg-opacity-50">
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-rating-title"
        tabIndex={-1}
        className="bg-white rounded-lg shadow-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto outline-none"
      >
        <div className="sticky top-0 bg-white border-b border-gray-200 px-6 py-4 flex items-center justify-between z-10">
          <h2 id="add-rating-title" className="text-xl font-semibold text-gray-900">
            {access && access.signed_in && !access.can_rate ? 'Who can rate' : existingRating ? 'Edit Your Rating' : 'Add Your Rating'}
          </h2>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 focus:outline-none focus:ring-2 focus:ring-blue-500 rounded"
            aria-label="Close modal"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        {access && access.signed_in && !access.can_rate ? (
          <RatingAccessPanel resourceId={resourceId} resourceName={resourceName} access={access} onCanRate={() => void checkAccess()} />
        ) : (
        <form onSubmit={handleSubmit} className="p-6 space-y-6">
          {/* How this rating gets categorized (norm · level) */}
          {diagnostics.length > 0 && (
            <div className="rounded-lg bg-blue-50 border border-blue-100 px-3 py-2">
              <div className="text-xs font-medium text-blue-800 mb-1">You&apos;re rating as:</div>
              <div className="flex flex-wrap gap-1.5">
                {diagnostics.map((d) => (
                  <span key={d.type} className="text-xs font-semibold px-2 py-0.5 rounded-full bg-white text-blue-700 border border-blue-200">
                    {featureLabel(d.type)} · Level {d.severity}
                  </span>
                ))}
              </div>
              <p className="text-[0.6875rem] text-blue-700/80 mt-1">Your rating helps others who share these norms, broken down by level.</p>

              {/* How norms are verified + this rater's earned trust (Odosa).
                  We never collect diagnosis documents — see lib/trust. */}
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {(() => {
                  const method: VerificationMethod = diagnostics[0]?.method || 'self'
                  const vm = VERIFICATION_META[method]
                  return (
                    <span
                      className={`text-[0.625rem] font-semibold px-2 py-0.5 rounded-full border ${vm.className}`}
                      title={vm.description}
                    >
                      {vm.label}
                    </span>
                  )
                })()}
                {trust && (
                  <span
                    className={`text-[0.625rem] font-semibold px-2 py-0.5 rounded-full border ${TRUST_META[trust.tier].className}`}
                    title={TRUST_META[trust.tier].description}
                  >
                    {TRUST_META[trust.tier].label}
                    {trust.ratingsCount > 0 ? ` · ${trust.ratingsCount} ratings` : ''}
                  </span>
                )}
              </div>
            </div>
          )}
          {error && (
            <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-red-800 text-sm">
              {error}
            </div>
          )}

          {/* Overall Rating */}
          <div>
            <label className="block text-sm font-medium text-gray-900 mb-3">
              Overall Rating <span className="text-red-500">*</span>
            </label>
            <div className="flex items-center gap-2">
              {[1, 2, 3, 4, 5].map((rating) => (
                <button
                  key={rating}
                  type="button"
                  onClick={() => setOverallRating(rating)}
                  onMouseEnter={() => setHoveredRating(rating)}
                  onMouseLeave={() => setHoveredRating(0)}
                  className="focus:outline-none focus:ring-2 focus:ring-blue-500 rounded"
                  aria-label={`Rate ${rating} stars`}
                >
                  <Star
                    className={`w-8 h-8 ${
                      rating <= (hoveredRating || overallRating)
                        ? 'text-yellow-400 fill-current'
                        : 'text-gray-300'
                    }`}
                  />
                </button>
              ))}
              {overallRating > 0 && (
                <span className="ml-2 text-sm text-gray-600">
                  {overallRating} {overallRating === 1 ? 'star' : 'stars'}
                </span>
              )}
            </div>
          </div>

          {/* Barrier-Specific Scores (Optional) */}
          <div>
            <label className="block text-sm font-medium text-gray-900 mb-3">
              Ratings for your norms <span className="text-gray-500 text-xs">(Optional)</span>
            </label>
            <div className="space-y-4">
              {barrierTypes.map((barrier) => (
                <div key={barrier.key}>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm text-gray-700">{barrier.label}</span>
                    {barrierScores[barrier.key] && (
                      <span className="text-xs text-gray-500">
                        {barrierScores[barrier.key]}/5
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((score) => (
                      <button
                        key={score}
                        type="button"
                        onClick={() => handleBarrierScoreChange(barrier.key, score)}
                        className={`w-6 h-6 rounded-full border-2 focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                          (barrierScores[barrier.key] ?? 0) >= score
                            ? 'bg-blue-600 border-blue-600'
                            : 'bg-white border-gray-300 hover:border-blue-400'
                        }`}
                        aria-label={`Rate ${barrier.label} ${score} out of 5`}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Comment */}
          <div>
            <label htmlFor="comment" className="block text-sm font-medium text-gray-900 mb-2">
              Your Review <span className="text-gray-500 text-xs">(Optional)</span>
            </label>
            <textarea
              id="comment"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              rows={4}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              placeholder="Share your experience with this resource..."
              maxLength={2000}
            />
            <div className="mt-1 text-xs text-gray-500 text-right">
              {comment.length}/2000 characters
            </div>
          </div>

          {/* Who sees this (Riipen Labs, Group 34). Every rating and review is
              listed on the resource page (CommunityReviews). The writer's name
              shows only to a viewer allowed to read their profile; everyone
              else sees "Anonymous". So this neither promises anonymity nor
              promises the name. */}
          <p id="rating-visibility-note" className="text-xs text-gray-600">
            Ratings and written reviews are public on this resource&apos;s page. Whether your
            name shows with them depends on who can see your profile.
          </p>

          {/* Actions */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-gray-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              Cancel
            </button>
            <button
              type="submit"
              aria-describedby="rating-visibility-note"
              disabled={submitting || overallRating === 0}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting
                ? (existingRating ? 'Updating…' : 'Submitting…')
                : (existingRating ? 'Update Rating' : 'Submit Rating')}
            </button>
          </div>
        </form>
        )}
      </div>
    </div>
  )
}