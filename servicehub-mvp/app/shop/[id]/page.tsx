import { notFound } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, Star, Check } from 'lucide-react'
import Navbar from '@/components/layout/Navbar'
import ListingImage from '@/components/resources/ListingImage'
import Footer from '@/components/layout/Footer'
import ClaimListing from '@/components/resources/detail/ClaimListing'
import ProductPurchasePanel from '@/components/shop/ProductPurchasePanel'
import WhereToGetIt from '@/components/shop/WhereToGetIt'
import ProductReviewForm from '@/components/shop/ProductReviewForm'
import RatingsBreakdown from '@/components/resources/detail/RatingsBreakdown'
import DiagnosticsMatchBanner from '@/components/resources/detail/DiagnosticsMatchBanner'
import { buildProductBreakdown, matchForProfile } from '@/lib/shop/breakdown'
import { buildProductPatterns } from '@/lib/shop/patterns'
import PatternInsight from '@/components/agents/PatternInsight'
import { MessageSquare } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { getProduct, getProductReviews } from '@/lib/shop/queries'
import { formatPrice } from '@/types/shop'
import { listedCost, priceLabel } from '@/lib/listingCost.js'
import NominateButton from '@/components/communityChoice/NominateButton'
import KeepButton from '@/components/myResources/KeepButton'
import CommunityChoiceBadge from '@/components/communityChoice/CommunityChoiceBadge'
import UsersChoiceBadge from '@/components/shop/UsersChoiceBadge'
import ReportProblem from '@/components/layout/ReportProblem'
import { shopCategory } from '@/lib/shop/categories'
import { qualitiesOf, valueLines } from '@/lib/shop/qualities'
import { usersChoiceFor } from '@/lib/shop/usersChoice'
import { activeDiscounts, discountedPrice, longDay } from '@/lib/shop/discounts'
import { canBuyHere } from '@/lib/shop/selling'

export const dynamic = 'force-dynamic'

const SENSORY_LABELS: { key: string; label: string }[] = [
  { key: 'texture', label: 'Texture' },
  { key: 'sound', label: 'Sound' },
  { key: 'visual', label: 'Visual' },
  { key: 'material', label: 'Material' },
]

export default async function ProductDetailPage({ params }: { params: { id: string } }) {
  const product = await getProduct(params.id)
  if (!product) notFound()
  const reviews = await getProductReviews(product.id)

  // Same depth as the service side (Odosa), computed from the snapshots stored
  // on each review — no cross-user profile reads, which RLS would block.
  const breakdown = buildProductBreakdown(reviews)

  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const signedIn = Boolean(user)

  // "Based on those who matched your Diagnostics profile" — needs the viewer's
  // own norms, which they are always allowed to read.
  let viewerNorms: string[] = []
  let myReview: { rating: number; comment: string | null; barrier_scores: Record<string, number> | null } | undefined
  if (user) {
    const { data: myBarriers } = await supabase
      .from('user_barriers').select('barrier_type').eq('user_id', user.id)
    viewerNorms = (myBarriers || []).map((b: any) => String(b.barrier_type || '')).filter(Boolean)
    // Your own review, from its row, so editing starts from your words and
    // per-norm scores (saving replaces the whole review; bug audit,
    // 17 November 2026, item 33). The list above is the fallback.
    const { data: mine } = await supabase
      .from('product_reviews')
      .select('rating, comment, barrier_scores')
      .eq('product_id', product.id)
      .eq('user_id', user.id)
      .maybeSingle()
    const listed = reviews.find((r: any) => r.user_id === user.id) as any
    const row: any = mine || listed
    if (row && Number(row.rating) >= 1) {
      myReview = {
        rating: Number(row.rating),
        comment: typeof row.comment === 'string' ? row.comment : null,
        barrier_scores: row.barrier_scores && typeof row.barrier_scores === 'object' ? row.barrier_scores : null,
      }
    }
  }
  const profileMatch = matchForProfile(reviews, viewerNorms)

  // STEP 82: what it's like, Users' Choice, a discount running today, and whether it can be bought here.
  const cat = shopCategory(product.category)
  const tags = product.tags || []
  const qualities = qualitiesOf(product.category, product.qualities || [])
  const values = valueLines(product.quality_values)
  const community = (product.community_links || []).filter((c) => c?.url && /^https?:\/\//.test(c.url))
  const listing = { ...product, kind: 'product' }
  const cost = listedCost(listing)
  // Don't calculate a saving, advertise a code or offer a purchase from an
  // imported price, a community observation or a missing amount.
  const base = cost?.currency && cost.price != null && cost.price > 0 ? cost.price : null
  const [choiceMap, discounts, buyHere] = await Promise.all([
    usersChoiceFor('product', [product.id]),
    activeDiscounts(base == null ? [] : [product.id]),
    base != null && canBuyHere(product),
  ])
  const choice = choiceMap.get(product.id) || []
  const discount = discounts.get(product.id)
  const reduced = base == null ? null : discountedPrice(base, discount)
  const sale = base != null && reduced != null && reduced < base && (reduced > 0 || discount?.salePrice === 0) ? reduced : null

  // Pattern insights, derived from the reviews themselves rather than the
  // service-side pattern agent, which only knows about resources/ratings.
  const patterns = buildProductPatterns(reviews, product.name)

  const sensory = SENSORY_LABELS.filter((s) => product.sensory_details?.[s.key])

  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />
      <main id="main-content" className="hub-shell max-w-7xl flex-1 pb-8 pt-3">
        <Link href="/shop" className="inline-flex items-center gap-1.5 text-sm text-gray-800 hover:text-gray-900 mb-4">
          <ArrowLeft className="w-4 h-4" aria-hidden="true" /> Back to Shop
        </Link>

        <div className="grid gap-6 lg:grid-cols-2">
          <div className="min-w-0">
            <ListingImage className="hub-sheet" product detail alt={product.name} image_urls={product.image_urls} category={product.category} />
          </div>

          {/* Info + purchase panel */}
          <div className="min-w-0">
            <div className="text-sm text-gray-700">
              <Link href={`/shop?category=${encodeURIComponent(cat.id)}`} className="underline underline-offset-2 hover:text-gray-900">
                {cat.label}
              </Link>
              {product.brand ? ` · ${product.brand}` : product.seller ? ` · ${product.seller}` : ''}
            </div>
            <h1 className="hub-title mt-2" data-no-i18n="true">{product.name}</h1>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {tags.includes('community_choice_year') && <CommunityChoiceBadge size="md" month="of the year" />}
              {choice.map((c) => (
                <UsersChoiceBadge key={c.userType} size="md" label={c.label} detail={`${c.average.toFixed(1)} out of 5 from ${c.ratings} ratings`} />
              ))}
            </div>
            {/* Community's Choice (Goal 5): its badge if it won, and nominating it. */}
            <div className="mt-2">
              <NominateButton itemId={product.id} itemName={product.name} signedIn={signedIn} />
            </div>
            {/* Keep it in My Resources, as a Store Item (STEP 86). */}
            <div className="mt-3">
              <KeepButton kind="product" id={product.id} signedIn={signedIn} />
            </div>
            {(product.rating_count ?? 0) > 0 && (
              <div className="mt-1 flex items-center gap-1 text-sm text-gray-800">
                <Star className="w-4 h-4 fill-yellow-400 text-yellow-400" aria-hidden="true" />
                {product.rating_avg?.toFixed(1)} ({product.rating_count} ratings)
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-baseline gap-3">
              {sale != null ? (
                <>
                  <span className="text-2xl font-bold text-gray-900">{formatPrice(sale, product.currency)}</span>
                  <span className="text-base text-gray-700 line-through">{priceLabel(listing)}</span>
                </>
              ) : (
                <span className="text-2xl font-bold text-gray-900">{priceLabel(listing)}</span>
              )}
            </div>
            {cost && product.price_note && <p className="mt-1 text-xs text-gray-700">{product.price_note}</p>}
            {sale != null && discount && (
              <p className="mt-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-950">
                {discount.salePrice !== sale && discount.percent ? `${discount.percent}% off` : 'On sale'}
                {discount.event ? ` for ${discount.event}` : ''}, until {longDay(discount.ends)}
                {discount.code ? (
                  <>
                    {' '}with the code <strong className="font-mono">{discount.code}</strong> at the seller&apos;s store
                  </>
                ) : null}
                .
              </p>
            )}

            {buyHere && (
              <div className="mt-5">
                <ProductPurchasePanel product={product} />
              </div>
            )}

            {(qualities.length > 0 || values.length > 0) && (
              <section aria-labelledby="what-its-like" className="mt-6">
                <h2 id="what-its-like" className="mb-2 text-sm font-semibold text-gray-900">
                  What it&apos;s like
                </h2>
                {qualities.length > 0 && (
                  <ul className="space-y-1.5">
                    {qualities.map((q) => (
                      <li key={q.id} className="flex items-start gap-2 text-sm text-gray-900">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                        <span>
                          <span className="font-medium">{q.label}</span>
                          <span className="block text-xs text-gray-700">{q.help}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {values.length > 0 && (
                  <dl className="mt-3 divide-y divide-gray-100 rounded-lg border border-gray-200">
                    {values.map((v) => (
                      <div key={v.id} className="flex items-center justify-between px-3 py-2 text-sm">
                        <dt className="text-gray-700">{v.label}</dt>
                        <dd className="font-medium text-gray-900">{v.text}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                <p className="mt-2 text-xs text-gray-700">
                  {product.last_verified_at
                    ? `Checked on the maker's or seller's own pages on ${new Date(product.last_verified_at).toLocaleDateString('en-CA', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}. People's reviews below say how it worked for them.`
                    : "From the seller. People's reviews below say how it worked for them."}
                </p>
              </section>
            )}

            <div className="mt-6">
              <WhereToGetIt product={product} soldHere={buyHere} />
            </div>

            {product.description && (
              <div className="mt-6">
                <h2 className="text-sm font-semibold text-gray-900 mb-1">About it</h2>
                <p className="text-sm text-gray-800 whitespace-pre-wrap" data-no-i18n="true">{product.description}</p>
              </div>
            )}

            {community.length > 0 && (
              <div className="mt-6">
                <h2 className="text-sm font-semibold text-gray-900 mb-1">Where people recommend it</h2>
                <ul className="space-y-1">
                  {community.map((c) => (
                    <li key={c.url}>
                      <a href={c.url} target="_blank" rel="noopener noreferrer" className="text-sm font-medium text-blue-800 underline underline-offset-2">
                        {c.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {sensory.length > 0 && (
              <div className="mt-6">
                {/* Odosa: named "Vendor" so it is clear this came from the seller, not
                    from people who actually used it — the reviews below are that. */}
                <h2 className="text-sm font-semibold text-gray-900 mb-2">Vendor Sensory Details</h2>
                <dl className="divide-y divide-gray-100 rounded-lg border border-gray-200">
                  {sensory.map((s) => (
                    <div key={s.key} className="flex items-center justify-between px-3 py-2 text-sm">
                      <dt className="text-gray-700">{s.label}</dt>
                      <dd className="text-gray-900 font-medium">{product.sensory_details[s.key]}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            <div className="mt-6">
              <ReportProblem about="product" name={product.name} />
            </div>
          </div>
        </div>

        {/* Ratings, insights and reviews — the same treatment services get */}
        <div className="mt-10 space-y-8">
          {/* The same sections a service shows, with or without reviews yet
              (the team's notes, October 2026: "Add rating breakdown,
              community reviews, pattern insights and 'Based on those who
              matched your Diagnostics profile' ... still missing ... most
              important part!"). Each says what it will show and what it
              needs, rather than an empty chart or a made-up number. */}
          <DiagnosticsMatchBanner
            profileLabels={profileMatch?.labels ?? viewerNorms.map((n) => n.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()))}
            similarUserCount={profileMatch?.count ?? 0}
            averageRating={profileMatch?.avg ?? 0}
            note={
              profileMatch ? undefined : !signedIn ? (
                <>
                  To see how people like you rated it,{' '}
                  <Link href={`/login?next=/shop/${product.id}`} className="font-medium underline">sign in and add your Diagnostics profile</Link>.
                </>
              ) : viewerNorms.length === 0 ? (
                <>
                  To see how people like you rated it, <Link href="/profile" className="font-medium underline">add your Diagnostics profile</Link>.
                </>
              ) : (
                <>Once two or more people with a profile like yours review it, how they rated it shows here.</>
              )
            }
          />

          <RatingsBreakdown
            averageRating={breakdown.averageRating}
            ratingCount={breakdown.ratingCount}
            ratingDistribution={breakdown.distribution}
            barrierScores={breakdown.barrierScores}
            diagnosticBreakdown={breakdown.diagnosticBreakdown}
            relationshipMix={breakdown.relationshipMix}
            weightedRating={breakdown.weightedRating}
          />

          <section className="hub-sheet p-4 sm:p-6">
            <div className="flex items-center gap-2 mb-4">
              <MessageSquare className="h-5 w-5 text-indigo-700" aria-hidden="true" />
              <h3 className="text-lg font-bold text-slate-900">Patterns in reviews</h3>
            </div>
            {patterns.length > 0 ? (
              <div className="space-y-3">
                {patterns.map((p, i) => (
                  <PatternInsight key={p.id || `${p.type}-${i}`} pattern={p} variant="default" />
                ))}
              </div>
            ) : (
              <p className="text-sm text-gray-700">
                Patterns show once a few people have reviewed it: what most of them found, and where people with
                different norms disagreed.
              </p>
            )}
          </section>

          <section className="rounded-xl border border-gray-200 bg-white p-4">
            <h2 className="text-lg font-bold text-gray-900 mb-3">
              {myReview ? 'Your review' : 'Rate this product'}
            </h2>
            <ProductReviewForm
              productId={product.id}
              signedIn={!!user}
              existingRating={myReview?.rating}
              existingComment={myReview?.comment}
              existingScores={myReview?.barrier_scores}
            />
          </section>

          <ClaimListing kind="product" id={product.id} />
        </div>

        {/* Community reviews */}
        <section className="mt-8">
          <h2 className="text-lg font-bold text-gray-900 mb-3">Community reviews</h2>
          {reviews.length === 0 ? (
            <p className="text-sm text-gray-500">
              No reviews yet — be the first to say how this worked for you.
            </p>
          ) : (
            <div className="space-y-3">
              {reviews.map((r) => (
                <div key={r.id} className="rounded-xl border border-gray-200 bg-white p-4">
                  <div className="flex items-center gap-1 mb-1">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star
                        key={n}
                        className={`w-4 h-4 ${n <= r.rating ? 'fill-yellow-400 text-yellow-400' : 'text-gray-300'}`}
                        aria-hidden="true"
                      />
                    ))}
                  </div>
                  {r.comment && <p className="text-sm text-gray-700" data-no-i18n="true">{r.comment}</p>}
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
      <Footer />
    </div>
  )
}
