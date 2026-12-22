'use client';

import React, { useState } from 'react';
import type { OrderNotificationRecord } from '@/lib/notification-service';

export interface QuickSendWhatsappLink {
  key: 'payment_reminder' | 'confirmation' | 'shipping' | 'cancellation';
  label: string;
  url: string | null;
}

interface AdminOrderNotificationsCardProps {
  orderId: string;
  orderNumber: string;
  customerEmail?: string | null;
  customerPhone?: string | null;
  canManageNotifications: boolean;
  initialLogs: OrderNotificationRecord[];
  quickWhatsappLinks: QuickSendWhatsappLink[];
}

function statusPillClasses(status: string): string {
  switch (status) {
    case 'SENT':
    case 'DELIVERED':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'BOUNCED':
    case 'FAILED':
      return 'bg-red-50 text-red-800 border-red-200';
    case 'SKIPPED_UNCONFIGURED':
    case 'RETRY_PENDING':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'SUPPRESSED_STALE':
      return 'bg-stone-100 text-stone-600 border-stone-300';
    default:
      return 'bg-stone-100 text-stone-700 border-stone-200';
  }
}

function humanStatusText(status: string): string {
  switch (status) {
    case 'SENT':
      return 'Sent';
    case 'DELIVERED':
      return 'Delivered';
    case 'FAILED':
      return 'Failed';
    case 'BOUNCED':
      return 'Bounced';
    case 'SUPPRESSED_STALE':
      return 'Skipped (Outdated)';
    case 'PENDING':
      return 'Pending';
    case 'RETRY_PENDING':
      return 'Retrying';
    case 'SKIPPED_UNCONFIGURED':
      return 'Not Configured (Skipped)';
    case 'TEST_CAPTURED':
      return 'Captured (Test)';
    default:
      return 'Queued';
  }
}

function humanEventText(eventType: string): string {
  return String(eventType || '')
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function AdminOrderNotificationsCard({
  orderId,
  orderNumber,
  customerEmail,
  customerPhone,
  canManageNotifications,
  initialLogs,
  quickWhatsappLinks,
}: AdminOrderNotificationsCardProps) {
  const [expanded, setExpanded] = useState(true);
  const [logs, setLogs] = useState<OrderNotificationRecord[]>(initialLogs);
  const [busyChannel, setBusyChannel] = useState<'EMAIL' | 'ALL' | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'info' | 'error'; text: string } | null>(null);

  const handleResend = async (channel: 'EMAIL' | 'ALL') => {
    if (!canManageNotifications || busyChannel) return;
    setBusyChannel(channel);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}/resend-notification`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Failed to trigger notification.' });
        return;
      }
      if (Array.isArray(data.logs)) {
        setLogs(data.logs);
      }
      setFeedback({ type: 'info', text: data.message || 'Notification check completed.' });
    } catch {
      setFeedback({ type: 'error', text: 'Network error triggering notification resend.' });
    } finally {
      setBusyChannel(null);
    }
  };

  return (
    <div
      className="bg-white rounded-xl border border-stone-200 overflow-hidden"
      data-testid="admin-order-notifications-card"
    >
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        data-testid="toggle-order-notifications-btn"
        className="w-full px-4 py-3.5 min-h-[44px] flex items-center justify-between text-left bg-stone-50 hover:bg-stone-100/80 transition-colors border-b border-stone-200"
      >
        <div>
          <h2 className="text-sm font-semibold text-stone-900">
            Customer Notifications ({logs.length})
          </h2>
          <p className="text-[13px] text-stone-600 mt-0.5">
            Email, WhatsApp &amp; SMS delivery history for {orderNumber} (never exposes secret order links).
          </p>
        </div>
        <span className="text-xs font-semibold text-brand-maroon px-2.5 py-1 rounded border border-stone-300 bg-white">
          {expanded ? 'Hide' : 'Show'}
        </span>
      </button>

      {expanded && (
        <div className="p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-[13px] text-stone-600">
              <span>Email: {customerEmail || 'Not supplied'}</span>
              <span className="mx-2 text-stone-300">|</span>
              <span>Phone: {customerPhone || 'Not supplied'}</span>
            </div>

            {canManageNotifications && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleResend('EMAIL')}
                  disabled={busyChannel !== null}
                  data-testid="resend-order-email-btn"
                  className="px-4 py-2 min-h-[44px] bg-brand-maroon hover:bg-brand-maroon/90 text-white rounded-lg text-[13px] font-semibold disabled:opacity-50 transition-colors"
                >
                  {busyChannel === 'EMAIL' ? 'Sending...' : 'Resend Email'}
                </button>
                <button
                  type="button"
                  onClick={() => handleResend('ALL')}
                  disabled={busyChannel !== null}
                  data-testid="resend-order-all-btn"
                  className="px-4 py-2 min-h-[44px] border border-stone-300 bg-white hover:bg-stone-50 text-stone-800 rounded-lg text-[13px] font-semibold disabled:opacity-50 transition-colors"
                >
                  {busyChannel === 'ALL' ? 'Running...' : 'Trigger All Channels'}
                </button>
              </div>
            )}
          </div>

          {feedback && (
            <div
              data-testid="notification-resend-feedback"
              className={`px-3.5 py-2.5 rounded-lg border text-[13px] ${
                feedback.type === 'error'
                  ? 'bg-red-50 border-red-200 text-red-800'
                  : 'bg-amber-50 border-amber-200 text-stone-800'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* ₹0 1-Tap Manual WhatsApp Quick-Send Buttons */}
          <div className="p-3 bg-stone-50 border border-stone-200 rounded-lg space-y-2">
            <div className="text-xs font-semibold text-stone-800 uppercase tracking-wider">
              1-Tap Studio WhatsApp Quick-Send
            </div>
            <div className="flex flex-wrap gap-2">
              {quickWhatsappLinks.map((btn) =>
                btn.url ? (
                  <a
                    key={btn.key}
                    href={btn.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid={`wa-quick-send-${btn.key}`}
                    className="inline-flex items-center px-3.5 py-2 min-h-[44px] rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-[13px] font-semibold transition-colors"
                  >
                    {btn.label}
                  </a>
                ) : (
                  <span
                    key={btn.key}
                    className="inline-flex items-center px-3.5 py-2 min-h-[44px] rounded-lg border border-stone-200 bg-stone-100 text-stone-500 text-[13px]"
                  >
                    {btn.label} (No Phone)
                  </span>
                )
              )}
            </div>
          </div>

          {/* Persisted Delivery Log */}
          {logs.length === 0 ? (
            <p className="text-[13px] text-stone-500" data-testid="no-notification-logs">
              No automated customer notifications logged yet for this order.
            </p>
          ) : (
            <div className="divide-y divide-stone-100 border border-stone-200 rounded-lg overflow-hidden">
              {logs.map((item) => (
                <div
                  key={item.id}
                  data-testid={`notif-log-${item.channel.toLowerCase()}-${item.eventType}`}
                  className="p-3 text-[13px] bg-white space-y-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-stone-100 border border-stone-200 font-semibold text-xs text-stone-800">
                        {item.channel}
                      </span>
                      <span className="font-semibold text-stone-900">
                        {humanEventText(item.eventType)}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded border text-xs font-semibold ${statusPillClasses(
                          item.status
                        )}`}
                      >
                        {humanStatusText(item.status)}
                      </span>
                      {item.provider && item.provider !== 'NONE' && (
                        <span className="text-xs text-stone-500">via {item.provider}</span>
                      )}
                      {item.hasPdfAttachment && (
                        <span className="px-2 py-0.5 rounded bg-brand-cream border border-brand-sand text-xs font-medium text-brand-maroon">
                          PDF Receipt Attached
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-stone-500">
                      {new Date(item.sentAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
                      {item.attemptCount && item.attemptCount > 1 ? ` · Attempt #${item.attemptCount}` : ''}
                    </span>
                  </div>
                  <div className="text-stone-600 text-xs">To: {item.recipient}</div>
                  {item.messagePreview && (
                    <div className="text-stone-700 text-xs bg-stone-50 px-2.5 py-1.5 rounded border border-stone-100 break-words">
                      {item.messagePreview}
                    </div>
                  )}
                  {item.errorMessage && (
                    <div className="text-xs text-red-700">Error: {item.errorMessage}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
