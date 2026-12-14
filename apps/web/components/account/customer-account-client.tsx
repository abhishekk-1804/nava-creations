'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { SafeImage } from '@/components/safe-image';
import {
  ShoppingBagIcon,
  TruckIcon,
  TrashIcon,
  PlusIcon,
  AlertCircleIcon,
  ChevronRightIcon,
  WhatsAppIcon,
  SparklesIcon,
  CheckIcon,
  ArrowRightIcon,
} from '@/components/icons';
import { formatIndianDate } from '@/lib/format-utils';
import { StudioAdminLink } from '@/components/studio-admin-link';
import { AccountShell, type AccountNavCounts } from './account-shell';
import {
  readGuestWishlist,
  clearGuestWishlist,
  notifyWishlistChanged,
} from '@/lib/wishlist-client';

interface CustomerUser {
  id: string;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  role?: string | null;
  createdAt?: string | null;
}

interface WalletTransaction {
  id: string;
  type: 'CREDIT' | 'DEBIT';
  amountPaise: number;
  amountFormatted: string;
  reason: string;
  description: string;
  orderNumber?: string | null;
  createdAt: string;
}

interface WalletSummary {
  customerId: string;
  balancePaise: number;
  balanceFormatted: string;
  totalEarnedPaise: number;
  totalEarnedFormatted: string;
  totalSpentPaise: number;
  totalSpentFormatted: string;
  referralCode: string;
  transactions: WalletTransaction[];
}

interface Address {
  id: string;
  addressLine1: string;
  addressLine2?: string | null;
  landmark?: string | null;
  city: string;
  stateName: string;
  stateCode?: string;
  postalCode: string;
  isDefault: boolean;
  // Fallback compatibility
  streetLine1?: string;
  streetLine2?: string | null;
  state?: string;
  recipientName?: string;
  phone?: string;
}

interface OrderItem {
  id: string;
  title: string;
  variantTitle?: string | null;
  sku: string;
  quantity: number;
  unitPricePaise: number;
  totalPricePaise: number;
  imageUrl?: string | null;
  productSlug?: string | null;
}

interface Order {
  id: string;
  orderNumber: string;
  paymentMethod: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  totalPaise: number;
  currency: string;
  createdAt: string;
  items: OrderItem[];
}

export function CustomerAccountClient({
  initialUser,
  initialCounts,
}: {
  initialUser: CustomerUser;
  initialCounts?: AccountNavCounts;
}) {
  const [user, setUser] = useState<CustomerUser | null>(initialUser);
  const [overviewCounts, setOverviewCounts] = useState<AccountNavCounts | undefined>(initialCounts);
  const [loading] = useState(false);
  const [activeTab, setActiveTab] = useState<'orders' | 'wallet' | 'addresses' | 'profile'>('orders');

  // Wallet State
  const [wallet, setWallet] = useState<WalletSummary | null>(null);
  const [walletLoading, setWalletLoading] = useState(false);
  const [referralInput, setReferralInput] = useState('');
  const [redeemingReferral, setRedeemingReferral] = useState(false);
  const [referralMessage, setReferralMessage] = useState<string | null>(null);
  const [referralError, setReferralError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [whatsappOptedOut, setWhatsappOptedOut] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefMessage, setPrefMessage] = useState<string | null>(null);

  const fetchWallet = async () => {
    setWalletLoading(true);
    try {
      const res = await fetch('/api/customer/wallet');
      if (res.ok) {
        const data = await res.json();
        if (data.wallet) {
          setWallet(data.wallet);
        }
      }
    } catch (err) {
      console.error('Failed to load wallet', err);
    } finally {
      setWalletLoading(false);
    }
  };

  // Orders State
  const [orders, setOrders] = useState<Order[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [cancellingOrderNumber, setCancellingOrderNumber] = useState<string | null>(null);

  const handleAccountCancelOrder = async (orderNumber: string) => {
    if (!window.confirm(`Are you sure you want to cancel order ${orderNumber}? Reserved stock will be restored to atelier inventory.`)) {
      return;
    }
    setCancellingOrderNumber(orderNumber);
    try {
      const res = await fetch(`/api/orders/${orderNumber}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Customer requested self-service cancellation from account' }),
      });
      if (res.ok) {
        // Refresh orders
        const ordersRes = await fetch('/api/customer/orders');
        if (ordersRes.ok) {
          const data = await ordersRes.json();
          if (data.orders) setOrders(data.orders);
        }
      } else {
        const data = await res.json();
        alert(data.error || 'Failed to cancel order');
      }
    } catch {
      alert('Network error while cancelling order');
    } finally {
      setCancellingOrderNumber(null);
    }
  };

  // Addresses State
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [addressesLoading, setAddressesLoading] = useState(false);
  const [showAddAddress, setShowAddAddress] = useState(false);
  const [newAddress, setNewAddress] = useState({
    recipientName: '',
    phone: '',
    streetLine1: '',
    streetLine2: '',
    city: '',
    state: 'Karnataka',
    postalCode: '',
    isDefault: false,
  });
  const [addressSubmitting, setAddressSubmitting] = useState(false);
  const [addressError, setAddressError] = useState<string | null>(null);

  // Sync initialUser and allow client-side /api/auth/me refresh without redirect races
  useEffect(() => {
    setUser(initialUser);
    let active = true;
    fetch('/api/auth/me', { cache: 'no-store', credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.user) {
          setUser(data.user);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [initialUser]);

  // Merge guest wishlist entries into DB on signed-in visit and refresh overview counts
  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    (async () => {
      try {
        const guest = readGuestWishlist();
        if (guest.length > 0) {
          const mergeRes = await fetch('/api/wishlist', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: guest }),
          });
          if (mergeRes.ok) {
            clearGuestWishlist();
            notifyWishlistChanged();
          }
        }
        const ovRes = await fetch('/api/account/overview', { cache: 'no-store' });
        if (ovRes.ok) {
          const ovData = await ovRes.json();
          if (active && ovData?.counts) {
            setOverviewCounts(ovData.counts);
          }
        }
      } catch {
        // Non-blocking sync
      }
    })();
    return () => {
      active = false;
    };
  }, [user?.id]);

  // Load orders when orders tab active
  useEffect(() => {
    if (user?.id && activeTab === 'orders') {
      setOrdersLoading(true);
      fetch('/api/customer/orders')
        .then((res) => res.json())
        .then((data) => {
          if (data.orders) setOrders(data.orders);
        })
        .catch((err) => console.error('Failed to load orders', err))
        .finally(() => setOrdersLoading(false));
    }
  }, [user?.id, activeTab]);

  // Load addresses when addresses tab active
  useEffect(() => {
    if (user?.id && activeTab === 'addresses') {
      setAddressesLoading(true);
      fetch('/api/customer/addresses')
        .then((res) => res.json())
        .then((data) => {
          if (data.addresses) setAddresses(data.addresses);
        })
        .catch((err) => console.error('Failed to load addresses', err))
        .finally(() => setAddressesLoading(false));
    }
  }, [user?.id, activeTab]);

  // Load notification preferences once per authenticated user (never overwrite mid-toggle on tab switch)
  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    fetch('/api/customer/preferences', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((pData) => {
        if (active && pData?.preferences) {
          setWhatsappOptedOut(Boolean(pData.preferences.whatsappOptedOut));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user?.id]);

  // Load wallet when user is authenticated or wallet tab is active
  useEffect(() => {
    if (user?.id) {
      fetchWallet();
    }
  }, [user?.id, activeTab]);

  const handleRedeemReferral = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!referralInput.trim()) return;
    setRedeemingReferral(true);
    setReferralMessage(null);
    setReferralError(null);
    try {
      const res = await fetch('/api/customer/wallet/redeem-referral', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: referralInput.trim() }),
      });
      const data = await res.json();
      if (res.ok) {
        setReferralMessage(data.message || '₹200.00 credited to your wallet!');
        if (data.wallet) setWallet(data.wallet);
        setReferralInput('');
      } else {
        setReferralError(data.error || 'Failed to redeem referral code');
      }
    } catch {
      setReferralError('Network error while redeeming code');
    } finally {
      setRedeemingReferral(false);
    }
  };

  const handleCopyReferral = () => {
    if (wallet?.referralCode) {
      navigator.clipboard.writeText(wallet.referralCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      window.location.href = '/login';
    }
  };

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddressError(null);
    setAddressSubmitting(true);

    try {
      const res = await fetch('/api/customer/addresses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          addressLine1: newAddress.streetLine1,
          addressLine2: newAddress.streetLine2,
          streetLine1: newAddress.streetLine1,
          streetLine2: newAddress.streetLine2,
          city: newAddress.city,
          stateName: newAddress.state,
          state: newAddress.state,
          postalCode: newAddress.postalCode,
          isDefault: newAddress.isDefault,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save address');
      }

      setAddresses((prev) => [data.address, ...prev]);
      setShowAddAddress(false);
      setNewAddress({
        recipientName: '',
        phone: '',
        streetLine1: '',
        streetLine2: '',
        city: '',
        state: 'Karnataka',
        postalCode: '',
        isDefault: false,
      });
    } catch (err) {
      setAddressError(err instanceof Error ? err.message : 'Failed to save address');
    } finally {
      setAddressSubmitting(false);
    }
  };

  const handleDeleteAddress = async (id: string) => {
    if (!confirm('Are you sure you want to remove this address?')) return;

    try {
      const res = await fetch(`/api/customer/addresses/${id}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setAddresses((prev) => prev.filter((a) => a.id !== id));
      }
    } catch (err) {
      console.error('Failed to delete address', err);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-brand-cream/30 flex items-center justify-center">
        <div className="text-center space-y-2">
          <div className="w-8 h-8 border-2 border-brand-maroon border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs text-stone-500">Loading your account...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return null;
  }

  return (
    <AccountShell user={{ name: user?.name, email: user?.email }} counts={overviewCounts}>
      <div className="space-y-6">
        {/* Header Section */}
        <div className="bg-white border border-brand-sand rounded-2xl p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-sm">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-full bg-brand-sand/60 border border-brand-gold/40 flex items-center justify-center text-brand-maroon text-xl font-serif font-bold">
              {(user?.name || user?.email || 'C').charAt(0).toUpperCase()}
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-serif font-semibold text-stone-900">
                Welcome back, {user?.name || user?.email || 'Customer'}
              </h1>
              <p className="text-[13px] text-stone-600 mt-0.5">
                {user?.email || 'Customer Account'} {user?.phone ? `\u2022 ${user.phone}` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 self-stretch sm:self-auto justify-end">
            <StudioAdminLink variant="account" />
            <button
              onClick={handleLogout}
              className="px-4 py-2 text-[13px] text-stone-700 bg-stone-100 hover:bg-stone-200 rounded-lg transition-colors font-medium min-h-[44px]"
            >
              Log Out
            </button>
          </div>
        </div>

        {/* Account Hub Quick Stats & Portal Shortcuts */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3" data-testid="account-overview-stats">
          <Link
            href="/account/orders"
            className="bg-white border border-stone-200 hover:border-brand-maroon/40 rounded-xl p-4 transition-colors min-h-[44px]"
          >
            <p className="text-[12px] uppercase tracking-wider text-stone-500 font-medium">Orders</p>
            <p className="text-xl font-serif font-semibold text-stone-900 mt-1">
              {overviewCounts?.orders ?? orders.length}
            </p>
          </Link>
          <Link
            href="/account/size-profiles"
            className="bg-white border border-stone-200 hover:border-brand-maroon/40 rounded-xl p-4 transition-colors min-h-[44px]"
          >
            <p className="text-[12px] uppercase tracking-wider text-stone-500 font-medium">Saved Sizes</p>
            <p className="text-xl font-serif font-semibold text-stone-900 mt-1">
              {overviewCounts?.sizeProfiles ?? 0}
            </p>
          </Link>
          <Link
            href="/account/wishlist"
            className="bg-white border border-stone-200 hover:border-brand-maroon/40 rounded-xl p-4 transition-colors min-h-[44px]"
          >
            <p className="text-[12px] uppercase tracking-wider text-stone-500 font-medium">Wishlist</p>
            <p className="text-xl font-serif font-semibold text-stone-900 mt-1">
              {overviewCounts?.wishlist ?? 0}
            </p>
          </Link>
          <Link
            href="/account/addresses"
            className="bg-white border border-stone-200 hover:border-brand-maroon/40 rounded-xl p-4 transition-colors min-h-[44px]"
          >
            <p className="text-[12px] uppercase tracking-wider text-stone-500 font-medium">Addresses</p>
            <p className="text-xl font-serif font-semibold text-stone-900 mt-1">
              {overviewCounts?.addresses ?? addresses.length}
            </p>
          </Link>
        </div>

        {/* NAVA Atelier Wallet Quick Summary Card */}
        <div
          data-testid="wallet-overview-card"
          className="bg-gradient-to-r from-brand-maroon via-brand-deepMaroon to-stone-900 text-white rounded-2xl p-6 sm:p-7 shadow-md flex flex-col md:flex-row items-start md:items-center justify-between gap-6"
        >
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold tracking-wider uppercase bg-amber-400/20 text-amber-300 border border-amber-400/30 flex items-center gap-1">
                <SparklesIcon className="w-3 h-3 text-amber-300" />
                <span>NAVA Atelier Wallet</span>
              </span>
              <span className="text-xs text-stone-300">
                &bull; Instant 1-Click Checkout Deduction
              </span>
            </div>
            <div className="flex items-baseline gap-3">
              <span data-testid="wallet-balance" className="font-serif text-3xl sm:text-4xl font-bold text-amber-200">
                {wallet ? wallet.balanceFormatted : '₹0.00'}
              </span>
              <span className="text-xs text-stone-300">
                Available Atelier Balance
              </span>
            </div>
            <p className="text-xs text-stone-300 max-w-xl">
              Earn 5% cashback on every bridal order, ₹250 on ₹3,499+ orders, and ₹200 for every bride you refer.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
            <button
              type="button"
              data-testid="view-wallet-tab-btn"
              onClick={() => React.startTransition(() => setActiveTab('wallet'))}
              className="flex-1 md:flex-initial px-4 py-2.5 bg-amber-400 hover:bg-amber-300 text-stone-950 font-semibold text-xs rounded-xl transition-all shadow-sm flex items-center justify-center gap-1.5"
            >
              <span>Manage Wallet &amp; Referrals</span>
              <ArrowRightIcon className="w-3.5 h-3.5" />
            </button>
            <Link
              href="/shop"
              prefetch={true}
              className="flex-1 md:flex-initial px-4 py-2.5 bg-white/10 hover:bg-white/20 text-white font-medium text-xs rounded-xl transition-all text-center border border-white/20"
            >
              Shop &amp; Use Balance &rarr;
            </Link>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="flex border-b border-brand-sand space-x-6 sm:space-x-8 overflow-x-auto pb-1">
          <button
            onClick={() => React.startTransition(() => setActiveTab('orders'))}
            className={`pb-3 text-sm font-medium tracking-wide transition-colors border-b-2 whitespace-nowrap ${
              activeTab === 'orders'
                ? 'border-brand-maroon text-brand-maroon'
                : 'border-transparent text-stone-500 hover:text-stone-800'
            }`}
          >
            My Orders ({orders.length})
          </button>
          <button
            data-testid="wallet-tab-btn"
            onClick={() => React.startTransition(() => setActiveTab('wallet'))}
            className={`pb-3 text-sm font-medium tracking-wide transition-colors border-b-2 whitespace-nowrap ${
              activeTab === 'wallet'
                ? 'border-brand-maroon text-brand-maroon'
                : 'border-transparent text-stone-500 hover:text-stone-800'
            }`}
          >
            NAVA Wallet &amp; Rewards ({wallet?.balanceFormatted || '₹0'})
          </button>
          <button
            onClick={() => React.startTransition(() => setActiveTab('addresses'))}
            className={`pb-3 text-sm font-medium tracking-wide transition-colors border-b-2 whitespace-nowrap ${
              activeTab === 'addresses'
                ? 'border-brand-maroon text-brand-maroon'
                : 'border-transparent text-stone-500 hover:text-stone-800'
            }`}
          >
            Saved Addresses
          </button>
          <button
            onClick={() => React.startTransition(() => setActiveTab('profile'))}
            className={`pb-3 text-sm font-medium tracking-wide transition-colors border-b-2 whitespace-nowrap ${
              activeTab === 'profile'
                ? 'border-brand-maroon text-brand-maroon'
                : 'border-transparent text-stone-500 hover:text-stone-800'
            }`}
          >
            Profile Information
          </button>
        </div>

        {/* TAB 1: ORDERS */}
        {activeTab === 'orders' && (
          <div className="space-y-6">
            {/* Parallel Multi-Order Active Tracker Hub */}
            {!ordersLoading && orders.filter((o) => o.fulfillmentStatus !== 'DELIVERED').length > 0 && (
              <div className="bg-gradient-to-r from-stone-50 via-brand-cream/30 to-stone-50 border border-brand-sand/80 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-serif text-base font-semibold text-stone-900 flex items-center gap-2">
                      <TruckIcon className="w-5 h-5 text-brand-maroon" />
                      <span>
                        Active Parcels &amp; In-Transit Tracker (
                        {orders.filter((o) => o.fulfillmentStatus !== 'DELIVERED').length}
                        )
                      </span>
                    </h3>
                    <p className="text-xs text-stone-500">
                      Parallel multi-order dispatch monitoring across Bengaluru artisan ateliers.
                    </p>
                  </div>
                  <Link
                    href="/track"
                    prefetch={true}
                    className="text-xs font-semibold text-brand-maroon hover:underline hidden sm:inline"
                  >
                    Public Track Tool &rarr;
                  </Link>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {orders
                    .filter((o) => o.fulfillmentStatus !== 'DELIVERED')
                    .map((ord) => {
                      let stepIdx = 1;
                      if (ord.fulfillmentStatus === 'DELIVERED') stepIdx = 5;
                      else if (ord.fulfillmentStatus === 'DISPATCHED') stepIdx = 4;
                      else if (ord.paymentStatus === 'PAID') stepIdx = 2;

                      return (
                        <div
                          key={`active-${ord.id}`}
                          className="bg-white rounded-xl border border-stone-200 p-4 shadow-sm flex flex-col justify-between space-y-3"
                          data-testid={`active-order-card-${ord.orderNumber}`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono text-xs font-bold text-brand-maroon">
                              {ord.orderNumber}
                            </span>
                            <span className="text-[10px] px-2 py-0.5 rounded-full font-semibold bg-emerald-100 text-emerald-800">
                              {ord.paymentStatus}
                            </span>
                          </div>

                          {/* Mini Progress Bar */}
                          <div className="space-y-1">
                            <div className="flex justify-between text-[10px] text-stone-500 font-medium">
                              <span>Stage {stepIdx} of 5</span>
                              <span>
                                {stepIdx === 1
                                  ? 'Confirmed'
                                  : stepIdx === 2
                                  ? 'Crafting & QC'
                                  : stepIdx === 3
                                  ? 'Box Packed'
                                  : stepIdx === 4
                                  ? 'Dispatched'
                                  : 'Delivered'}
                              </span>
                            </div>
                            <div className="w-full bg-stone-100 h-2 rounded-full overflow-hidden">
                              <div
                                className="bg-brand-maroon h-full rounded-full transition-all duration-500"
                                style={{ width: `${(stepIdx / 5) * 100}%` }}
                              />
                            </div>
                          </div>

                          <div className="text-[11px] text-stone-600 line-clamp-1">
                            {ord.items.map((i) => `${i.title} (x${i.quantity})`).join(', ')}
                          </div>

                          <div className="pt-2 border-t border-stone-100 flex flex-wrap items-center justify-between gap-2">
                            <span className="font-serif font-bold text-stone-900 text-xs">
                              ₹{(ord.totalPaise / 100).toLocaleString('en-IN')}
                            </span>
                            <div className="flex items-center gap-2">
                              {ord.fulfillmentStatus !== 'DELIVERED' && ord.fulfillmentStatus !== 'DISPATCHED' && ord.fulfillmentStatus !== 'CANCELLED' && (
                                <button
                                  type="button"
                                  data-testid={`account-cancel-order-${ord.orderNumber}`}
                                  disabled={cancellingOrderNumber === ord.orderNumber}
                                  onClick={() => handleAccountCancelOrder(ord.orderNumber)}
                                  className="text-[11px] font-semibold text-rose-600 hover:text-rose-800 transition-colors disabled:opacity-50"
                                >
                                  {cancellingOrderNumber === ord.orderNumber ? 'Cancelling...' : 'Cancel'}
                                </button>
                              )}
                              <a
                                href={`https://wa.me/917204628513?text=${encodeURIComponent(`Hi NAVA Creations, I need help with Order ${ord.orderNumber} (₹${(ord.totalPaise / 100).toFixed(2)}).`)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                data-testid={`account-whatsapp-help-${ord.orderNumber}`}
                                className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-900 flex items-center gap-1"
                              >
                                <WhatsAppIcon className="w-3 h-3 text-emerald-600" />
                                <span>Need Help?</span>
                              </a>
                              <Link
                                href={`/orders/${ord.orderNumber}`}
                                prefetch={true}
                                className="text-[11px] font-semibold text-brand-maroon hover:underline inline-flex items-center gap-1"
                              >
                                <span>Track Details</span>
                                <ChevronRightIcon className="w-3 h-3" />
                              </Link>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            )}
            {ordersLoading ? (
              <div className="bg-white border border-brand-sand rounded-2xl p-12 text-center text-stone-500 text-sm">
                Fetching your orders...
              </div>
            ) : orders.length === 0 ? (
              <div className="bg-white border border-brand-sand rounded-2xl p-12 text-center space-y-4 shadow-sm">
                <div className="w-12 h-12 bg-brand-sand/40 text-brand-maroon rounded-full flex items-center justify-center mx-auto">
                  <ShoppingBagIcon className="w-6 h-6" />
                </div>
                <h3 className="font-serif text-lg font-medium text-stone-800">
                  No orders placed yet
                </h3>
                <p className="text-xs text-stone-500 max-w-sm mx-auto">
                  Explore our handcrafted bangles, bridal adornments, and Kundan artistry to place your first order.
                </p>
                <Link
                  href="/shop"
                  prefetch={true}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-brand-maroon text-white rounded-xl text-xs font-medium hover:bg-brand-deepMaroon transition-colors"
                >
                  <span>Explore Catalogue</span>
                </Link>
              </div>
            ) : (
              <div className="space-y-4">
                {orders.map((order) => (
                  <div
                    key={order.id}
                    className="bg-white border border-brand-sand rounded-2xl p-6 shadow-sm space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-stone-100">
                      <div>
                        <span className="font-mono text-sm font-bold text-brand-maroon">
                          {order.orderNumber}
                        </span>
                        <p className="text-xs text-stone-600 mt-0.5">
                          Placed on {formatIndianDate(order.createdAt, {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold uppercase tracking-wider ${
                            order.paymentStatus === 'PAID'
                              ? 'bg-emerald-100 text-emerald-800'
                              : order.paymentStatus === 'CLAIMED'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-stone-100 text-stone-700'
                          }`}
                        >
                          {order.paymentStatus}
                        </span>

                        <span
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold uppercase tracking-wider ${
                            order.fulfillmentStatus === 'DELIVERED'
                              ? 'bg-emerald-100 text-emerald-800'
                              : order.fulfillmentStatus === 'DISPATCHED'
                              ? 'bg-sky-100 text-sky-800'
                              : 'bg-stone-100 text-stone-700'
                          }`}
                        >
                          {order.fulfillmentStatus}
                        </span>
                      </div>
                    </div>

                    <div className="divide-y divide-stone-100">
                      {order.items.map((item) => (
                        <div key={item.id} className="py-3 flex items-center justify-between gap-4">
                          <div className="flex items-center gap-3">
                            <div className="w-12 h-12 rounded-lg bg-stone-100 overflow-hidden flex-shrink-0 border border-stone-200">
                              <SafeImage
                                src={item.imageUrl || '/branding/sample-chuda-1.jpg'}
                                alt={item.title}
                                width={48}
                                height={48}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div>
                              <p className="text-sm font-medium text-stone-800">{item.title}</p>
                              {item.variantTitle && (
                                <p className="text-xs text-stone-600">Variant: {item.variantTitle}</p>
                              )}
                              <p className="text-xs text-stone-600">Qty: {item.quantity}</p>
                              <Link
                                href={`/products/${item.productSlug || 'regal-kundan-bridal-chuda-kada-set'}?verified=1&orderNumber=${order.orderNumber}#reviews`}
                                data-testid="rate-purchased-item-link"
                                className="text-xs font-semibold text-amber-800 hover:text-amber-950 inline-flex items-center gap-1 mt-1 py-1"
                              >
                                <span>★</span>
                                <span>Rate &amp; Review</span>
                              </Link>
                            </div>
                          </div>
                          <div className="text-right flex-shrink-0">
                            <span className="text-sm font-medium text-stone-900">
                              ₹{(item.totalPricePaise / 100).toLocaleString('en-IN')}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="pt-4 border-t border-stone-100 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <span className="text-xs text-stone-500">Total Amount:</span>{' '}
                        <span className="text-base font-bold text-stone-900">
                          ₹{(order.totalPaise / 100).toLocaleString('en-IN')}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {order.fulfillmentStatus !== 'DELIVERED' && order.fulfillmentStatus !== 'DISPATCHED' && order.fulfillmentStatus !== 'CANCELLED' && (
                          <button
                            type="button"
                            data-testid={`account-cancel-order-${order.orderNumber}`}
                            disabled={cancellingOrderNumber === order.orderNumber}
                            onClick={() => handleAccountCancelOrder(order.orderNumber)}
                            className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50"
                          >
                            {cancellingOrderNumber === order.orderNumber ? 'Cancelling...' : 'Cancel Order'}
                          </button>
                        )}
                        <a
                          href={`https://wa.me/917204628513?text=${encodeURIComponent(`Hi NAVA Creations, I need help with Order ${order.orderNumber} (₹${(order.totalPaise / 100).toFixed(2)}).`)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid={`account-whatsapp-help-${order.orderNumber}`}
                          className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors"
                        >
                          <WhatsAppIcon className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Need Help?</span>
                        </a>
                        <Link
                          href={`/orders/${order.orderNumber}`}
                          className="inline-flex items-center gap-1.5 px-4 py-2 bg-stone-50 hover:bg-stone-100 border border-stone-200 text-brand-maroon rounded-lg text-xs font-medium transition-colors"
                        >
                          <span>View Order & Tracking</span>
                          <ChevronRightIcon className="w-3.5 h-3.5" />
                        </Link>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB: WALLET & REWARDS */}
        {activeTab === 'wallet' && (
          <div className="space-y-6">
            {walletLoading && !wallet ? (
              <div className="py-12 text-center text-xs text-stone-500 bg-white rounded-2xl border border-brand-sand">
                <div className="w-6 h-6 border-2 border-brand-maroon border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                <span>Loading your NAVA Atelier Wallet...</span>
              </div>
            ) : (
              <>
                {/* Top Cards: Balance & Metrics */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
              {/* Balance Card */}
              <div className="md:col-span-2 bg-gradient-to-br from-stone-900 via-brand-deepMaroon to-brand-maroon text-white rounded-2xl p-6 sm:p-7 shadow-md flex flex-col justify-between space-y-4">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                      <SparklesIcon className="w-3.5 h-3.5 text-amber-300" />
                      <span>NAVA Atelier Balance</span>
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                      Active
                    </span>
                  </div>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span
                      data-testid="wallet-balance-display"
                      className="font-serif text-4xl sm:text-5xl font-bold text-amber-200"
                    >
                      {wallet?.balanceFormatted || '₹150.00'}
                    </span>
                  </div>
                  <p className="text-xs text-stone-300 mt-1">
                    Redeemable for up to 100% of any bridal bangles or atelier jewellery purchase at checkout.
                  </p>
                </div>

                <div className="pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-4 text-xs text-stone-300">
                    <div>
                      <span className="text-stone-400 block text-[10px] uppercase">Lifetime Earned</span>
                      <strong className="text-white">{wallet?.totalEarnedFormatted || '₹150.00'}</strong>
                    </div>
                    <div>
                      <span className="text-stone-400 block text-[10px] uppercase">Lifetime Spent</span>
                      <strong className="text-white">{wallet?.totalSpentFormatted || '₹0.00'}</strong>
                    </div>
                  </div>

                  <Link
                    href="/shop"
                    prefetch={true}
                    className="px-5 py-2.5 bg-amber-400 hover:bg-amber-300 text-stone-950 rounded-xl text-xs font-semibold transition-all shadow-sm"
                  >
                    Shop &amp; Use Balance &rarr;
                  </Link>
                </div>
              </div>

              {/* Reward Rules Card */}
              <div className="bg-white rounded-2xl border border-brand-sand p-6 flex flex-col justify-between shadow-sm space-y-3">
                <div>
                  <h3 className="font-serif text-sm font-semibold text-stone-900">
                    How Atelier Rewards Work
                  </h3>
                  <ul className="text-xs text-stone-600 space-y-2 mt-3">
                    <li className="flex items-start gap-2">
                      <span className="text-emerald-700 font-bold">&bull;</span>
                      <span><strong>₹150 Welcome Gift:</strong> Auto-credited upon creating your studio account.</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-emerald-700 font-bold">&bull;</span>
                      <span><strong>5% Order Cashback:</strong> Auto-credited to your wallet when order delivers.</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-emerald-700 font-bold">&bull;</span>
                      <span><strong>₹250 Milestone Bonus:</strong> Extra cashback on orders ₹3,499 and above.</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-emerald-700 font-bold">&bull;</span>
                      <span><strong>Give ₹200, Get ₹200:</strong> Refer brides to unlock credits for both.</span>
                    </li>
                  </ul>
                </div>
              </div>
            </div>

            {/* "Give ₹200, Get ₹200" Referral Box */}
            <div className="bg-gradient-to-r from-amber-50 via-brand-cream/40 to-amber-50 border border-brand-gold/40 rounded-2xl p-6 sm:p-7 shadow-sm space-y-6">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 bg-brand-maroon text-white text-[10px] font-bold uppercase rounded-full">
                      Exclusive Atelier Program
                    </span>
                  </div>
                  <h3 className="font-serif text-lg font-semibold text-stone-900 mt-1">
                    Give ₹200, Get ₹200 &bull; Bengaluru Bridal Referral
                  </h3>
                  <p className="text-xs text-stone-600 mt-0.5 max-w-xl">
                    Share your unique referral code with family and bridal parties. When they make their first order, they receive ₹200 off and you earn ₹200 wallet credits!
                  </p>
                </div>

                {/* Share Link Button */}
                <div className="flex items-center gap-3">
                  <div className="px-3.5 py-2 bg-white rounded-xl border border-stone-300 font-mono text-xs font-bold text-stone-900 flex items-center gap-2">
                    <span>{wallet?.referralCode || 'NAVA200'}</span>
                    <button
                      type="button"
                      onClick={handleCopyReferral}
                      className="text-[11px] text-brand-maroon hover:underline font-sans font-semibold"
                    >
                      {copiedCode ? 'Copied!' : 'Copy'}
                    </button>
                  </div>
                  <a
                    href={
                      wallet?.referralCode
                        ? `https://wa.me/?text=${encodeURIComponent(
                            `Join me on NAVA Creations! Use my referral code ${wallet.referralCode} to get ₹150 Welcome Credit + ₹200 off your first artisanal bridal bangle order: https://navacreations.com/shop`
                          )}`
                        : '#'
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="share-referral-whatsapp-btn"
                    className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-medium flex items-center gap-1.5 transition-colors shadow-sm"
                  >
                    <WhatsAppIcon className="w-3.5 h-3.5" />
                    <span>Share on WhatsApp</span>
                  </a>
                </div>
              </div>

              {/* Redeem Friend's Code Form */}
              <div className="pt-4 border-t border-brand-sand/80">
                <form onSubmit={handleRedeemReferral} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 max-w-md">
                  <input
                    type="text"
                    data-testid="referral-code-input"
                    value={referralInput}
                    onChange={(e) => setReferralInput(e.target.value.toUpperCase())}
                    placeholder="Enter referral or invite code (e.g. NAVA200)"
                    className="flex-1 px-3.5 py-2 text-xs border border-stone-300 rounded-xl uppercase font-mono tracking-wider focus:outline-none focus:border-brand-maroon focus:ring-1 focus:ring-brand-maroon bg-white"
                  />
                  <button
                    type="submit"
                    data-testid="claim-referral-btn"
                    disabled={redeemingReferral || !referralInput.trim()}
                    className="px-4 py-2 bg-brand-maroon hover:bg-brand-deepMaroon text-white rounded-xl text-xs font-semibold transition-colors disabled:opacity-50"
                  >
                    {redeemingReferral ? 'Claiming...' : 'Claim ₹200 Reward'}
                  </button>
                </form>

                {referralMessage && (
                  <p className="text-xs text-emerald-700 font-medium mt-2 flex items-center gap-1">
                    <CheckIcon className="w-3.5 h-3.5" />
                    <span>{referralMessage}</span>
                  </p>
                )}
                {referralError && (
                  <p className="text-xs text-rose-700 font-medium mt-2 flex items-center gap-1">
                    <AlertCircleIcon className="w-3.5 h-3.5" />
                    <span>{referralError}</span>
                  </p>
                )}
              </div>
            </div>

            {/* Transaction Ledger */}
            <div className="bg-white rounded-2xl border border-brand-sand overflow-hidden shadow-sm">
              <div className="p-5 border-b border-stone-100 flex items-center justify-between">
                <div>
                  <h3 className="font-serif text-base font-semibold text-stone-900">
                    Wallet Transaction Ledger
                  </h3>
                  <p className="text-xs text-stone-500">
                    Immutable history of welcome rewards, order cashback, and checkout deductions.
                  </p>
                </div>
                <span className="text-xs text-stone-400 font-mono">
                  {wallet?.transactions?.length || 0} entries
                </span>
              </div>

              <div data-testid="wallet-transactions-list" className="divide-y divide-stone-100">
                {!wallet?.transactions || wallet.transactions.length === 0 ? (
                  <div className="py-12 text-center text-xs text-stone-500">
                    No wallet transactions recorded yet.
                  </div>
                ) : (
                  wallet.transactions.map((tx) => (
                    <div key={tx.id} className="p-4 sm:p-5 flex items-center justify-between gap-4">
                      <div className="flex items-start gap-3">
                        <div
                          className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                            tx.type === 'CREDIT'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-stone-100 text-stone-700'
                          }`}
                        >
                          {tx.type === 'CREDIT' ? (
                            <PlusIcon className="w-4 h-4" />
                          ) : (
                            <ArrowRightIcon className="w-4 h-4" />
                          )}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-stone-900">
                              {tx.description}
                            </span>
                            <span
                              className={`px-2 py-0.2 rounded text-[10px] font-bold uppercase tracking-wider ${
                                tx.type === 'CREDIT'
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-rose-50 text-rose-700 border border-rose-200'
                              }`}
                            >
                              {tx.type}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-stone-500 mt-0.5">
                            <span>
                              {formatIndianDate(tx.createdAt, {
                                year: 'numeric',
                                month: 'short',
                                day: 'numeric',
                              })}
                            </span>
                            {tx.orderNumber && (
                              <>
                                <span>&bull;</span>
                                <Link
                                  href={`/orders/${tx.orderNumber}`}
                                  className="text-brand-maroon hover:underline font-mono"
                                >
                                  Order {tx.orderNumber}
                                </Link>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="text-right">
                        <span
                          className={`font-mono text-sm font-bold ${
                            tx.type === 'CREDIT' ? 'text-emerald-700' : 'text-stone-900'
                          }`}
                        >
                          {tx.type === 'CREDIT' ? `+${tx.amountFormatted}` : `-${tx.amountFormatted}`}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </>
        )}
      </div>
    )}

        {/* TAB 2: ADDRESSES */}
        {activeTab === 'addresses' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-stone-900">Delivery Addresses</h2>
                <p className="text-xs text-stone-500">
                  Save your home, studio or gifting addresses for faster checkout.
                </p>
              </div>
              {!showAddAddress && (
                <button
                  onClick={() => setShowAddAddress(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-brand-maroon text-white rounded-xl text-xs font-medium hover:bg-brand-deepMaroon transition-colors"
                >
                  <PlusIcon className="w-3.5 h-3.5" />
                  <span>Add New Address</span>
                </button>
              )}
            </div>

            {/* Add Address Form Modal / Box */}
            {showAddAddress && (
              <div className="bg-white border border-brand-sand rounded-2xl p-6 shadow-sm space-y-4">
                <h3 className="text-sm font-semibold text-stone-900 border-b pb-2">
                  Add Delivery Address
                </h3>

                {addressError && (
                  <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-lg flex items-center gap-2">
                    <AlertCircleIcon className="w-4 h-4 flex-shrink-0" />
                    <span>{addressError}</span>
                  </div>
                )}

                <form onSubmit={handleAddAddress} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      Recipient Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={newAddress.recipientName}
                      onChange={(e) => setNewAddress({ ...newAddress, recipientName: e.target.value })}
                      placeholder="e.g. Priya Sharma"
                      className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg focus:outline-none focus:border-brand-maroon"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      Contact Phone *
                    </label>
                    <input
                      type="tel"
                      required
                      value={newAddress.phone}
                      onChange={(e) => setNewAddress({ ...newAddress, phone: e.target.value })}
                      placeholder="+91 98765 43210"
                      className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg focus:outline-none focus:border-brand-maroon"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      Street Address / House / Flat *
                    </label>
                    <input
                      type="text"
                      required
                      value={newAddress.streetLine1}
                      onChange={(e) => setNewAddress({ ...newAddress, streetLine1: e.target.value })}
                      placeholder="e.g. #42, 5th Cross, Indiranagar"
                      className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg focus:outline-none focus:border-brand-maroon"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      Landmark / Area (Optional)
                    </label>
                    <input
                      type="text"
                      value={newAddress.streetLine2}
                      onChange={(e) => setNewAddress({ ...newAddress, streetLine2: e.target.value })}
                      placeholder="Near Metro Station"
                      className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg focus:outline-none focus:border-brand-maroon"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      City *
                    </label>
                    <input
                      type="text"
                      required
                      value={newAddress.city}
                      onChange={(e) => setNewAddress({ ...newAddress, city: e.target.value })}
                      placeholder="Bengaluru"
                      className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg focus:outline-none focus:border-brand-maroon"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      State *
                    </label>
                    <input
                      type="text"
                      required
                      value={newAddress.state}
                      onChange={(e) => setNewAddress({ ...newAddress, state: e.target.value })}
                      placeholder="Karnataka"
                      className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg focus:outline-none focus:border-brand-maroon"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      PIN Code *
                    </label>
                    <input
                      type="text"
                      required
                      value={newAddress.postalCode}
                      onChange={(e) => setNewAddress({ ...newAddress, postalCode: e.target.value })}
                      placeholder="560038"
                      className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg focus:outline-none focus:border-brand-maroon"
                    />
                  </div>

                  <div className="sm:col-span-2 flex items-center gap-2 pt-1">
                    <input
                      type="checkbox"
                      id="isDefault"
                      checked={newAddress.isDefault}
                      onChange={(e) => setNewAddress({ ...newAddress, isDefault: e.target.checked })}
                      className="rounded border-stone-300 text-brand-maroon focus:ring-brand-maroon"
                    />
                    <label htmlFor="isDefault" className="text-xs text-stone-600">
                      Set as default shipping address
                    </label>
                  </div>

                  <div className="sm:col-span-2 flex items-center justify-end gap-3 pt-3 border-t">
                    <button
                      type="button"
                      onClick={() => setShowAddAddress(false)}
                      className="px-4 py-2 text-xs text-stone-600 hover:text-stone-800"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={addressSubmitting}
                      className="px-5 py-2 bg-brand-maroon text-white rounded-lg text-xs font-medium hover:bg-brand-deepMaroon transition-colors disabled:opacity-50"
                    >
                      {addressSubmitting ? 'Saving...' : 'Save Address'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* Address Cards List */}
            {addressesLoading ? (
              <div className="bg-white border border-brand-sand rounded-2xl p-8 text-center text-stone-500 text-xs">
                Loading saved addresses...
              </div>
            ) : addresses.length === 0 && !showAddAddress ? (
              <div className="bg-white border border-brand-sand rounded-2xl p-10 text-center space-y-3">
                <TruckIcon className="w-8 h-8 text-stone-400 mx-auto" />
                <p className="text-xs text-stone-500">No saved addresses found.</p>
                <button
                  onClick={() => setShowAddAddress(true)}
                  className="px-4 py-2 bg-brand-maroon text-white text-xs rounded-lg hover:bg-brand-deepMaroon"
                >
                  Add Your First Address
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {addresses.map((addr) => (
                  <div
                    key={addr.id}
                    className="bg-white border border-brand-sand rounded-2xl p-5 shadow-sm flex flex-col justify-between space-y-3 relative"
                  >
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <span className="font-semibold text-sm text-stone-900">
                          {addr.addressLine1 || addr.streetLine1 || 'Delivery Address'}
                        </span>
                        {addr.isDefault && (
                          <span className="text-[10px] bg-brand-sand/60 text-brand-maroon font-semibold px-2 py-0.5 rounded-full">
                            Default
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-stone-600 leading-relaxed">
                        {(addr.addressLine2 || addr.streetLine2) && (
                          <span className="block">{addr.addressLine2 || addr.streetLine2}</span>
                        )}
                        {addr.city}, {addr.stateName || addr.state} — {addr.postalCode}
                      </p>
                    </div>

                    <div className="pt-3 border-t border-stone-100 flex items-center justify-end">
                      <button
                        onClick={() => handleDeleteAddress(addr.id)}
                        className="inline-flex items-center gap-1 text-xs text-rose-600 hover:text-rose-800 transition-colors"
                      >
                        <TrashIcon className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: PROFILE */}
        {activeTab === 'profile' && (
          <div className="bg-white border border-brand-sand rounded-2xl p-6 sm:p-8 shadow-sm space-y-6 max-w-2xl">
            <h2 className="text-base font-semibold text-stone-900 border-b pb-3">
              Account Information
            </h2>

            <div className="space-y-4">
              <div>
                <span className="text-xs text-stone-600 uppercase tracking-wider block">
                  Account Name
                </span>
                <span className="text-sm font-medium text-stone-800">
                  {user?.name || 'Customer (Name not set)'}
                </span>
              </div>

              <div>
                <span className="text-xs text-stone-600 uppercase tracking-wider block">
                  Email Address
                </span>
                <span className="text-sm font-medium text-stone-800">
                  {user?.email || 'Not provided'}
                </span>
              </div>

              <div>
                <span className="text-xs text-stone-600 uppercase tracking-wider block">
                  Phone Number
                </span>
                <span className="text-sm font-medium text-stone-800">
                  {user?.phone || 'Not provided'}
                </span>
              </div>

              <div>
                <span className="text-xs text-stone-600 uppercase tracking-wider block">
                  Account Role
                </span>
                <span className="text-xs font-semibold px-2 py-0.5 rounded bg-brand-cream text-brand-maroon inline-block mt-0.5">
                  {user?.role || 'CUSTOMER'}
                </span>
              </div>

              <div>
                <span className="text-xs text-stone-600 uppercase tracking-wider block">
                  Member Since
                </span>
                <span className="text-sm text-stone-600">
                  {user?.createdAt
                    ? formatIndianDate(user.createdAt, {
                        year: 'numeric',
                        month: 'long',
                        day: 'numeric',
                      })
                    : 'Recently Joined'}
                </span>
              </div>

              <div className="pt-4 border-t border-stone-200 space-y-2">
                <span className="text-xs text-stone-600 uppercase tracking-wider block">
                  Communication Preferences
                </span>
                <label className="flex items-start gap-3 cursor-pointer p-3 rounded-xl border border-stone-200 bg-brand-ivory">
                  <input
                    type="checkbox"
                    data-testid="whatsapp-opt-out-toggle"
                    disabled={savingPrefs}
                    aria-busy={savingPrefs}
                    checked={!whatsappOptedOut}
                    onChange={async (e) => {
                      if (savingPrefs) return;
                      const nextOptOut = !e.target.checked;
                      setSavingPrefs(true);
                      setPrefMessage(null);
                      try {
                        const res = await fetch('/api/customer/preferences', {
                          method: 'PATCH',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ whatsappOptedOut: nextOptOut }),
                        });
                        if (res.ok) {
                          setWhatsappOptedOut(nextOptOut);
                          setPrefMessage(
                            nextOptOut
                              ? 'WhatsApp automated updates paused. Essential tracking remains on your order page.'
                              : 'WhatsApp order & dispatch updates enabled.'
                          );
                        }
                      } finally {
                        setSavingPrefs(false);
                      }
                    }}
                    className="mt-0.5 rounded border-stone-300 text-brand-maroon focus:ring-brand-maroon"
                  />
                  <div className="text-xs space-y-0.5">
                    <span className="font-semibold text-stone-900 block">
                      Receive WhatsApp order &amp; delivery updates
                    </span>
                    <span className="text-stone-600 block">
                      Uncheck to opt out of automated WhatsApp messages while keeping live web order tracking.
                    </span>
                  </div>
                </label>
                {prefMessage && (
                  <p data-testid="whatsapp-pref-feedback" className="text-xs text-emerald-800 font-medium">
                    {prefMessage}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </AccountShell>
  );
}
