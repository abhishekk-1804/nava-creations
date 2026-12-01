'use client';

import React, { useState } from 'react';
import type { CampaignDto, CampaignStatus } from '@/lib/campaign-service';
import { CAMPAIGN_OBJECTIVES, CAMPAIGN_STATUSES } from '@/lib/campaign-service';
import { isoToIstDateTimeLocal } from '@/lib/format-utils';

interface AdminCampaignsTabProps {
  campaigns: CampaignDto[];
  includeTestData: boolean;
  onRefresh: () => Promise<void>;
}

const CHANNEL_CHOICES = ['Instagram', 'WhatsApp', 'Website', 'Google', 'Bridal Referral', 'Corporate'];

const STATUS_BADGE: Record<string, string> = {
  ACTIVE: 'bg-emerald-50 text-emerald-900 border-emerald-200',
  SCHEDULED: 'bg-sky-50 text-sky-900 border-sky-200',
  DRAFT: 'bg-stone-100 text-stone-700 border-stone-200',
  PAUSED: 'bg-amber-50 text-amber-900 border-amber-200',
  ENDED: 'bg-stone-100 text-stone-600 border-stone-200',
  ARCHIVED: 'bg-stone-100 text-stone-500 border-stone-200',
};

export function AdminCampaignsTab({ campaigns, onRefresh }: AdminCampaignsTabProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CampaignDto | null>(null);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<CampaignStatus>('DRAFT');
  const [objective, setObjective] = useState('FESTIVE');
  const [channelTags, setChannelTags] = useState<string[]>(['Instagram', 'WhatsApp']);
  const [utmSource, setUtmSource] = useState('instagram');
  const [utmMedium, setUtmMedium] = useState('social');
  const [utmCampaign, setUtmCampaign] = useState('');
  const [landingUrl, setLandingUrl] = useState('/collections/bridal-edit-2026');
  const [budgetRupees, setBudgetRupees] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setSlug('');
    setDescription('');
    setStatus('ACTIVE');
    setObjective('FESTIVE');
    setChannelTags(['Instagram', 'WhatsApp']);
    setUtmSource('instagram');
    setUtmMedium('social');
    setUtmCampaign('');
    setLandingUrl('/collections/bridal-edit-2026');
    setBudgetRupees('');
    setStartsAt('');
    setEndsAt('');
    setModalOpen(true);
  };

  const openEdit = (c: CampaignDto) => {
    setEditing(c);
    setName(c.name);
    setSlug(c.slug);
    setDescription(c.description || '');
    setStatus(c.status);
    setObjective(c.objective);
    setChannelTags(c.channelTags || []);
    setUtmSource(c.utmSource || '');
    setUtmMedium(c.utmMedium || '');
    setUtmCampaign(c.utmCampaign || c.slug);
    setLandingUrl(c.landingUrl || '/collections');
    setBudgetRupees(c.budgetPaise ? String(Math.round(c.budgetPaise / 100)) : '');
    setStartsAt(isoToIstDateTimeLocal(c.startsAt));
    setEndsAt(isoToIstDateTimeLocal(c.endsAt));
    setModalOpen(true);
  };

  const toggleChannel = (tag: string) => {
    setChannelTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const payload = {
        name: name.trim(),
        slug: slug.trim() || undefined,
        description: description.trim() || null,
        status,
        objective,
        channelTags,
        utmSource: utmSource.trim() || null,
        utmMedium: utmMedium.trim() || null,
        utmCampaign: utmCampaign.trim() || null,
        landingUrl: landingUrl.trim() || '/collections',
        budgetPaise: budgetRupees ? Math.round(Number(budgetRupees) * 100) : null,
        startsAt: startsAt || null,
        endsAt: endsAt || null,
      };
      const url = editing ? `/api/admin/campaigns/${editing.id}` : '/api/admin/campaigns';
      const res = await fetch(url, {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.message || data.error || 'Could not save campaign.' });
      } else {
        setFeedback({
          type: 'ok',
          text: editing ? `Campaign "${data.campaign.name}" updated.` : `Campaign "${data.campaign.name}" created.`,
        });
        setModalOpen(false);
        await onRefresh();
      }
    } catch {
      setFeedback({ type: 'err', text: 'Network error saving campaign.' });
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (c: CampaignDto, nextStatus: CampaignStatus) => {
    try {
      const res = await fetch(`/api/admin/campaigns/${c.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.ok) {
        await onRefresh();
      }
    } catch {
      // handled cleanly
    }
  };

  const copyUtm = async (c: CampaignDto) => {
    const target = c.taggedUrl || `/collections?utm_campaign=${c.slug}`;
    const full =
      typeof window !== 'undefined' && target.startsWith('/')
        ? `${window.location.origin}${target}`
        : target;
    try {
      await navigator.clipboard.writeText(full);
      setCopiedId(c.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore clipboard errors in headless environments
    }
  };

  return (
    <div className="space-y-5" data-testid="admin-campaigns-hub">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-stone-200 rounded-xl p-4">
        <div>
          <h2 className="font-serif text-lg font-bold text-stone-900">Marketing Campaigns &amp; UTM Builder</h2>
          <p className="text-[13px] text-stone-600">
            Organise seasonal edits, generate tracked UTM links for Instagram &amp; WhatsApp, and track attributed non-test revenue.
          </p>
        </div>
        <button
          type="button"
          data-testid="open-create-campaign-btn"
          onClick={openCreate}
          className="min-h-[44px] px-4 py-2 bg-brand-maroon hover:bg-brand-maroon-dark text-white rounded-md text-[13px] font-semibold cursor-pointer whitespace-nowrap"
        >
          + Create Campaign
        </button>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-lg text-[13px] border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
              : 'bg-rose-50 text-rose-900 border-rose-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {campaigns.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-xl p-8 text-center text-[13px] text-stone-600">
          No campaigns created yet. Create a campaign to group promo codes and generate tracked UTM links.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {campaigns.map((c) => (
            <div
              key={c.id}
              data-testid={`campaign-card-${c.slug}`}
              className="bg-white border border-stone-200 rounded-xl p-5 space-y-3 shadow-xs"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-serif text-base font-bold text-stone-900">{c.name}</h3>
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                        STATUS_BADGE[c.status] || STATUS_BADGE.DRAFT
                      }`}
                    >
                      {c.status}
                    </span>
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-brand-cream text-stone-800 border border-brand-sand">
                      {c.objective}
                    </span>
                  </div>
                  <p className="text-[13px] text-stone-600 mt-1">{c.description || `Slug: ${c.slug}`}</p>
                </div>
                <button
                  type="button"
                  onClick={() => openEdit(c)}
                  className="min-h-[36px] px-3 py-1 rounded border border-stone-300 text-[13px] font-semibold text-stone-800 hover:bg-stone-50"
                >
                  Edit
                </button>
              </div>

              {c.channelTags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {c.channelTags.map((tag) => (
                    <span key={tag} className="text-[11px] px-2 py-0.5 rounded bg-stone-100 text-stone-700 font-medium">
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-stone-100 text-[13px]">
                <div>
                  <span className="block text-[11px] text-stone-500">Linked Coupons</span>
                  <span className="font-bold text-stone-900">{c.couponCount}</span>
                </div>
                <div>
                  <span className="block text-[11px] text-stone-500">Redemptions</span>
                  <span className="font-bold text-stone-900">{c.redemptionCount}</span>
                </div>
                <div>
                  <span className="block text-[11px] text-stone-500">Verified Revenue</span>
                  <span className="font-bold text-brand-maroon">
                    ₹{(c.attributedRevenuePaise / 100).toLocaleString('en-IN')}
                  </span>
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-stone-50 border border-stone-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-mono text-stone-700 truncate max-w-xs">{c.taggedUrl}</span>
                <button
                  type="button"
                  onClick={() => copyUtm(c)}
                  className="min-h-[34px] px-2.5 py-1 rounded border border-stone-300 bg-white font-semibold text-stone-800 hover:bg-stone-100 cursor-pointer"
                >
                  {copiedId === c.id ? 'Copied!' : 'Copy UTM Link'}
                </button>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                {c.status !== 'ACTIVE' && (
                  <button
                    type="button"
                    onClick={() => handleStatusChange(c, 'ACTIVE')}
                    className="min-h-[36px] px-3 py-1 rounded border border-emerald-300 bg-emerald-50 text-emerald-900 text-xs font-semibold cursor-pointer"
                  >
                    Activate
                  </button>
                )}
                {c.status === 'ACTIVE' && (
                  <button
                    type="button"
                    onClick={() => handleStatusChange(c, 'PAUSED')}
                    className="min-h-[36px] px-3 py-1 rounded border border-amber-300 bg-amber-50 text-amber-900 text-xs font-semibold cursor-pointer"
                  >
                    Pause
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {modalOpen && (
        <div
          className="fixed inset-0 bg-stone-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4"
          data-testid="campaign-editor-modal"
        >
          <div className="bg-white rounded-xl shadow-2xl border border-stone-200 max-w-xl w-full overflow-hidden max-h-[90vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-stone-100 flex items-center justify-between bg-brand-cream/40">
              <h3 className="font-serif text-lg font-bold text-stone-900">
                {editing ? `Edit Campaign (${editing.name})` : 'Create Marketing Campaign'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-h-[40px] px-3 text-[13px] font-semibold text-stone-600 hover:text-stone-900 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4 text-[13px]">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-stone-800 mb-1">Campaign Name *</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Akshaya Tritiya Bridal Edit"
                    data-testid="campaign-name-input"
                    className="w-full border border-stone-300 rounded px-3 py-2 text-base sm:text-[13px]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-stone-800 mb-1">Slug (Optional)</label>
                  <input
                    type="text"
                    disabled={Boolean(editing)}
                    value={slug}
                    onChange={(e) => setSlug(e.target.value.toLowerCase())}
                    placeholder="akshaya-tritiya-2026"
                    data-testid="campaign-slug-input"
                    className="w-full font-mono border border-stone-300 rounded px-3 py-2 text-base sm:text-[13px] disabled:bg-stone-100"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-stone-800 mb-1">Description</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Bridal showcase & prepaid UPI privilege campaign"
                  className="w-full border border-stone-300 rounded px-3 py-2 text-base sm:text-[13px]"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-stone-800 mb-1">Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as CampaignStatus)}
                    className="w-full border border-stone-300 rounded px-3 py-2 min-h-[42px]"
                  >
                    {CAMPAIGN_STATUSES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-stone-800 mb-1">Objective</label>
                  <select
                    value={objective}
                    onChange={(e) => setObjective(e.target.value)}
                    className="w-full border border-stone-300 rounded px-3 py-2 min-h-[42px]"
                  >
                    {CAMPAIGN_OBJECTIVES.map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-stone-800 mb-1">Budget (INR)</label>
                  <input
                    type="number"
                    min="0"
                    value={budgetRupees}
                    onChange={(e) => setBudgetRupees(e.target.value)}
                    placeholder="10000"
                    className="w-full border border-stone-300 rounded px-3 py-2"
                  />
                </div>
              </div>

              <div>
                <span className="block font-semibold text-stone-800 mb-1.5">Channels</span>
                <div className="flex flex-wrap gap-2">
                  {CHANNEL_CHOICES.map((ch) => (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => toggleChannel(ch)}
                      className={`min-h-[36px] px-3 py-1 rounded-full text-xs font-semibold border cursor-pointer ${
                        channelTags.includes(ch)
                          ? 'bg-brand-maroon text-white border-brand-maroon'
                          : 'bg-white text-stone-700 border-stone-300'
                      }`}
                    >
                      {ch}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-stone-50 border border-stone-200 space-y-3">
                <div className="font-semibold text-stone-900">UTM Attribution Builder</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={utmSource}
                    onChange={(e) => setUtmSource(e.target.value)}
                    placeholder="utm_source (instagram)"
                    className="border border-stone-300 rounded px-2.5 py-2 bg-white text-xs"
                  />
                  <input
                    type="text"
                    value={utmMedium}
                    onChange={(e) => setUtmMedium(e.target.value)}
                    placeholder="utm_medium (social)"
                    className="border border-stone-300 rounded px-2.5 py-2 bg-white text-xs"
                  />
                  <input
                    type="text"
                    value={utmCampaign}
                    onChange={(e) => setUtmCampaign(e.target.value)}
                    placeholder="utm_campaign"
                    className="border border-stone-300 rounded px-2.5 py-2 bg-white text-xs"
                  />
                </div>
                <input
                  type="text"
                  value={landingUrl}
                  onChange={(e) => setLandingUrl(e.target.value)}
                  placeholder="/collections/bridal-edit-2026"
                  className="w-full border border-stone-300 rounded px-2.5 py-2 bg-white text-xs font-mono"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-stone-800 mb-1">Start (IST)</label>
                  <input
                    type="datetime-local"
                    value={startsAt}
                    onChange={(e) => setStartsAt(e.target.value)}
                    className="w-full border border-stone-300 rounded px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-stone-800 mb-1">End (IST)</label>
                  <input
                    type="datetime-local"
                    value={endsAt}
                    onChange={(e) => setEndsAt(e.target.value)}
                    className="w-full border border-stone-300 rounded px-3 py-2"
                  />
                </div>
              </div>

              <div className="pt-3 flex justify-end gap-3 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[44px] px-4 py-2 rounded-md border border-stone-300 text-stone-700 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  data-testid="save-campaign-submit-btn"
                  className="min-h-[44px] px-5 py-2 rounded-md bg-brand-maroon hover:bg-brand-maroon-dark text-white font-semibold disabled:opacity-50"
                >
                  {saving ? 'Saving...' : editing ? 'Save Campaign' : 'Create Campaign'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
