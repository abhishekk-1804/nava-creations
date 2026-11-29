'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { formatIndianDateTime } from '@/lib/format-utils';

interface AdminReviewRow {
  id: string;
  productId: string;
  productSlug: string;
  rating: number;
  title: string;
  comment: string;
  reviewerName: string;
  bangleSize?: string | null;
  wristFit?: string | null;
  verifiedPurchase: boolean;
  orderNumber?: string | null;
  photos?: string[];
  moderationStatus: 'PUBLISHED' | 'HIDDEN' | 'REJECTED';
  createdAt: string;
}

export default function AdminReviewsClient({ adminRole }: { adminRole: string }) {
  const [reviews, setReviews] = useState<AdminReviewRow[]>([]);
  const [filter, setFilter] = useState<string>('ALL');
  const [includeTestData, setIncludeTestData] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const canModerate = adminRole !== 'ORDER_OPERATOR';

  const loadReviews = useCallback(async (statusFilter: string, showTest: boolean) => {
    setLoading(true);
    try {
      const sp = new URLSearchParams();
      if (statusFilter && statusFilter !== 'ALL') sp.set('status', statusFilter);
      if (showTest) sp.set('includeTestData', 'true');
      const qs = sp.toString() ? `?${sp.toString()}` : '';
      const res = await fetch(`/api/admin/reviews${qs}`, { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && Array.isArray(data.reviews)) {
        setReviews(data.reviews);
      }
    } catch {
      // Ignore fetch errors
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadReviews(filter, includeTestData);
  }, [filter, includeTestData, loadReviews]);

  const handleModerate = async (
    reviewId: string,
    status: 'PUBLISHED' | 'HIDDEN' | 'REJECTED'
  ) => {
    if (!canModerate) return;
    setBusyId(reviewId);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/reviews', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reviewId, status }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback(data.error || 'Moderation failed');
        return;
      }
      setFeedback(`Review ${reviewId.slice(0, 8)} marked ${status}.`);
      await loadReviews(filter, includeTestData);
    } catch {
      setFeedback('Network error updating review status.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="p-6 sm:p-8 space-y-6 max-w-6xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-stone-200 pb-4">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-medium text-stone-900">
            Customer Reviews Moderation
          </h1>
          <p className="text-xs text-stone-600 mt-1">
            Audit verified-purchase status, inspect customer wrist photos, and publish or hide reviews on product pages.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-2 min-h-[40px] px-3 py-1.5 rounded-lg border border-stone-200 bg-white text-[13px] font-medium text-stone-800 cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={includeTestData}
              onChange={(e) => setIncludeTestData(e.target.checked)}
              data-testid="toggle-show-test-data"
              className="h-4 w-4 rounded border-stone-300 text-brand-maroon"
            />
            <span>Show test data</span>
          </label>
          {(['ALL', 'PUBLISHED', 'HIDDEN', 'REJECTED'] as const).map((st) => (
            <button
              key={st}
              type="button"
              data-testid={`reviews-filter-${st.toLowerCase()}`}
              onClick={() => setFilter(st)}
              className={`px-3 py-2 rounded-lg text-xs font-semibold transition-colors min-h-[40px] ${
                filter === st
                  ? 'bg-brand-maroon text-white'
                  : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-50'
              }`}
            >
              {st === 'PUBLISHED' ? 'Published' : st === 'HIDDEN' ? 'Hidden' : st === 'REJECTED' ? 'Rejected' : 'All'}
            </button>
          ))}
        </div>
      </div>

      {feedback && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium">
          {feedback}
        </div>
      )}

      <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-xs text-stone-600">Loading reviews moderation queue...</div>
        ) : reviews.length === 0 ? (
          <div className="p-10 text-center text-xs text-stone-600">
            No customer reviews found in this filter.
          </div>
        ) : (
          <div className="divide-y divide-stone-100" data-testid="admin-reviews-list">
            {reviews.map((rev) => (
              <div
                key={rev.id}
                data-testid={`admin-review-row-${rev.id}`}
                className="p-5 flex flex-col md:flex-row md:items-start justify-between gap-4"
              >
                <div className="space-y-1.5 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-sm text-stone-900">{rev.reviewerName}</span>
                    <span className="text-amber-600 font-bold text-xs">{'★'.repeat(rev.rating)}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                        rev.moderationStatus === 'PUBLISHED'
                          ? 'bg-emerald-100 text-emerald-800'
                          : rev.moderationStatus === 'HIDDEN'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {rev.moderationStatus === 'PUBLISHED'
                        ? 'Published'
                        : rev.moderationStatus === 'HIDDEN'
                        ? 'Hidden'
                        : 'Rejected'}
                    </span>
                    {rev.verifiedPurchase && (
                      <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-stone-100 text-stone-700 border border-stone-200">
                        Verified Order {rev.orderNumber || ''}
                      </span>
                    )}
                  </div>

                  <p className="font-serif text-sm font-semibold text-stone-900">{rev.title}</p>
                  <p className="text-xs text-stone-700 leading-relaxed">{rev.comment}</p>

                  {rev.photos && rev.photos.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {rev.photos.map((url, idx) => (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          key={idx}
                          src={url}
                          alt={`Customer upload ${idx + 1}`}
                          className="w-16 h-16 object-cover rounded-lg border border-stone-200"
                        />
                      ))}
                    </div>
                  )}

                  <div className="text-xs text-stone-600 flex flex-wrap gap-3 pt-1">
                    <Link href={`/products/${rev.productSlug}`} prefetch={false} className="underline text-brand-maroon">
                      /products/{rev.productSlug}
                    </Link>
                    {rev.orderNumber && (
                      <Link href={`/admin/orders?q=${encodeURIComponent(rev.orderNumber)}`} className="underline text-stone-800 font-mono">
                        Order {rev.orderNumber}
                      </Link>
                    )}
                    {rev.photos && rev.photos.length > 0 && (
                      <span className="text-emerald-800 font-medium">Photo consent recorded</span>
                    )}
                    <span>{formatIndianDateTime(rev.createdAt)}</span>
                    {rev.bangleSize && <span>Size: {rev.bangleSize}</span>}
                    {rev.wristFit && <span>Fit: {rev.wristFit}</span>}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
                  {rev.moderationStatus !== 'PUBLISHED' && (
                    <button
                      type="button"
                      disabled={!canModerate || busyId === rev.id}
                      data-testid={`publish-review-btn-${rev.id}`}
                      onClick={() => handleModerate(rev.id, 'PUBLISHED')}
                      className="px-3 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-semibold disabled:opacity-50 min-h-[40px]"
                    >
                      Publish
                    </button>
                  )}
                  {rev.moderationStatus !== 'HIDDEN' && (
                    <button
                      type="button"
                      disabled={!canModerate || busyId === rev.id}
                      data-testid={`hide-review-btn-${rev.id}`}
                      onClick={() => handleModerate(rev.id, 'HIDDEN')}
                      className="px-3 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-semibold disabled:opacity-50 min-h-[40px]"
                    >
                      Hide
                    </button>
                  )}
                  {rev.moderationStatus !== 'REJECTED' && (
                    <button
                      type="button"
                      disabled={!canModerate || busyId === rev.id}
                      data-testid={`reject-review-btn-${rev.id}`}
                      onClick={() => handleModerate(rev.id, 'REJECTED')}
                      className="px-3 py-2 bg-rose-700 hover:bg-rose-800 text-white rounded-lg text-xs font-semibold disabled:opacity-50 min-h-[40px]"
                    >
                      Reject
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
