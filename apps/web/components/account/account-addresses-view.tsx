'use client';

import React, { useEffect, useState } from 'react';
import { lookupLocalIndianPincode } from '@/lib/pincode-lookup';

interface SavedAddress {
  id: string;
  recipientName?: string | null;
  phone?: string | null;
  label?: string;
  addressLine1: string;
  addressLine2?: string | null;
  landmark?: string | null;
  city: string;
  stateName: string;
  stateCode?: string;
  postalCode: string;
  isDefault: boolean;
}

const EMPTY_FORM = {
  recipientName: '',
  phone: '',
  label: 'Home',
  postalCode: '',
  addressLine1: '',
  addressLine2: '',
  landmark: '',
  city: '',
  stateName: 'Karnataka',
  stateCode: '29',
  isDefault: false,
};

export function AccountAddressesView() {
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/addresses', { cache: 'no-store' });
      const data = await res.json();
      setAddresses(Array.isArray(data.addresses) ? data.addresses : []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handlePincodeChange = (val: string) => {
    const clean = val.replace(/\D/g, '').slice(0, 6);
    setForm((prev) => {
      const next = { ...prev, postalCode: clean };
      if (clean.length === 6) {
        const hit = lookupLocalIndianPincode(clean);
        if (hit) {
          next.city = hit.city;
          next.stateName = hit.stateName;
          next.stateCode = hit.stateCode;
        }
      }
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const url = editingId ? `/api/addresses/${editingId}` : '/api/addresses';
      const method = editingId ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not save address');
      }
      setFormOpen(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save address');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    await fetch(`/api/addresses/${id}`, { method: 'DELETE' });
    await load();
  };

  const handleMakeDefault = async (addr: SavedAddress) => {
    await fetch(`/api/addresses/${addr.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isDefault: true }),
    });
    await load();
  };

  return (
    <div className="space-y-6" data-testid="account-addresses-page">
      <div className="bg-white rounded-2xl border border-brand-sand p-5 sm:p-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-medium text-stone-900">Saved Delivery Addresses</h1>
          <p className="text-[13px] text-stone-600 mt-0.5">
            Save Indian delivery addresses for 1-tap selection at checkout.
          </p>
        </div>
        <button
          type="button"
          data-testid="add-address-btn"
          onClick={() => {
            setEditingId(null);
            setForm(EMPTY_FORM);
            setError(null);
            setFormOpen((p) => !p);
          }}
          className="min-h-[44px] px-5 py-2.5 bg-brand-maroon text-white rounded-xl text-[13px] font-medium hover:bg-brand-deepMaroon"
        >
          {formOpen ? 'Close Form' : '+ Add New Address'}
        </button>
      </div>

      {formOpen && (
        <form
          onSubmit={handleSubmit}
          data-testid="address-crud-form"
          className="bg-white rounded-2xl border border-brand-sand p-5 sm:p-6 space-y-4 text-[13px]"
        >
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="addr-name" className="block text-xs font-semibold text-stone-700 mb-1">
                Recipient Full Name *
              </label>
              <input
                id="addr-name"
                required
                value={form.recipientName}
                onChange={(e) => setForm({ ...form, recipientName: e.target.value })}
                placeholder="e.g. Kavya Kulkarni"
                className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-[13px] border border-stone-300 rounded-xl"
              />
            </div>

            <div>
              <label htmlFor="addr-phone" className="block text-xs font-semibold text-stone-700 mb-1">
                10-Digit Mobile *
              </label>
              <input
                id="addr-phone"
                required
                inputMode="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="9845012345"
                className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-[13px] border border-stone-300 rounded-xl"
              />
            </div>

            <div>
              <label htmlFor="addr-pin" className="block text-xs font-semibold text-stone-700 mb-1">
                6-Digit PIN Code *
              </label>
              <input
                id="addr-pin"
                required
                inputMode="numeric"
                maxLength={6}
                value={form.postalCode}
                onChange={(e) => handlePincodeChange(e.target.value)}
                placeholder="560038"
                className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-[13px] border border-stone-300 rounded-xl"
              />
            </div>

            <div>
              <label htmlFor="addr-label" className="block text-xs font-semibold text-stone-700 mb-1">
                Address Type
              </label>
              <select
                id="addr-label"
                value={form.label}
                onChange={(e) => setForm({ ...form, label: e.target.value })}
                className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-[13px] border border-stone-300 rounded-xl bg-white"
              >
                <option value="Home">Home</option>
                <option value="Work">Work</option>
                <option value="Other">Other</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="addr-line1" className="block text-xs font-semibold text-stone-700 mb-1">
                Flat / House No., Building, Street *
              </label>
              <input
                id="addr-line1"
                required
                value={form.addressLine1}
                onChange={(e) => setForm({ ...form, addressLine1: e.target.value })}
                placeholder="42 Indiranagar 100ft Road"
                className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-[13px] border border-stone-300 rounded-xl"
              />
            </div>

            <div>
              <label htmlFor="addr-line2" className="block text-xs font-semibold text-stone-700 mb-1">
                Area / Locality
              </label>
              <input
                id="addr-line2"
                value={form.addressLine2}
                onChange={(e) => setForm({ ...form, addressLine2: e.target.value })}
                className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-[13px] border border-stone-300 rounded-xl"
              />
            </div>

            <div>
              <label htmlFor="addr-landmark" className="block text-xs font-semibold text-stone-700 mb-1">
                Landmark
              </label>
              <input
                id="addr-landmark"
                value={form.landmark}
                onChange={(e) => setForm({ ...form, landmark: e.target.value })}
                className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-[13px] border border-stone-300 rounded-xl"
              />
            </div>

            <div>
              <label htmlFor="addr-city" className="block text-xs font-semibold text-stone-700 mb-1">
                City *
              </label>
              <input
                id="addr-city"
                required
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-[13px] border border-stone-300 rounded-xl"
              />
            </div>

            <div>
              <label htmlFor="addr-state" className="block text-xs font-semibold text-stone-700 mb-1">
                State *
              </label>
              <input
                id="addr-state"
                required
                value={form.stateName}
                onChange={(e) => setForm({ ...form, stateName: e.target.value })}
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
            <span>Make this my default checkout address</span>
          </label>

          <div className="flex gap-2">
            <button
              type="submit"
              disabled={saving}
              data-testid="save-address-submit-btn"
              className="min-h-[44px] px-5 py-2.5 bg-brand-maroon text-white rounded-xl font-semibold hover:bg-brand-deepMaroon disabled:opacity-50"
            >
              {saving ? 'Saving...' : editingId ? 'Update Address' : 'Save Address'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-brand-sand p-8 text-center text-[13px] text-stone-500">
          Loading addresses...
        </div>
      ) : addresses.length === 0 ? (
        <div className="bg-white rounded-2xl border border-brand-sand p-8 text-center text-[13px] text-stone-600">
          No saved addresses yet. Add your primary delivery address for faster checkout.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {addresses.map((addr) => (
            <div
              key={addr.id}
              data-testid={`saved-address-card-${addr.id}`}
              className={`bg-white rounded-2xl border p-5 space-y-2 text-[13px] ${
                addr.isDefault ? 'border-brand-maroon ring-1 ring-brand-maroon/20' : 'border-brand-sand'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-stone-100 text-xs font-semibold text-stone-800">
                    {addr.label || 'Home'}
                  </span>
                  {addr.isDefault && (
                    <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800">
                      Default
                    </span>
                  )}
                </div>
              </div>
              <div className="font-semibold text-stone-900">
                {addr.recipientName || 'Saved Recipient'}
                {addr.phone ? ` · ${addr.phone}` : ''}
              </div>
              <div className="text-stone-700">
                {addr.addressLine1}
                {addr.addressLine2 ? `, ${addr.addressLine2}` : ''}
                {addr.landmark ? ` (Near ${addr.landmark})` : ''}
              </div>
              <div className="text-stone-600">
                {addr.city}, {addr.stateName} &mdash; {addr.postalCode}
              </div>
              <div className="flex flex-wrap gap-2 pt-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(addr.id);
                    setForm({
                      recipientName: addr.recipientName || '',
                      phone: addr.phone || '',
                      label: addr.label || 'Home',
                      postalCode: addr.postalCode,
                      addressLine1: addr.addressLine1,
                      addressLine2: addr.addressLine2 || '',
                      landmark: addr.landmark || '',
                      city: addr.city,
                      stateName: addr.stateName,
                      stateCode: addr.stateCode || '29',
                      isDefault: addr.isDefault,
                    });
                    setFormOpen(true);
                  }}
                  className="min-h-[40px] px-3 rounded-lg border border-stone-200 text-xs font-medium text-stone-800 hover:bg-stone-50"
                >
                  Edit
                </button>
                {!addr.isDefault && (
                  <button
                    type="button"
                    onClick={() => handleMakeDefault(addr)}
                    className="min-h-[40px] px-3 rounded-lg border border-stone-200 text-xs font-medium text-brand-maroon hover:bg-brand-cream"
                  >
                    Set Default
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleDelete(addr.id)}
                  data-testid={`delete-address-btn-${addr.id}`}
                  className="min-h-[40px] px-3 rounded-lg border border-rose-200 text-xs font-medium text-rose-700 hover:bg-rose-50"
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
