'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  AdminResponsiveTable,
  type ResponsiveColumn,
} from '@/components/admin/admin-responsive-table';
import { humanizeEnquiryStatus } from '@/lib/human-labels';
import { buildWhatsAppConciergeUrl, DEFAULT_WHATSAPP_TEMPLATES } from '@/lib/whatsapp-concierge';

type EnquiryStatusValue = 'NEW' | 'CONTACTED' | 'QUOTED' | 'ACCEPTED' | 'CONVERTED' | 'LOST';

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
  validUntil?: string | null;
}

interface StaffMemberSummary {
  id: string;
  name: string;
  role: string;
}

interface Enquiry {
  id: string;
  enquiryNumber: string;
  name: string;
  phone: string;
  email?: string | null;
  companyName?: string | null;
  gstin?: string | null;
  city?: string | null;
  eventType: string;
  eventDate?: string | null;
  bangleSize?: string | null;
  quantityEstimate?: number | null;
  budgetRange?: string | null;
  sareeUploads?: SareeUploadSummary[];
  quotes?: QuoteSummary[];
  notes: string;
  status: EnquiryStatusValue;
  assignedToUserId?: string | null;
  followUpAt?: string | null;
  internalNotes?: string | null;
  whatsappUrl?: string | null;
  createdAt: string;
}

const STATUS_TABS: { value: 'ALL' | EnquiryStatusValue; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'NEW', label: 'New' },
  { value: 'CONTACTED', label: 'Contacted' },
  { value: 'QUOTED', label: 'Quoted' },
  { value: 'ACCEPTED', label: 'Accepted' },
  { value: 'CONVERTED', label: 'Converted' },
  { value: 'LOST', label: 'Lost' },
];

function getQuoteExpiryCountdown(validUntil?: string | null): {
  label: string;
  toneClass: string;
} | null {
  if (!validUntil) return null;
  const expiryMs = new Date(validUntil).getTime();
  if (Number.isNaN(expiryMs)) return null;
  const diffMs = expiryMs - Date.now();
  if (diffMs <= 0) {
    return { label: 'Quote expired', toneClass: 'bg-rose-50 text-rose-800 border-rose-200' };
  }
  const hours = Math.ceil(diffMs / 3_600_000);
  if (hours < 24) {
    return {
      label: `Expires in ${hours}h`,
      toneClass: 'bg-amber-50 text-amber-900 border-amber-200',
    };
  }
  const days = Math.ceil(diffMs / 86_400_000);
  return {
    label: `Expires in ${days}d`,
    toneClass:
      days <= 2
        ? 'bg-amber-50 text-amber-900 border-amber-200'
        : 'bg-stone-100 text-stone-700 border-stone-200',
  };
}

function getStatusBadgeClass(status: EnquiryStatusValue): string {
  switch (status) {
    case 'NEW':
      return 'bg-amber-50 text-amber-900 border-amber-200';
    case 'CONTACTED':
      return 'bg-sky-50 text-sky-900 border-sky-200';
    case 'QUOTED':
      return 'bg-violet-50 text-violet-900 border-violet-200';
    case 'ACCEPTED':
    case 'CONVERTED':
      return 'bg-emerald-50 text-emerald-900 border-emerald-200';
    case 'LOST':
    default:
      return 'bg-stone-100 text-stone-700 border-stone-200';
  }
}

function toDateTimeLocalInput(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatIstDate(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

export default function AdminEnquiriesPage() {
  const [enquiries, setEnquiries] = useState<Enquiry[]>([]);
  const [staffMembers, setStaffMembers] = useState<StaffMemberSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'ALL' | EnquiryStatusValue>('ALL');
  const [search, setSearch] = useState('');
  const [includeTestData, setIncludeTestData] = useState(false);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [activePhotoModalUrl, setActivePhotoModalUrl] = useState<string | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  // Quote Builder modal state
  const [quoteTarget, setQuoteTarget] = useState<Enquiry | null>(null);
  const [quoteTitle, setQuoteTitle] = useState('Custom Festive Return Gift Bangle Set');
  const [quoteSize, setQuoteSize] = useState('Assorted 2.4 / 2.6 / 2.8');
  const [quoteQty, setQuoteQty] = useState('25');
  const [quoteUnitRupees, setQuoteUnitRupees] = useState('1200');
  const [quoteDiscountRupees, setQuoteDiscountRupees] = useState('0');
  const [quoteShippingRupees, setQuoteShippingRupees] = useState('0');
  const [quoteNotes, setQuoteNotes] = useState('');
  const [quoteSaving, setQuoteSaving] = useState(false);
  const [quoteCreatedResult, setQuoteCreatedResult] = useState<{
    quoteNumber: string;
    shareUrl: string;
    whatsappShareUrl: string;
  } | null>(null);

  // CRM Management Drawer/Modal state
  const [crmTarget, setCrmTarget] = useState<Enquiry | null>(null);
  const [crmStatus, setCrmStatus] = useState<EnquiryStatusValue>('NEW');
  const [crmAssignedTo, setCrmAssignedTo] = useState<string>('');
  const [crmFollowUpAt, setCrmFollowUpAt] = useState<string>('');
  const [crmInternalNotes, setCrmInternalNotes] = useState<string>('');
  const [crmSaving, setCrmSaving] = useState(false);
  const [waFollowUpTemplate, setWaFollowUpTemplate] = useState<string>(
    DEFAULT_WHATSAPP_TEMPLATES.whatsappEnquiryFollowUpTemplate
  );

  useEffect(() => {
    fetch('/api/admin/settings')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.settings?.whatsappEnquiryFollowUpTemplate) {
          setWaFollowUpTemplate(d.settings.whatsappEnquiryFollowUpTemplate);
        }
      })
      .catch(() => {});
  }, []);

  const fetchEnquiries = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filter !== 'ALL') params.set('status', filter);
      if (search.trim()) params.set('search', search.trim());
      if (includeTestData) params.set('includeTestData', 'true');
      params.set('page', String(page));
      params.set('pageSize', '50');
      const res = await fetch(`/api/admin/enquiries?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setEnquiries(data.enquiries || []);
        setStaffMembers(data.staffMembers || []);
        setTotalPages(data.totalPages || 1);
        setTotalCount(data.totalCount ?? (data.enquiries?.length || 0));
      }
    } catch {
      // handled gracefully via empty state
    } finally {
      setLoading(false);
    }
  }, [filter, search, includeTestData, page]);

  useEffect(() => {
    setPage(1);
  }, [filter, search, includeTestData]);

  useEffect(() => {
    fetchEnquiries();
  }, [fetchEnquiries]);

  const handleUpdateEnquiry = async (
    enquiryNumber: string,
    payload: {
      status?: EnquiryStatusValue;
      assignedToUserId?: string | null;
      followUpAt?: string | null;
      internalNotes?: string | null;
    }
  ) => {
    try {
      const res = await fetch(`/api/admin/enquiries/${encodeURIComponent(enquiryNumber)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedbackBanner({ type: 'err', text: data.message || data.error || 'Could not update enquiry.' });
        return false;
      }
      await fetchEnquiries();
      setFeedbackBanner({ type: 'ok', text: `Updated ${enquiryNumber} cleanly.` });
      return true;
    } catch {
      setFeedbackBanner({ type: 'err', text: 'Network error updating enquiry.' });
      return false;
    }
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

  const openCrmDrawer = (enq: Enquiry) => {
    setCrmTarget(enq);
    setCrmStatus(enq.status);
    setCrmAssignedTo(enq.assignedToUserId || '');
    setCrmFollowUpAt(toDateTimeLocalInput(enq.followUpAt));
    setCrmInternalNotes(enq.internalNotes || '');
  };

  const handleSaveCrm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!crmTarget) return;
    setCrmSaving(true);
    const ok = await handleUpdateEnquiry(crmTarget.enquiryNumber, {
      status: crmStatus,
      assignedToUserId: crmAssignedTo || null,
      followUpAt: crmFollowUpAt ? new Date(crmFollowUpAt).toISOString() : null,
      internalNotes: crmInternalNotes.trim() || null,
    });
    setCrmSaving(false);
    if (ok) {
      setCrmTarget(null);
    }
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
          enquiryId: quoteTarget.id,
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
        await fetchEnquiries();
      } else {
        setFeedbackBanner({ type: 'err', text: data.message || data.error || 'Could not create quote.' });
      }
    } finally {
      setQuoteSaving(false);
    }
  };

  const renderPrimaryRowAction = (enq: Enquiry, mobile = false) => {
    const btnSizing = mobile ? 'min-h-[44px] flex-1 px-4 text-[13px]' : 'min-h-[36px] px-3 text-[13px]';
    if (enq.status === 'NEW' || enq.status === 'CONTACTED') {
      return (
        <button
          type="button"
          data-testid={`build-quote-btn-${enq.enquiryNumber}`}
          onClick={() => openQuoteBuilder(enq)}
          className={`${btnSizing} bg-brand-maroon text-white hover:bg-brand-maroon-dark font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap`}
        >
          Send Quote
        </button>
      );
    }
    if (enq.status === 'QUOTED') {
      return (
        <button
          type="button"
          data-testid={`accept-enquiry-btn-${enq.enquiryNumber}`}
          onClick={() => handleUpdateEnquiry(enq.enquiryNumber, { status: 'ACCEPTED' })}
          className={`${btnSizing} bg-emerald-700 text-white hover:bg-emerald-800 font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap`}
        >
          Mark Accepted
        </button>
      );
    }
    if (enq.status === 'ACCEPTED') {
      return (
        <button
          type="button"
          data-testid={`convert-enquiry-btn-${enq.enquiryNumber}`}
          onClick={() => handleUpdateEnquiry(enq.enquiryNumber, { status: 'CONVERTED' })}
          className={`${btnSizing} bg-brand-maroon text-white hover:bg-brand-maroon-dark font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap`}
        >
          Convert to Order
        </button>
      );
    }
    return null;
  };

  const columns: ResponsiveColumn<Enquiry>[] = [
    {
      key: 'enquiry',
      header: 'Enquiry & Customer',
      stickyLeft: true,
      locked: true,
      priority: 'primary',
      renderCell: (enq) => {
        const assignee = staffMembers.find((s) => s.id === enq.assignedToUserId);
        return (
          <div className="space-y-1 min-w-[190px]">
            <span className="font-mono text-[13px] font-bold text-stone-900 block">
              {enq.enquiryNumber}
            </span>
            <p className="text-[13px] font-semibold text-stone-900">{enq.name}</p>
            <p className="text-[13px] text-stone-700">{enq.phone}</p>
            {enq.companyName && (
              <p className="text-[13px] text-brand-maroon font-medium">{enq.companyName}</p>
            )}
            {enq.city && <p className="text-[13px] text-stone-600">{enq.city}</p>}
            {assignee && (
              <span className="inline-flex items-center px-2 py-0.5 rounded bg-stone-100 text-stone-700 text-[12px] font-medium">
                Owner: {assignee.name}
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'requirements',
      header: 'Event, Qty & Budget',
      priority: 'primary',
      renderCell: (enq) => {
        const firstUpload = enq.sareeUploads?.[0];
        return (
          <div className="max-w-xs space-y-1">
            <div className="flex flex-wrap gap-1.5">
              <span className="text-[12px] uppercase font-bold tracking-wider px-2 py-0.5 bg-amber-50 text-amber-900 rounded border border-amber-200">
                {enq.eventType}
              </span>
              {enq.bangleSize && (
                <span className="text-[12px] font-semibold px-2 py-0.5 bg-stone-100 text-stone-800 rounded">
                  Size: {enq.bangleSize}
                </span>
              )}
              {enq.eventDate && (
                <span className="text-[12px] font-medium px-2 py-0.5 bg-stone-100 text-stone-700 rounded">
                  Event: {enq.eventDate}
                </span>
              )}
              {enq.quantityEstimate && (
                <span className="text-[12px] font-bold px-2 py-0.5 bg-stone-100 text-stone-900 rounded">
                  Qty: {enq.quantityEstimate}
                </span>
              )}
              {enq.budgetRange && (
                <span className="text-[12px] font-medium px-2 py-0.5 bg-emerald-50 text-emerald-900 rounded border border-emerald-200">
                  Budget: {enq.budgetRange}
                </span>
              )}
            </div>
            <p className="text-[13px] text-stone-700 line-clamp-2">{enq.notes}</p>
            {firstUpload && (
              <button
                type="button"
                data-testid={`view-saree-photo-${enq.enquiryNumber}`}
                onClick={() => setActivePhotoModalUrl(`/api/admin/uploads/saree/${firstUpload.id}`)}
                className="text-[13px] font-semibold text-brand-maroon hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                View Saree Photo ({Math.round(firstUpload.sizeBytes / 1024)} KB)
              </button>
            )}
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'Status & Quote Expiry',
      priority: 'primary',
      renderCell: (enq) => {
        const latestQuote = enq.quotes?.[0];
        const countdown = latestQuote ? getQuoteExpiryCountdown(latestQuote.validUntil) : null;
        return (
          <div className="space-y-1.5 min-w-[165px]">
            <span
              data-testid={`enquiry-status-badge-${enq.enquiryNumber}`}
              className={`inline-block text-[12px] font-bold px-2.5 py-0.5 rounded-full border ${getStatusBadgeClass(enq.status)}`}
            >
              {humanizeEnquiryStatus(enq.status)}
            </span>
            {latestQuote && (
              <div className="space-y-1">
                <Link
                  href={`/quote/${latestQuote.accessToken}`}
                  target="_blank"
                  className="block text-[13px] font-mono text-brand-maroon underline"
                >
                  {latestQuote.quoteNumber} ({latestQuote.status})
                </Link>
                {countdown && (
                  <span
                    data-testid={`quote-countdown-${enq.enquiryNumber}`}
                    className={`inline-block text-[12px] font-semibold px-2 py-0.5 rounded border ${countdown.toneClass}`}
                  >
                    {countdown.label}
                  </span>
                )}
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: 'crm',
      header: 'Follow-up & Notes',
      priority: 'secondary',
      renderExpanderValue: (enq) => {
        const assignee = staffMembers.find((s) => s.id === enq.assignedToUserId);
        return `${assignee ? assignee.name : 'Unassigned'} · ${enq.followUpAt ? formatIstDate(enq.followUpAt) : 'No follow-up'}${enq.internalNotes ? ` · ${enq.internalNotes}` : ''}`;
      },
      renderCell: (enq) => {
        const assignee = staffMembers.find((s) => s.id === enq.assignedToUserId);
        return (
          <div className="space-y-1 text-[13px] text-stone-700 min-w-[160px]">
            <p className="font-medium text-stone-900">
              {assignee ? assignee.name : 'Unassigned'}
            </p>
            <p className="text-stone-600">
              {enq.followUpAt ? `Follow up: ${formatIstDate(enq.followUpAt)}` : 'No follow-up set'}
            </p>
            {enq.internalNotes && (
              <p className="text-stone-700 line-clamp-2 italic">&ldquo;{enq.internalNotes}&rdquo;</p>
            )}
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'Action',
      alignRight: true,
      locked: true,
      priority: 'primary',
      renderCell: (enq) => (
        <div className="inline-flex items-center justify-end gap-2">
          {renderPrimaryRowAction(enq)}
          {(() => {
            const waUrl = buildWhatsAppConciergeUrl(enq.phone, waFollowUpTemplate, {
              customerName: enq.name,
              enquiryNumber: enq.enquiryNumber,
            });
            return waUrl ? (
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid={`enquiry-wa-followup-${enq.enquiryNumber}`}
                className="min-h-[36px] px-2.5 inline-flex items-center text-[12px] font-semibold border border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100 rounded-md transition-colors"
              >
                WhatsApp
              </a>
            ) : null;
          })()}
          <button
            type="button"
            data-testid={`manage-enquiry-btn-${enq.enquiryNumber}`}
            onClick={() => openCrmDrawer(enq)}
            className="min-h-[36px] px-3 text-[13px] font-semibold border border-stone-300 bg-white text-stone-800 hover:bg-stone-50 rounded-md transition-colors cursor-pointer"
          >
            Manage
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-2xl font-bold text-stone-900">
          Customer Consultations &amp; Enquiries
        </h1>
        <p className="text-[13px] text-stone-600 mt-1">
          Assign owners, schedule follow-ups, issue custom quote links, and convert accepted requests into studio orders.
        </p>
      </div>

      {feedbackBanner && (
        <div
          className={`p-3 rounded-lg border text-[13px] flex items-center justify-between gap-2 ${
            feedbackBanner.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <span>{feedbackBanner.text}</span>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className="text-stone-600 hover:text-stone-900 font-semibold px-2 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Search & Status Filter Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              data-testid={`enquiry-filter-${tab.value}`}
              onClick={() => setFilter(tab.value)}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-full text-[13px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                filter === tab.value
                  ? 'bg-brand-maroon text-white'
                  : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-50'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-2 min-h-[44px] px-3 py-1.5 rounded-md border border-stone-200 bg-white text-[13px] font-medium text-stone-800 cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={includeTestData}
              onChange={(e) => setIncludeTestData(e.target.checked)}
              data-testid="toggle-show-test-data"
              className="h-4 w-4 rounded border-stone-300 text-brand-maroon"
            />
            <span>Show test data</span>
          </label>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ENQ#, customer, phone..."
            data-testid="enquiries-search-input"
            className="px-3.5 py-2 text-base sm:text-[13px] min-h-[44px] bg-white border border-stone-300 rounded-md w-full md:w-64"
          />
        </div>
      </div>

      {/* Responsive Enquiries Table & Mobile Cards */}
      <AdminResponsiveTable<Enquiry>
        tableId="admin-enquiries"
        caption="Bespoke bridal and bulk gifting enquiries"
        columns={columns}
        rows={enquiries}
        getRowId={(enq) => enq.enquiryNumber}
        loading={loading}
        loadingText="Loading bespoke enquiries..."
        emptyText="No enquiries match the active filter."
        mobileCardsTestId="enquiries-mobile-cards"
        renderMobileCard={(enq) => {
          const firstUpload = enq.sareeUploads?.[0];
          const latestQuote = enq.quotes?.[0];
          const countdown = latestQuote ? getQuoteExpiryCountdown(latestQuote.validUntil) : null;
          const assignee = staffMembers.find((s) => s.id === enq.assignedToUserId);
          return (
            <div
              key={enq.id}
              data-testid={`enquiry-mobile-card-${enq.enquiryNumber}`}
              className="bg-white rounded-xl border border-stone-200 shadow-sm p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-mono text-[13px] font-bold text-stone-900">
                    {enq.enquiryNumber}
                  </span>
                  <p className="text-sm font-semibold text-stone-900">{enq.name}</p>
                  <p className="text-[13px] text-stone-700">{enq.phone}</p>
                </div>
                <span
                  data-testid={`enquiry-mobile-status-${enq.enquiryNumber}`}
                  className={`inline-block text-[12px] font-bold px-2.5 py-1 rounded-full border shrink-0 ${getStatusBadgeClass(enq.status)}`}
                >
                  {humanizeEnquiryStatus(enq.status)}
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                <span className="text-[12px] uppercase font-bold tracking-wider px-2 py-0.5 bg-amber-50 text-amber-900 rounded border border-amber-200">
                  {enq.eventType}
                </span>
                {enq.eventDate && (
                  <span className="text-[12px] px-2 py-0.5 bg-stone-100 text-stone-700 rounded">
                    Event: {enq.eventDate}
                  </span>
                )}
                {enq.quantityEstimate && (
                  <span className="text-[12px] font-bold px-2 py-0.5 bg-stone-100 text-stone-900 rounded">
                    Qty: {enq.quantityEstimate}
                  </span>
                )}
                {enq.budgetRange && (
                  <span className="text-[12px] font-medium px-2 py-0.5 bg-emerald-50 text-emerald-900 rounded border border-emerald-200">
                    Budget: {enq.budgetRange}
                  </span>
                )}
              </div>

              <p className="text-[13px] text-stone-700 line-clamp-3">{enq.notes}</p>

              {(assignee || enq.followUpAt || countdown) && (
                <div className="text-[13px] text-stone-700 space-y-1 bg-stone-50 p-2.5 rounded-lg border border-stone-200">
                  {assignee && <p>Owner: {assignee.name}</p>}
                  {enq.followUpAt && <p>Follow-up: {formatIstDate(enq.followUpAt)}</p>}
                  {countdown && (
                    <span className={`inline-block text-[12px] font-semibold px-2 py-0.5 rounded border ${countdown.toneClass}`}>
                      {countdown.label}
                    </span>
                  )}
                </div>
              )}

              {firstUpload && (
                <button
                  type="button"
                  data-testid={`view-saree-photo-${enq.enquiryNumber}`}
                  onClick={() => setActivePhotoModalUrl(`/api/admin/uploads/saree/${firstUpload.id}`)}
                  className="text-[13px] font-semibold text-brand-maroon hover:underline inline-flex items-center gap-1 min-h-[44px] cursor-pointer"
                >
                  View Saree Photo ({Math.round(firstUpload.sizeBytes / 1024)} KB)
                </button>
              )}

              <div className="flex flex-wrap gap-2 pt-2 border-t border-stone-100">
                {renderPrimaryRowAction(enq, true)}
                <button
                  type="button"
                  data-testid={`manage-enquiry-btn-${enq.enquiryNumber}`}
                  onClick={() => openCrmDrawer(enq)}
                  className="min-h-[44px] px-4 text-[13px] font-semibold border border-stone-300 bg-white text-stone-800 hover:bg-stone-50 rounded-md transition-colors cursor-pointer"
                >
                  Manage
                </button>
              </div>
            </div>
          );
        }}
      />

      {/* Pagination Footer */}
      <div
        data-testid="enquiries-pagination"
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white border border-stone-200 rounded-lg px-4 py-3 text-[13px] text-stone-700"
      >
        <span>
          Page {page} of {totalPages} ({totalCount} enquiries)
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="min-h-[40px] px-3 py-1 rounded border border-stone-300 disabled:opacity-40 cursor-pointer"
          >
            Previous
          </button>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="min-h-[40px] px-3 py-1 rounded border border-stone-300 disabled:opacity-40 cursor-pointer"
          >
            Next
          </button>
        </div>
      </div>

      {/* Private Saree Photo Modal */}
      {activePhotoModalUrl && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full p-4 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between border-b border-stone-200 pb-2">
              <h3 className="font-serif text-base font-bold text-stone-900">
                Customer Saree Reference (Metadata Cleaned)
              </h3>
              <button
                type="button"
                data-testid="close-saree-photo-modal"
                onClick={() => setActivePhotoModalUrl(null)}
                className="min-h-[40px] px-3 py-1 text-[13px] font-semibold text-stone-700 hover:text-stone-900 cursor-pointer"
              >
                Close
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={activePhotoModalUrl}
              alt="Customer uploaded saree photo"
              data-testid="admin-saree-photo-img"
              className="w-full max-h-[65vh] object-contain rounded-lg bg-stone-100"
            />
          </div>
        </div>
      )}

      {/* CRM Drawer / Modal */}
      {crmTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto">
          <div
            data-testid="enquiry-crm-modal"
            className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl my-auto"
          >
            <div className="flex items-center justify-between border-b border-stone-200 pb-3">
              <div>
                <h3 className="font-serif text-lg font-bold text-stone-900">
                  Manage {crmTarget.enquiryNumber}
                </h3>
                <p className="text-[13px] text-stone-600">
                  {crmTarget.name} · {crmTarget.phone}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCrmTarget(null)}
                className="min-h-[40px] px-3 text-[13px] font-semibold text-stone-700 hover:text-stone-900 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSaveCrm} className="space-y-4 text-[13px]">
              <div>
                <label className="block font-semibold text-stone-800 mb-1">Stage</label>
                <select
                  value={crmStatus}
                  onChange={(e) => setCrmStatus(e.target.value as EnquiryStatusValue)}
                  data-testid="crm-status-select"
                  className="w-full border border-stone-300 rounded px-3 py-2 text-base sm:text-[13px] min-h-[44px]"
                >
                  {STATUS_TABS.filter((t) => t.value !== 'ALL').map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
                <div className="flex flex-wrap gap-2 mt-2">
                  <button
                    type="button"
                    data-testid="crm-quick-contacted-btn"
                    onClick={() => setCrmStatus('CONTACTED')}
                    className="px-2.5 py-1 rounded border border-sky-200 bg-sky-50 text-sky-900 font-semibold text-[12px] cursor-pointer"
                  >
                    Mark Contacted
                  </button>
                  <button
                    type="button"
                    data-testid="crm-quick-lost-btn"
                    onClick={() => setCrmStatus('LOST')}
                    className="px-2.5 py-1 rounded border border-stone-300 bg-stone-100 text-stone-800 font-semibold text-[12px] cursor-pointer"
                  >
                    Mark Lost
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-stone-800 mb-1">Assigned Staff Member</label>
                <select
                  value={crmAssignedTo}
                  onChange={(e) => setCrmAssignedTo(e.target.value)}
                  data-testid="crm-assignee-select"
                  className="w-full border border-stone-300 rounded px-3 py-2 text-base sm:text-[13px] min-h-[44px]"
                >
                  <option value="">Unassigned</option>
                  {staffMembers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.role.replace(/_/g, ' ')})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-stone-800 mb-1">Next Follow-Up Date</label>
                <input
                  type="datetime-local"
                  value={crmFollowUpAt}
                  onChange={(e) => setCrmFollowUpAt(e.target.value)}
                  data-testid="crm-followup-input"
                  className="w-full border border-stone-300 rounded px-3 py-2 text-base sm:text-[13px] min-h-[44px]"
                />
              </div>

              <div>
                <label className="block font-semibold text-stone-800 mb-1">Internal Team Notes</label>
                <textarea
                  rows={3}
                  value={crmInternalNotes}
                  onChange={(e) => setCrmInternalNotes(e.target.value)}
                  data-testid="crm-internal-notes-input"
                  placeholder="Private notes about sizing preferences, fabric swatches, or pricing discussion..."
                  className="w-full border border-stone-300 rounded px-3 py-2 text-base sm:text-[13px]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-stone-200">
                <div className="flex flex-wrap gap-2">
                  {crmTarget.whatsappUrl && (
                    <a
                      href={crmTarget.whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[40px] inline-flex items-center px-3 py-2 rounded-lg bg-emerald-700 text-white font-semibold hover:bg-emerald-800"
                    >
                      Open WhatsApp
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const target = crmTarget;
                      setCrmTarget(null);
                      openQuoteBuilder(target);
                    }}
                    className="min-h-[40px] px-3 py-2 rounded-lg border border-stone-300 text-stone-800 font-semibold hover:bg-stone-50 cursor-pointer"
                  >
                    Build Quote
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={crmSaving}
                  data-testid="save-enquiry-crm-btn"
                  className="min-h-[44px] px-5 py-2 rounded-lg bg-brand-maroon text-white font-semibold hover:bg-brand-maroon-dark disabled:opacity-50 cursor-pointer"
                >
                  {crmSaving ? 'Saving...' : 'Save CRM Details'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quote Builder Modal */}
      {quoteTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl my-auto">
            <div className="flex items-center justify-between border-b border-stone-200 pb-3">
              <div>
                <h3 className="font-serif text-lg font-bold text-stone-900">
                  Build Quotation for {quoteTarget.enquiryNumber}
                </h3>
                <p className="text-[13px] text-stone-600">
                  {quoteTarget.name} {quoteTarget.companyName ? `· ${quoteTarget.companyName}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQuoteTarget(null)}
                className="min-h-[40px] px-3 text-[13px] font-semibold text-stone-700 hover:text-stone-900 cursor-pointer"
              >
                Close
              </button>
            </div>

            {quoteCreatedResult ? (
              <div
                data-testid="quote-created-box"
                className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl space-y-3 text-[13px]"
              >
                <p className="font-bold text-emerald-950">
                  Quotation {quoteCreatedResult.quoteNumber} Created
                </p>
                <p className="text-emerald-900 font-mono break-all">
                  {quoteCreatedResult.shareUrl}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Link
                    href={quoteCreatedResult.shareUrl}
                    target="_blank"
                    data-testid="open-created-quote-link"
                    className="px-3 py-2 bg-brand-maroon text-white rounded-lg font-semibold"
                  >
                    Preview Customer Quote Page
                  </Link>
                  <a
                    href={quoteCreatedResult.whatsappShareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-2 bg-emerald-700 text-white rounded-lg font-semibold"
                  >
                    Send on WhatsApp
                  </a>
                </div>
              </div>
            ) : (
              <form onSubmit={handleCreateQuote} className="space-y-3 text-[13px]">
                <div>
                  <label className="block font-semibold text-stone-800 mb-1">Line Item Title *</label>
                  <input
                    type="text"
                    required
                    value={quoteTitle}
                    onChange={(e) => setQuoteTitle(e.target.value)}
                    className="w-full border border-stone-300 rounded px-3 py-2 text-base sm:text-[13px]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-stone-800 mb-1">Size / Assortment</label>
                    <input
                      type="text"
                      value={quoteSize}
                      onChange={(e) => setQuoteSize(e.target.value)}
                      className="w-full border border-stone-300 rounded px-3 py-2 text-base sm:text-[13px]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-stone-800 mb-1">Quantity *</label>
                    <input
                      type="number"
                      min="1"
                      required
                      value={quoteQty}
                      onChange={(e) => setQuoteQty(e.target.value)}
                      className="w-full border border-stone-300 rounded px-3 py-2 text-base sm:text-[13px]"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-stone-800 mb-1">Unit Price (INR) *</label>
                    <input
                      type="number"
                      min="1"
                      required
                      data-testid="quote-unit-price-input"
                      value={quoteUnitRupees}
                      onChange={(e) => setQuoteUnitRupees(e.target.value)}
                      className="w-full border border-stone-300 rounded px-3 py-2 text-base sm:text-[13px]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-stone-800 mb-1">Bulk Discount (INR)</label>
                    <input
                      type="number"
                      min="0"
                      value={quoteDiscountRupees}
                      onChange={(e) => setQuoteDiscountRupees(e.target.value)}
                      className="w-full border border-stone-300 rounded px-3 py-2 text-base sm:text-[13px]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-stone-800 mb-1">Shipping (INR)</label>
                    <input
                      type="number"
                      min="0"
                      value={quoteShippingRupees}
                      onChange={(e) => setQuoteShippingRupees(e.target.value)}
                      className="w-full border border-stone-300 rounded px-3 py-2 text-base sm:text-[13px]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-stone-800 mb-1">Studio Quote Notes</label>
                  <textarea
                    rows={2}
                    value={quoteNotes}
                    onChange={(e) => setQuoteNotes(e.target.value)}
                    className="w-full border border-stone-300 rounded px-3 py-2 text-base sm:text-[13px]"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setQuoteTarget(null)}
                    className="min-h-[44px] px-4 py-2 rounded-lg border border-stone-300 text-stone-700 font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={quoteSaving}
                    data-testid="submit-create-quote-btn"
                    className="min-h-[44px] px-5 py-2 rounded-lg bg-brand-maroon text-white font-semibold hover:bg-brand-maroon-dark cursor-pointer"
                  >
                    {quoteSaving ? 'Creating Quotation...' : 'Generate Quote Link'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
