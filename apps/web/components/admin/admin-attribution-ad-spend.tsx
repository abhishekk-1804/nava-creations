'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { UtmAttributionReport, AdSpendEntryDto } from '@/lib/analytics-service';

interface AdminAttributionAdSpendProps {
  attribution?: UtmAttributionReport;
}

const CHANNELS = ['Instagram', 'Facebook', 'Google', 'WhatsApp', 'Influencer', 'Other'];

export function AdminAttributionAdSpend({ attribution }: AdminAttributionAdSpendProps) {
  const router = useRouter();
  const [touchMode, setTouchMode] = useState<'lastTouch' | 'firstTouch'>('lastTouch');
  const [entries, setEntries] = useState<AdSpendEntryDto[]>(
    attribution?.recentAdSpendEntries || []
  );
  const [spendDate, setSpendDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [channel, setChannel] = useState('Instagram');
  const [campaignName, setCampaignName] = useState('');
  const [amountRupees, setAmountRupees] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleRecordSpend = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/analytics/ad-spend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          spendDate,
          channel,
          campaignName: campaignName.trim() || null,
          amountRupees: Number(amountRupees),
          notes: notes.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.message || data.error || 'Could not record ad spend.' });
      } else {
        setEntries((prev) => [data.entry, ...prev]);
        setCampaignName('');
        setAmountRupees('');
        setNotes('');
        setFeedback({
          type: 'ok',
          text: `Recorded ₹${Number(data.entry.amountRupees).toLocaleString('en-IN')} spend on ${data.entry.channel}.`,
        });
        router.refresh();
      }
    } catch {
      setFeedback({ type: 'err', text: 'Network error recording ad spend.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSpend = async (id: string) => {
    try {
      const res = await fetch(`/api/admin/analytics/ad-spend?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setEntries((prev) => prev.filter((e) => e.id !== id));
        router.refresh();
      }
    } catch {
      // handled cleanly
    }
  };

  const touchRows =
    touchMode === 'firstTouch'
      ? attribution?.firstTouch || []
      : attribution?.lastTouch || [];

  const totalLedgerRupees = entries.reduce((sum, e) => sum + (e.amountRupees || 0), 0);

  return (
    <div
      id="utm-attribution-and-ad-spend"
      data-testid="utm-attribution-and-ad-spend"
      className="grid grid-cols-1 lg:grid-cols-2 gap-6"
    >
      {/* Left: Manual Ad Spend Ledger */}
      <div className="bg-white rounded-2xl border border-stone-200 p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-brand-darkGold block">
              Audited Marketing Ledger
            </span>
            <h3 className="font-serif text-lg font-bold text-stone-900">
              Manual Ad Spend Entry
            </h3>
          </div>
          <span
            data-testid="ad-spend-ledger-total"
            className="text-xs font-mono font-bold bg-brand-cream text-brand-maroon px-3 py-1.5 rounded-lg border border-brand-sand"
          >
            Total Logged: ₹{totalLedgerRupees.toLocaleString('en-IN')}
          </span>
        </div>

        <form onSubmit={handleRecordSpend} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px]">
          <div>
            <label htmlFor="ad-spend-date-input" className="block text-xs font-semibold text-stone-700 mb-1">Spend Date *</label>
            <input
              id="ad-spend-date-input"
              type="date"
              required
              value={spendDate}
              onChange={(e) => setSpendDate(e.target.value)}
              data-testid="ad-spend-date-input"
              aria-label="Ad spend date"
              className="w-full border border-stone-300 rounded-lg px-3 py-2 min-h-[42px]"
            />
          </div>
          <div>
            <label htmlFor="ad-spend-channel-select" className="block text-xs font-semibold text-stone-700 mb-1">Channel *</label>
            <select
              id="ad-spend-channel-select"
              value={channel}
              onChange={(e) => setChannel(e.target.value)}
              data-testid="ad-spend-channel-select"
              aria-label="Marketing channel"
              className="w-full border border-stone-300 rounded-lg px-3 py-2 min-h-[42px] bg-white"
            >
              {CHANNELS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="ad-spend-amount-input" className="block text-xs font-semibold text-stone-700 mb-1">Amount (INR) *</label>
            <input
              id="ad-spend-amount-input"
              type="number"
              required
              min="1"
              value={amountRupees}
              onChange={(e) => setAmountRupees(e.target.value)}
              placeholder="2500"
              data-testid="ad-spend-amount-input"
              aria-label="Ad spend amount in INR"
              className="w-full border border-stone-300 rounded-lg px-3 py-2 min-h-[42px]"
            />
          </div>
          <div>
            <label htmlFor="ad-spend-campaign-input" className="block text-xs font-semibold text-stone-700 mb-1">Campaign (Optional)</label>
            <input
              id="ad-spend-campaign-input"
              type="text"
              value={campaignName}
              onChange={(e) => setCampaignName(e.target.value)}
              placeholder="Bridal Reels Nov"
              data-testid="ad-spend-campaign-input"
              aria-label="Campaign name"
              className="w-full border border-stone-300 rounded-lg px-3 py-2 min-h-[42px]"
            />
          </div>
          <div className="sm:col-span-2 flex flex-col sm:flex-row gap-2">
            <input
              id="ad-spend-notes-input"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional invoice / boost note"
              aria-label="Optional ad spend invoice or boost note"
              className="flex-1 border border-stone-300 rounded-lg px-3 py-2 min-h-[42px]"
            />
            <button
              type="submit"
              disabled={saving}
              data-testid="ad-spend-submit-btn"
              className="min-h-[42px] px-4 py-2 rounded-lg bg-brand-maroon hover:bg-brand-maroon-dark text-white font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              {saving ? 'Recording...' : '+ Record Spend'}
            </button>
          </div>
        </form>

        {feedback && (
          <div
            className={`p-2.5 rounded-lg text-xs border ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                : 'bg-rose-50 text-rose-900 border-rose-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="space-y-2 max-h-56 overflow-y-auto" data-testid="ad-spend-entries-list">
          {entries.length === 0 ? (
            <p className="text-xs text-stone-500">
              No manual ad spend entries recorded yet. ROAS uses your Settings default when ledger is empty.
            </p>
          ) : (
            entries.map((entry) => (
              <div
                key={entry.id}
                className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-stone-50 border border-stone-200 text-xs"
              >
                <div>
                  <span className="font-semibold text-stone-900">{entry.channel}</span>
                  {entry.campaignName ? ` · ${entry.campaignName}` : ''}
                  <span className="block text-stone-500">
                    {new Date(entry.spendDate).toLocaleDateString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                      timeZone: 'Asia/Kolkata',
                    })}
                    {entry.notes ? ` · ${entry.notes}` : ''}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono font-bold text-stone-900">
                    ₹{entry.amountRupees.toLocaleString('en-IN')}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDeleteSpend(entry.id)}
                    className="px-2 py-1 text-rose-700 hover:underline font-semibold"
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Right: First-Touch vs Last-Touch UTM Attribution */}
      <div className="bg-white rounded-2xl border border-stone-200 p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-brand-darkGold block">
              Channel Attribution View (Separate From Ledger)
            </span>
            <h3 className="font-serif text-lg font-bold text-stone-900">
              First-Touch &amp; Last-Touch UTM Attribution
            </h3>
          </div>
          <div className="inline-flex rounded-lg border border-stone-200 p-0.5 bg-stone-50">
            <button
              type="button"
              data-testid="utm-mode-last"
              onClick={() => setTouchMode('lastTouch')}
              className={`px-3 py-1.5 rounded text-xs font-semibold cursor-pointer ${
                touchMode === 'lastTouch' ? 'bg-brand-maroon text-white' : 'text-stone-700'
              }`}
            >
              Last-Touch
            </button>
            <button
              type="button"
              data-testid="utm-mode-first"
              onClick={() => setTouchMode('firstTouch')}
              className={`px-3 py-1.5 rounded text-xs font-semibold cursor-pointer ${
                touchMode === 'firstTouch' ? 'bg-brand-maroon text-white' : 'text-stone-700'
              }`}
            >
              First-Touch
            </button>
          </div>
        </div>

        <p className="text-xs text-stone-600">
          Attributed non-test orders with captured UTM tags:{' '}
          <strong className="text-stone-900">{attribution?.attributedOrdersCount ?? 0}</strong>. Direct orders without campaign params remain transparently labeled as &ldquo;Direct / Unattributed&rdquo;.
        </p>

        {touchRows.length === 0 ? (
          <p className="text-xs text-stone-500 py-6 text-center">No order attribution data recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-stone-200 text-stone-600 uppercase text-[11px]">
                  <th className="py-2 pr-3">Source</th>
                  <th className="py-2 pr-3">Campaign</th>
                  <th className="py-2 pr-3 text-right">Orders</th>
                  <th className="py-2 pr-3 text-right">Order Value</th>
                  <th className="py-2 text-right">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {touchRows.map((row) => (
                  <tr key={`${row.channel}-${row.campaign}`}>
                    <td className="py-2.5 pr-3 font-semibold text-stone-900">{row.channel}</td>
                    <td className="py-2.5 pr-3 font-mono text-stone-700">{row.campaign}</td>
                    <td className="py-2.5 pr-3 text-right font-semibold">{row.orders}</td>
                    <td className="py-2.5 pr-3 text-right font-mono text-brand-maroon font-semibold">
                      ₹{row.revenueRupees.toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 text-right text-stone-600">{row.sharePercent}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
