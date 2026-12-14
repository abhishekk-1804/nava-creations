'use client';

import React, { useEffect, useState } from 'react';
import { INDIAN_BANGLE_SIZE_REFERENCE } from '@nava/domain';

interface BangleSizeProfile {
  id: string;
  profileName: string;
  bangleSize: string;
  innerDiameterMm?: number | null;
  foldedHandCircumferenceCm?: number | null;
  measurementMethod: 'EXISTING_BANGLE' | 'FOLDED_HAND';
  fitPreference: 'SNUG' | 'COMFORTABLE' | 'LOOSE';
  notes?: string | null;
  isDefault: boolean;
}

const PRESET_LABELS = ['My Size', 'Mother', 'Sister', 'Gift Recipient'];

const EMPTY_FORM = {
  profileName: 'My Size',
  bangleSize: '2.6',
  innerDiameterMm: '60.3',
  foldedHandCircumferenceCm: '',
  measurementMethod: 'EXISTING_BANGLE' as 'EXISTING_BANGLE' | 'FOLDED_HAND',
  fitPreference: 'COMFORTABLE' as 'SNUG' | 'COMFORTABLE' | 'LOOSE',
  notes: '',
  isDefault: false,
};

export function AccountSizeProfilesView() {
  const [profiles, setProfiles] = useState<BangleSizeProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/size-profiles', { cache: 'no-store' });
      const data = await res.json();
      setProfiles(Array.isArray(data.profiles) ? data.profiles : []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleSizeSelect = (sizeVal: string) => {
    const spec = INDIAN_BANGLE_SIZE_REFERENCE.find((s) => s.size === sizeVal);
    setForm((prev) => ({
      ...prev,
      bangleSize: sizeVal,
      innerDiameterMm: spec ? String(spec.innerDiameterMm) : prev.innerDiameterMm,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const url = editingId ? `/api/size-profiles/${editingId}` : '/api/size-profiles';
      const method = editingId ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileName: form.profileName,
          bangleSize: form.bangleSize,
          innerDiameterMm: form.innerDiameterMm ? Number(form.innerDiameterMm) : null,
          foldedHandCircumferenceCm: form.foldedHandCircumferenceCm
            ? Number(form.foldedHandCircumferenceCm)
            : null,
          measurementMethod: form.measurementMethod,
          fitPreference: form.fitPreference,
          notes: form.notes || null,
          isDefault: form.isDefault,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not save bangle size profile.');
      }
      setFormOpen(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    await fetch(`/api/size-profiles/${id}`, { method: 'DELETE' });
    await load();
  };

  return (
    <div className="space-y-6" data-testid="account-size-profiles-page">
      <div className="bg-white rounded-2xl border border-brand-sand p-5 sm:p-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-medium text-stone-900">Saved Bangle Size Profiles</h1>
          <p className="text-[13px] text-stone-600 mt-0.5">
            Save Indian bangle sizes (2.2 &ndash; 2.14) for yourself and family for 1-tap matching on product pages.
          </p>
        </div>
        <button
          type="button"
          data-testid="add-size-profile-btn"
          onClick={() => {
            setEditingId(null);
            setForm(EMPTY_FORM);
            setError(null);
            setFormOpen((p) => !p);
          }}
          className="min-h-[44px] px-5 py-2.5 bg-brand-maroon text-white rounded-xl text-[13px] font-medium hover:bg-brand-deepMaroon"
        >
          {formOpen ? 'Close Form' : '+ Add Size Profile'}
        </button>
      </div>

      <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-[13px] text-amber-950">
        <strong>How to Measure Closed Bangles Correctly:</strong> Measure the inner diameter of an{' '}
        <strong>existing well-fitting bangle</strong> in mm, or wrap a tape around your{' '}
        <strong>folded hand knuckles</strong> (never measure around your wrist bone alone, as a closed bangle must slide over your knuckles).
      </div>

      {formOpen && (
        <form
          onSubmit={handleSubmit}
          data-testid="size-profile-form"
          className="bg-white rounded-2xl border border-brand-sand p-5 sm:p-6 space-y-4 text-[13px]"
        >
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700">
              {error}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {PRESET_LABELS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setForm({ ...form, profileName: preset })}
                className={`min-h-[38px] px-3 py-1 rounded-full text-xs border ${
                  form.profileName === preset
                    ? 'bg-brand-maroon text-white border-brand-maroon'
                    : 'bg-stone-50 text-stone-700 border-stone-200'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="sp-name" className="block text-xs font-semibold text-stone-700 mb-1">
                Profile Name *
              </label>
              <input
                id="sp-name"
                required
                data-testid="size-profile-name-input"
                value={form.profileName}
                onChange={(e) => setForm({ ...form, profileName: e.target.value })}
                placeholder="e.g. My Size, Sister, Mother"
                className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-[13px] border border-stone-300 rounded-xl"
              />
            </div>

            <div>
              <label htmlFor="sp-size" className="block text-xs font-semibold text-stone-700 mb-1">
                Indian Bangle Size (2.2 &ndash; 2.14) *
              </label>
              <select
                id="sp-size"
                data-testid="size-profile-size-select"
                value={form.bangleSize}
                onChange={(e) => handleSizeSelect(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-[13px] border border-stone-300 rounded-xl bg-white"
              >
                {INDIAN_BANGLE_SIZE_REFERENCE.map((spec) => (
                  <option key={spec.size} value={spec.size}>
                    Size {spec.size} (&asymp; {spec.innerDiameterMm} mm &bull; {spec.fitTag})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="sp-method" className="block text-xs font-semibold text-stone-700 mb-1">
                Measurement Method
              </label>
              <select
                id="sp-method"
                value={form.measurementMethod}
                onChange={(e) =>
                  setForm({
                    ...form,
                    measurementMethod: e.target.value as 'EXISTING_BANGLE' | 'FOLDED_HAND',
                  })
                }
                className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-[13px] border border-stone-300 rounded-xl bg-white"
              >
                <option value="EXISTING_BANGLE">Existing Bangle Inner Diameter</option>
                <option value="FOLDED_HAND">Folded Hand Knuckle Circumference</option>
              </select>
            </div>

            <div>
              <label htmlFor="sp-fit" className="block text-xs font-semibold text-stone-700 mb-1">
                Fit Preference
              </label>
              <select
                id="sp-fit"
                value={form.fitPreference}
                onChange={(e) =>
                  setForm({
                    ...form,
                    fitPreference: e.target.value as 'SNUG' | 'COMFORTABLE' | 'LOOSE',
                  })
                }
                className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-[13px] border border-stone-300 rounded-xl bg-white"
              >
                <option value="SNUG">Snug</option>
                <option value="COMFORTABLE">Comfortable</option>
                <option value="LOOSE">Loose</option>
              </select>
            </div>

            <div>
              <label htmlFor="sp-mm" className="block text-xs font-semibold text-stone-700 mb-1">
                Inner Diameter (mm)
              </label>
              <input
                id="sp-mm"
                type="number"
                step="0.1"
                value={form.innerDiameterMm}
                onChange={(e) => setForm({ ...form, innerDiameterMm: e.target.value })}
                className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-[13px] border border-stone-300 rounded-xl"
              />
            </div>

            <div>
              <label htmlFor="sp-cm" className="block text-xs font-semibold text-stone-700 mb-1">
                Folded Hand Circumference (cm, Optional)
              </label>
              <input
                id="sp-cm"
                type="number"
                step="0.1"
                value={form.foldedHandCircumferenceCm}
                onChange={(e) => setForm({ ...form, foldedHandCircumferenceCm: e.target.value })}
                placeholder="e.g. 19.5"
                className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-[13px] border border-stone-300 rounded-xl"
              />
            </div>
          </div>

          <label className="inline-flex items-center gap-2 min-h-[44px] cursor-pointer">
            <input
              type="checkbox"
              checked={form.isDefault}
              onChange={(e) => setForm({ ...form, isDefault: e.target.checked })}
              className="w-4 h-4 accent-brand-maroon"
            />
            <span>Set as my default bangle size profile</span>
          </label>

          <button
            type="submit"
            disabled={saving}
            data-testid="save-size-profile-btn"
            className="min-h-[44px] px-5 py-2.5 bg-brand-maroon text-white rounded-xl font-semibold hover:bg-brand-deepMaroon disabled:opacity-50"
          >
            {saving ? 'Saving...' : editingId ? 'Update Profile' : 'Save Bangle Size Profile'}
          </button>
        </form>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-brand-sand p-8 text-center text-[13px] text-stone-500">
          Loading saved bangle sizes...
        </div>
      ) : profiles.length === 0 ? (
        <div className="bg-white rounded-2xl border border-brand-sand p-8 text-center text-[13px] text-stone-600">
          No saved bangle size profiles yet. Add one above so product pages automatically match your size.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {profiles.map((p) => (
            <div
              key={p.id}
              data-testid={`size-profile-card-${p.id}`}
              className={`bg-white rounded-2xl border p-5 space-y-2 text-[13px] ${
                p.isDefault ? 'border-brand-maroon ring-1 ring-brand-maroon/20' : 'border-brand-sand'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-serif text-lg font-medium text-stone-900">{p.profileName}</span>
                {p.isDefault && (
                  <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800">
                    Default
                  </span>
                )}
              </div>
              <div className="text-brand-maroon font-semibold">
                Size {p.bangleSize} {p.innerDiameterMm ? `(${p.innerDiameterMm} mm)` : ''}
              </div>
              <div className="text-xs text-stone-600">
                Method:{' '}
                {p.measurementMethod === 'FOLDED_HAND'
                  ? 'Folded Hand Knuckles'
                  : 'Existing Bangle'}{' '}
                &bull; Fit: {p.fitPreference.charAt(0) + p.fitPreference.slice(1).toLowerCase()}
              </div>
              <div className="flex gap-2 pt-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(p.id);
                    setForm({
                      profileName: p.profileName,
                      bangleSize: p.bangleSize,
                      innerDiameterMm: p.innerDiameterMm ? String(p.innerDiameterMm) : '',
                      foldedHandCircumferenceCm: p.foldedHandCircumferenceCm
                        ? String(p.foldedHandCircumferenceCm)
                        : '',
                      measurementMethod: p.measurementMethod,
                      fitPreference: p.fitPreference,
                      notes: p.notes || '',
                      isDefault: p.isDefault,
                    });
                    setFormOpen(true);
                  }}
                  className="min-h-[40px] px-3 rounded-lg border border-stone-200 text-xs font-medium text-stone-800"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(p.id)}
                  data-testid={`delete-size-profile-${p.id}`}
                  className="min-h-[40px] px-3 rounded-lg border border-rose-200 text-xs font-medium text-rose-700"
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Authoritative Reference Table */}
      <div className="bg-white rounded-2xl border border-brand-sand p-5 sm:p-6 space-y-3">
        <h2 className="font-serif text-lg font-medium text-stone-900">
          Indian Bangle Size Reference Chart (2.2 &ndash; 2.14)
        </h2>
        <p className="text-xs text-stone-500">
          Reference dimensions shown for general fit; product-specific charts on a piece page remain authoritative.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="bg-stone-50 text-xs uppercase text-stone-600">
              <tr>
                <th className="py-2.5 px-3">Size</th>
                <th className="py-2.5 px-3">Inner Diameter</th>
                <th className="py-2.5 px-3">Fit Guidance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {INDIAN_BANGLE_SIZE_REFERENCE.map((spec) => (
                <tr key={spec.size}>
                  <td className="py-2.5 px-3 font-semibold text-brand-maroon">{spec.size}</td>
                  <td className="py-2.5 px-3">{spec.innerDiameterMm.toFixed(1)} mm</td>
                  <td className="py-2.5 px-3 text-stone-600">{spec.fitTag}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
