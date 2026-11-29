'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { ProductDto } from '@nava/domain';
import { ReviewDto, ReviewSummaryDto } from '@/lib/review-types';
import { scheduleIdleTask } from '@/lib/idle-task';
import { formatIndianDate } from '@/lib/format-utils';
import { CheckIcon, AlertCircleIcon } from '@/components/icons';

interface ProductReviewsSectionProps {
  product: ProductDto;
  initialSummary: ReviewSummaryDto;
}

export function ProductReviewsSection({
  product,
  initialSummary,
}: ProductReviewsSectionProps) {
  const [summary, setSummary] = useState<ReviewSummaryDto>(initialSummary);
  const [reviews, setReviews] = useState<ReviewDto[]>(initialSummary.reviews);
  const localMutationRef = useRef(false);

  // Filters & Sorting
  const [selectedStarFilter, setSelectedStarFilter] = useState<number | null>(null);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'helpful' | 'newest' | 'highest' | 'lowest'>('helpful');

  // Composer Form
  const [showForm, setShowForm] = useState(false);
  const [rating, setRating] = useState<number>(5);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [reviewerName, setReviewerName] = useState('');
  const [reviewerEmail, setReviewerEmail] = useState('');
  const [reviewerPhone, setReviewerPhone] = useState('');
  const [orderNumber, setOrderNumber] = useState('');

  const applySummaryUpdate = useCallback(
    (nextSummary: ReviewSummaryDto) => {
      setSummary(nextSummary);
      setReviews(Array.isArray(nextSummary.reviews) ? nextSummary.reviews : []);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('nava:review-summary', {
            detail: { slug: product.slug, summary: nextSummary },
          })
        );
      }
    },
    [product.slug]
  );

  useEffect(() => {
    let cancelled = false;
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get('verified') === '1') {
        setShowForm(true);
      }
      const orderParam = sp.get('orderNumber');
      if (orderParam) {
        setOrderNumber(orderParam);
      }
    }

    const cancelIdle = scheduleIdleTask(() => {
      if (cancelled) return;
      fetch(`/api/products/${encodeURIComponent(product.slug)}/reviews`, { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (cancelled || localMutationRef.current || !data?.summary) return;
          applySummaryUpdate(data.summary);
        })
        .catch(() => {});
    }, 800);

    return () => {
      cancelled = true;
      cancelIdle();
    };
  }, [product.slug, applySummaryUpdate]);
  const [bangleSize, setBangleSize] = useState('2.4');
  const [wristFit, setWristFit] = useState<'True to Size' | 'Slightly Snug' | 'Slightly Loose'>('True to Size');
  const [title, setTitle] = useState('');
  const [comment, setComment] = useState('');
  const [photoUrlsText, setPhotoUrlsText] = useState('');
  const [uploadedDataUrls, setUploadedDataUrls] = useState<string[]>([]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  // Helpful Votes Tracking
  const [votedReviews, setVotedReviews] = useState<Record<string, boolean>>({});

  // Handle Review Submission
  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    if (!rating) {
      setFormError('Please select a star rating (1–5).');
      return;
    }
    if (!reviewerName.trim()) {
      setFormError('Please enter your name.');
      return;
    }
    if (!title.trim()) {
      setFormError('Please enter a headline for your review.');
      return;
    }
    if (!comment.trim()) {
      setFormError('Please share your thoughts in the review comment.');
      return;
    }

    localMutationRef.current = true;
    setIsSubmitting(true);

    try {
      const res = await fetch(`/api/products/${product.slug}/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rating,
          reviewerName: reviewerName.trim(),
          reviewerEmail: reviewerEmail.trim() || undefined,
          reviewerPhone: reviewerPhone.trim() || undefined,
          orderNumber: orderNumber.trim() || undefined,
          bangleSize,
          wristFit,
          title: title.trim(),
          comment: comment.trim(),
          photos: [
            ...uploadedDataUrls,
            ...photoUrlsText
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
          ].slice(0, 3),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to submit review');
      }

      setFormSuccess(data.message || 'Thank you! Your verified review has been published.');
      if (data.summary) {
        applySummaryUpdate(data.summary);
      } else if (data.review) {
        setReviews((prev) => [data.review, ...prev]);
      }

      // Reset Form fields
      setTitle('');
      setComment('');
      setPhotoUrlsText('');
      setUploadedDataUrls([]);
      setRating(5);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Error submitting review');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handle Helpful Vote
  const handleHelpfulVote = async (reviewId: string) => {
    if (votedReviews[reviewId]) return;

    localMutationRef.current = true;
    // Optimistic UI update
    setVotedReviews((prev) => ({ ...prev, [reviewId]: true }));
    setReviews((prev) =>
      prev.map((r) => (r.id === reviewId ? { ...r, helpfulVotes: r.helpfulVotes + 1 } : r))
    );

    try {
      await fetch(`/api/products/${product.slug}/reviews/${reviewId}/helpful`, {
        method: 'POST',
      });
    } catch (err) {
      console.warn('Failed to record helpful vote', err);
    }
  };

  // Filter and sort reviews
  const filteredReviews = reviews
    .filter((rev) => {
      if (selectedStarFilter && rev.rating !== selectedStarFilter) return false;
      if (verifiedOnly && !rev.verifiedPurchase) return false;
      return true;
    })
    .sort((a, b) => {
      if (sortBy === 'helpful') return b.helpfulVotes - a.helpfulVotes;
      if (sortBy === 'newest') return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      if (sortBy === 'highest') return b.rating - a.rating;
      if (sortBy === 'lowest') return a.rating - b.rating;
      return 0;
    });

  return (
    <section
      id="reviews"
      data-testid="product-reviews-section"
      className="pt-16 pb-12 border-t border-stone-200"
    >
      <div className="max-w-7xl mx-auto space-y-10">
        {/* Section Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-stone-200 pb-5">
          <div>
            <span className="text-xs uppercase tracking-widest text-brand-darkGold font-semibold block mb-1">
              Patron Testimonials &bull; Bengaluru Atelier
            </span>
            <h2 className="font-serif text-2xl sm:text-3xl font-medium text-stone-900">
              Customer Reviews &amp; Bangle Fit
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setShowForm(!showForm)}
            data-testid="toggle-write-review-btn"
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-brand-maroon hover:bg-brand-deepMaroon text-white text-xs font-semibold rounded-xl shadow-sm transition-all flex-shrink-0"
          >
            <span>{showForm ? 'Close Review Form' : 'Write a Customer Review'}</span>
          </button>
        </div>

        {/* Composer Form Card */}
        {showForm && (
          <div
            data-testid="review-form"
            className="bg-[#FAF7F2] rounded-2xl border border-brand-sand/80 p-6 sm:p-8 shadow-sm space-y-6"
          >
            <div className="border-b border-brand-sand/60 pb-3 flex items-center justify-between">
              <div>
                <h3 className="font-serif text-lg font-bold text-stone-900">
                  Share Your Experience with {product.name}
                </h3>
                <p className="text-xs text-stone-600 mt-0.5">
                  Your feedback on finish, craftsmanship, and wrist-fit helps Indian brides and jewellery lovers find their sacred piece.
                </p>
              </div>
            </div>

            {formSuccess && (
              <div
                data-testid="review-form-success"
                className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl text-xs flex items-center gap-2"
              >
                <CheckIcon className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                <span>{formSuccess}</span>
              </div>
            )}

            {formError && (
              <div className="p-4 bg-red-50 border border-red-200 text-red-700 rounded-xl text-xs flex items-center gap-2">
                <AlertCircleIcon className="w-4 h-4 text-red-600 flex-shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSubmitReview} className="space-y-5">
              {/* Star Rating Picker */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700 mb-1.5">
                  Overall Rating <span className="text-red-500">*</span>
                </label>
                <div className="flex items-center gap-1.5" data-testid="star-rating-picker">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setRating(star)}
                      onMouseEnter={() => setHoverRating(star)}
                      onMouseLeave={() => setHoverRating(0)}
                      className="text-2xl sm:text-3xl transition-transform hover:scale-110 focus:outline-none"
                      aria-label={`${star} star`}
                    >
                      <span
                        className={
                          (hoverRating || rating) >= star ? 'text-amber-500' : 'text-stone-300'
                        }
                      >
                        ★
                      </span>
                    </button>
                  ))}
                  <span className="text-xs font-medium text-stone-600 ml-2">
                    {rating === 5
                      ? '5 - Heirloom Perfection'
                      : rating === 4
                      ? '4 - Very Good'
                      : rating === 3
                      ? '3 - Average'
                      : rating === 2
                      ? '2 - Needs Improvement'
                      : '1 - Poor'}
                  </span>
                </div>
              </div>

              {/* Grid: Name, Order Number, Bangle Size & Wrist Fit */}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Your Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    data-testid="review-name-input"
                    value={reviewerName}
                    onChange={(e) => setReviewerName(e.target.value)}
                    placeholder="e.g. Priya Sharma"
                    className="w-full text-xs border border-stone-300 rounded-lg px-3 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Order Number <span className="text-[10px] text-stone-400">(for Verified Badge)</span>
                  </label>
                  <input
                    type="text"
                    data-testid="review-order-input"
                    value={orderNumber}
                    onChange={(e) => setOrderNumber(e.target.value)}
                    placeholder="e.g. NAV-2026-8821"
                    className="w-full text-xs border border-stone-300 rounded-lg px-3 py-2 bg-white text-stone-900 font-mono focus:outline-none focus:border-brand-maroon"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Bangle Size Ordered
                  </label>
                  <select
                    value={bangleSize}
                    onChange={(e) => setBangleSize(e.target.value)}
                    data-testid="review-size-select"
                    className="w-full text-xs border border-stone-300 rounded-lg px-3 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon"
                  >
                    <option value="2.2">Size 2.2 (54.0 mm)</option>
                    <option value="2.4">Size 2.4 (57.2 mm)</option>
                    <option value="2.6">Size 2.6 (60.3 mm)</option>
                    <option value="2.8">Size 2.8 (63.5 mm)</option>
                    <option value="2.10">Size 2.10 (66.7 mm)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Wrist Fit Sentiment
                  </label>
                  <select
                    value={wristFit}
                    onChange={(e) =>
                      setWristFit(
                        e.target.value as 'True to Size' | 'Slightly Snug' | 'Slightly Loose'
                      )
                    }
                    data-testid="review-fit-select"
                    className="w-full text-xs border border-stone-300 rounded-lg px-3 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon"
                  >
                    <option value="True to Size">True to Size (Perfect Fit)</option>
                    <option value="Slightly Snug">Slightly Snug (Firm over knuckle)</option>
                    <option value="Slightly Loose">Slightly Loose (Spacious drape)</option>
                  </select>
                </div>
              </div>

              {/* Optional Email & Phone Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Email Address <span className="text-[10px] text-stone-400">(Optional, for Verified Buyer check)</span>
                  </label>
                  <input
                    type="email"
                    data-testid="review-email-input"
                    value={reviewerEmail}
                    onChange={(e) => setReviewerEmail(e.target.value)}
                    placeholder="e.g. priya.sharma@example.com"
                    className="w-full text-xs border border-stone-300 rounded-lg px-3 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Mobile Phone <span className="text-[10px] text-stone-400">(Optional, 10-digit Indian phone)</span>
                  </label>
                  <input
                    type="tel"
                    data-testid="review-phone-input"
                    value={reviewerPhone}
                    onChange={(e) => setReviewerPhone(e.target.value)}
                    placeholder="e.g. 9876543210"
                    className="w-full text-xs border border-stone-300 rounded-lg px-3 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon"
                  />
                </div>
              </div>

              {/* Review Headline & Body */}
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Headline <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  data-testid="review-title-input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Magnificent Kundan luster and graceful wrist drape"
                  className="w-full text-xs border border-stone-300 rounded-lg px-3 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Detailed Review <span className="text-red-500">*</span>
                </label>
                <textarea
                  required
                  rows={4}
                  data-testid="review-comment-input"
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Share details about the gold polish, weight on the wrist, stone setting, packaging box, or how it complemented your wedding attire..."
                  className="w-full text-xs border border-stone-300 rounded-lg p-3 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Upload Wrist Photo <span className="text-xs text-stone-600">(Optional, max 3)</span>
                  </label>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    data-testid="review-photo-file-input"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file || file.size > 1_500_000) return;
                      const reader = new FileReader();
                      reader.onload = () => {
                        if (typeof reader.result === 'string') {
                          setUploadedDataUrls((prev) => [...prev.slice(0, 2), reader.result as string]);
                        }
                      };
                      reader.readAsDataURL(file);
                    }}
                    className="w-full text-xs border border-stone-300 rounded-lg px-3 py-2 bg-white text-stone-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Or Photo URL <span className="text-xs text-stone-600">(Optional)</span>
                  </label>
                  <input
                    type="text"
                    data-testid="review-photo-url-input"
                    value={photoUrlsText}
                    onChange={(e) => setPhotoUrlsText(e.target.value)}
                    placeholder="/branding/sample-chuda-1.jpg"
                    className="w-full text-xs border border-stone-300 rounded-lg px-3 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="px-4 py-2 border border-stone-300 text-stone-700 hover:bg-stone-50 rounded-xl text-xs font-medium transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  data-testid="submit-review-btn"
                  className="px-6 py-2.5 bg-brand-maroon hover:bg-brand-deepMaroon text-white rounded-xl text-xs font-semibold shadow-sm transition-all disabled:opacity-50"
                >
                  {isSubmitting ? 'Verifying & Submitting...' : 'Submit Verified Review'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Two-Column Layout (Real Reviews or Honest Empty State) */}
        {summary.totalReviews === 0 ? (
          <div
            data-testid="reviews-empty-state"
            className="bg-white rounded-2xl border border-stone-200 p-8 text-center space-y-3"
          >
            <h3 className="font-serif text-lg font-medium text-stone-900">
              No verified buyer reviews yet
            </h3>
            <p className="text-xs sm:text-sm text-stone-600 max-w-md mx-auto leading-relaxed">
              We publish reviews only from genuine orders. Once your parcel is delivered, share your wrist-fit and finish feedback here.
            </p>
          </div>
        ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12">
          {/* Left Column: Amazon-Style Rating Summary & Wrist Fit */}
          <div className="lg:col-span-4 space-y-6">
            <div className="bg-white rounded-2xl border border-stone-200 p-6 shadow-sm space-y-6">
              {/* Score Header */}
              <div>
                <h3 className="font-serif text-lg font-bold text-stone-900">
                  Customer Ratings
                </h3>
                <div className="flex items-baseline gap-3 mt-3">
                  <span className="font-serif text-4xl font-bold text-stone-900">
                    {summary.averageRating.toFixed(1)}
                  </span>
                  <div className="space-y-0.5">
                    <div className="flex items-center text-amber-500 text-lg">
                      {'★'.repeat(Math.round(summary.averageRating))}
                    </div>
                    <span className="text-xs text-stone-500 block">
                      Based on {summary.totalReviews} customer ratings
                    </span>
                  </div>
                </div>
              </div>

              {/* 5-Star to 1-Star Breakdown Bars */}
              <div className="space-y-2.5 pt-2 border-t border-stone-100">
                {([5, 4, 3, 2, 1] as const).map((star) => {
                  const item = summary.ratingBreakdown[star];
                  const isSelected = selectedStarFilter === star;

                  return (
                    <button
                      key={star}
                      type="button"
                      onClick={() =>
                        setSelectedStarFilter(isSelected ? null : star)
                      }
                      data-testid={`filter-star-${star}`}
                      className={`w-full flex items-center gap-2 text-xs group text-left p-1 rounded transition-colors ${
                        isSelected ? 'bg-amber-50/80 font-bold' : 'hover:bg-stone-50'
                      }`}
                    >
                      <span className="w-12 text-stone-600 flex-shrink-0 group-hover:text-brand-maroon">
                        {star} star
                      </span>
                      <div className="flex-1 h-3 bg-stone-100 rounded-full overflow-hidden border border-stone-200/60">
                        <div
                          className="h-full bg-amber-500 rounded-full transition-all duration-500 group-hover:bg-amber-600"
                          style={{ width: `${item.percentage}%` }}
                        />
                      </div>
                      <span className="w-10 text-right font-medium text-stone-500 group-hover:text-stone-800 flex-shrink-0">
                        {item.percentage}%
                      </span>
                    </button>
                  );
                })}
              </div>

              {selectedStarFilter && (
                <div className="pt-2 flex items-center justify-between text-xs">
                  <span className="text-stone-600">
                    Filtered by <strong>{selectedStarFilter} Stars</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedStarFilter(null)}
                    className="text-brand-maroon hover:underline font-semibold"
                  >
                    Clear Filter
                  </button>
                </div>
              )}

              {/* Bangle Fit Sentiment Card */}
              <div
                data-testid="wrist-fit-sentiment"
                className="pt-4 border-t border-stone-100 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs uppercase tracking-wider text-stone-500 font-semibold">
                    Bangle Wrist Fit
                  </span>
                  <span className="text-xs font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                    {summary.fitBreakdown.trueToSizePercent}% say {summary.fitBreakdown.dominantSentiment}
                  </span>
                </div>

                <div className="space-y-1.5 text-xs text-stone-600">
                  <div className="flex justify-between items-center text-[11px]">
                    <span>True to Size</span>
                    <span className="font-semibold text-stone-800">
                      {summary.fitBreakdown.trueToSizePercent}%
                    </span>
                  </div>
                  <div className="h-1.5 bg-stone-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-600 rounded-full"
                      style={{ width: `${summary.fitBreakdown.trueToSizePercent}%` }}
                    />
                  </div>

                  <div className="flex justify-between items-center text-[11px] pt-1">
                    <span>Slightly Snug (Knuckle resistance)</span>
                    <span className="font-semibold text-stone-800">
                      {summary.fitBreakdown.slightlySnugPercent}%
                    </span>
                  </div>
                  <div className="h-1.5 bg-stone-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-amber-500 rounded-full"
                      style={{ width: `${summary.fitBreakdown.slightlySnugPercent}%` }}
                    />
                  </div>

                  <div className="flex justify-between items-center text-[11px] pt-1">
                    <span>Slightly Loose</span>
                    <span className="font-semibold text-stone-800">
                      {summary.fitBreakdown.slightlyLoosePercent}%
                    </span>
                  </div>
                  <div className="h-1.5 bg-stone-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-stone-400 rounded-full"
                      style={{ width: `${summary.fitBreakdown.slightlyLoosePercent}%` }}
                    />
                  </div>
                </div>

                <p className="text-[11px] text-stone-500 pt-1 italic">
                  Handcrafted according to standardized Indian traditional bangle dimensions (Size 2.2 to 2.10).
                </p>
              </div>
            </div>
          </div>

          {/* Right Column: Review Cards, Filter Pills & Sort Controls */}
          <div className="lg:col-span-8 space-y-6">
            {/* Filter Pills & Sorting Row */}
            <div className="bg-white rounded-xl border border-stone-200 p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedStarFilter(null);
                    setVerifiedOnly(false);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    !selectedStarFilter && !verifiedOnly
                      ? 'bg-brand-maroon text-white shadow-xs'
                      : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                  }`}
                >
                  All Reviews ({reviews.length})
                </button>
                <button
                  type="button"
                  onClick={() => setVerifiedOnly(!verifiedOnly)}
                  data-testid="filter-verified-btn"
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                    verifiedOnly
                      ? 'bg-emerald-700 text-white shadow-xs'
                      : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                  }`}
                >
                  <CheckIcon className="w-3.5 h-3.5" />
                  <span>Verified Buyers</span>
                </button>
                {([5, 4, 3] as const).map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() =>
                      setSelectedStarFilter(selectedStarFilter === star ? null : star)
                    }
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      selectedStarFilter === star
                        ? 'bg-amber-500 text-white shadow-xs'
                        : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                    }`}
                  >
                    {star}★
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs text-stone-500 font-medium">Sort by:</span>
                <select
                  value={sortBy}
                  onChange={(e) =>
                    setSortBy(
                      e.target.value as 'helpful' | 'newest' | 'highest' | 'lowest'
                    )
                  }
                  data-testid="review-sort-select"
                  className="text-xs border border-stone-300 rounded-lg px-2.5 py-1.5 bg-white text-stone-800 focus:outline-none focus:border-brand-maroon"
                >
                  <option value="helpful">Most Helpful</option>
                  <option value="newest">Newest First</option>
                  <option value="highest">Highest Rating</option>
                  <option value="lowest">Lowest Rating</option>
                </select>
              </div>
            </div>

            {/* Review Cards List */}
            {filteredReviews.length === 0 ? (
              <div className="bg-white rounded-xl border border-stone-200 p-8 text-center text-stone-500 text-xs">
                No reviews match your selected filter criteria.
              </div>
            ) : (
              <div className="space-y-4">
                {filteredReviews.map((rev) => {
                  const isHelpfulVoted = votedReviews[rev.id];

                  return (
                    <article
                      key={rev.id}
                      data-testid="customer-review-card"
                      className="bg-white rounded-xl border border-stone-200 p-5 sm:p-6 shadow-sm space-y-3 transition-shadow hover:shadow-md"
                    >
                      {/* Reviewer Meta & Badges */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 rounded-full bg-brand-cream border border-brand-sand flex items-center justify-center text-brand-maroon font-serif font-bold text-xs flex-shrink-0">
                            {rev.reviewerName.charAt(0)}
                          </div>
                          <div>
                            <span className="font-semibold text-stone-900 text-xs block">
                              {rev.reviewerName}
                            </span>
                            {rev.reviewerLocation && (
                              <span className="text-[10px] text-stone-400 block">
                                {rev.reviewerLocation}
                              </span>
                            )}
                          </div>
                        </div>

                        {rev.verifiedPurchase && (
                          <span
                            data-testid="verified-buyer-badge"
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-800 border border-emerald-200"
                          >
                            <CheckIcon className="w-3 h-3 text-emerald-600" />
                            <span>Verified Buyer</span>
                          </span>
                        )}
                      </div>

                      {/* Stars & Title */}
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <div className="flex items-center text-amber-500 text-sm">
                            {'★'.repeat(rev.rating)}
                            {'☆'.repeat(5 - rev.rating)}
                          </div>
                          <h4 className="font-serif text-sm font-bold text-stone-900">
                            {rev.title}
                          </h4>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-stone-500">
                          <span>
                            Reviewed in India on{' '}
                            {formatIndianDate(rev.createdAt, {
                              day: 'numeric',
                              month: 'long',
                              year: 'numeric',
                            })}
                          </span>
                          {(rev.bangleSize || rev.wristFit) && (
                            <>
                              <span>&bull;</span>
                              <span className="font-medium text-stone-700 bg-stone-100 px-2 py-0.5 rounded text-[10px]">
                                {rev.bangleSize && `Size: ${rev.bangleSize}`}
                                {rev.bangleSize && rev.wristFit && ' | '}
                                {rev.wristFit && `Fit: ${rev.wristFit}`}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Review Comment Text */}
                      <p className="text-xs text-stone-700 leading-relaxed">
                        {rev.comment}
                      </p>

                      {Array.isArray(rev.photos) && rev.photos.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-1" data-testid="review-photos-strip">
                          {rev.photos.map((photoUrl, pIdx) => (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              key={pIdx}
                              src={photoUrl}
                              alt={`Verified customer wrist photo ${pIdx + 1}`}
                              className="w-16 h-16 rounded-lg object-cover border border-stone-200"
                            />
                          ))}
                        </div>
                      )}

                      {/* Helpful Button & Verification Footer */}
                      <div className="pt-2 border-t border-stone-100 flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleHelpfulVote(rev.id)}
                            disabled={isHelpfulVoted}
                            data-testid="review-helpful-btn"
                            className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-all flex items-center gap-1.5 ${
                              isHelpfulVoted
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800 cursor-default'
                                : 'bg-white hover:bg-stone-50 border-stone-200 text-stone-700 shadow-2xs'
                            }`}
                          >
                            <span>👍</span>
                            <span>{isHelpfulVoted ? 'Marked Helpful' : 'Helpful'}</span>
                            {rev.helpfulVotes > 0 && (
                              <span className="font-bold text-stone-900 ml-1">
                                ({rev.helpfulVotes})
                              </span>
                            )}
                          </button>
                          {rev.helpfulVotes > 0 && !isHelpfulVoted && (
                            <span className="text-[11px] text-stone-500">
                              {rev.helpfulVotes} person{rev.helpfulVotes > 1 ? 's' : ''} found this helpful
                            </span>
                          )}
                        </div>

                        {rev.orderNumber && (
                          <span className="text-[10px] font-mono text-stone-400">
                            Ref: {rev.orderNumber}
                          </span>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
        )}
      </div>
    </section>
  );
}
