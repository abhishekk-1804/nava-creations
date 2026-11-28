'use client';

import React, { useState, useEffect } from 'react';
import { TagIcon, ExternalLinkIcon } from '@/components/admin-icons';
import { CheckIcon } from '@/components/icons';
import { AdminResponsiveTable, TruncatedCell } from '@/components/admin/admin-responsive-table';

interface SareeUploadSummary {
  id: string;
  mimeType: string;
  sizeBytes: number;
  width?: number | null;
  height?: number | null;
  createdAt: string;
}

interface QuoteSummary {
  id: string;
  quoteNumber: string;
  accessToken: string;
  status: string;
  totalPaise: number;
  validUntil: string;
}

interface Enquiry {
  id: string;
  enquiryNumber: string;
  enquiryCategory?: string;
  name: string;
  phone: string;
  email?: string | null;
  companyName?: string | null;
  gstin?: string | null;
  eventType: string;
  eventDate?: string | null;
  bangleSize?: string | null;
  quantityEstimate?: number | null;
  budgetRange?: string | null;
  city?: string | null;
  sareeMatchRequested?: boolean;
  sareeUploads?: SareeUploadSummary[];
  quotes?: QuoteSummary[];
  notes: string;
  status: 'NEW' | 'CONTACTED' | 'QUOTED' | 'WON' | 'CONVERTED' | 'CLOSED';
  whatsappUrl?: string | null;
  emailSent: boolean;
  createdAt: string;
  updatedAt: string;
}

export default function AdminEnquiriesPage() {
  const [enquiries, setEnquiries] = useState<Enquiry[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [photoModalId, setPhotoModalId] = useState<string | null>(null);

  // Quote Builder modal state
  const [quoteTarget, setQuoteTarget] = useState<Enquiry | null>(null);
  const [quoteTitle, setQuoteTitle] = useState('Custom Festive Return Gift Bangle Set');
  const [quoteSize, setQuoteSize] = useState('Assorted 2.4 / 2.6 / 2.8');
  const [quoteQty, setQuoteQty] = useState('25');
  const [quoteUnitRupees, setQuoteUnitRupees] = useState('1200');
  const [quoteDiscountRupees, setQuoteDiscountRupees] = useState('3000');
  const [quoteShippingRupees, setQuoteShippingRupees] = useState('0');
  const [quoteNotes, setQuoteNotes] = useState('');
  const [quoteSaving, setQuoteSaving] = useState(false);
  const [quoteCreatedResult, setQuoteCreatedResult] = useState<{
    quoteNumber: string;
    shareUrl: string;
    whatsappShareUrl: string;
  } | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const fetchEnquiries = async (status?: string, targetPage = page, search = debouncedSearch) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('page', String(targetPage));
      params.set('pageSize', '50');
      if (status && status !== 'ALL') params.set('status', status);
      if (search) params.set('search', search);
      const res = await fetch(`/api/admin/enquiries?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setEnquiries(data.enquiries || []);
        setTotalCount(typeof data.totalCount === 'number' ? data.totalCount : (data.enquiries || []).length);
        setTotalPages(typeof data.totalPages === 'number' ? data.totalPages : 1);
      }
    } catch (_e) {
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchEnquiries(statusFilter, page, debouncedSearch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, page, debouncedSearch]);

  const handleUpdateStatus = async (enquiryNumber: string, newStatus: string) => {
    try {
      const res = await fetch(`/api/admin/enquiries/${enquiryNumber}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus }),
      });
      if (res.ok) {
        setActionMessage(`Enquiry ${enquiryNumber} status updated to ${newStatus}`);
        fetchEnquiries(statusFilter);
        setTimeout(() => setActionMessage(null), 3500);
      }
    } catch (_e) {}
  };

  const openQuoteBuilder = (enq: Enquiry) => {
    setQuoteTarget(enq);
    setQuoteTitle(`${enq.eventType || 'Custom Gifting'} — Handcrafted Bangle Set`);
    setQuoteSize(enq.bangleSize || 'Assorted 2.4 / 2.6 / 2.8');
    setQuoteQty(String(enq.quantityEstimate || 25));
    setQuoteUnitRupees('1200');
    setQuoteDiscountRupees('0');
    setQuoteShippingRupees('0');
    setQuoteNotes(enq.notes || '');
    setQuoteCreatedResult(null);
  };

  const handleCreateQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quoteTarget) return;
    setQuoteSaving(true);
    try {
      const qty = Math.max(1, parseInt(quoteQty, 10) || 1);
      const unitPricePaise = Math.max(100, Math.round((parseFloat(quoteUnitRupees) || 100) * 100));
      const discountPaise = Math.max(0, Math.round((parseFloat(quoteDiscountRupees) || 0) * 100));
      const shippingPaise = Math.max(0, Math.round((parseFloat(quoteShippingRupees) || 0) * 100));

      const res = await fetch('/api/admin/quotes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enquiryNumber: quoteTarget.enquiryNumber,
          customerName: quoteTarget.name,
          customerPhone: quoteTarget.phone,
          customerEmail: quoteTarget.email || undefined,
          companyName: quoteTarget.companyName || undefined,
          gstin: quoteTarget.gstin || undefined,
          city: quoteTarget.city || undefined,
          notes: quoteNotes.trim() || undefined,
          discountPaise,
          shippingPaise,
          validDays: 14,
          items: [
            {
              title: quoteTitle.trim(),
              size: quoteSize.trim() || undefined,
              quantity: qty,
              unitPricePaise,
            },
          ],
        }),
      });
      const data = await res.json();
      if (res.ok && data.quote) {
        setQuoteCreatedResult({
          quoteNumber: data.quote.quoteNumber,
          shareUrl: data.shareUrl,
          whatsappShareUrl: data.whatsappShareUrl,
        });
        setActionMessage(`Quote ${data.quote.quoteNumber} created for ${quoteTarget.enquiryNumber}.`);
        fetchEnquiries(statusFilter);
      }
    } finally {
      setQuoteSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-medium text-stone-900">
            Customer Consultations &amp; Enquiries
          </h1>
          <p className="text-xs text-stone-600 mt-1">
            Bespoke bridal sets, corporate gifting requests, private saree-match photos, and formal B2B quotes.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search ref, name, phone..."
            aria-label="Search enquiries"
            data-testid="enquiries-search-input"
            className="min-h-[44px] px-3 py-2 text-xs border border-stone-300 rounded-lg bg-white text-stone-900"
          />
          <div className="flex flex-wrap items-center gap-1.5">
            {['ALL', 'NEW', 'CONTACTED', 'QUOTED', 'WON', 'CONVERTED', 'CLOSED'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => {
                  setStatusFilter(st);
                  setPage(1);
                }}
                className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  statusFilter === st
                    ? 'bg-brand-maroon text-white shadow-sm'
                    : 'bg-white text-stone-700 border border-stone-200 hover:bg-stone-50'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>
      </div>

      {actionMessage && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg text-xs flex items-center gap-2">
          <CheckIcon className="w-4 h-4 text-emerald-700 flex-shrink-0" />
          <span>{actionMessage}</span>
        </div>
      )}

      {/* Enquiries Table */}
      <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-stone-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <TagIcon className="w-5 h-5 text-brand-maroon" />
            <h2 className="font-serif text-base font-medium text-stone-900">
              Active Inquiries ({totalCount || enquiries.length})
            </h2>
          </div>
          <span className="text-xs text-stone-500">Live B2C &amp; Corporate Gifting Registry</span>
        </div>

        {loading ? (
          <div className="p-12 text-center text-xs text-stone-400">Loading inquiries...</div>
        ) : enquiries.filter((e) => {
            if (!searchQuery.trim()) return true;
            const q = searchQuery.trim().toLowerCase();
            return `${e.enquiryNumber} ${e.name} ${e.phone} ${e.companyName || ''}`.toLowerCase().includes(q);
          }).length === 0 ? (
          <div className="p-12 text-center text-xs text-stone-500">
            No inquiries found matching selected filter.
          </div>
        ) : (
          <>
            {/* Desktop Enquiries Table */}
            <AdminResponsiveTable
              tableId="admin-enquiries"
              caption="Bridal & bulk gifting enquiries"
              desktopOnly={true}
              rows={enquiries}
              getRowId={(enq) => enq.enquiryNumber}
              columns={[
                {
                  key: 'refId',
                  header: 'Ref ID & Type',
                  priority: 'primary',
                  locked: true,
                  stickyLeft: true,
                  cellClassName: 'font-mono font-semibold text-brand-maroon',
                  renderCell: (enq) => (
                    <>
                      <span className="block">{enq.enquiryNumber}</span>
                      {enq.enquiryCategory && enq.enquiryCategory !== 'INDIVIDUAL' && (
                        <span className="inline-block mt-1 px-1.5 py-0.5 text-[10px] rounded bg-amber-100 text-amber-900 font-sans">
                          {enq.enquiryCategory}
                        </span>
                      )}
                    </>
                  ),
                },
                {
                  key: 'client',
                  header: 'Client / Company',
                  priority: 'primary',
                  renderCell: (enq) => (
                    <div>
                      <span className="font-medium text-stone-900 block">{enq.name}</span>
                      {enq.companyName && (
                        <span className="text-[11px] font-semibold text-stone-700 block">
                          {enq.companyName} {enq.gstin ? `(${enq.gstin})` : ''}
                        </span>
                      )}
                      <span className="text-[11px] text-stone-500 block">{enq.phone}</span>
                      {enq.city && <span className="text-[10px] text-stone-500 block">{enq.city}</span>}
                      {enq.email && <span className="text-[10px] text-stone-400 block">{enq.email}</span>}
                    </div>
                  ),
                },
                {
                  key: 'event',
                  header: 'Event, Qty & Budget',
                  priority: 'secondary',
                  renderCell: (enq) => (
                    <div>
                      <span className="font-medium text-stone-800 block">{enq.eventType}</span>
                      <span className="text-[11px] text-stone-600 block">
                        {enq.quantityEstimate ? `Est. ${enq.quantityEstimate} sets` : `Size: ${enq.bangleSize || 'Standard'}`}
                      </span>
                      {enq.budgetRange && (
                        <span className="text-[10px] text-stone-500 block">{enq.budgetRange}</span>
                      )}
                    </div>
                  ),
                },
                {
                  key: 'notes',
                  header: 'Requirements & Saree Match',
                  priority: 'secondary',
                  cellClassName: 'text-stone-600',
                  renderCell: (enq) => (
                    <div>
                      <TruncatedCell text={enq.notes || '—'} maxWidthClass="max-w-[220px]" />
                      {enq.sareeUploads?.[0] && (
                        <button
                          type="button"
                          data-testid={`view-saree-photo-${enq.enquiryNumber}`}
                          onClick={() => {
                            const firstUpload = enq.sareeUploads?.[0];
                            if (firstUpload) setPhotoModalId(firstUpload.id);
                          }}
                          className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-brand-cream text-brand-maroon border border-brand-sand text-[11px] font-semibold hover:bg-brand-sand/50"
                        >
                          View Saree Photo
                        </button>
                      )}
                    </div>
                  ),
                  renderExpanderValue: (enq) => enq.notes || '—',
                },
                {
                  key: 'status',
                  header: 'Status / Quotes',
                  priority: 'primary',
                  renderCell: (enq) => (
                    <div>
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold tracking-wider ${
                          enq.status === 'NEW'
                            ? 'bg-blue-100 text-blue-800'
                            : enq.status === 'CONTACTED'
                            ? 'bg-amber-100 text-amber-800'
                            : enq.status === 'QUOTED'
                            ? 'bg-purple-100 text-purple-800'
                            : enq.status === 'WON' || enq.status === 'CONVERTED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-stone-100 text-stone-700'
                        }`}
                      >
                        {enq.status}
                      </span>
                      {enq.quotes?.[0] && (
                        <a
                          href={`/quote/${enq.quotes[0].accessToken}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block mt-1 text-[10px] font-mono text-brand-maroon underline"
                        >
                          {enq.quotes[0].quoteNumber} ({enq.quotes[0].status})
                        </a>
                      )}
                    </div>
                  ),
                },
                {
                  key: 'date',
                  header: 'Date',
                  priority: 'secondary',
                  cellClassName: 'text-stone-500 whitespace-nowrap',
                  renderCell: (enq) =>
                    new Date(enq.createdAt).toLocaleDateString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                    }),
                },
                {
                  key: 'actions',
                  header: 'Actions',
                  priority: 'primary',
                  locked: true,
                  alignRight: true,
                  cellClassName: 'whitespace-nowrap',
                  renderCell: (enq) => (
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      <button
                        type="button"
                        data-testid={`build-quote-btn-${enq.enquiryNumber}`}
                        onClick={() => openQuoteBuilder(enq)}
                        className="px-2.5 py-1 bg-brand-maroon hover:bg-brand-deepMaroon text-white rounded text-[11px] font-semibold"
                      >
                        Send Quote
                      </button>
                      {enq.whatsappUrl && (
                        <a
                          href={enq.whatsappUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2 py-1 bg-emerald-700 text-white rounded text-[11px] font-medium hover:bg-emerald-800 transition-colors inline-flex items-center gap-1"
                          title="Chat on WhatsApp"
                        >
                          <span>WhatsApp</span>
                          <ExternalLinkIcon className="w-3 h-3" />
                        </a>
                      )}
                      {enq.status === 'NEW' && (
                        <button
                          type="button"
                          onClick={() => handleUpdateStatus(enq.enquiryNumber, 'CONTACTED')}
                          className="px-2 py-1 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded text-[11px] font-medium transition-colors"
                        >
                          Mark Contacted
                        </button>
                      )}
                      {enq.status === 'QUOTED' && (
                        <button
                          type="button"
                          onClick={() => handleUpdateStatus(enq.enquiryNumber, 'WON')}
                          className="px-2 py-1 bg-emerald-100 hover:bg-emerald-200 text-emerald-900 rounded text-[11px] font-semibold transition-colors"
                        >
                          Mark Accepted
                        </button>
                      )}
                      {enq.status === 'WON' && (
                        <button
                          type="button"
                          data-testid={`convert-enquiry-btn-${enq.enquiryNumber}`}
                          onClick={() => handleUpdateStatus(enq.enquiryNumber, 'CONVERTED')}
                          className="px-2 py-1 bg-brand-cream hover:bg-brand-sand text-brand-maroon rounded text-[11px] font-semibold transition-colors"
                        >
                          Convert to Order
                        </button>
                      )}
                      {enq.status !== 'CLOSED' && (
                        <button
                          type="button"
                          onClick={() => handleUpdateStatus(enq.enquiryNumber, 'CLOSED')}
                          className="px-2 py-1 text-stone-500 hover:text-stone-800 rounded text-[11px]"
                        >
                          Close
                        </button>
                      )}
                    </div>
                  ),
                },
              ]}
            />

            {/* Mobile Enquiry Cards */}
            <div className="md:hidden divide-y divide-stone-100" data-testid="enquiries-mobile-cards">
              {enquiries
                .filter((e) => {
                  if (!searchQuery.trim()) return true;
                  const q = searchQuery.trim().toLowerCase();
                  return `${e.enquiryNumber} ${e.name} ${e.phone} ${e.companyName || ''}`.toLowerCase().includes(q);
                })
                .map((enq) => (
                  <div key={enq.enquiryNumber} className="p-4 space-y-2.5 bg-white">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-mono font-bold text-sm text-brand-maroon block">
                          {enq.enquiryNumber}
                        </span>
                        <span className="text-xs font-medium text-stone-900 block">{enq.name}</span>
                        {enq.companyName && (
                          <span className="text-xs font-semibold text-stone-700 block">{enq.companyName}</span>
                        )}
                        <span className="text-xs text-stone-600 block">{enq.phone}</span>
                      </div>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase bg-stone-100 text-stone-800 flex-shrink-0">
                        {enq.status}
                      </span>
                    </div>

                    <div className="text-xs text-stone-700">
                      <span className="font-medium">{enq.eventType}</span> &bull;{' '}
                      <span>{enq.quantityEstimate ? `${enq.quantityEstimate} sets` : `Size ${enq.bangleSize || 'Standard'}`}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => openQuoteBuilder(enq)}
                        className="min-h-[44px] px-3 py-2 bg-brand-maroon text-white rounded-lg text-xs font-semibold"
                      >
                        Send Quote
                      </button>
                      {enq.whatsappUrl && (
                        <a
                          href={enq.whatsappUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[44px] inline-flex items-center gap-1 px-3 py-2 bg-emerald-700 text-white rounded-lg text-xs font-medium"
                        >
                          WhatsApp
                        </a>
                      )}
                      {enq.sareeUploads?.[0] && (
                        <button
                          type="button"
                          onClick={() => {
                            const firstUpload = enq.sareeUploads?.[0];
                            if (firstUpload) setPhotoModalId(firstUpload.id);
                          }}
                          className="min-h-[44px] px-3 py-2 rounded-lg bg-brand-cream text-brand-maroon border border-brand-sand text-xs font-semibold"
                        >
                          View Saree Photo
                        </button>
                      )}
                    </div>
                  </div>
                ))}
            </div>
          </>
        )}
        {totalCount > 0 && (
          <div
            data-testid="enquiries-pagination"
            className="p-4 border-t border-stone-200 bg-stone-50/70 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-stone-700"
          >
            <span>
              Page <strong>{page}</strong> of <strong>{totalPages}</strong> ({totalCount} total)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="enquiries-prev-page"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="min-h-[44px] px-4 py-2 bg-white border border-stone-300 rounded-lg font-semibold text-stone-800 hover:bg-stone-100 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                data-testid="enquiries-next-page"
                disabled={page >= totalPages || loading}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="min-h-[44px] px-4 py-2 bg-white border border-stone-300 rounded-lg font-semibold text-stone-800 hover:bg-stone-100 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Private Saree Photo Viewer Modal */}
      {photoModalId && (
        <div
          className="fixed inset-0 z-50 bg-stone-900/75 flex items-center justify-center p-4"
          onClick={() => setPhotoModalId(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-stone-200 pb-2">
              <span className="font-serif text-base font-semibold text-stone-900">
                Customer Saree Colour Reference (Admin Only)
              </span>
              <button
                type="button"
                data-testid="close-saree-photo-modal"
                onClick={() => setPhotoModalId(null)}
                className="text-xs font-semibold text-stone-600 hover:text-stone-900"
              >
                Close
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/api/admin/uploads/saree/${photoModalId}`}
              alt="Uploaded saree swatch reference"
              data-testid="admin-saree-photo-img"
              className="w-full max-h-[65vh] object-contain rounded-xl bg-stone-100"
            />
          </div>
        </div>
      )}

      {/* Quote Builder Modal */}
      {quoteTarget && (
        <div className="fixed inset-0 z-50 bg-stone-900/75 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-stone-200 pb-3">
              <div>
                <h3 className="font-serif text-lg font-semibold text-stone-900">
                  Build Quotation for {quoteTarget.enquiryNumber}
                </h3>
                <p className="text-xs text-stone-600">
                  {quoteTarget.name} {quoteTarget.companyName ? `· ${quoteTarget.companyName}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQuoteTarget(null)}
                className="text-xs font-semibold text-stone-600 hover:text-stone-900"
              >
                Close
              </button>
            </div>

            {quoteCreatedResult ? (
              <div data-testid="quote-created-box" className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl space-y-3 text-xs">
                <p className="font-semibold text-emerald-900">
                  Quotation {quoteCreatedResult.quoteNumber} Created!
                </p>
                <div className="bg-white border border-emerald-200 rounded p-2 font-mono text-[11px] break-all select-all">
                  {quoteCreatedResult.shareUrl}
                </div>
                <div className="flex flex-wrap gap-2">
                  <a
                    href={quoteCreatedResult.shareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="open-created-quote-link"
                    className="px-3.5 py-2 bg-brand-maroon text-white rounded-lg font-semibold"
                  >
                    Preview Customer Quote Page
                  </a>
                  <a
                    href={quoteCreatedResult.whatsappShareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3.5 py-2 bg-emerald-700 text-white rounded-lg font-semibold"
                  >
                    Send on WhatsApp
                  </a>
                </div>
              </div>
            ) : (
              <form onSubmit={handleCreateQuote} className="space-y-3 text-xs">
                <div>
                  <label className="block font-semibold text-stone-700 mb-1">Line Item Title *</label>
                  <input
                    type="text"
                    required
                    value={quoteTitle}
                    onChange={(e) => setQuoteTitle(e.target.value)}
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-stone-700 mb-1">Size / Assortment</label>
                    <input
                      type="text"
                      value={quoteSize}
                      onChange={(e) => setQuoteSize(e.target.value)}
                      className="w-full px-3 py-2 border border-stone-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-stone-700 mb-1">Quantity *</label>
                    <input
                      type="number"
                      min="1"
                      required
                      value={quoteQty}
                      onChange={(e) => setQuoteQty(e.target.value)}
                      className="w-full px-3 py-2 border border-stone-300 rounded-lg"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-stone-700 mb-1">Unit Price (₹) *</label>
                    <input
                      type="number"
                      min="1"
                      required
                      data-testid="quote-unit-price-input"
                      value={quoteUnitRupees}
                      onChange={(e) => setQuoteUnitRupees(e.target.value)}
                      className="w-full px-3 py-2 border border-stone-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-stone-700 mb-1">Volume Discount (₹)</label>
                    <input
                      type="number"
                      min="0"
                      value={quoteDiscountRupees}
                      onChange={(e) => setQuoteDiscountRupees(e.target.value)}
                      className="w-full px-3 py-2 border border-stone-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-stone-700 mb-1">Shipping (₹)</label>
                    <input
                      type="number"
                      min="0"
                      value={quoteShippingRupees}
                      onChange={(e) => setQuoteShippingRupees(e.target.value)}
                      className="w-full px-3 py-2 border border-stone-300 rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-stone-700 mb-1">Atelier Quote Notes</label>
                  <textarea
                    rows={2}
                    value={quoteNotes}
                    onChange={(e) => setQuoteNotes(e.target.value)}
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  disabled={quoteSaving}
                  data-testid="submit-create-quote-btn"
                  className="w-full py-2.5 bg-brand-maroon text-white rounded-lg font-semibold hover:bg-brand-deepMaroon"
                >
                  {quoteSaving ? 'Creating Quotation...' : 'Generate Quote Link'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
