'use client';

import React, { useEffect, useState } from 'react';
import { formatIndianDate } from '@/lib/format-utils';
import { AdminResponsiveTable } from '@/components/admin/admin-responsive-table';

interface StaffRow {
  id: string;
  email: string | null;
  name: string | null;
  phone: string | null;
  role: string;
  isActive: boolean;
  totpEnabled: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

const ROLE_LABELS: Record<string, string> = {
  SUPER_ADMIN: 'Studio Owner (Full Control)',
  STORE_MANAGER: 'Store Manager',
  ORDER_OPERATOR: 'Order Operator',
  CATALOG_EDITOR: 'Catalogue Editor',
};

export function AdminStaffClient({ currentUserId }: { currentUserId: string }) {
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tempCreds, setTempCreds] = useState<{ email: string; password: string } | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<'STORE_MANAGER' | 'ORDER_OPERATOR' | 'CATALOG_EDITOR' | 'SUPER_ADMIN'>('ORDER_OPERATOR');
  const [submitting, setSubmitting] = useState(false);
  const [includeTestData, setIncludeTestData] = useState(false);

  const loadStaff = async (showTest = includeTestData) => {
    setLoading(true);
    try {
      const qs = showTest ? '?includeTestData=true' : '';
      const res = await fetch(`/api/admin/staff${qs}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load staff');
      setStaff(data.staff || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load staff');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStaff(includeTestData);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [includeTestData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setTempCreds(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'create', name, email, phone, role }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create staff');
      setTempCreds({ email: data.user.email, password: data.temporaryPassword });
      setName('');
      setEmail('');
      setPhone('');
      await loadStaff();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to create staff');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (member: StaffRow) => {
    setError(null);
    try {
      const res = await fetch('/api/admin/staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'toggle_active',
          userId: member.id,
          isActive: !member.isActive,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update status');
      await loadStaff();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to update status');
    }
  };

  const handleRoleChange = async (member: StaffRow, nextRole: string) => {
    setError(null);
    try {
      const res = await fetch('/api/admin/staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'change_role', userId: member.id, role: nextRole }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to change role');
      await loadStaff();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to change role');
    }
  };

  const handleResetPassword = async (member: StaffRow) => {
    setError(null);
    setTempCreds(null);
    try {
      const res = await fetch('/api/admin/staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reset_password', userId: member.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to reset password');
      setTempCreds({ email: member.email || '', password: data.temporaryPassword });
      await loadStaff();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to reset password');
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="font-serif text-2xl sm:text-3xl font-medium text-stone-900">
          Staff &amp; Role Management
        </h1>
        <p className="text-sm text-stone-600 mt-1">
          Create studio accounts, assign permissions, and revoke access immediately when needed.
        </p>
      </div>

      {error && (
        <div role="alert" data-testid="staff-error-banner" className="p-3.5 rounded-xl border border-rose-300 bg-rose-50 text-rose-800 text-sm">
          {error}
        </div>
      )}

      {tempCreds && (
        <div data-testid="staff-temp-password-box" className="p-4 rounded-xl border-2 border-amber-400 bg-amber-50 space-y-2">
          <p className="text-sm font-semibold text-stone-900">
            One-Time Temporary Password for {tempCreds.email}
          </p>
          <p className="text-xs text-stone-700">
            Copy this password now. It is shown once only, is not stored in plain text, and must be changed on first sign-in.
          </p>
          <code data-testid="staff-temp-password-value" className="block p-2.5 bg-white border border-amber-300 rounded font-mono text-sm text-stone-900 select-all">
            {tempCreds.password}
          </code>
        </div>
      )}

      {/* Create Staff Form */}
      <form onSubmit={handleCreate} className="bg-white rounded-xl border border-stone-200 p-5 shadow-sm space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-stone-800">
          Add New Staff Member
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Full Name"
            data-testid="staff-name-input"
            className="px-3 py-2.5 border border-stone-300 rounded-lg text-base sm:text-sm min-h-[44px]"
          />
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="staff@navacreations.com"
            data-testid="staff-email-input"
            className="px-3 py-2.5 border border-stone-300 rounded-lg text-base sm:text-sm min-h-[44px]"
          />
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Phone (optional)"
            data-testid="staff-phone-input"
            className="px-3 py-2.5 border border-stone-300 rounded-lg text-base sm:text-sm min-h-[44px]"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as typeof role)}
            data-testid="staff-role-select"
            className="px-3 py-2.5 border border-stone-300 rounded-lg text-base sm:text-sm min-h-[44px] bg-white"
          >
            <option value="ORDER_OPERATOR">Order Operator</option>
            <option value="CATALOG_EDITOR">Catalogue Editor</option>
            <option value="STORE_MANAGER">Store Manager</option>
            <option value="SUPER_ADMIN">Studio Owner (Full Control)</option>
          </select>
        </div>
        <button
          type="submit"
          disabled={submitting}
          data-testid="staff-create-btn"
          className="px-5 py-2.5 min-h-[44px] bg-brand-maroon hover:bg-brand-deepMaroon text-white text-sm font-semibold rounded-lg disabled:opacity-50"
        >
          {submitting ? 'Creating...' : 'Create Staff Account'}
        </button>
      </form>

      <div className="flex items-center justify-end">
        <label className="inline-flex items-center gap-2 min-h-[40px] px-3 py-1.5 rounded-lg border border-stone-200 bg-white text-[13px] font-medium text-stone-800 cursor-pointer">
          <input
            type="checkbox"
            checked={includeTestData}
            onChange={(e) => setIncludeTestData(e.target.checked)}
            data-testid="toggle-show-test-data"
            className="h-4 w-4 rounded border-stone-300 text-brand-maroon"
          />
          <span>Show test data</span>
        </label>
      </div>

      {/* Staff Table */}
      <AdminResponsiveTable
        tableId="admin-staff"
        caption="Studio team accounts"
        rows={staff}
        getRowId={(m) => m.id}
        loading={loading}
        loadingText="Loading staff..."
        emptyText="No staff accounts found."
        columns={[
          {
            key: 'member',
            header: 'Staff Member',
            priority: 'primary',
            locked: true,
            stickyLeft: true,
            renderCell: (m) => (
              <div data-testid={`staff-row-${m.email}`}>
                <div className="font-semibold text-stone-900">
                  {m.name || 'Unnamed'} {m.id === currentUserId ? '(You)' : ''}
                </div>
                <div className="text-xs text-stone-600">{m.email}</div>
              </div>
            ),
          },
          {
            key: 'role',
            header: 'Role',
            priority: 'primary',
            renderCell: (m) => (
              <select
                value={m.role}
                onChange={(e) => handleRoleChange(m, e.target.value)}
                data-testid={`staff-role-edit-${m.email}`}
                className="px-2.5 py-1.5 border border-stone-300 rounded text-xs bg-white min-h-[44px]"
              >
                {Object.entries(ROLE_LABELS).map(([val, label]) => (
                  <option key={val} value={val}>{label}</option>
                ))}
              </select>
            ),
          },
          {
            key: 'security',
            header: 'Security',
            priority: 'secondary',
            cellClassName: 'text-xs space-y-1',
            renderCell: (m) => (
              <>
                <div>
                  <span className={`px-2 py-0.5 rounded font-semibold ${m.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                    {m.isActive ? 'Active' : 'Disabled'}
                  </span>
                </div>
                <div className="text-stone-600">
                  2FA: {m.totpEnabled ? 'Enabled' : 'Off'} {m.mustChangePassword ? '· Temp password pending' : ''}
                </div>
              </>
            ),
            renderExpanderValue: (m) => `${m.isActive ? 'Active' : 'Disabled'} — 2FA: ${m.totpEnabled ? 'Enabled' : 'Off'}`,
          },
          {
            key: 'lastLogin',
            header: 'Last Login',
            priority: 'secondary',
            cellClassName: 'text-xs text-stone-600 whitespace-nowrap',
            renderCell: (m) => (m.lastLoginAt ? formatIndianDate(m.lastLoginAt) : 'Never signed in'),
          },
          {
            key: 'actions',
            header: 'Actions',
            priority: 'primary',
            locked: true,
            alignRight: true,
            cellClassName: 'whitespace-nowrap',
            renderCell: (m) => (
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => handleResetPassword(m)}
                  data-testid={`staff-reset-pw-${m.email}`}
                  className="px-3 py-2 min-h-[44px] border border-stone-300 rounded text-xs font-medium text-stone-800 hover:bg-stone-50"
                >
                  Reset Password
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleActive(m)}
                  data-testid={`staff-toggle-active-${m.email}`}
                  className={`px-3 py-2 min-h-[44px] rounded text-xs font-semibold ${
                    m.isActive
                      ? 'bg-rose-50 text-rose-800 border border-rose-200 hover:bg-rose-100'
                      : 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                  }`}
                >
                  {m.isActive ? 'Disable' : 'Re-enable'}
                </button>
              </div>
            ),
          },
        ]}
      />

      {/* Role Matrix Explained */}
      <div className="bg-white rounded-xl border border-stone-200 p-5 shadow-sm space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-stone-800">
          Role Permissions Guide
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm text-stone-700">
          <div className="p-3 bg-stone-50 rounded-lg border border-stone-200">
            <strong className="text-stone-900 block">Studio Owner (Full Control)</strong>
            <span>Manages money &amp; UPI/bank settings, staff roles, Danger Zone actions, payment approvals, catalogue, and orders.</span>
          </div>
          <div className="p-3 bg-stone-50 rounded-lg border border-stone-200">
            <strong className="text-stone-900 block">Store Manager</strong>
            <span>Approves payments, edits storefront content &amp; promotions, manages orders, catalogue, and inventory. Cannot edit UPI or bank details, or staff.</span>
          </div>
          <div className="p-3 bg-stone-50 rounded-lg border border-stone-200">
            <strong className="text-stone-900 block">Order Operator</strong>
            <span>Views payment queue, packs and ships orders, handles enquiries. Cannot approve payments, edit catalogue, or change settings.</span>
          </div>
          <div className="p-3 bg-stone-50 rounded-lg border border-stone-200">
            <strong className="text-stone-900 block">Catalogue Editor</strong>
            <span>Creates and edits products, categories, collections, inventory, and reviews. Cannot view revenue or approve payments.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
