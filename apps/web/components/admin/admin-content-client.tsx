'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  DEFAULT_STOREFRONT_CONTENT,
  CONTENT_FIELD_LIMITS,
  ALLOWED_CONTENT_TOKENS,
  type StorefrontContentSettings,
} from '@/lib/content-defaults';
import {
  resolveContentTokens,
  isAnnouncementActiveAt,
  validatePlainTextContent,
  validateContentLinkPath,
} from '@/lib/content-settings';
import { AnnouncementBar } from '@/components/announcement-bar';
import { HeroShowcase } from '@/components/hero-showcase';
import { CheckIcon, AlertCircleIcon, RefreshCwIcon } from '@/components/admin-icons';
import { SparklesIcon } from '@/components/icons';
import { humanizeRole } from '@/lib/human-labels';

interface ContentChangeEntry {
  id: string;
  action: string;
  field: string;
  oldValue: unknown;
  newValue: unknown;
  actorRole: string;
  actorName: string;
  createdAt: string;
}

interface ContentApiPayload {
  canEdit: boolean;
  role: string;
  settings: StorefrontContentSettings & {
    freeShippingThresholdPaise: number;
    standardLeadTimeDays: number;
    returnWindowDays: number;
    whatsappDisplay?: string;
  };
  defaults: StorefrontContentSettings;
  recentChanges: ContentChangeEntry[];
}

function isoToIstLocalInput(iso: string): string {
  if (!iso) return '';
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return '';
  // Shift to IST (+05:30 = 330 minutes)
  const istDate = new Date(ms + 330 * 60 * 1000);
  return istDate.toISOString().slice(0, 16);
}

function istLocalInputToIso(val: string): string {
  if (!val || val.trim() === '') return '';
  const parsed = new Date(`${val.trim()}:00+05:30`);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toISOString();
}

export default function AdminContentClient() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [canEdit, setCanEdit] = useState(false);
  const [defaults, setDefaults] = useState<StorefrontContentSettings>(DEFAULT_STOREFRONT_CONTENT);
  const [savedForm, setSavedForm] = useState<StorefrontContentSettings>(DEFAULT_STOREFRONT_CONTENT);
  const [form, setForm] = useState<StorefrontContentSettings>(DEFAULT_STOREFRONT_CONTENT);
  const [tokenValues, setTokenValues] = useState({
    freeShippingThresholdPaise: 199900,
    standardLeadTimeDays: 4,
    returnWindowDays: 7,
  });
  const [recentChanges, setRecentChanges] = useState<ContentChangeEntry[]>([]);
  const [previewWidth, setPreviewWidth] = useState<'desktop' | 'mobile'>('desktop');
  const [activeTokenTarget, setActiveTokenTarget] = useState<
    'announcementText' | 'heroHeading' | 'heroSubheading'
  >('announcementText');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/content', { cache: 'no-store' });
      if (!res.ok) throw new Error('Failed to load storefront content settings.');
      const data = (await res.json()) as ContentApiPayload;
      const loaded: StorefrontContentSettings = {
        announcementEnabled: data.settings.announcementEnabled,
        announcementText: data.settings.announcementText,
        announcementLinkPath: data.settings.announcementLinkPath || '',
        announcementStartsAt: data.settings.announcementStartsAt || '',
        announcementEndsAt: data.settings.announcementEndsAt || '',
        heroHeading: data.settings.heroHeading,
        heroSubheading: data.settings.heroSubheading,
        heroPrimaryCtaLabel: data.settings.heroPrimaryCtaLabel,
        heroPrimaryCtaPath: data.settings.heroPrimaryCtaPath,
        heroSecondaryCtaLabel: data.settings.heroSecondaryCtaLabel,
        heroSecondaryCtaPath: data.settings.heroSecondaryCtaPath,
        contentEditorRoles: data.settings.contentEditorRoles || ['SUPER_ADMIN', 'STORE_MANAGER'],
      };
      setCanEdit(Boolean(data.canEdit));
      setDefaults(data.defaults || DEFAULT_STOREFRONT_CONTENT);
      setSavedForm(loaded);
      setForm(loaded);
      setTokenValues({
        freeShippingThresholdPaise: data.settings.freeShippingThresholdPaise ?? 199900,
        standardLeadTimeDays: data.settings.standardLeadTimeDays ?? 4,
        returnWindowDays: data.settings.returnWindowDays ?? 7,
      });
      setRecentChanges(data.recentChanges || []);
    } catch (err: unknown) {
      setToast({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load content settings.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const hasUnsavedChanges = useMemo(
    () => JSON.stringify(form) !== JSON.stringify(savedForm),
    [form, savedForm]
  );

  // Warn on leaving with unsaved changes
  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUnsavedChanges]);

  // Client-side validation mirroring server rules
  const fieldErrors = useMemo(() => {
    const errs: Partial<Record<keyof StorefrontContentSettings, string>> = {};
    const checkText = (
      key: 'announcementText' | 'heroHeading' | 'heroSubheading' | 'heroPrimaryCtaLabel' | 'heroSecondaryCtaLabel',
      label: string,
      max: number
    ) => {
      try {
        validatePlainTextContent(form[key], label, max, defaults[key]);
      } catch (e: unknown) {
        errs[key] = e instanceof Error ? e.message : 'Invalid text.';
      }
    };

    checkText('announcementText', 'Announcement text', CONTENT_FIELD_LIMITS.announcementText);
    checkText('heroHeading', 'Hero heading', CONTENT_FIELD_LIMITS.heroHeading);
    checkText('heroSubheading', 'Hero subheading', CONTENT_FIELD_LIMITS.heroSubheading);
    checkText('heroPrimaryCtaLabel', 'Primary button label', CONTENT_FIELD_LIMITS.heroPrimaryCtaLabel);
    checkText('heroSecondaryCtaLabel', 'Secondary button label', CONTENT_FIELD_LIMITS.heroSecondaryCtaLabel);

    try {
      validateContentLinkPath(form.announcementLinkPath, 'Announcement link', {
        allowHttps: true,
        allowEmpty: true,
      });
    } catch (e: unknown) {
      errs.announcementLinkPath = e instanceof Error ? e.message : 'Invalid link.';
    }

    try {
      validateContentLinkPath(form.heroPrimaryCtaPath, 'Primary button path', {
        allowHttps: false,
        allowEmpty: false,
        fallbackValue: defaults.heroPrimaryCtaPath,
      });
    } catch (e: unknown) {
      errs.heroPrimaryCtaPath = e instanceof Error ? e.message : 'Invalid path.';
    }

    try {
      validateContentLinkPath(form.heroSecondaryCtaPath, 'Secondary button path', {
        allowHttps: false,
        allowEmpty: false,
        fallbackValue: defaults.heroSecondaryCtaPath,
      });
    } catch (e: unknown) {
      errs.heroSecondaryCtaPath = e instanceof Error ? e.message : 'Invalid path.';
    }

    if (form.announcementStartsAt && form.announcementEndsAt) {
      if (new Date(form.announcementEndsAt).getTime() <= new Date(form.announcementStartsAt).getTime()) {
        errs.announcementEndsAt = 'End date/time must be after start date/time.';
      }
    }
    return errs;
  }, [form, defaults]);

  const hasValidationErrors = Object.keys(fieldErrors).length > 0;

  const insertToken = (tokenName: string) => {
    if (!canEdit) return;
    const token = `{${tokenName}}`;
    setForm((prev) => ({
      ...prev,
      [activeTokenTarget]: `${prev[activeTokenTarget]}${prev[activeTokenTarget] ? ' ' : ''}${token}`,
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !hasUnsavedChanges || hasValidationErrors) return;
    setSaving(true);
    setToast(null);
    try {
      const res = await fetch('/api/admin/content', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Failed to save content.');
      }
      const nextForm: StorefrontContentSettings = {
        ...form,
        ...data.settings,
      };
      setSavedForm(nextForm);
      setForm(nextForm);
      setRecentChanges(data.recentChanges || []);
      setToast({ type: 'success', text: 'Storefront content saved and published live.' });
    } catch (err: unknown) {
      setToast({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save content.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleResetField = async (field: keyof StorefrontContentSettings) => {
    if (!canEdit) return;
    setSaving(true);
    setToast(null);
    try {
      const res = await fetch('/api/admin/content', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'resetField', field }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to reset field.');
      setForm((prev) => ({ ...prev, [field]: data.settings[field] }));
      setSavedForm((prev) => ({ ...prev, [field]: data.settings[field] }));
      setRecentChanges(data.recentChanges || []);
      setToast({ type: 'success', text: `Reset "${field}" to default.` });
    } catch (err: unknown) {
      setToast({ type: 'error', text: err instanceof Error ? err.message : 'Reset failed.' });
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreAudit = async (auditId: string) => {
    if (!canEdit) return;
    setSaving(true);
    setToast(null);
    try {
      const res = await fetch('/api/admin/content', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'restore', auditId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to restore previous value.');
      const nextForm: StorefrontContentSettings = { ...form, ...data.settings };
      setForm(nextForm);
      setSavedForm(nextForm);
      setRecentChanges(data.recentChanges || []);
      setToast({ type: 'success', text: data.message || 'Previous value restored.' });
    } catch (err: unknown) {
      setToast({ type: 'error', text: err instanceof Error ? err.message : 'Restore failed.' });
    } finally {
      setSaving(false);
    }
  };

  const previewAnnouncementActive = isAnnouncementActiveAt(form);
  const resolvedAnnouncement = resolveContentTokens(
    form.announcementText || defaults.announcementText,
    tokenValues
  );
  const resolvedHeroHeading = resolveContentTokens(
    form.heroHeading || defaults.heroHeading,
    tokenValues
  );
  const resolvedHeroSubheading = resolveContentTokens(
    form.heroSubheading || defaults.heroSubheading,
    tokenValues
  );
  const resolvedPrimaryLabel = resolveContentTokens(
    form.heroPrimaryCtaLabel || defaults.heroPrimaryCtaLabel,
    tokenValues
  );
  const resolvedSecondaryLabel = resolveContentTokens(
    form.heroSecondaryCtaLabel || defaults.heroSecondaryCtaLabel,
    tokenValues
  );

  if (loading) {
    return (
      <div role="status" aria-label="Loading Content Settings" className="space-y-6 animate-pulse">
        <div className="h-10 w-64 bg-stone-200 rounded-lg" />
        <div className="h-64 bg-white rounded-2xl border border-stone-200" />
      </div>
    );
  }

  return (
    <div className="space-y-8 max-w-6xl">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-stone-200 pb-5">
        <div>
          <span className="text-xs font-semibold uppercase tracking-widest text-brand-darkGold block mb-1">
            Storefront Merchandising
          </span>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-stone-900">
            Content &amp; Appearance
          </h1>
          <p className="text-xs text-stone-600 mt-1">
            Edit plain-text storefront announcement and hero messaging with live preview and instant publishing.
          </p>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          {hasUnsavedChanges && (
            <span
              data-testid="content-unsaved-badge"
              className="px-3 py-1.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-xs font-semibold"
            >
              Unsaved changes
            </span>
          )}
          <Link
            href="/admin/settings"
            className="px-4 py-2.5 min-h-[44px] inline-flex items-center rounded-lg border border-stone-300 bg-white text-stone-800 text-xs font-semibold hover:bg-stone-50"
          >
            Studio Settings
          </Link>
        </div>
      </div>

      {!canEdit && (
        <div
          role="status"
          data-testid="content-readonly-banner"
          className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium flex items-center gap-2"
        >
          <AlertCircleIcon className="w-4 h-4 flex-shrink-0" />
          <span>
            View-only access: your role cannot edit or publish storefront content. Contact a Store Manager or Super Admin.
          </span>
        </div>
      )}

      {toast && (
        <div
          role={toast.type === 'error' ? 'alert' : 'status'}
          data-testid={toast.type === 'error' ? 'content-error-toast' : 'content-success-toast'}
          className={`p-4 rounded-xl border text-xs font-medium flex items-center gap-2 ${
            toast.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertCircleIcon className="w-4 h-4 flex-shrink-0" />
          ) : (
            <CheckIcon className="w-4 h-4 flex-shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-8">
        {/* Token Helper Bar */}
        <div className="bg-brand-cream/60 border border-brand-sand rounded-2xl p-4 sm:p-5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-brand-maroon flex items-center gap-1.5">
              <SparklesIcon className="w-4 h-4 text-brand-darkGold" />
              <span>Dynamic Setting Tokens (click to insert into {activeTokenTarget})</span>
            </span>
            <span className="text-xs text-stone-600">
              Resolved automatically on the server from live Studio Settings
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {ALLOWED_CONTENT_TOKENS.map((tok) => (
              <button
                key={tok}
                type="button"
                disabled={!canEdit}
                data-testid={`token-chip-${tok}`}
                onClick={() => insertToken(tok)}
                className="px-3 py-2 min-h-[44px] rounded-lg bg-white border border-brand-gold/50 text-xs font-mono font-semibold text-brand-maroon hover:bg-brand-maroon hover:text-white transition-colors disabled:opacity-50"
              >
                {`{${tok}}`}
              </button>
            ))}
          </div>
        </div>

        {/* Card 1: Announcement Bar */}
        <section className="bg-white rounded-2xl border border-stone-200 p-5 sm:p-6 space-y-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 pb-4">
            <div>
              <h2 className="font-serif text-lg font-bold text-stone-900">Announcement Bar</h2>
              <p className="text-xs text-stone-600">
                Top marquee displayed across storefront pages. Plain text only.
              </p>
            </div>
            <label className="inline-flex items-center gap-2.5 min-h-[44px] cursor-pointer">
              <input
                type="checkbox"
                data-testid="content-announcement-enabled"
                disabled={!canEdit}
                checked={form.announcementEnabled}
                onChange={(e) => setForm({ ...form, announcementEnabled: e.target.checked })}
                className="w-5 h-5 accent-brand-maroon rounded"
              />
              <span className="text-xs font-semibold text-stone-800">Show Announcement Bar</span>
            </label>
          </div>

          {/* Announcement Text */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="announcementText" className="text-xs font-semibold text-stone-800">
                Announcement Text
              </label>
              <div className="flex items-center gap-3">
                <span className="text-xs text-stone-600">
                  {form.announcementText.length}/{CONTENT_FIELD_LIMITS.announcementText}
                </span>
                {canEdit && (
                  <button
                    type="button"
                    data-testid="reset-announcementText"
                    onClick={() => handleResetField('announcementText')}
                    className="text-xs text-brand-maroon underline hover:text-brand-deepMaroon min-h-[44px] px-1"
                  >
                    Reset to default
                  </button>
                )}
              </div>
            </div>
            <input
              id="announcementText"
              type="text"
              disabled={!canEdit}
              value={form.announcementText}
              onFocus={() => setActiveTokenTarget('announcementText')}
              onChange={(e) => setForm({ ...form, announcementText: e.target.value })}
              aria-describedby={fieldErrors.announcementText ? 'err-announcementText' : undefined}
              className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm border border-stone-300 rounded-lg bg-white text-stone-900 focus:outline-none focus:border-brand-maroon"
            />
            {fieldErrors.announcementText && (
              <p id="err-announcementText" role="alert" className="text-xs text-red-700 font-medium">
                {fieldErrors.announcementText}
              </p>
            )}
            <p className="text-xs text-stone-600">
              Resolved preview: <span className="font-medium text-stone-900">{resolvedAnnouncement}</span>
            </p>
          </div>

          {/* Announcement Link */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="announcementLinkPath" className="text-xs font-semibold text-stone-800">
                Optional Link Destination
              </label>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => handleResetField('announcementLinkPath')}
                  className="text-xs text-brand-maroon underline hover:text-brand-deepMaroon min-h-[44px] px-1"
                >
                  Reset to default
                </button>
              )}
            </div>
            <input
              id="announcementLinkPath"
              type="text"
              disabled={!canEdit}
              placeholder="/shop or https://..."
              value={form.announcementLinkPath}
              onChange={(e) => setForm({ ...form, announcementLinkPath: e.target.value })}
              aria-describedby={fieldErrors.announcementLinkPath ? 'err-announcementLinkPath' : 'hint-announcementLinkPath'}
              className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm border border-stone-300 rounded-lg bg-white text-stone-900 focus:outline-none focus:border-brand-maroon"
            />
            <p id="hint-announcementLinkPath" className="text-xs text-stone-600">
              Leave blank for plain text, or enter a relative path (e.g. /shop) or https:// URL.
            </p>
            {fieldErrors.announcementLinkPath && (
              <p id="err-announcementLinkPath" role="alert" className="text-xs text-red-700 font-medium">
                {fieldErrors.announcementLinkPath}
              </p>
            )}
          </div>

          {/* Schedule (IST) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="announcementStartsAt" className="text-xs font-semibold text-stone-800 block">
                Schedule Start (IST, optional)
              </label>
              <input
                id="announcementStartsAt"
                type="datetime-local"
                disabled={!canEdit}
                value={isoToIstLocalInput(form.announcementStartsAt)}
                onChange={(e) =>
                  setForm({ ...form, announcementStartsAt: istLocalInputToIso(e.target.value) })
                }
                className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm border border-stone-300 rounded-lg bg-white text-stone-900"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="announcementEndsAt" className="text-xs font-semibold text-stone-800 block">
                Schedule End (IST, optional)
              </label>
              <input
                id="announcementEndsAt"
                type="datetime-local"
                disabled={!canEdit}
                value={isoToIstLocalInput(form.announcementEndsAt)}
                onChange={(e) =>
                  setForm({ ...form, announcementEndsAt: istLocalInputToIso(e.target.value) })
                }
                aria-describedby={fieldErrors.announcementEndsAt ? 'err-announcementEndsAt' : undefined}
                className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm border border-stone-300 rounded-lg bg-white text-stone-900"
              />
              {fieldErrors.announcementEndsAt && (
                <p id="err-announcementEndsAt" role="alert" className="text-xs text-red-700 font-medium">
                  {fieldErrors.announcementEndsAt}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Card 2: Hero Section */}
        <section className="bg-white rounded-2xl border border-stone-200 p-5 sm:p-6 space-y-5 shadow-xs">
          <div className="border-b border-stone-100 pb-4">
            <h2 className="font-serif text-lg font-bold text-stone-900">Homepage Hero</h2>
            <p className="text-xs text-stone-600">
              Main editorial heading, subheading, and CTA buttons on the homepage.
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="heroHeading" className="text-xs font-semibold text-stone-800">
                Hero Heading
              </label>
              <div className="flex items-center gap-3">
                <span className="text-xs text-stone-600">
                  {form.heroHeading.length}/{CONTENT_FIELD_LIMITS.heroHeading}
                </span>
                {canEdit && (
                  <button
                    type="button"
                    data-testid="reset-heroHeading"
                    onClick={() => handleResetField('heroHeading')}
                    className="text-xs text-brand-maroon underline hover:text-brand-deepMaroon min-h-[44px] px-1"
                  >
                    Reset to default
                  </button>
                )}
              </div>
            </div>
            <input
              id="heroHeading"
              type="text"
              disabled={!canEdit}
              value={form.heroHeading}
              onFocus={() => setActiveTokenTarget('heroHeading')}
              onChange={(e) => setForm({ ...form, heroHeading: e.target.value })}
              aria-describedby={fieldErrors.heroHeading ? 'err-heroHeading' : undefined}
              className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm border border-stone-300 rounded-lg bg-white text-stone-900"
            />
            {fieldErrors.heroHeading && (
              <p id="err-heroHeading" role="alert" className="text-xs text-red-700 font-medium">
                {fieldErrors.heroHeading}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="heroSubheading" className="text-xs font-semibold text-stone-800">
                Hero Subheading
              </label>
              <div className="flex items-center gap-3">
                <span className="text-xs text-stone-600">
                  {form.heroSubheading.length}/{CONTENT_FIELD_LIMITS.heroSubheading}
                </span>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => handleResetField('heroSubheading')}
                    className="text-xs text-brand-maroon underline hover:text-brand-deepMaroon min-h-[44px] px-1"
                  >
                    Reset to default
                  </button>
                )}
              </div>
            </div>
            <textarea
              id="heroSubheading"
              rows={3}
              disabled={!canEdit}
              value={form.heroSubheading}
              onFocus={() => setActiveTokenTarget('heroSubheading')}
              onChange={(e) => setForm({ ...form, heroSubheading: e.target.value })}
              aria-describedby={fieldErrors.heroSubheading ? 'err-heroSubheading' : undefined}
              className="w-full px-3.5 py-2.5 text-base sm:text-sm border border-stone-300 rounded-lg bg-white text-stone-900"
            />
            {fieldErrors.heroSubheading && (
              <p id="err-heroSubheading" role="alert" className="text-xs text-red-700 font-medium">
                {fieldErrors.heroSubheading}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="heroPrimaryCtaLabel" className="text-xs font-semibold text-stone-800 block">
                Primary Button Label ({form.heroPrimaryCtaLabel.length}/{CONTENT_FIELD_LIMITS.heroPrimaryCtaLabel})
              </label>
              <input
                id="heroPrimaryCtaLabel"
                type="text"
                disabled={!canEdit}
                value={form.heroPrimaryCtaLabel}
                onChange={(e) => setForm({ ...form, heroPrimaryCtaLabel: e.target.value })}
                aria-describedby={fieldErrors.heroPrimaryCtaLabel ? 'err-heroPrimaryCtaLabel' : undefined}
                className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm border border-stone-300 rounded-lg bg-white text-stone-900"
              />
              {fieldErrors.heroPrimaryCtaLabel && (
                <p id="err-heroPrimaryCtaLabel" role="alert" className="text-xs text-red-700 font-medium">
                  {fieldErrors.heroPrimaryCtaLabel}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="heroPrimaryCtaPath" className="text-xs font-semibold text-stone-800 block">
                Primary Button Path
              </label>
              <input
                id="heroPrimaryCtaPath"
                type="text"
                disabled={!canEdit}
                value={form.heroPrimaryCtaPath}
                onChange={(e) => setForm({ ...form, heroPrimaryCtaPath: e.target.value })}
                aria-describedby={fieldErrors.heroPrimaryCtaPath ? 'err-heroPrimaryCtaPath' : undefined}
                className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm border border-stone-300 rounded-lg bg-white text-stone-900"
              />
              {fieldErrors.heroPrimaryCtaPath && (
                <p id="err-heroPrimaryCtaPath" role="alert" className="text-xs text-red-700 font-medium">
                  {fieldErrors.heroPrimaryCtaPath}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="heroSecondaryCtaLabel" className="text-xs font-semibold text-stone-800 block">
                Secondary Button Label ({form.heroSecondaryCtaLabel.length}/{CONTENT_FIELD_LIMITS.heroSecondaryCtaLabel})
              </label>
              <input
                id="heroSecondaryCtaLabel"
                type="text"
                disabled={!canEdit}
                value={form.heroSecondaryCtaLabel}
                onChange={(e) => setForm({ ...form, heroSecondaryCtaLabel: e.target.value })}
                aria-describedby={fieldErrors.heroSecondaryCtaLabel ? 'err-heroSecondaryCtaLabel' : undefined}
                className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm border border-stone-300 rounded-lg bg-white text-stone-900"
              />
              {fieldErrors.heroSecondaryCtaLabel && (
                <p id="err-heroSecondaryCtaLabel" role="alert" className="text-xs text-red-700 font-medium">
                  {fieldErrors.heroSecondaryCtaLabel}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="heroSecondaryCtaPath" className="text-xs font-semibold text-stone-800 block">
                Secondary Button Path
              </label>
              <input
                id="heroSecondaryCtaPath"
                type="text"
                disabled={!canEdit}
                value={form.heroSecondaryCtaPath}
                onChange={(e) => setForm({ ...form, heroSecondaryCtaPath: e.target.value })}
                aria-describedby={fieldErrors.heroSecondaryCtaPath ? 'err-heroSecondaryCtaPath' : undefined}
                className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm border border-stone-300 rounded-lg bg-white text-stone-900"
              />
              {fieldErrors.heroSecondaryCtaPath && (
                <p id="err-heroSecondaryCtaPath" role="alert" className="text-xs text-red-700 font-medium">
                  {fieldErrors.heroSecondaryCtaPath}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Card 3: Read-only Lookbook & Trust Pointers */}
        <section className="bg-stone-50 rounded-2xl border border-stone-200 p-5 space-y-2">
          <h2 className="font-serif text-base font-bold text-stone-900">
            Lookbook &amp; Trust Pillars (Managed Elsewhere)
          </h2>
          <p className="text-xs text-stone-600 leading-relaxed">
            The 2026 Bridal Lookbook PDF (<code className="text-stone-800">/nava-bridal-edit-2026.pdf</code>) is rendered automatically when present in <code className="text-stone-800">public/</code>. Dispatch timelines and return window numbers in trust boxes are sourced live from{' '}
            <Link href="/admin/settings" className="text-brand-maroon font-semibold underline">
              Studio Settings
            </Link>
            .
          </p>
        </section>

        {/* Save Bar */}
        {canEdit && (
          <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
            <button
              type="submit"
              data-testid="content-save-btn"
              disabled={saving || !hasUnsavedChanges || hasValidationErrors}
              className="px-6 py-3 min-h-[44px] bg-brand-maroon text-white rounded-xl text-sm font-semibold hover:bg-brand-deepMaroon transition-colors shadow-sm disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
            >
              {saving && <RefreshCwIcon className="w-4 h-4 animate-spin" />}
              <span>{saving ? 'Publishing...' : 'Save & Publish Content'}</span>
            </button>
          </div>
        )}
      </form>

      {/* Live Preview using real storefront components */}
      <section className="bg-white rounded-2xl border border-stone-200 p-5 sm:p-6 space-y-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 pb-4">
          <div>
            <h2 className="font-serif text-lg font-bold text-stone-900">Live Preview</h2>
            <p className="text-xs text-stone-600">
              Updates in real time as you type using the actual storefront Announcement Bar and Hero components.
            </p>
          </div>
          <div className="inline-flex rounded-lg border border-stone-300 p-1 bg-stone-50">
            <button
              type="button"
              data-testid="preview-width-desktop"
              onClick={() => setPreviewWidth('desktop')}
              className={`px-3 py-1.5 min-h-[40px] rounded text-xs font-semibold ${
                previewWidth === 'desktop' ? 'bg-brand-maroon text-white' : 'text-stone-700'
              }`}
            >
              Desktop
            </button>
            <button
              type="button"
              data-testid="preview-width-mobile"
              onClick={() => setPreviewWidth('mobile')}
              className={`px-3 py-1.5 min-h-[40px] rounded text-xs font-semibold ${
                previewWidth === 'mobile' ? 'bg-brand-maroon text-white' : 'text-stone-700'
              }`}
            >
              Mobile (360px)
            </button>
          </div>
        </div>

        <div
          data-testid="content-live-preview"
          className={`mx-auto border border-brand-sand rounded-xl overflow-hidden bg-brand-ivory transition-all ${
            previewWidth === 'mobile' ? 'max-w-[360px]' : 'w-full'
          }`}
        >
          {previewAnnouncementActive ? (
            <AnnouncementBar
              enabled={true}
              text={resolvedAnnouncement}
              linkPath={form.announcementLinkPath}
            />
          ) : (
            <div className="bg-stone-100 text-stone-600 text-xs py-2 px-4 text-center border-b border-stone-200">
              Announcement bar is currently hidden (disabled or outside schedule window).
            </div>
          )}
          <HeroShowcase
            content={{
              heading: resolvedHeroHeading,
              subheading: resolvedHeroSubheading,
              primaryCtaLabel: resolvedPrimaryLabel,
              primaryCtaPath: form.heroPrimaryCtaPath || defaults.heroPrimaryCtaPath,
              secondaryCtaLabel: resolvedSecondaryLabel,
              secondaryCtaPath: form.heroSecondaryCtaPath || defaults.heroSecondaryCtaPath,
            }}
          />
        </div>
      </section>

      {/* Recent Content Changes & One-Click Restore */}
      <section className="bg-white rounded-2xl border border-stone-200 p-5 sm:p-6 space-y-4 shadow-xs">
        <h2 className="font-serif text-lg font-bold text-stone-900">Recent Content Changes</h2>
        {recentChanges.length === 0 ? (
          <p className="text-xs text-stone-600">No content changes recorded yet.</p>
        ) : (
          <div className="divide-y divide-stone-100" data-testid="recent-content-changes">
            {recentChanges.map((entry) => (
              <div
                key={entry.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="font-semibold text-stone-900">
                    {entry.field} &bull; <span className="text-brand-maroon">{entry.action}</span>
                  </div>
                  <div className="text-stone-600">
                    By {entry.actorName} ({humanizeRole(entry.actorRole)}) &bull;{' '}
                    {new Date(entry.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
                  </div>
                  <div className="text-stone-500 truncate max-w-2xl">
                    Previous: <span className="text-stone-800">{String(entry.oldValue ?? '')}</span>
                  </div>
                </div>
                {canEdit && (
                  <button
                    type="button"
                    data-testid={`restore-change-${entry.id}`}
                    disabled={saving}
                    onClick={() => handleRestoreAudit(entry.id)}
                    className="px-3.5 py-2 min-h-[44px] rounded-lg border border-stone-300 bg-white text-stone-800 hover:bg-brand-cream hover:border-brand-maroon font-semibold text-xs whitespace-nowrap"
                  >
                    Restore previous
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
