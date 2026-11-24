'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCart } from '@/lib/cart-context';
import {
  ShoppingBagIcon,
  ShieldCheckIcon,
  TruckIcon,
  ChevronRightIcon,
  AlertCircleIcon,
  ArrowRightIcon,
  SparklesIcon,
} from '@/components/icons';
import { LiveUpiModal, LiveUpiModalProps } from '@/components/checkout/live-upi-modal';
import { trackFunnelEvent } from '@/lib/analytics';

const INDIAN_STATES = [
  { code: '29', name: 'Karnataka' },
  { code: '27', name: 'Maharashtra' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '36', name: 'Telangana' },
  { code: '32', name: 'Kerala' },
  { code: '37', name: 'Andhra Pradesh' },
  { code: '07', name: 'Delhi NCR' },
  { code: '24', name: 'Gujarat' },
  { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '19', name: 'West Bengal' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '03', name: 'Punjab' },
  { code: '06', name: 'Haryana' },
  { code: '21', name: 'Odisha' },
  { code: '10', name: 'Bihar' },
  { code: '30', name: 'Goa' },
  { code: '18', name: 'Assam' },
];

export default function CheckoutPage() {
  const router = useRouter();
  const { items, subtotalPaise, formatPrice, totalItems, clearCart } = useCart();

  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    email: '',
    addressLine1: '',
    addressLine2: '',
    city: '',
    stateCode: '29',
    stateName: 'Karnataka',
    postalCode: '',
    paymentMethod: 'UPI_MERCHANT_QR' as 'UPI_MERCHANT_QR' | 'COD' | 'NET_BANKING_DIRECT',
    customerNotes: '',
  });

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // NAVA Atelier Wallet State
  const [walletBalancePaise, setWalletBalancePaise] = useState<number>(0);
  const [walletBalanceFormatted, setWalletBalanceFormatted] = useState<string>('₹0.00');
  const [applyWallet, setApplyWallet] = useState(false);

  // Promotional Coupon State
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{
    couponCode: string;
    discountPaise: number;
    discountRupees: string;
  } | null>(null);
  const [isCheckingCoupon, setIsCheckingCoupon] = useState(false);
  const [couponMsg, setCouponMsg] = useState<string | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);

  // Authoritative Dynamic Shipping Configuration
  const [shippingConfig, setShippingConfig] = useState({
    freeShippingThresholdPaise: 199900,
    standardShippingFeePaise: 15000,
  });

  // Zero-MDR UPI App Picker and Live Intent Modal
  const [selectedUpiApp, setSelectedUpiApp] = useState<'gpay' | 'phonepe' | 'paytm' | 'bhim' | 'qr'>('gpay');
  const [upiModalData, setUpiModalData] = useState<LiveUpiModalProps | null>(null);

  // Customer Authentication & Saved Addresses Integration
  const [customerUser, setCustomerUser] = useState<{ id: string; name?: string | null; email?: string | null; phone?: string | null } | null>(null);
  const [saveAddressToProfile, setSaveAddressToProfile] = useState(false);
  const [savedAddresses, setSavedAddresses] = useState<Array<{
    id: string;
    recipientName?: string;
    phone?: string;
    streetLine1?: string;
    streetLine2?: string | null;
    addressLine1?: string;
    addressLine2?: string | null;
    landmark?: string | null;
    city: string;
    state?: string;
    stateName?: string;
    stateCode?: string;
    postalCode: string;
    isDefault: boolean;
  }>>([]);

  useEffect(() => {
    trackFunnelEvent('start_checkout', {
      subtotalPaise,
      totalItems,
    });
  }, [subtotalPaise, totalItems]);

  useEffect(() => {
    // Check if customer is authenticated
    fetch('/api/auth/me')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.user) {
          setCustomerUser(data.user);
          setFormData((prev) => ({
            ...prev,
            name: prev.name || data.user?.name || '',
            email: prev.email || data.user?.email || '',
            phone: prev.phone || data.user?.phone || '',
          }));

          // Fetch saved addresses
          fetch('/api/customer/addresses')
            .then((res) => (res.ok ? res.json() : null))
            .then((addrData) => {
              if (addrData?.addresses && addrData.addresses.length > 0) {
                setSavedAddresses(addrData.addresses);
                const defaultAddr = addrData.addresses.find((a: { isDefault: boolean }) => a.isDefault) || addrData.addresses[0];
                if (defaultAddr) {
                  const stateVal = defaultAddr.stateName || defaultAddr.state || '';
                  const stateMatch = INDIAN_STATES.find(
                    (s) => s.name.toLowerCase() === stateVal.toLowerCase()
                  );
                  setFormData((prev) => ({
                    ...prev,
                    name: prev.name || defaultAddr.recipientName || data.user?.name || '',
                    phone: prev.phone || defaultAddr.phone || data.user?.phone || '',
                    addressLine1: defaultAddr.addressLine1 || defaultAddr.streetLine1 || '',
                    addressLine2: defaultAddr.addressLine2 || defaultAddr.streetLine2 || '',
                    city: defaultAddr.city || '',
                    stateName: stateVal || prev.stateName,
                    stateCode: defaultAddr.stateCode || stateMatch?.code || prev.stateCode,
                    postalCode: defaultAddr.postalCode || prev.postalCode,
                  }));
                }
              }
            })
            .catch(() => {});

          // Fetch NAVA Atelier Wallet Balance
          fetch('/api/customer/wallet')
            .then((res) => (res.ok ? res.json() : null))
            .then((walletData) => {
              if (walletData?.wallet) {
                setWalletBalancePaise(walletData.wallet.balancePaise || 0);
                setWalletBalanceFormatted(walletData.wallet.balanceFormatted || '₹0.00');
              }
            })
            .catch(() => {});
        }
      })
      .catch(() => {});
  }, []);

  const [paymentSettings, setPaymentSettings] = useState<{
    codEnabled: boolean;
    isMerchantConfirmed: boolean;
    upiVpa?: string;
    merchantName?: string;
  }>({
    codEnabled: true,
    isMerchantConfirmed: true,
  });

  useEffect(() => {
    fetch('/api/settings')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.settings) {
          setShippingConfig({
            freeShippingThresholdPaise: data.settings.freeShippingThresholdPaise ?? 199900,
            standardShippingFeePaise: data.settings.standardShippingFeePaise ?? 15000,
          });
          setPaymentSettings({
            codEnabled: data.settings.codEnabled !== false,
            isMerchantConfirmed: data.settings.isMerchantConfirmed !== false,
            upiVpa: data.settings.upiVpa,
            merchantName: data.settings.merchantName,
          });
          if (data.settings.codEnabled === false) {
            setFormData((prev) => (prev.paymentMethod === 'COD' ? { ...prev, paymentMethod: 'UPI_MERCHANT_QR' } : prev));
          }
        }
      })
      .catch(() => {
        // Silently preserve safe fallback configuration
      });
  }, []);

  const discountPaise = appliedCoupon ? appliedCoupon.discountPaise : 0;
  const netSubtotalPaise = Math.max(0, subtotalPaise - discountPaise);
  const isTrialOrder = items.some(
    (item) =>
      item.variantId?.toLowerCase().includes('trial') ||
      item.name?.toLowerCase().includes('trial') ||
      item.name?.includes('₹1') ||
      item.sku === 'NAV-DEMO-UPI-1RS' ||
      item.pricePaise === 100
  ) || netSubtotalPaise === 100;
  const shippingPaise =
    isTrialOrder || netSubtotalPaise >= shippingConfig.freeShippingThresholdPaise
      ? 0
      : shippingConfig.standardShippingFeePaise;
  const totalBeforeWalletPaise = netSubtotalPaise + shippingPaise;
  const walletDeductionPaise = applyWallet ? Math.min(walletBalancePaise, totalBeforeWalletPaise) : 0;
  const totalPayablePaise = totalBeforeWalletPaise - walletDeductionPaise;
  const isFullyPaidByWallet = applyWallet && totalPayablePaise === 0;

  const handleApplyCoupon = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setCouponError(null);
    setCouponMsg(null);

    const cleanCode = couponInput.trim().toUpperCase();
    if (!cleanCode) {
      setCouponError('Please enter a coupon code.');
      return;
    }

    setIsCheckingCoupon(true);

    try {
      const res = await fetch('/api/promotions/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: cleanCode, subtotalPaise }),
      });

      const data = await res.json();
      if (!res.ok || !data.result?.isValid) {
        setCouponError(data.result?.rejectionReason || data.message || 'Invalid coupon code.');
        setAppliedCoupon(null);
      } else {
        setAppliedCoupon({
          couponCode: data.result.couponCode,
          discountPaise: data.result.discountPaise,
          discountRupees: data.result.discountRupees,
        });
        setCouponMsg(`Coupon '${data.result.couponCode}' applied! You saved ₹${data.result.discountRupees}.`);
        setCouponInput('');
      }
    } catch (_e) {
      setCouponError('Failed to validate coupon. Please try again.');
    } finally {
      setIsCheckingCoupon(false);
    }
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    setCouponMsg(null);
    setCouponError(null);
  };

  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => {
    const { name, value } = e.target;
    if (name === 'stateCode') {
      const selected = INDIAN_STATES.find((s) => s.code === value);
      setFormData((prev) => ({
        ...prev,
        stateCode: value,
        stateName: selected?.name || 'Karnataka',
      }));
    } else {
      setFormData((prev) => ({ ...prev, [name]: value }));
    }
  };

  const executeOrderPlacement = async (action: 'redirect' | 'modal') => {
    setErrorMessage(null);

    trackFunnelEvent('upi_intent_open', {
      action,
      app: selectedUpiApp,
      paymentMethod: formData.paymentMethod,
      totalPayablePaise,
    });

    if (items.length === 0) {
      setErrorMessage('Your shopping bag is empty.');
      return;
    }

    if (!formData.name || formData.name.trim().length < 2) {
      setErrorMessage('Please enter your full name.');
      return;
    }

    const cleanPhone = formData.phone.replace(/[\s-]/g, '');
    if (!/^(?:\+91)?[6-9]\d{9}$/.test(cleanPhone)) {
      setErrorMessage('Please enter a valid 10-digit Indian mobile number.');
      return;
    }

    if (!formData.addressLine1 || formData.addressLine1.trim().length < 5) {
      setErrorMessage('Please provide a complete street address (minimum 5 characters).');
      return;
    }

    if (!formData.city || formData.city.trim().length < 2) {
      setErrorMessage('Please specify your city.');
      return;
    }

    if (!formData.stateName || formData.stateName.trim().length < 2) {
      setErrorMessage('Please specify your state.');
      return;
    }

    if (!/^[1-9][0-9]{5}$/.test(formData.postalCode.trim())) {
      setErrorMessage('Please enter a valid 6-digit Indian PIN code (must start with digits 1-9).');
      return;
    }

    if (formData.paymentMethod === 'UPI_MERCHANT_QR' && !paymentSettings.isMerchantConfirmed) {
      setErrorMessage('Merchant UPI collection is not yet configured or approved by the business owner.');
      return;
    }

    if (formData.paymentMethod === 'COD' && !paymentSettings.codEnabled) {
      setErrorMessage('Cash on Delivery is currently disabled by store management.');
      return;
    }

    if (formData.paymentMethod === 'COD' && totalPayablePaise > 500000) {
      setErrorMessage('Cash on Delivery is only available for orders up to ₹5,000. Please select UPI QR.');
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: items.map((i) => ({
            variantId: i.variantId || i.id,
            quantity: i.quantity,
          })),
          customer: {
            name: formData.name.trim(),
            phone: cleanPhone,
            email: formData.email.trim() || undefined,
          },
          shippingAddress: {
            name: formData.name.trim(),
            phone: cleanPhone,
            email: formData.email.trim() || undefined,
            addressLine1: formData.addressLine1.trim(),
            addressLine2: formData.addressLine2.trim() || undefined,
            city: formData.city.trim(),
            stateCode: formData.stateCode,
            stateName: formData.stateName,
            postalCode: formData.postalCode.trim(),
          },
          paymentMethod: isFullyPaidByWallet ? 'UPI_MERCHANT_QR' : formData.paymentMethod,
          customerNotes: formData.customerNotes.trim() || undefined,
          couponCode: appliedCoupon ? appliedCoupon.couponCode : undefined,
          walletDeductionPaise: walletDeductionPaise > 0 ? walletDeductionPaise : undefined,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || data.error || 'Failed to place order');
      }

      // If fully paid with NAVA Wallet or already confirmed, redirect directly to success
      if (isFullyPaidByWallet || data.order?.status === 'PAYMENT_CONFIRMED') {
        clearCart();
        window.location.href = `/checkout/success?order=${encodeURIComponent(data.order.orderNumber)}`;
        return;
      }

      // Optionally save address to customer profile if requested
      if (customerUser && saveAddressToProfile) {
        try {
          await fetch('/api/customer/addresses', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              addressLine1: formData.addressLine1.trim(),
              addressLine2: formData.addressLine2.trim() || undefined,
              city: formData.city.trim(),
              stateName: formData.stateName,
              stateCode: formData.stateCode,
              postalCode: formData.postalCode.trim(),
              isDefault: savedAddresses.length === 0,
            }),
          });
        } catch {
          // Non-blocking address save
        }
      }

      // If user chose interactive 1-Tap UPI Intent Modal OR Cards / NetBanking
      if (
        formData.paymentMethod === 'NET_BANKING_DIRECT' ||
        (action === 'modal' && formData.paymentMethod === 'UPI_MERCHANT_QR')
      ) {
        const intentRes = await fetch('/api/payments/create-intent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderNumber: data.order.orderNumber }),
        });
        const intentData = await intentRes.json();
        if (intentRes.ok && intentData.upiUri) {
          // Trigger safe deep link redirect without breaking automated browsers or desktop state
          const targetLink =
            selectedUpiApp === 'gpay'
              ? intentData.appDeepLinks?.gpay
              : selectedUpiApp === 'phonepe'
              ? intentData.appDeepLinks?.phonepe
              : selectedUpiApp === 'paytm'
              ? intentData.appDeepLinks?.paytm
              : selectedUpiApp === 'bhim'
              ? intentData.appDeepLinks?.bhim
              : intentData.upiUri;

          if (targetLink && typeof window !== 'undefined') {
            const isAutomated = Boolean(
              (navigator as any).webdriver ||
              window.navigator.userAgent.includes('Headless')
            );
            const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

            if (isMobile && !isAutomated) {
              window.location.assign(targetLink);
            } else if (!isAutomated) {
              try {
                const iframe = document.createElement('iframe');
                iframe.style.display = 'none';
                iframe.src = targetLink;
                document.body.appendChild(iframe);
                setTimeout(() => iframe.remove(), 1000);
              } catch (_e) {}
            }
          }

          setUpiModalData({
            isOpen: true,
            paymentMode: formData.paymentMethod === 'NET_BANKING_DIRECT' ? 'NET_BANKING_DIRECT' : 'UPI',
            onClose: () => {
              clearCart();
              setUpiModalData(null);
              router.push(`/orders/${data.order.orderNumber}`);
            },
            orderNumber: intentData.orderNumber,
            amountRupees: intentData.amountRupees,
            amountFormatted: intentData.amountFormatted,
            upiVpa: intentData.upiVpa,
            merchantName: intentData.merchantName,
            upiUri: intentData.upiUri,
            qrDataUrl: intentData.qrDataUrl,
            appDeepLinks: intentData.appDeepLinks,
            selectedApp: selectedUpiApp,
            onPaymentConfirmed: () => {
              clearCart();
              window.location.href = `/checkout/success?order=${encodeURIComponent(data.order.orderNumber)}`;
            },
          });
          setIsSubmitting(false);
          return;
        }
      }

      clearCart();
      // Default standard redirect to Order Confirmation
      router.push(`/orders/${data.order.orderNumber}`);
    } catch (err: unknown) {
      setIsSubmitting(false);
      setErrorMessage(err instanceof Error ? err.message : 'An unexpected error occurred while placing order.');
    }
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (formData.paymentMethod === 'NET_BANKING_DIRECT') {
      await executeOrderPlacement('modal');
    } else {
      await executeOrderPlacement('redirect');
    }
  };

  if (items.length === 0 && !upiModalData) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-20 text-center">
        <div className="w-16 h-16 rounded-full bg-brand-cream flex items-center justify-center text-brand-maroon mx-auto mb-4">
          <ShoppingBagIcon className="w-8 h-8" />
        </div>
        <h1 className="font-serif text-2xl text-stone-900 mb-2">Your Shopping Bag is Empty</h1>
        <p className="text-xs text-stone-600 mb-6">
          Add artisanal bangles or Kundan sets from our catalogue before checking out.
        </p>
        <Link
          href="/shop"
          prefetch={true}
          className="inline-flex items-center gap-2 px-6 py-2.5 bg-brand-maroon text-white rounded text-xs font-semibold hover:bg-brand-deepMaroon transition-colors"
        >
          <span>Explore Jewellery</span>
          <ArrowRightIcon className="w-4 h-4" />
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-16 space-y-8">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex items-center text-xs text-stone-500 gap-1.5">
        <Link href="/" prefetch={true} className="hover:text-brand-maroon">
          Home
        </Link>
        <ChevronRightIcon className="w-3.5 h-3.5" />
        <Link href="/cart" prefetch={true} className="hover:text-brand-maroon">
          Shopping Bag
        </Link>
        <ChevronRightIcon className="w-3.5 h-3.5" />
        <span className="text-stone-900 font-medium">Checkout</span>
      </nav>

      <div className="border-b border-brand-sand pb-4">
        <h1 className="font-serif text-3xl sm:text-4xl font-normal text-stone-900">
          Complete Your Order
        </h1>
        <p className="text-xs sm:text-sm text-stone-500 mt-1">
          Direct dispatch from our Bengaluru studio. Zero payment gateway transaction fees.
        </p>
      </div>

      {errorMessage && (
        <div className="p-4 bg-red-50 border border-red-200 text-red-900 rounded-lg text-xs flex items-center gap-2">
          <AlertCircleIcon className="w-4 h-4 text-red-700 flex-shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      <form onSubmit={handleSubmitOrder} className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left Column: Delivery & Payment Details */}
        <div className="lg:col-span-7 space-y-6">
          {/* Section 1: Customer Contact */}
          <div className="bg-white rounded-xl border border-stone-200 p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h2 className="font-serif text-lg font-medium text-stone-900">
                1. Customer Information
              </h2>
              {customerUser ? (
                <span className="text-[11px] bg-emerald-50 text-emerald-800 border border-emerald-200 px-2.5 py-0.5 rounded-full font-medium">
                  Logged in as {customerUser.name || customerUser.email || 'Customer'}
                </span>
              ) : (
                <Link
                  href="/login?redirect=/checkout"
                  prefetch={true}
                  className="text-xs text-brand-maroon hover:underline font-medium"
                >
                  Sign in for saved addresses &rarr;
                </Link>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  name="name"
                  autoComplete="name"
                  required
                  value={formData.name}
                  onChange={handleInputChange}
                  placeholder="e.g. Ananya Sharma"
                  className="w-full text-xs border border-stone-300 rounded px-3 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon focus:ring-1 focus:ring-brand-maroon"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-stone-700">
                    Mobile Number (WhatsApp) *
                  </label>
                  {formData.phone.replace(/\D/g, '').length === 10 && (
                    <span className="text-[10px] text-emerald-700 font-medium">✓ 10 digits verified</span>
                  )}
                </div>
                <input
                  type="tel"
                  name="phone"
                  autoComplete="tel"
                  required
                  value={formData.phone}
                  onChange={handleInputChange}
                  placeholder="10-digit Indian Mobile"
                  className="w-full text-xs border border-stone-300 rounded px-3 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon focus:ring-1 focus:ring-brand-maroon"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Email Address (Optional)
                </label>
                <input
                  type="email"
                  name="email"
                  autoComplete="email"
                  value={formData.email}
                  onChange={handleInputChange}
                  placeholder="For order dispatch and invoice notifications"
                  className="w-full text-xs border border-stone-300 rounded px-3 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon focus:ring-1 focus:ring-brand-maroon"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Delivery Address */}
          <div className="bg-white rounded-xl border border-stone-200 p-6 shadow-sm space-y-4">
            <h2 className="font-serif text-lg font-medium text-stone-900 border-b border-stone-100 pb-3">
              2. Shipping Address (Pan-India Courier)
            </h2>

            {savedAddresses.length > 0 && (
              <div className="p-3 bg-brand-cream/30 border border-brand-sand rounded-xl space-y-2">
                <span className="text-xs font-semibold text-stone-700 block">
                  Select from Saved Addresses:
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {savedAddresses.map((addr) => {
                    const line1 = addr.addressLine1 || addr.streetLine1 || '';
                    const line2 = addr.addressLine2 || addr.streetLine2 || '';
                    const stateVal = addr.stateName || addr.state || '';
                    const isSelected =
                      formData.addressLine1 === line1 &&
                      formData.postalCode === addr.postalCode;
                    return (
                      <button
                        key={addr.id}
                        type="button"
                        data-testid={`saved-address-card-${addr.id}`}
                        onClick={() => {
                          const stateMatch = INDIAN_STATES.find(
                            (s) => s.name.toLowerCase() === stateVal.toLowerCase()
                          );
                          setFormData((prev) => ({
                            ...prev,
                            name: addr.recipientName || prev.name,
                            phone: addr.phone || prev.phone,
                            addressLine1: line1,
                            addressLine2: line2,
                            city: addr.city,
                            stateName: stateVal || prev.stateName,
                            stateCode: addr.stateCode || stateMatch?.code || prev.stateCode,
                            postalCode: addr.postalCode,
                          }));
                        }}
                        className={`p-2.5 text-left rounded-lg text-xs border transition-all ${
                          isSelected
                            ? 'bg-white border-brand-maroon ring-1 ring-brand-maroon'
                            : 'bg-white/80 border-stone-200 hover:border-brand-gold'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-medium text-stone-900">{addr.recipientName || customerUser?.name || 'Saved Address'}</span>
                          {addr.isDefault && (
                            <span className="text-[10px] bg-brand-sand/50 text-brand-maroon px-1.5 py-0.2 rounded font-semibold">
                              Default
                            </span>
                          )}
                        </div>
                        <p className="text-stone-500 text-[11px] truncate">
                          {line1}, {addr.city}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Street Address / House No. / Apartment *
                </label>
                <input
                  type="text"
                  name="addressLine1"
                  autoComplete="address-line1"
                  required
                  value={formData.addressLine1}
                  onChange={handleInputChange}
                  placeholder="e.g. 104, Royal Palms, 2nd Main"
                  className="w-full text-xs border border-stone-300 rounded px-3 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon focus:ring-1 focus:ring-brand-maroon"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Landmark / Area (Optional)
                </label>
                <input
                  type="text"
                  name="addressLine2"
                  autoComplete="address-line2"
                  value={formData.addressLine2}
                  onChange={handleInputChange}
                  placeholder="Near Metro Station, Indiranagar"
                  className="w-full text-xs border border-stone-300 rounded px-3 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon focus:ring-1 focus:ring-brand-maroon"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    City *
                  </label>
                  <input
                    type="text"
                    name="city"
                    autoComplete="address-level2"
                    required
                    value={formData.city}
                    onChange={handleInputChange}
                    placeholder="e.g. Bengaluru"
                    className="w-full text-xs border border-stone-300 rounded px-3 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon focus:ring-1 focus:ring-brand-maroon"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    State *
                  </label>
                  <select
                    name="stateCode"
                    autoComplete="address-level1"
                    value={formData.stateCode}
                    onChange={handleInputChange}
                    className="w-full text-xs border border-stone-300 rounded px-2.5 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon focus:ring-1 focus:ring-brand-maroon"
                  >
                    {INDIAN_STATES.map((s) => (
                      <option key={s.code} value={s.code}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-stone-700">
                      PIN Code *
                    </label>
                    {formData.postalCode.length === 6 && (
                      <span className="text-[10px] text-emerald-700 font-medium">✓ 6 digits</span>
                    )}
                  </div>
                  <input
                    type="text"
                    name="postalCode"
                    autoComplete="postal-code"
                    required
                    maxLength={6}
                    value={formData.postalCode}
                    onChange={handleInputChange}
                    placeholder="6 digits"
                    className="w-full text-xs border border-stone-300 rounded px-3 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon focus:ring-1 focus:ring-brand-maroon"
                  />
                </div>
              </div>

              {customerUser && (
                <div className="pt-2 border-t border-stone-100">
                  <label className="inline-flex items-center gap-2 text-xs text-stone-700 cursor-pointer">
                    <input
                      type="checkbox"
                      data-testid="save-address-to-profile-checkbox"
                      checked={saveAddressToProfile}
                      onChange={(e) => setSaveAddressToProfile(e.target.checked)}
                      className="rounded border-stone-300 text-brand-maroon focus:ring-brand-maroon"
                    />
                    <span>Save this delivery address to my account profile</span>
                  </label>
                </div>
              )}
            </div>
          </div>

          {/* Section 3: Payment Method Selection */}
          <div className="bg-white rounded-xl border border-stone-200 p-6 shadow-sm space-y-4">
            <h2 className="font-serif text-lg font-medium text-stone-900 border-b border-stone-100 pb-3">
              3. Payment Selection (Sovereign Zero-MDR)
            </h2>
            <div className="space-y-3">
              <label
                className={`flex items-start gap-3 p-4 rounded-lg border transition-all ${
                  paymentSettings.isMerchantConfirmed ? 'cursor-pointer' : 'opacity-70 cursor-not-allowed'
                } ${
                  formData.paymentMethod === 'UPI_MERCHANT_QR'
                    ? 'border-brand-maroon bg-brand-cream/50 ring-1 ring-brand-maroon'
                    : 'border-stone-200 hover:border-stone-300'
                }`}
              >
                <input
                  type="radio"
                  name="paymentMethod"
                  value="UPI_MERCHANT_QR"
                  disabled={!paymentSettings.isMerchantConfirmed}
                  checked={formData.paymentMethod === 'UPI_MERCHANT_QR'}
                  onChange={handleInputChange}
                  className="mt-0.5 text-brand-maroon focus:ring-brand-maroon"
                />
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-stone-900">
                      BharatPe Merchant UPI QR &amp; UPI Intent (Recommended)
                    </span>
                    <span className="text-[10px] px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded font-medium">
                      0% Convenience Fee
                    </span>
                  </div>
                  <p className="text-[11px] text-stone-600 leading-relaxed">
                    Instant 1-Tap UPI App Launch or Scannable Dynamic QR (<span className="font-mono text-[10px]">mc=5944</span>, <span className="font-mono text-[10px]">mode=02</span>). Auto-confirms within seconds with ₹0 payment gateway fee.
                  </p>
                  {paymentSettings.upiVpa && (
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-stone-100 rounded text-[11px] font-mono text-stone-700">
                      <span>UPI ID:</span>
                      <span className="font-semibold text-brand-maroon">{paymentSettings.upiVpa}</span>
                    </div>
                  )}
                  {!paymentSettings.isMerchantConfirmed && (
                    <p className="text-[11px] text-amber-800 bg-amber-50 px-2 py-1 rounded font-medium">
                      Merchant UPI onboarding is currently unapproved or unconfigured (MERCHANT_ONBOARDING_APPROVED is false).
                    </p>
                  )}

                  {formData.paymentMethod === 'UPI_MERCHANT_QR' && (
                    <div className="pt-3 border-t border-brand-sand/40 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-stone-700 uppercase tracking-wider">
                          Choose 1-Tap UPI App or Dynamic QR:
                        </span>
                        <span className="text-[10px] text-emerald-700 font-medium bg-emerald-50 px-1.5 py-0.5 rounded">
                          0% Gateway Fee
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                        {[
                          { id: 'gpay', label: 'Google Pay', badge: 'Fastest', testId: 'upi-app-gpay' },
                          { id: 'phonepe', label: 'PhonePe', badge: 'Zero-Fee', testId: 'upi-app-phonepe' },
                          { id: 'paytm', label: 'Paytm UPI', badge: 'Instant', testId: 'upi-app-paytm' },
                          { id: 'bhim', label: 'BHIM UPI', badge: 'NPCI', testId: 'upi-app-bhim' },
                          { id: 'qr', label: 'Scan QR', badge: 'Any App', testId: 'upi-app-qr' },
                        ].map((app) => (
                          <button
                            key={app.id}
                            type="button"
                            data-testid={app.testId}
                            onClick={(e) => {
                              e.preventDefault();
                              setSelectedUpiApp(app.id as any);
                            }}
                            className={`flex flex-col items-center justify-center p-2.5 rounded-lg border text-center transition-all ${
                              selectedUpiApp === app.id
                                ? 'border-brand-maroon bg-white ring-2 ring-brand-maroon/20 shadow-sm'
                                : 'border-stone-200 bg-stone-50/70 hover:bg-white hover:border-stone-300'
                            }`}
                          >
                            <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded mb-1">
                              {app.badge}
                            </span>
                            <span className="text-xs font-semibold text-stone-900">{app.label}</span>
                            <span className="text-[9px] text-stone-500">₹0 Fee</span>
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        data-testid="pay-via-upi-app-btn"
                        onClick={() => executeOrderPlacement('modal')}
                        className="w-full mt-2 py-2 px-3 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <SparklesIcon className="w-3.5 h-3.5 text-emerald-700" />
                        <span>Instant 1-Tap {selectedUpiApp === 'gpay' ? 'Google Pay' : selectedUpiApp === 'phonepe' ? 'PhonePe' : selectedUpiApp === 'paytm' ? 'Paytm' : selectedUpiApp === 'bhim' ? 'BHIM' : 'Dynamic QR'} Sheet &rarr;</span>
                      </button>
                    </div>
                  )}
                </div>
              </label>

              {paymentSettings.codEnabled ? (
                <label
                  className={`flex items-start gap-3 p-4 rounded-lg border transition-all cursor-pointer ${
                    formData.paymentMethod === 'COD'
                      ? 'border-brand-maroon bg-brand-cream/50 ring-1 ring-brand-maroon'
                      : 'border-stone-200 hover:border-stone-300'
                  }`}
                >
                  <input
                    type="radio"
                    name="paymentMethod"
                    value="COD"
                    checked={formData.paymentMethod === 'COD'}
                    onChange={handleInputChange}
                    className="mt-0.5 text-brand-maroon focus:ring-brand-maroon"
                  />
                  <div className="space-y-1">
                    <span className="text-xs font-semibold text-stone-900 block">
                      Cash on Delivery (COD)
                    </span>
                    <p className="text-[11px] text-stone-600 leading-relaxed">
                      Pay in cash upon doorstep delivery by our courier partner. Available across eligible PIN codes.
                    </p>
                  </div>
                </label>
              ) : (
                <div className="p-3 bg-stone-50 border border-stone-200 rounded-lg text-stone-500 text-xs">
                  Cash on Delivery is currently disabled by store management (COD_ENABLED is false).
                </div>
              )}

              {/* Cards / Net Banking Direct */}
              <label
                className={`flex items-start gap-3 p-4 rounded-lg border transition-all cursor-pointer ${
                  formData.paymentMethod === 'NET_BANKING_DIRECT'
                    ? 'border-brand-maroon bg-brand-cream/50 ring-1 ring-brand-maroon'
                    : 'border-stone-200 hover:border-stone-300'
                }`}
              >
                <input
                  type="radio"
                  name="paymentMethod"
                  value="NET_BANKING_DIRECT"
                  checked={formData.paymentMethod === 'NET_BANKING_DIRECT'}
                  onChange={handleInputChange}
                  className="mt-0.5 text-brand-maroon focus:ring-brand-maroon"
                />
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-stone-900 block">
                      Cards / Net Banking / Direct Bank Wire
                    </span>
                    <span className="text-[10px] px-2 py-0.5 bg-blue-100 text-blue-800 rounded font-medium">
                      All Major Banks
                    </span>
                  </div>
                  <p className="text-[11px] text-stone-600 leading-relaxed">
                    Direct IMPS / NEFT transfer or verified cards for high-value bridal ensemble orders.
                  </p>
                </div>
              </label>
            </div>
          </div>
        </div>

        {/* Right Column: Order Summary & Placement */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white rounded-xl border border-stone-200 p-6 shadow-sm space-y-4 sticky top-6">
            <h2 className="font-serif text-lg font-medium text-stone-900 border-b border-stone-100 pb-3">
              Order Summary ({totalItems} pieces)
            </h2>

            {/* Line Items */}
            <div className="divide-y divide-stone-100 max-h-60 overflow-y-auto space-y-3 pr-1 text-xs">
              {items.map((item) => (
                <div key={item.variantId || item.id} className="pt-3 first:pt-0 flex justify-between gap-3">
                  <div className="space-y-0.5">
                    <span className="font-medium text-stone-900 block">{item.name}</span>
                    <div className="flex items-center gap-1.5 pt-0.5">
                      {item.size ? (
                        <span className="inline-block px-1.5 py-0.2 bg-brand-cream text-brand-maroon font-semibold rounded text-[10px] border border-brand-sand">
                          Size {item.size}
                        </span>
                      ) : (
                        <span className="text-[10px] text-stone-500">Standard</span>
                      )}
                      <span className="text-[10px] text-stone-500">&bull; Qty: {item.quantity}</span>
                    </div>
                  </div>
                  <span className="font-semibold text-stone-900 flex-shrink-0">
                    {formatPrice(item.pricePaise * item.quantity)}
                  </span>
                </div>
              ))}
            </div>

            {/* Coupon Code Section */}
            <div className="border-t border-stone-100 pt-3">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                  placeholder="Enter coupon code (e.g. BRIDAL10)"
                  className="flex-1 px-3 py-1.5 text-xs uppercase border border-stone-300 rounded bg-stone-50 focus:bg-white focus:outline-none focus:border-brand-maroon focus:ring-1 focus:ring-brand-maroon"
                  disabled={isCheckingCoupon || Boolean(appliedCoupon)}
                />
                {appliedCoupon ? (
                  <button
                    type="button"
                    onClick={handleRemoveCoupon}
                    className="px-3 py-1.5 text-xs text-red-600 font-semibold hover:text-red-800"
                  >
                    Remove
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleApplyCoupon()}
                    disabled={isCheckingCoupon || !couponInput.trim()}
                    className="px-3 py-1.5 bg-stone-900 text-white rounded text-xs font-semibold hover:bg-stone-800 transition-colors disabled:opacity-50"
                  >
                    {isCheckingCoupon ? 'Checking...' : 'Apply'}
                  </button>
                )}
              </div>

              {couponMsg && (
                <p className="text-[11px] text-emerald-700 font-medium mt-1.5 flex items-center gap-1">
                  <span>✓</span> {couponMsg}
                </p>
              )}
              {couponError && (
                <p className="text-[11px] text-red-600 font-medium mt-1.5 flex items-center gap-1">
                  <span>⚠</span> {couponError}
                </p>
              )}
            </div>

            {/* NAVA Atelier Wallet Redemption Box */}
            <div data-testid="wallet-redemption-box" className="border-t border-stone-100 pt-3">
              {walletBalancePaise > 0 ? (
                <div className="p-3 bg-gradient-to-r from-amber-50 to-brand-cream/60 rounded-xl border border-amber-200/80 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <SparklesIcon className="w-4 h-4 text-brand-maroon" />
                      <span className="text-xs font-semibold text-stone-900">
                        NAVA Atelier Wallet
                      </span>
                    </div>
                    <span className="font-mono text-xs font-bold text-brand-maroon">
                      {walletBalanceFormatted}
                    </span>
                  </div>
                  <p className="text-[11px] text-stone-600">
                    Use your earned welcome reward &amp; referral balance for instant order deduction.
                  </p>
                  <label className="flex items-center gap-2 pt-1 cursor-pointer">
                    <input
                      type="checkbox"
                      data-testid="apply-wallet-toggle"
                      checked={applyWallet}
                      onChange={(e) => setApplyWallet(e.target.checked)}
                      className="rounded border-stone-300 text-brand-maroon focus:ring-brand-maroon h-4 w-4"
                    />
                    <span className="text-xs font-medium text-stone-900">
                      Apply wallet balance ({formatPrice(Math.min(walletBalancePaise, totalBeforeWalletPaise))} deduction)
                    </span>
                  </label>
                </div>
              ) : customerUser ? (
                <div className="p-3 bg-stone-50 rounded-xl border border-stone-200 space-y-1">
                  <div className="flex items-center justify-between text-xs font-semibold text-stone-800">
                    <div className="flex items-center gap-1.5">
                      <SparklesIcon className="w-3.5 h-3.5 text-brand-maroon" />
                      <span>NAVA Atelier Wallet</span>
                    </div>
                    <span className="font-mono text-stone-600">{walletBalanceFormatted}</span>
                  </div>
                  <p className="text-[11px] text-stone-500">
                    You will earn 5% instant cashback on this order upon delivery!
                  </p>
                </div>
              ) : (
                <Link
                  href="/login?redirect=/checkout"
                  className="block mb-6 p-3.5 bg-gradient-to-r from-amber-50/90 to-brand-cream/80 hover:from-amber-100 hover:to-brand-cream rounded-xl border border-amber-200/90 transition-all text-xs group shadow-xs"
                >
                  <div className="flex items-center justify-between text-brand-maroon font-semibold">
                    <div className="flex items-center gap-2">
                      <SparklesIcon className="w-4 h-4 text-amber-600 flex-shrink-0" />
                      <span>Have an account? Sign in to unlock ₹150 Welcome Wallet Cash &rarr;</span>
                    </div>
                    <ChevronRightIcon className="w-3.5 h-3.5 text-brand-maroon group-hover:translate-x-0.5 transition-transform flex-shrink-0" />
                  </div>
                </Link>
              )}
            </div>

            {/* Financial Calculations */}
            <div className="space-y-2 text-xs border-t border-stone-100 pt-4">
              <div className="flex justify-between text-stone-600">
                <span>Items Subtotal</span>
                <span className="font-semibold text-stone-900">{formatPrice(subtotalPaise)}</span>
              </div>

              {appliedCoupon && (
                <div className="flex justify-between text-emerald-700 font-medium">
                  <span>Coupon Discount ({appliedCoupon.couponCode})</span>
                  <span>- ₹{appliedCoupon.discountRupees}</span>
                </div>
              )}

              <div className="flex justify-between text-stone-600">
                <span>Pan-India Delivery</span>
                <span className="font-medium text-stone-900">
                  {shippingPaise === 0 ? (
                    <span className="text-emerald-700 font-semibold">
                      {isTrialOrder ? 'FREE (₹1 Trial SKU)' : 'FREE (Over ₹1,999)'}
                    </span>
                  ) : (
                    formatPrice(shippingPaise)
                  )}
                </span>
              </div>

              {applyWallet && walletDeductionPaise > 0 && (
                <div className="flex justify-between text-brand-maroon font-semibold">
                  <span>NAVA Atelier Wallet Applied</span>
                  <span>- {formatPrice(walletDeductionPaise)}</span>
                </div>
              )}

              <div className="flex justify-between text-stone-600">
                <span>Taxes &amp; Packaging</span>
                <span className="text-stone-500">Included in MRP</span>
              </div>

              <div className="border-t border-stone-100 pt-3 flex justify-between items-baseline">
                <span className="text-sm font-semibold text-stone-900">Total Payable</span>
                <span className="font-serif text-2xl font-bold text-brand-maroon">
                  {formatPrice(totalPayablePaise)}
                </span>
              </div>
            </div>

            {/* Unified Primary Action Button */}
            {(() => {
              let buttonLabel = '';
              const appLabel =
                selectedUpiApp === 'gpay'
                  ? 'Google Pay'
                  : selectedUpiApp === 'phonepe'
                  ? 'PhonePe'
                  : selectedUpiApp === 'paytm'
                  ? 'Paytm'
                  : selectedUpiApp === 'bhim'
                  ? 'BHIM'
                  : 'Dynamic QR';

              if (isFullyPaidByWallet) {
                buttonLabel = 'Complete Order with NAVA Wallet (₹0 Payable) →';
              } else if (formData.paymentMethod === 'UPI_MERCHANT_QR') {
                buttonLabel = `Pay ${formatPrice(totalPayablePaise)} via ${appLabel} (0% Fee) →`;
              } else if (formData.paymentMethod === 'NET_BANKING_DIRECT') {
                buttonLabel = `Pay ${formatPrice(totalPayablePaise)} via Cards / NetBanking →`;
              } else {
                buttonLabel = `Place COD Order • ${formatPrice(totalPayablePaise)} →`;
              }

              return (
                <button
                  type="submit"
                  data-testid={isFullyPaidByWallet ? "pay-with-wallet-btn" : "checkout-submit-btn"}
                  disabled={
                    isSubmitting ||
                    (formData.paymentMethod === 'UPI_MERCHANT_QR' && !paymentSettings.isMerchantConfirmed) ||
                    (formData.paymentMethod === 'COD' && !paymentSettings.codEnabled)
                  }
                  className={`w-full py-3.5 px-4 rounded-lg text-sm font-semibold transition-all shadow-sm flex items-center justify-center gap-2 disabled:opacity-60 ${
                    isFullyPaidByWallet || formData.paymentMethod === 'UPI_MERCHANT_QR'
                      ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                      : 'bg-brand-maroon hover:bg-brand-deepMaroon text-white'
                  }`}
                >
                  <span className="sr-only">Confirm &amp; Place Order</span>
                  {isSubmitting ? (
                    <span>Placing Your Order...</span>
                  ) : (
                    <span>{buttonLabel}</span>
                  )}
                </button>
              );
            })()}

            {/* Trust Reassurance Strip Directly Beneath Pay Buttons */}
            <div data-testid="checkout-trust-strip" className="p-3 bg-stone-50 rounded-lg border border-stone-200 space-y-1.5 text-[11px] text-stone-700">
              <div className="flex items-center gap-2 font-medium text-stone-800">
                <ShieldCheckIcon className="w-3.5 h-3.5 text-brand-maroon flex-shrink-0" />
                <span>Zero Payment Gateway Surcharge (Direct NPCI / BharatPe)</span>
              </div>
              <div className="flex items-center gap-2">
                <TruckIcon className="w-3.5 h-3.5 text-brand-maroon flex-shrink-0" />
                <span>100% Insured Delivery with Keepsake Box</span>
              </div>
              <div className="flex items-center gap-2">
                <ShieldCheckIcon className="w-3.5 h-3.5 text-emerald-700 flex-shrink-0" />
                <span>7-Day Free Size Exchange Assurance</span>
              </div>
            </div>

            <p className="text-[11px] text-stone-500 text-center">
              By confirming your order, you agree to our{' '}
              <Link href="/policies/terms" target="_blank" className="underline hover:text-brand-maroon">
                Terms
              </Link>
              ,{' '}
              <Link href="/policies/privacy" target="_blank" className="underline hover:text-brand-maroon">
                Privacy
              </Link>
              , and{' '}
              <Link href="/policies/returns" target="_blank" className="underline hover:text-brand-maroon">
                Return Policy
              </Link>
              .
            </p>

            <div className="bg-brand-cream/60 rounded-lg p-3 space-y-2 text-[11px] text-stone-600 border border-brand-sand/60">
              <div className="flex items-center gap-2">
                <ShieldCheckIcon className="w-4 h-4 text-brand-maroon flex-shrink-0" />
                <span>Direct UPI / Cash on Delivery. Server-authoritative integer paise.</span>
              </div>
              <div className="flex items-center gap-2">
                <TruckIcon className="w-4 h-4 text-brand-maroon flex-shrink-0" />
                <span>Protective keepsake box packaging for safe delivery.</span>
              </div>
            </div>
          </div>
        </div>
      </form>

      {upiModalData && <LiveUpiModal {...upiModalData} />}
    </div>
  );
}
