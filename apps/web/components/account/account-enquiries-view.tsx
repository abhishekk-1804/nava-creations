'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';

interface AccountEnquiryItem {
  id: string;
  enquiryNumber: string;
  enquiryCategory: string;
  eventType: string;
  eventDate?: string | null;
  bangleSize?: string | null;
  quantityEstimate?: number | null;
  budgetRange?: string | null;
  city?: string | null;
  notes: string;
  status: string;
  createdAt: string;
  latestQuote?: {
    id: string;
    token: string;
    status: string;
    totalPaise: number;
    validUntil: string;
  } | null;
}

export function AccountEnquiriesView() {
  const [enquiries, setEnquiries] = useState<AccountEnquiryItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/account/enquiries', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { enquiries: [] }))
      .then((data) => setEnquiries(Array.isArray(data.enquiries) ? data.enquiries : []))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6" data-testid="account-enquiries-page">
      <div className="bg-white rounded-2xl border border-brand-sand p-5 sm:p-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-medium text-stone-900">Bridal &amp; Custom Enquiries</h1>
          <p className="text-[13px] text-stone-600 mt-0.5">
            View bespoke saree-matching requests, event quotes, and studio responses.
          </p>
        </div>
        <Link
          href="/contact"
          className="min-h-[44px] inline-flex items-center px-5 py-2.5 bg-brand-maroon text-white rounded-xl text-[13px] font-medium hover:bg-brand-deepMaroon"
        >
          New Bespoke Enquiry
        </Link>
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-brand-sand p-8 text-center text-[13px] text-stone-500">
          Loading enquiries...
        </div>
      ) : enquiries.length === 0 ? (
        <div className="bg-white rounded-2xl border border-brand-sand p-8 text-center text-[13px] text-stone-600">
          No enquiries linked to your verified account yet.
        </div>
      ) : (
        <div className="space-y-4">
          {enquiries.map((enq) => (
            <div
              key={enq.id}
              data-testid={`account-enquiry-card-${enq.enquiryNumber}`}
              className="bg-white rounded-2xl border border-brand-sand p-5 space-y-3 text-[13px]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono font-bold text-brand-maroon">{enq.enquiryNumber}</span>
                  <span className="ml-2 px-2.5 py-0.5 rounded-full bg-brand-cream border border-brand-sand text-xs font-semibold text-stone-800">
                    {enq.status.charAt(0) + enq.status.slice(1).toLowerCase()}
                  </span>
                </div>
                <span className="text-xs text-stone-500">
                  {new Date(enq.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
                </span>
              </div>
              <div className="text-stone-800 font-medium">
                {enq.eventType} {enq.eventDate ? `· Event: ${enq.eventDate}` : ''}{' '}
                {enq.bangleSize ? `· Size ${enq.bangleSize}` : ''}
              </div>
              <p className="text-stone-600">{enq.notes}</p>
              {enq.latestQuote && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex flex-wrap items-center justify-between gap-2">
                  <span className="text-emerald-900 font-medium">
                    Quote Ready: ₹{Math.round(enq.latestQuote.totalPaise / 100).toLocaleString('en-IN')} ({enq.latestQuote.status})
                  </span>
                  <Link
                    href={`/quote/${enq.latestQuote.token}`}
                    className="min-h-[44px] inline-flex items-center px-3.5 py-2 bg-emerald-700 text-white rounded-lg text-xs font-semibold"
                  >
                    Open Quote &rarr;
                  </Link>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
