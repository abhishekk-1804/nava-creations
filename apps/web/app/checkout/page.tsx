'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import { useCart } from '@/lib/cart-context';
import {
  ShoppingBagIcon,
  ShieldCheckIcon,
  TruckIcon,
  ChevronRightIcon,
  AlertCircleIcon,
  ArrowRightIcon,
  SparklesIcon,
  TrashIcon,
} from '@/components/icons';
import { SafeImage } from '@/components/safe-image';
import { trackFunnelEvent } from '@/lib/analytics';
import { lookupLocalIndianPincode } from '@/lib/pincode-lookup';
import { calculateBulkTierForLine, isValidGstin } from '@/lib/bulk-pricing';
import { readUtmAttribution } from '@/lib/utm-attribution';
import {
  buildUpiPaymentUri,
  normalizeIndianPhoneStrict,
  suggestEmailTypoCorrection,
  type UpiAccountMode,
} from '@nava/domain';

const CHECKOUT_DRAFT_KEY = 'nava_checkout_draft_v1';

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

type FieldErrors = Partial<
  Record<'name' | 'phone' | 'email' | 'postalCode' | 'addressLine1' | 'city' | 'codConfirm', string>
>;

export default function CheckoutPage() {
  const router = useRouter();
  const { items, subtotalPaise, formatPrice, totalItems, removeItem, clearCart } = useCart();

  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    email: '',
    postalCode: '',
    addressLine1: '',
    addressLine2: '',
    landmark: '',
    city: '',
    stateCode: '29',
    stateName: 'Karnataka',
    paymentMethod: 'UPI_MERCHANT_QR' as 'UPI_MERCHANT_QR' | 'COD',
    customerNotes: '',
    giftWrap: false,
    giftMessage: '',
    hidePriceOnPackingSlip: false,
    companyName: '',
    gstin: '',
  });
  const [giftOptionsOpen, setGiftOptionsOpen] = useState(false);
  const [codEligibility, setCodEligibility] = useState<{ eligible: boolean; reason: string | null }>({
    eligible: true,
    reason: null,
  });

  useEffect(() => {
    if (items.length === 0) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch('/api/checkout/cod-eligibility', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            postalCode: formData.postalCode,
            phone: formData.phone,
            payablePaise: subtotalPaise,
            productIds: items.map((item) => item.productId),
          }),
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { eligible: boolean; reason: string | null };
        if (!cancelled) {
          setCodEligibility({ eligible: Boolean(data.eligible), reason: data.reason || null });
          if (!data.eligible && formData.paymentMethod === 'COD') {
            setFormData((prev) => ({ ...prev, paymentMethod: 'UPI_MERCHANT_QR' }));
          }
        }
      } catch {
        // Non-blocking fallback; server still enforces on order creation
      }
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [formData.postalCode, formData.phone, subtotalPaise, items, formData.paymentMethod]);

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [touchedFields, setTouchedFields] = useState<Record<string, boolean>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [sessionKeySeed] = useState<string>(() =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  );
  const submittingRef = useRef(false);
  // Tracks fields explicitly edited by the user so late draft/profile/address hydration NEVER overwrites or appends
  const dirtyFieldsRef = useRef<Set<string>>(new Set());

  // Refs to focus first invalid field cleanly
  const nameRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const postalCodeRef = useRef<HTMLInputElement>(null);
  const addressLine1Ref = useRef<HTMLInputElement>(null);
  const cityRef = useRef<HTMLInputElement>(null);

  // Delivery & Pincode feedback
  const [pincodeStatus, setPincodeStatus] = useState<{
    checkedPin: string;
    leadTimeDays: number;
    serviceable: boolean;
  } | null>(null);
  const [userEditedLocation, setUserEditedLocation] = useState(false);

  // NAVA Wallet state
  const [walletBalancePaise, setWalletBalancePaise] = useState<number>(0);
  const [walletBalanceFormatted, setWalletBalanceFormatted] = useState<string>('₹0.00');
  const [applyWallet, setApplyWallet] = useState(false);

  // Coupon state (collapsed by default)
  const [mobileSummaryOpen, setMobileSummaryOpen] = useState(false);
  const [showAddAddressForm, setShowAddAddressForm] = useState(false);
  const [newAddressBusy, setNewAddressBusy] = useState(false);
  const [newAddressError, setNewAddressError] = useState<string | null>(null);
  const [newAddr, setNewAddr] = useState({
    recipientName: '',
    phone: '',
    label: 'Home',
    postalCode: '',
    addressLine1: '',
    addressLine2: '',
    city: '',
    stateCode: '29',
    stateName: 'Karnataka',
  });
  const [showCouponBox, setShowCouponBox] = useState(false);
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{
    couponCode: string;
    discountPaise: number;
    discountRupees: string;
    shippingWaived?: boolean;
    shippingDiscountPaise?: number;
    explanation?: string | null;
    freeGift?: { title: string; sku: string; valuePaise: number } | null;
  } | null>(null);
  const [isCheckingCoupon, setIsCheckingCoupon] = useState(false);
  const [couponMsg, setCouponMsg] = useState<string | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);

  // Dynamic Settings
  const [shippingConfig, setShippingConfig] = useState({
    freeShippingThresholdPaise: 199900,
    standardShippingFeePaise: 15000,
    standardLeadTimeDays: 4,
  });

  const [paymentSettings, setPaymentSettings] = useState<{
    codEnabled: boolean;
    codMaxPaise: number;
    codCourierChargePaise: number;
    codOtpThresholdPaise: number;
    isMerchantConfirmed: boolean;
    upiVpa?: string;
    upiMode?: UpiAccountMode;
    merchantCategoryCode?: string;
    merchantName?: string;
  }>({
    codEnabled: true,
    codMaxPaise: 500000,
    codCourierChargePaise: 0,
    codOtpThresholdPaise: 250000,
    isMerchantConfirmed: true,
  });

  const [selectedUpiApp, setSelectedUpiApp] = useState<'gpay' | 'phonepe' | 'paytm' | 'other'>('gpay');
  const [desktopQrUrl, setDesktopQrUrl] = useState<string>('');
  const [codSafeguardConfirmed, setCodSafeguardConfirmed] = useState(false);

  // Customer Auth & Saved Addresses
  const [customerUser, setCustomerUser] = useState<{
    id: string;
    name?: string | null;
    email?: string | null;
    phone?: string | null;
  } | null>(null);
  const [saveAddressToProfile, setSaveAddressToProfile] = useState(false);
  const [savedAddresses, setSavedAddresses] = useState<
    Array<{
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
    }>
  >([]);

  // Restore non-sensitive checkout draft from localStorage on mount
  useEffect(() => {
    try {
      const pendingCoupon = sessionStorage.getItem('nava_pending_coupon');
      if (pendingCoupon) {
        setCouponInput(pendingCoupon);
        setShowCouponBox(true);
        sessionStorage.removeItem('nava_pending_coupon');
      }
      const saved = localStorage.getItem(CHECKOUT_DRAFT_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        const dirty = dirtyFieldsRef.current;
        setFormData((prev) => ({
          ...prev,
          name: dirty.has('name') ? prev.name : parsed.name || prev.name,
          phone: dirty.has('phone') ? prev.phone : parsed.phone || prev.phone,
          email: dirty.has('email') ? prev.email : parsed.email || prev.email,
          postalCode: dirty.has('postalCode') ? prev.postalCode : parsed.postalCode || prev.postalCode,
          addressLine1: dirty.has('addressLine1') ? prev.addressLine1 : parsed.addressLine1 || prev.addressLine1,
          addressLine2: dirty.has('addressLine2') ? prev.addressLine2 : parsed.addressLine2 || prev.addressLine2,
          landmark: dirty.has('landmark') ? prev.landmark : parsed.landmark || prev.landmark,
          city: dirty.has('city') ? prev.city : parsed.city || prev.city,
          stateCode: dirty.has('stateCode') ? prev.stateCode : parsed.stateCode || prev.stateCode,
          stateName: dirty.has('stateName') ? prev.stateName : parsed.stateName || prev.stateName,
        }));
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Save non-sensitive draft fields to localStorage
  useEffect(() => {
    try {
      const safeDraft = {
        name: formData.name,
        phone: formData.phone,
        email: formData.email,
        postalCode: formData.postalCode,
        addressLine1: formData.addressLine1,
        addressLine2: formData.addressLine2,
        landmark: formData.landmark,
        city: formData.city,
        stateCode: formData.stateCode,
        stateName: formData.stateName,
      };
      localStorage.setItem(CHECKOUT_DRAFT_KEY, JSON.stringify(safeDraft));
    } catch {
      // Ignore quota errors
    }
  }, [
    formData.name,
    formData.phone,
    formData.email,
    formData.postalCode,
    formData.addressLine1,
    formData.addressLine2,
    formData.landmark,
    formData.city,
    formData.stateCode,
    formData.stateName,
  ]);

  useEffect(() => {
    trackFunnelEvent('start_checkout', {
      subtotalPaise,
      totalItems,
    });
  }, [subtotalPaise, totalItems]);

  // Fetch customer profile, addresses & wallet cleanly (avoid 401 console noise for guests)
  useEffect(() => {
    fetch('/api/auth/session-status', { cache: 'no-store', credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : { authenticated: false }))
      .then((status) => {
        if (!status?.authenticated) return null;
        return fetch('/api/auth/me', { cache: 'no-store', credentials: 'same-origin' }).then((r) =>
          r.ok ? r.json() : null
        );
      })
      .then((data) => {
        if (data?.user) {
          setCustomerUser(data.user);
          setFormData((prev) => {
            const dirty = dirtyFieldsRef.current;
            return {
              ...prev,
              name: dirty.has('name') ? prev.name : prev.name || data.user?.name || '',
              email: dirty.has('email') ? prev.email : prev.email || data.user?.email || '',
              phone: dirty.has('phone') ? prev.phone : prev.phone || data.user?.phone || '',
            };
          });

          fetch('/api/customer/addresses')
            .then((res) => (res.ok ? res.json() : null))
            .then((addrData) => {
              if (addrData?.addresses && addrData.addresses.length > 0) {
                setSavedAddresses(addrData.addresses);
                const defaultAddr =
                  addrData.addresses.find((a: { isDefault: boolean }) => a.isDefault) ||
                  addrData.addresses[0];
                if (defaultAddr) {
                  const stateVal = defaultAddr.stateName || defaultAddr.state || '';
                  const stateMatch = INDIAN_STATES.find(
                    (s) => s.name.toLowerCase() === stateVal.toLowerCase()
                  );
                  setFormData((prev) => {
                    const dirty = dirtyFieldsRef.current;
                    return {
                      ...prev,
                      name: dirty.has('name')
                        ? prev.name
                        : prev.name || defaultAddr.recipientName || data.user?.name || '',
                      phone: dirty.has('phone')
                        ? prev.phone
                        : prev.phone || defaultAddr.phone || data.user?.phone || '',
                      addressLine1: dirty.has('addressLine1')
                        ? prev.addressLine1
                        : defaultAddr.addressLine1 || defaultAddr.streetLine1 || prev.addressLine1,
                      addressLine2: dirty.has('addressLine2')
                        ? prev.addressLine2
                        : defaultAddr.addressLine2 || defaultAddr.streetLine2 || prev.addressLine2,
                      landmark: dirty.has('landmark')
                        ? prev.landmark
                        : defaultAddr.landmark || prev.landmark,
                      city: dirty.has('city') ? prev.city : defaultAddr.city || prev.city,
                      stateName: dirty.has('stateCode') ? prev.stateName : stateVal || prev.stateName,
                      stateCode: dirty.has('stateCode')
                        ? prev.stateCode
                        : defaultAddr.stateCode || stateMatch?.code || prev.stateCode,
                      postalCode: dirty.has('postalCode')
                        ? prev.postalCode
                        : defaultAddr.postalCode || prev.postalCode,
                    };
                  });
                }
              }
            })
            .catch(() => {});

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

  // Fetch authoritative settings (no-store ensures checkout immediately sees rotated payment config)
  useEffect(() => {
    fetch('/api/settings', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.settings) {
          setShippingConfig({
            freeShippingThresholdPaise: data.settings.freeShippingThresholdPaise ?? 199900,
            standardShippingFeePaise: data.settings.standardShippingFeePaise ?? 15000,
            standardLeadTimeDays: data.settings.standardLeadTimeDays ?? 4,
          });
          setPaymentSettings({
            codEnabled: data.settings.codEnabled !== false,
            codMaxPaise: data.settings.codMaxPaise ?? 500000,
            codCourierChargePaise: data.settings.codCourierChargePaise ?? 0,
            codOtpThresholdPaise: data.settings.codOtpThresholdPaise ?? 250000,
            isMerchantConfirmed: data.settings.isMerchantConfirmed !== false,
            upiVpa: data.settings.upiVpa,
            upiMode: data.settings.upiMode === 'VERIFIED_MERCHANT' ? 'VERIFIED_MERCHANT' : 'STANDARD_VPA',
            merchantCategoryCode: data.settings.merchantCategoryCode || '',
            merchantName: data.settings.merchantName,
          });
          if (data.settings.codEnabled === false) {
            setFormData((prev) =>
              prev.paymentMethod === 'COD' ? { ...prev, paymentMethod: 'UPI_MERCHANT_QR' } : prev
            );
          }
        }
      })
      .catch(() => {});
  }, []);

  // Pincode autofill effect
  useEffect(() => {
    const cleanPin = formData.postalCode.trim();
    if (!/^[1-9][0-9]{5}$/.test(cleanPin)) {
      setPincodeStatus(null);
      return;
    }

    // Immediate local lookup first for zero latency
    const localHit = lookupLocalIndianPincode(cleanPin, shippingConfig.standardLeadTimeDays);
    if (localHit) {
      setPincodeStatus({
        checkedPin: cleanPin,
        leadTimeDays: localHit.leadTimeDays,
        serviceable: true,
      });
      if (!userEditedLocation || !formData.city.trim()) {
        setFormData((prev) => ({
          ...prev,
          city: localHit.city || prev.city,
          stateCode: localHit.stateCode || prev.stateCode,
          stateName: localHit.stateName || prev.stateName,
        }));
      }
    }

    // Query API lookup for exact post office / remote regions
    let cancelled = false;
    fetch(`/api/pincode/${cleanPin}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data?.success) return;
        setPincodeStatus({
          checkedPin: cleanPin,
          leadTimeDays: data.leadTimeDays ?? shippingConfig.standardLeadTimeDays,
          serviceable: true,
        });
        if ((!userEditedLocation || !formData.city.trim()) && data.city) {
          setFormData((prev) => ({
            ...prev,
            city: data.city,
            stateCode: data.stateCode || prev.stateCode,
            stateName: data.stateName || prev.stateName,
          }));
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [formData.postalCode, shippingConfig.standardLeadTimeDays, userEditedLocation, formData.city]);

  // Calculations
  const bulkDiscountPaise = items.reduce(
    (sum, item) => sum + calculateBulkTierForLine(item.pricePaise, item.quantity).savingsPaise,
    0
  );
  const discountPaise = bulkDiscountPaise + (appliedCoupon ? appliedCoupon.discountPaise : 0);
  const netSubtotalPaise = Math.max(0, subtotalPaise - discountPaise);
  const isTrialOrder =
    items.some(
      (item) =>
        item.variantId?.toLowerCase().includes('trial') ||
        item.name?.toLowerCase().includes('trial') ||
        item.name?.includes('₹1') ||
        item.sku === 'NAV-DEMO-UPI-1RS' ||
        item.pricePaise === 100
    ) || netSubtotalPaise === 100;
  const shippingPaise =
    isTrialOrder ||
    appliedCoupon?.shippingWaived ||
    netSubtotalPaise >= shippingConfig.freeShippingThresholdPaise
      ? 0
      : shippingConfig.standardShippingFeePaise;
  const codFeePaise =
    formData.paymentMethod === 'COD' ? Math.max(0, paymentSettings.codCourierChargePaise) : 0;
  const totalBeforeWalletPaise = netSubtotalPaise + shippingPaise + codFeePaise;
  const walletDeductionPaise = applyWallet ? Math.min(walletBalancePaise, totalBeforeWalletPaise) : 0;
  const totalPayablePaise = totalBeforeWalletPaise - walletDeductionPaise;
  const isFullyPaidByWallet = applyWallet && totalPayablePaise === 0;

  const mrpSavingsPaise = items.reduce((sum, item) => {
    if (item.compareAtPricePaise && item.compareAtPricePaise > item.pricePaise) {
      return sum + (item.compareAtPricePaise - item.pricePaise) * item.quantity;
    }
    return sum;
  }, 0);
  const totalSavingsPaise = mrpSavingsPaise + discountPaise + walletDeductionPaise;

  const isPhoneValid = normalizeIndianPhoneStrict(formData.phone).ok;
  const needsCodOtpSafeguard =
    !isFullyPaidByWallet &&
    formData.paymentMethod === 'COD' &&
    totalPayablePaise > paymentSettings.codOtpThresholdPaise;

  // Generate clean desktop QR preview for UPI section via canonical URI builder
  useEffect(() => {
    if (formData.paymentMethod !== 'UPI_MERCHANT_QR' || !paymentSettings.upiVpa || isFullyPaidByWallet) {
      setDesktopQrUrl('');
      return;
    }
    try {
      const built = buildUpiPaymentUri({
        upiVpa: paymentSettings.upiVpa,
        merchantName: paymentSettings.merchantName || 'NAVA CREATIONS',
        amountPaise: Math.max(100, totalPayablePaise),
        orderNumber: 'CHECKOUT-PREVIEW',
        upiMode: paymentSettings.upiMode || 'STANDARD_VPA',
        merchantCategoryCode: paymentSettings.merchantCategoryCode || null,
        note: 'NAVA Order Payment',
      });
      QRCode.toDataURL(built.upiUri, {
        width: 160,
        margin: 1,
        errorCorrectionLevel: 'M',
        color: { dark: '#1C1917', light: '#FFFFFF' },
      })
        .then((url) => setDesktopQrUrl(url))
        .catch(() => {});
    } catch {
      setDesktopQrUrl('');
    }
  }, [
    formData.paymentMethod,
    paymentSettings.upiVpa,
    paymentSettings.upiMode,
    paymentSettings.merchantCategoryCode,
    paymentSettings.merchantName,
    totalPayablePaise,
    isFullyPaidByWallet,
  ]);

  const validateSingleField = (field: keyof FieldErrors, value: string): string | undefined => {
    switch (field) {
      case 'name':
        if (!value || value.trim().length < 2) return 'Enter your full name (at least 2 characters).';
        return undefined;
      case 'phone': {
        const res = normalizeIndianPhoneStrict(value);
        return res.ok ? undefined : res.reason;
      }
      case 'email':
        if (value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) {
          return 'Enter a valid email address or leave blank.';
        }
        return undefined;
      case 'postalCode':
        if (!/^[1-9][0-9]{5}$/.test(value.trim())) {
          return 'Enter a valid 6-digit Indian PIN code.';
        }
        return undefined;
      case 'addressLine1':
        if (!value || value.trim().length < 5) {
          return 'Enter house number, flat, or street address (at least 5 characters).';
        }
        return undefined;
      case 'city':
        if (!value || value.trim().length < 2) {
          return 'Enter your city or town.';
        }
        return undefined;
      default:
        return undefined;
    }
  };

  const handleFieldBlur = (field: keyof FieldErrors) => {
    setTouchedFields((prev) => ({ ...prev, [field]: true }));
    const rawVal = (formData as unknown as Record<string, unknown>)[field];
    const val = typeof rawVal === 'string' ? rawVal : '';
    const err = validateSingleField(field, val);
    setFieldErrors((prev) => ({ ...prev, [field]: err }));
  };

  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => {
    const { name, value } = e.target;
    dirtyFieldsRef.current.add(name);
    if (name === 'city' || name === 'stateCode') {
      setUserEditedLocation(true);
    }
    if (name === 'postalCode') {
      setUserEditedLocation(false);
    }
    if (name === 'stateCode') {
      const selected = INDIAN_STATES.find((s) => s.code === value);
      setFormData((prev) => ({
        ...prev,
        stateCode: value,
        stateName: selected?.name || prev.stateName,
      }));
    } else {
      setFormData((prev) => ({ ...prev, [name]: value }));
    }

    if (touchedFields[name]) {
      const err = validateSingleField(name as keyof FieldErrors, value);
      setFieldErrors((prev) => ({ ...prev, [name]: err }));
    }
  };

  const handleSaveNewCheckoutAddress = async () => {
    setNewAddressError(null);
    setNewAddressBusy(true);
    try {
      const res = await fetch('/api/addresses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipientName: newAddr.recipientName || formData.name,
          phone: newAddr.phone || formData.phone,
          label: newAddr.label,
          postalCode: newAddr.postalCode.trim(),
          addressLine1: newAddr.addressLine1.trim(),
          addressLine2: newAddr.addressLine2.trim() || null,
          city: newAddr.city.trim(),
          stateName: newAddr.stateName,
          stateCode: newAddr.stateCode,
          isDefault: savedAddresses.length === 0,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not save address');
      }
      if (data.address) {
        setSavedAddresses((prev) => [data.address, ...prev]);
        setUserEditedLocation(true);
        setFormData((prev) => ({
          ...prev,
          name: data.address.recipientName || prev.name,
          phone: data.address.phone || prev.phone,
          addressLine1: data.address.addressLine1,
          addressLine2: data.address.addressLine2 || '',
          city: data.address.city,
          stateName: data.address.stateName,
          stateCode: data.address.stateCode || prev.stateCode,
          postalCode: data.address.postalCode,
        }));
      }
      setShowAddAddressForm(false);
    } catch (err) {
      setNewAddressError(err instanceof Error ? err.message : 'Failed to save address');
    } finally {
      setNewAddressBusy(false);
    }
  };

  const handleApplyCoupon = async () => {
    setCouponError(null);
    setCouponMsg(null);
    const cleanCode = couponInput.trim().toUpperCase();
    if (!cleanCode) {
      setCouponError('Enter a coupon code.');
      return;
    }

    setIsCheckingCoupon(true);
    try {
      const res = await fetch('/api/promotions/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: cleanCode,
          subtotalPaise,
          paymentMethod: formData.paymentMethod,
          shippingPaise: shippingConfig.standardShippingFeePaise,
          customerPhone: formData.phone || undefined,
          customerEmail: formData.email || undefined,
          items: items.map((i) => ({
            productId: i.productId,
            variantId: i.variantId,
            quantity: i.quantity,
            unitPricePaise: i.pricePaise,
          })),
        }),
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
          shippingWaived: Boolean(data.result.shippingWaived),
          shippingDiscountPaise: data.result.shippingDiscountPaise || 0,
          explanation: data.result.explanation || null,
          freeGift: data.result.freeGift || null,
        });
        const msgParts = [`Applied ${data.result.couponCode}`];
        if (data.result.discountPaise > 0) msgParts.push(`saved ₹${data.result.discountRupees}`);
        if (data.result.shippingWaived) msgParts.push('free insured shipping unlocked');
        if (data.result.freeGift?.title) msgParts.push(`gift: ${data.result.freeGift.title}`);
        setCouponMsg(msgParts.join(' — '));
        setCouponInput('');
      }
    } catch {
      setCouponError('Unable to check coupon right now. Try again.');
    } finally {
      setIsCheckingCoupon(false);
    }
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (items.length === 0) {
      setErrorMessage('Your shopping bag is empty.');
      return;
    }

    const errors: FieldErrors = {
      name: validateSingleField('name', formData.name),
      phone: validateSingleField('phone', formData.phone),
      email: validateSingleField('email', formData.email),
      postalCode: validateSingleField('postalCode', formData.postalCode),
      addressLine1: validateSingleField('addressLine1', formData.addressLine1),
      city: validateSingleField('city', formData.city),
    };

    if (needsCodOtpSafeguard && !codSafeguardConfirmed) {
      errors.codConfirm = 'Please confirm that you will complete Cash on Delivery OTP verification before dispatch.';
    }

    setFieldErrors(errors);
    setTouchedFields({
      name: true,
      phone: true,
      email: true,
      postalCode: true,
      addressLine1: true,
      city: true,
      codConfirm: true,
    });

    const firstInvalidKey = (
      ['name', 'phone', 'email', 'postalCode', 'addressLine1', 'city', 'codConfirm'] as const
    ).find((k) => Boolean(errors[k]));

    if (firstInvalidKey) {
      setErrorMessage(errors[firstInvalidKey] || 'Please review highlighted checkout fields.');
      const refMap = {
        name: nameRef,
        phone: phoneRef,
        email: emailRef,
        postalCode: postalCodeRef,
        addressLine1: addressLine1Ref,
        city: cityRef,
      } as const;
      if (firstInvalidKey in refMap) {
        refMap[firstInvalidKey as keyof typeof refMap].current?.focus();
      }
      return;
    }

    if (formData.gstin.trim() && !isValidGstin(formData.gstin)) {
      setErrorMessage('Enter a valid 15-character GSTIN (example: 29ABCDE1234F1Z5) or leave blank.');
      return;
    }

    if (formData.paymentMethod === 'UPI_MERCHANT_QR' && !paymentSettings.isMerchantConfirmed && !isFullyPaidByWallet) {
      setErrorMessage('UPI payments are temporarily unavailable. Please choose Cash on Delivery if eligible.');
      return;
    }

    if (formData.paymentMethod === 'COD' && !paymentSettings.codEnabled) {
      setErrorMessage('Cash on Delivery is currently disabled.');
      return;
    }

    if (formData.paymentMethod === 'COD' && totalPayablePaise > paymentSettings.codMaxPaise) {
      setErrorMessage(`Cash on Delivery is available only up to ${formatPrice(paymentSettings.codMaxPaise)}. Please use UPI.`);
      return;
    }

    if (submittingRef.current || isSubmitting) return;
    submittingRef.current = true;
    setIsSubmitting(true);
    trackFunnelEvent('add_payment_info', {
      paymentMethod: isFullyPaidByWallet ? 'WALLET' : formData.paymentMethod,
      selectedUpiApp: formData.paymentMethod === 'UPI_MERCHANT_QR' ? selectedUpiApp : null,
      totalPayablePaise,
      itemCount: items.length,
    });
    if (formData.giftWrap || formData.hidePriceOnPackingSlip || formData.giftMessage.trim()) {
      trackFunnelEvent('gift_options_added', {
        giftWrap: Boolean(formData.giftWrap),
        hidePriceOnPackingSlip: Boolean(formData.hidePriceOnPackingSlip),
        hasGiftMessage: Boolean(formData.giftMessage.trim()),
      });
    }
    const cleanPhone = formData.phone.replace(/[\s-]/g, '');
    const combinedAddressLine2 = [formData.addressLine2.trim(), formData.landmark.trim() ? `Landmark: ${formData.landmark.trim()}` : '']
      .filter(Boolean)
      .join(' · ');
    const cartFingerprint = [...items]
      .map((i) => `${i.variantId || i.id}:${i.quantity}`)
      .sort()
      .join('|');
    const requestIdempotencyKey = `${sessionKeySeed}|${cartFingerprint}|${totalPayablePaise}|${formData.postalCode.trim()}|${formData.paymentMethod}`;

    try {
      const utmAttribution = readUtmAttribution();
      const response = await fetch('/api/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-idempotency-key': requestIdempotencyKey,
        },
        body: JSON.stringify({
          idempotencyKey: requestIdempotencyKey,
          firstTouchUtm: utmAttribution.firstTouchUtm,
          lastTouchUtm: utmAttribution.lastTouchUtm,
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
            addressLine2: combinedAddressLine2 || undefined,
            city: formData.city.trim(),
            stateCode: formData.stateCode,
            stateName: formData.stateName,
            postalCode: formData.postalCode.trim(),
          },
          paymentMethod: isFullyPaidByWallet ? 'UPI_MERCHANT_QR' : formData.paymentMethod,
          customerNotes: formData.customerNotes.trim() || undefined,
          couponCode: appliedCoupon ? appliedCoupon.couponCode : undefined,
          walletDeductionPaise: walletDeductionPaise > 0 ? walletDeductionPaise : undefined,
          giftWrap: formData.giftWrap,
          giftMessage: formData.giftMessage.trim() || undefined,
          hidePriceOnPackingSlip: formData.hidePriceOnPackingSlip,
          companyName: formData.companyName.trim() || undefined,
          gstin: formData.gstin.trim().toUpperCase() || undefined,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message || data.error || 'Failed to place order');
      }

      if (customerUser && saveAddressToProfile) {
        await fetch('/api/customer/addresses', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            addressLine1: formData.addressLine1.trim(),
            addressLine2: combinedAddressLine2 || undefined,
            city: formData.city.trim(),
            stateName: formData.stateName,
            stateCode: formData.stateCode,
            postalCode: formData.postalCode.trim(),
            isDefault: savedAddresses.length === 0,
          }),
        }).catch(() => {});
      }

      try {
        localStorage.removeItem(CHECKOUT_DRAFT_KEY);
      } catch {}
      clearCart();

      if (isFullyPaidByWallet || data.order?.status === 'PAYMENT_CONFIRMED') {
        window.location.href = `/checkout/success?order=${encodeURIComponent(data.order.orderNumber)}`;
        return;
      }

      router.push(`/orders/${data.order.orderNumber}`);
    } catch (err: unknown) {
      submittingRef.current = false;
      setIsSubmitting(false);
      setErrorMessage(err instanceof Error ? err.message : 'Something went wrong placing your order.');
    }
  };

  if (items.length === 0) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-20 text-center">
        <div className="w-16 h-16 rounded-full bg-brand-cream flex items-center justify-center text-brand-maroon mx-auto mb-4">
          <ShoppingBagIcon className="w-8 h-8" />
        </div>
        <h1 className="font-serif text-2xl text-stone-900 mb-2">Your Shopping Bag is Empty</h1>
        <p className="text-sm text-stone-600 mb-6">
          Add handcrafted bangles or Kundan sets before checking out.
        </p>
        <Link
          href="/shop"
          prefetch={true}
          className="inline-flex items-center gap-2 px-6 py-3 bg-brand-maroon text-white rounded-lg text-xs font-semibold hover:bg-brand-deepMaroon transition-colors"
        >
          <span>Explore Collection</span>
          <ArrowRightIcon className="w-4 h-4" />
        </Link>
      </div>
    );
  }

  const codDisabledByCap = totalPayablePaise > paymentSettings.codMaxPaise;
  const codDisabled = codDisabledByCap || !codEligibility.eligible;
  const primaryButtonLabel = isSubmitting
    ? 'Processing Order...'
    : isFullyPaidByWallet
    ? `Complete Order with Wallet (${formatPrice(0)})`
    : formData.paymentMethod === 'COD'
    ? `Place order · ${formatPrice(totalPayablePaise)}`
    : `Pay ${formatPrice(totalPayablePaise)} securely`;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-28 md:py-12 space-y-6">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex items-center text-xs text-stone-600 gap-1.5">
        <Link href="/" prefetch={true} className="hover:text-brand-maroon">
          Home
        </Link>
        <ChevronRightIcon className="w-3.5 h-3.5" />
        <Link href="/cart" prefetch={true} className="hover:text-brand-maroon">
          Bag
        </Link>
        <ChevronRightIcon className="w-3.5 h-3.5" />
        <span className="text-stone-900 font-medium">Checkout</span>
      </nav>

      <div className="border-b border-brand-sand pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-normal text-stone-900">
            Complete Your Order
          </h1>
          <p className="text-xs sm:text-sm text-stone-600 mt-1">
            Guest checkout enabled · Handcrafted and dispatched from Bengaluru.
          </p>
        </div>
        {!customerUser ? (
          <Link
            href="/login?redirect=/checkout"
            prefetch={true}
            className="text-xs text-brand-maroon hover:underline font-medium"
          >
            Returning patron? Sign in &rarr;
          </Link>
        ) : (
          <span className="text-xs bg-emerald-50 text-emerald-800 border border-emerald-200 px-3 py-1 rounded-full font-medium self-start sm:self-auto">
            Logged in as {customerUser.name || customerUser.email || 'Member'}
          </span>
        )}
      </div>

      {errorMessage && (
        <div
          role="alert"
          data-testid="checkout-form-error"
          className="p-4 bg-red-50 border border-red-200 text-red-900 rounded-xl text-xs flex items-center gap-2.5"
        >
          <AlertCircleIcon className="w-4 h-4 text-red-700 flex-shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Mobile Collapsible Order Summary */}
      <div
        data-testid="checkout-mobile-summary"
        className="lg:hidden bg-white rounded-xl border border-brand-sand shadow-xs overflow-hidden"
      >
        <button
          type="button"
          data-testid="checkout-mobile-summary-toggle"
          aria-expanded={mobileSummaryOpen}
          onClick={() => setMobileSummaryOpen((o) => !o)}
          className="w-full min-h-[48px] px-4 py-3 flex items-center justify-between text-left bg-brand-cream/40"
        >
          <div>
            <span className="text-xs font-semibold text-brand-maroon block">
              {mobileSummaryOpen ? 'Hide Bag Summary' : `Inspect Bag Summary (${totalItems} ${totalItems === 1 ? 'piece' : 'pieces'})`}
            </span>
            <span className="text-[11px] text-stone-600">
              {appliedCoupon ? `Coupon ${appliedCoupon.couponCode} applied` : 'Tap to inspect items & discounts'}
            </span>
          </div>
          <span className="font-serif text-lg font-bold text-stone-900">
            {formatPrice(totalPayablePaise)}
          </span>
        </button>
        {mobileSummaryOpen && (
          <div className="p-4 border-t border-brand-sand/60 space-y-2.5 text-xs">
            {items.map((item) => (
              <div key={`m-${item.id}`} className="flex items-center justify-between gap-2">
                <span className="text-stone-800 truncate">
                  {item.name} {item.size ? `(Size ${item.size})` : ''} &times; {item.quantity}
                </span>
                <span className="font-semibold text-stone-900 flex-shrink-0">
                  {formatPrice(item.pricePaise * item.quantity)}
                </span>
              </div>
            ))}
            <div className="pt-2 border-t border-stone-100 flex justify-between text-stone-700">
              <span>Shipping</span>
              <span>{shippingPaise === 0 ? 'FREE' : formatPrice(shippingPaise)}</span>
            </div>
          </div>
        )}
      </div>

      <form id="checkout-form" onSubmit={handleSubmitOrder} noValidate className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left Column: Single-Page Contact, Address & Payment */}
        <div className="lg:col-span-7 space-y-6">
          {/* 1. Contact Details */}
          <section className="bg-white rounded-xl border border-stone-200 p-5 sm:p-6 shadow-xs space-y-4">
            <h2 className="font-serif text-lg font-medium text-stone-900 border-b border-stone-100 pb-2.5">
              1. Contact Details
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="checkout-name" className="block text-xs font-medium text-stone-800 mb-1">
                  Full Name *
                </label>
                <input
                  id="checkout-name"
                  ref={nameRef}
                  type="text"
                  name="name"
                  autoComplete="name"
                  required
                  value={formData.name}
                  onChange={handleInputChange}
                  onBlur={() => handleFieldBlur('name')}
                  aria-invalid={Boolean(fieldErrors.name)}
                  placeholder="e.g. Ananya Sharma"
                  className={`w-full min-h-[44px] text-base sm:text-sm border rounded-lg px-3.5 py-2.5 bg-white text-stone-900 focus:outline-none focus:ring-2 ${
                    fieldErrors.name
                      ? 'border-red-400 focus:ring-red-200'
                      : 'border-stone-300 focus:border-brand-maroon focus:ring-brand-maroon/20'
                  }`}
                />
                {fieldErrors.name && (
                  <p className="text-xs text-red-700 mt-1">{fieldErrors.name}</p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="checkout-phone" className="block text-xs font-medium text-stone-800">
                    Mobile Number *
                  </label>
                  {isPhoneValid && (
                    <span className="text-xs text-emerald-700 font-medium" data-testid="phone-looks-valid">
                      Looks valid
                    </span>
                  )}
                </div>
                <input
                  id="checkout-phone"
                  ref={phoneRef}
                  type="tel"
                  inputMode="tel"
                  name="phone"
                  autoComplete="tel"
                  required
                  value={formData.phone}
                  onChange={handleInputChange}
                  onBlur={() => handleFieldBlur('phone')}
                  aria-invalid={Boolean(fieldErrors.phone)}
                  placeholder="10-digit Indian mobile"
                  className={`w-full min-h-[44px] text-base sm:text-sm border rounded-lg px-3.5 py-2.5 bg-white text-stone-900 focus:outline-none focus:ring-2 ${
                    fieldErrors.phone
                      ? 'border-red-400 focus:ring-red-200'
                      : 'border-stone-300 focus:border-brand-maroon focus:ring-brand-maroon/20'
                  }`}
                />
                {fieldErrors.phone && (
                  <p className="text-xs text-red-700 mt-1">{fieldErrors.phone}</p>
                )}
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="checkout-email" className="block text-xs font-medium text-stone-800 mb-1">
                  Get receipt by email <span className="text-stone-500 font-normal">(Optional)</span>
                </label>
                <p className="text-[13px] text-stone-600 mb-1.5">
                  For your receipt and tracking updates.
                </p>
                <input
                  id="checkout-email"
                  ref={emailRef}
                  type="email"
                  name="email"
                  autoComplete="email"
                  value={formData.email}
                  onChange={handleInputChange}
                  onBlur={() => handleFieldBlur('email')}
                  aria-invalid={Boolean(fieldErrors.email)}
                  placeholder="name@example.com"
                  className={`w-full min-h-[44px] text-base sm:text-sm border rounded-lg px-3.5 py-2.5 bg-white text-stone-900 focus:outline-none focus:ring-2 ${
                    fieldErrors.email
                      ? 'border-red-400 focus:ring-red-200'
                      : 'border-stone-300 focus:border-brand-maroon focus:ring-brand-maroon/20'
                  }`}
                />
                {(() => {
                  const typoFix = suggestEmailTypoCorrection(formData.email);
                  if (!typoFix) return null;
                  return (
                    <div
                      data-testid="checkout-email-typo-suggestion"
                      className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2"
                    >
                      <span>Did you mean <strong>{typoFix}</strong>?</span>
                      <button
                        type="button"
                        data-testid="checkout-email-typo-fix-btn"
                        onClick={() => {
                          setFormData((prev) => ({ ...prev, email: typoFix }));
                          setFieldErrors((prev) => ({ ...prev, email: '' }));
                        }}
                        className="min-h-[32px] px-2.5 py-1 rounded bg-white border border-amber-300 text-brand-maroon font-semibold hover:bg-amber-100"
                      >
                        Use {typoFix}
                      </button>
                    </div>
                  );
                })()}
                {fieldErrors.email && (
                  <p className="text-xs text-red-700 mt-1">{fieldErrors.email}</p>
                )}
              </div>
            </div>
          </section>

          {/* 2. Delivery Address (PIN Code First) */}
          <section className="bg-white rounded-xl border border-stone-200 p-5 sm:p-6 shadow-xs space-y-4">
            <h2 className="font-serif text-lg font-medium text-stone-900 border-b border-stone-100 pb-2.5">
              2. Delivery Address
            </h2>

            {(customerUser || savedAddresses.length > 0) && (
              <div className="p-3 bg-brand-cream/40 border border-brand-sand rounded-xl space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-stone-800 block">
                    Saved Addresses
                  </span>
                  {customerUser && (
                    <button
                      type="button"
                      data-testid="checkout-add-address-btn"
                      onClick={() => {
                        setNewAddressError(null);
                        setNewAddr((prev) => ({
                          ...prev,
                          recipientName: prev.recipientName || formData.name,
                          phone: prev.phone || formData.phone,
                        }));
                        setShowAddAddressForm((v) => !v);
                      }}
                      className="min-h-[44px] px-3 py-1.5 rounded-lg border border-brand-maroon/40 text-xs font-semibold text-brand-maroon hover:bg-white transition-colors"
                    >
                      {showAddAddressForm ? 'Cancel' : '+ Add New Address'}
                    </button>
                  )}
                </div>

                {showAddAddressForm && customerUser && (
                  <div
                    data-testid="checkout-inline-add-address-form"
                    className="p-3.5 bg-white border border-brand-sand rounded-xl space-y-2.5"
                  >
                    {newAddressError && (
                      <p className="text-xs text-red-700 font-medium">{newAddressError}</p>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        placeholder="Recipient Full Name"
                        value={newAddr.recipientName}
                        onChange={(e) => setNewAddr((p) => ({ ...p, recipientName: e.target.value }))}
                        data-testid="checkout-new-addr-name"
                        className="min-h-[44px] px-3 py-2 border border-stone-300 rounded-lg text-base sm:text-xs"
                      />
                      <input
                        type="tel"
                        inputMode="tel"
                        placeholder="10-digit Mobile"
                        value={newAddr.phone}
                        onChange={(e) => setNewAddr((p) => ({ ...p, phone: e.target.value }))}
                        data-testid="checkout-new-addr-phone"
                        className="min-h-[44px] px-3 py-2 border border-stone-300 rounded-lg text-base sm:text-xs"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        maxLength={6}
                        inputMode="numeric"
                        placeholder="6-digit PIN Code"
                        value={newAddr.postalCode}
                        onChange={(e) => {
                          const pin = e.target.value.replace(/\D/g, '').slice(0, 6);
                          const lookup = pin.length === 6 ? lookupLocalIndianPincode(pin) : null;
                          setNewAddr((p) => ({
                            ...p,
                            postalCode: pin,
                            city: lookup?.city || p.city,
                            stateName: lookup?.stateName || p.stateName,
                            stateCode: lookup?.stateCode || p.stateCode,
                          }));
                        }}
                        data-testid="checkout-new-addr-pin"
                        className="min-h-[44px] px-3 py-2 border border-stone-300 rounded-lg text-base sm:text-xs font-mono"
                      />
                      <input
                        type="text"
                        placeholder="City"
                        value={newAddr.city}
                        onChange={(e) => setNewAddr((p) => ({ ...p, city: e.target.value }))}
                        data-testid="checkout-new-addr-city"
                        className="min-h-[44px] px-3 py-2 border border-stone-300 rounded-lg text-base sm:text-xs"
                      />
                    </div>
                    <input
                      type="text"
                      placeholder="Flat / House No., Building, Street"
                      value={newAddr.addressLine1}
                      onChange={(e) => setNewAddr((p) => ({ ...p, addressLine1: e.target.value }))}
                      data-testid="checkout-new-addr-line1"
                      className="w-full min-h-[44px] px-3 py-2 border border-stone-300 rounded-lg text-base sm:text-xs"
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={newAddressBusy}
                        onClick={handleSaveNewCheckoutAddress}
                        data-testid="checkout-save-new-addr-btn"
                        className="min-h-[44px] px-4 py-2 rounded-lg bg-brand-maroon text-white text-xs font-semibold hover:bg-brand-deepMaroon disabled:opacity-60"
                      >
                        {newAddressBusy ? 'Saving...' : 'Save & Use Address'}
                      </button>
                    </div>
                  </div>
                )}

                {savedAddresses.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {savedAddresses.map((addr) => {
                    const line1 = addr.addressLine1 || addr.streetLine1 || '';
                    const line2 = addr.addressLine2 || addr.streetLine2 || '';
                    const stateVal = addr.stateName || addr.state || '';
                    const isSelected =
                      formData.addressLine1 === line1 && formData.postalCode === addr.postalCode;
                    return (
                      <button
                        key={addr.id}
                        type="button"
                        data-testid={`saved-address-card-${addr.id}`}
                        onClick={() => {
                          setUserEditedLocation(true);
                          const stateMatch = INDIAN_STATES.find(
                            (s) => s.name.toLowerCase() === stateVal.toLowerCase()
                          );
                          setFormData((prev) => ({
                            ...prev,
                            name: addr.recipientName || prev.name,
                            phone: addr.phone || prev.phone,
                            addressLine1: line1,
                            addressLine2: line2,
                            landmark: addr.landmark || '',
                            city: addr.city,
                            stateName: stateVal || prev.stateName,
                            stateCode: addr.stateCode || stateMatch?.code || prev.stateCode,
                            postalCode: addr.postalCode,
                          }));
                        }}
                        className={`p-3 text-left rounded-lg text-xs border transition-all min-h-[44px] ${
                          isSelected
                            ? 'bg-white border-brand-maroon ring-1 ring-brand-maroon'
                            : 'bg-white/80 border-stone-200 hover:border-brand-gold'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-semibold text-stone-900">
                            {addr.recipientName || customerUser?.name || 'Saved Address'}
                          </span>
                          {addr.isDefault && (
                            <span className="text-[11px] bg-brand-sand/50 text-brand-maroon px-1.5 py-0.5 rounded font-semibold">
                              Default
                            </span>
                          )}
                        </div>
                        <p className="text-stone-600 text-xs truncate">
                          {line1}, {addr.city}
                        </p>
                      </button>
                    );
                  })}
                </div>
                )}
              </div>
            )}

            <div className="space-y-4">
              {/* PIN Code First */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                <div>
                  <label htmlFor="checkout-postalCode" className="block text-xs font-medium text-stone-800 mb-1">
                    PIN Code *
                  </label>
                  <input
                    id="checkout-postalCode"
                    ref={postalCodeRef}
                    type="text"
                    inputMode="numeric"
                    name="postalCode"
                    autoComplete="postal-code"
                    required
                    maxLength={6}
                    value={formData.postalCode}
                    onChange={handleInputChange}
                    onBlur={() => handleFieldBlur('postalCode')}
                    aria-invalid={Boolean(fieldErrors.postalCode)}
                    placeholder="6-digit PIN (e.g. 560038)"
                    className={`w-full min-h-[44px] text-base sm:text-sm border rounded-lg px-3.5 py-2.5 bg-white text-stone-900 focus:outline-none focus:ring-2 ${
                      fieldErrors.postalCode
                        ? 'border-red-400 focus:ring-red-200'
                        : 'border-stone-300 focus:border-brand-maroon focus:ring-brand-maroon/20'
                    }`}
                  />
                  {fieldErrors.postalCode && (
                    <p className="text-xs text-red-700 mt-1">{fieldErrors.postalCode}</p>
                  )}
                </div>

                {pincodeStatus && (
                  <div
                    data-testid="pincode-delivery-estimate"
                    className="sm:mt-6 p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2"
                  >
                    <TruckIcon className="w-4 h-4 text-emerald-700 flex-shrink-0" />
                    <span>
                      Delivers to <strong>{pincodeStatus.checkedPin}</strong> · Dispatch in{' '}
                      {pincodeStatus.leadTimeDays} business days
                    </span>
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="checkout-address1" className="block text-xs font-medium text-stone-800 mb-1">
                  Flat, House no., Building, Street *
                </label>
                <input
                  id="checkout-address1"
                  ref={addressLine1Ref}
                  type="text"
                  name="addressLine1"
                  autoComplete="address-line1"
                  required
                  value={formData.addressLine1}
                  onChange={handleInputChange}
                  onBlur={() => handleFieldBlur('addressLine1')}
                  aria-invalid={Boolean(fieldErrors.addressLine1)}
                  placeholder="e.g. 104, Royal Palms, 2nd Main"
                  className={`w-full min-h-[44px] text-base sm:text-sm border rounded-lg px-3.5 py-2.5 bg-white text-stone-900 focus:outline-none focus:ring-2 ${
                    fieldErrors.addressLine1
                      ? 'border-red-400 focus:ring-red-200'
                      : 'border-stone-300 focus:border-brand-maroon focus:ring-brand-maroon/20'
                  }`}
                />
                {fieldErrors.addressLine1 && (
                  <p className="text-xs text-red-700 mt-1">{fieldErrors.addressLine1}</p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="checkout-address2" className="block text-xs font-medium text-stone-800 mb-1">
                    Area, Colony, Sector <span className="text-stone-500 font-normal">(Optional)</span>
                  </label>
                  <input
                    id="checkout-address2"
                    type="text"
                    name="addressLine2"
                    autoComplete="address-line2"
                    value={formData.addressLine2}
                    onChange={handleInputChange}
                    placeholder="Indiranagar 100ft Road"
                    className="w-full min-h-[44px] text-base sm:text-sm border border-stone-300 rounded-lg px-3.5 py-2.5 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon focus:ring-2 focus:ring-brand-maroon/20"
                  />
                </div>

                <div>
                  <label htmlFor="checkout-landmark" className="block text-xs font-medium text-stone-800 mb-1">
                    Landmark <span className="text-stone-500 font-normal">(Optional)</span>
                  </label>
                  <input
                    id="checkout-landmark"
                    type="text"
                    name="landmark"
                    value={formData.landmark}
                    onChange={handleInputChange}
                    placeholder="Near Metro Station"
                    className="w-full min-h-[44px] text-base sm:text-sm border border-stone-300 rounded-lg px-3.5 py-2.5 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon focus:ring-2 focus:ring-brand-maroon/20"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="checkout-city" className="block text-xs font-medium text-stone-800 mb-1">
                    City *
                  </label>
                  <input
                    id="checkout-city"
                    ref={cityRef}
                    type="text"
                    name="city"
                    autoComplete="address-level2"
                    required
                    value={formData.city}
                    onChange={handleInputChange}
                    onBlur={() => handleFieldBlur('city')}
                    aria-invalid={Boolean(fieldErrors.city)}
                    placeholder="e.g. Bengaluru"
                    className={`w-full min-h-[44px] text-base sm:text-sm border rounded-lg px-3.5 py-2.5 bg-white text-stone-900 focus:outline-none focus:ring-2 ${
                      fieldErrors.city
                        ? 'border-red-400 focus:ring-red-200'
                        : 'border-stone-300 focus:border-brand-maroon focus:ring-brand-maroon/20'
                    }`}
                  />
                  {fieldErrors.city && (
                    <p className="text-xs text-red-700 mt-1">{fieldErrors.city}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="checkout-state" className="block text-xs font-medium text-stone-800 mb-1">
                    State *
                  </label>
                  <select
                    id="checkout-state"
                    name="stateCode"
                    autoComplete="address-level1"
                    value={formData.stateCode}
                    onChange={handleInputChange}
                    className="w-full min-h-[44px] text-base sm:text-sm border border-stone-300 rounded-lg px-3.5 py-2.5 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon focus:ring-2 focus:ring-brand-maroon/20"
                  >
                    {INDIAN_STATES.map((s) => (
                      <option key={s.code} value={s.code}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {customerUser && (
                <div className="pt-2 border-t border-stone-100">
                  <label className="inline-flex items-center gap-2.5 text-xs text-stone-800 cursor-pointer min-h-[44px]">
                    <input
                      type="checkbox"
                      data-testid="save-address-to-profile-checkbox"
                      checked={saveAddressToProfile}
                      onChange={(e) => setSaveAddressToProfile(e.target.checked)}
                      className="rounded border-stone-300 text-brand-maroon focus:ring-brand-maroon h-4 w-4"
                    />
                    <span>Save this address to my account</span>
                  </label>
                </div>
              )}
            </div>
          </section>

          {/* Optional Gift Wrap, Gift Message & Company GSTIN */}
          <section
            data-testid="checkout-gift-options"
            className="bg-white rounded-xl border border-stone-200 shadow-xs overflow-hidden"
          >
            <button
              type="button"
              onClick={() => setGiftOptionsOpen((prev) => !prev)}
              data-testid="toggle-gift-options-btn"
              className="w-full px-5 sm:px-6 py-4 flex items-center justify-between text-left min-h-[48px] hover:bg-stone-50 transition-colors"
            >
              <div>
                <span className="font-serif text-base font-medium text-stone-900 block">
                  Gifting &amp; Company Details (Optional)
                </span>
                <span className="text-xs text-stone-600">
                  Add gift wrap, message note, hide price on packing slip, or company GSTIN
                </span>
              </div>
              <span className="text-xs font-semibold text-brand-maroon">
                {giftOptionsOpen ? 'Hide' : 'Add'}
              </span>
            </button>
            {giftOptionsOpen && (
              <div className="px-5 sm:px-6 pb-5 pt-2 border-t border-stone-100 space-y-3 text-xs">
                <div className="flex flex-col sm:flex-row gap-3">
                  <label className="inline-flex items-center gap-2 cursor-pointer min-h-[44px]">
                    <input
                      type="checkbox"
                      data-testid="checkout-gift-wrap-checkbox"
                      checked={formData.giftWrap}
                      onChange={(e) => setFormData((prev) => ({ ...prev, giftWrap: e.target.checked }))}
                      className="rounded border-stone-300 text-brand-maroon h-4 w-4"
                    />
                    <span className="font-medium text-stone-800">Add cushioned gift wrap &amp; ribbon</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer min-h-[44px]">
                    <input
                      type="checkbox"
                      data-testid="checkout-hide-price-checkbox"
                      checked={formData.hidePriceOnPackingSlip}
                      onChange={(e) => setFormData((prev) => ({ ...prev, hidePriceOnPackingSlip: e.target.checked }))}
                      className="rounded border-stone-300 text-brand-maroon h-4 w-4"
                    />
                    <span className="font-medium text-stone-800">Hide item prices on packing slip</span>
                  </label>
                </div>

                <div>
                  <label htmlFor="checkout-gift-message" className="block font-medium text-stone-700 mb-1">
                    Gift Card Message (Max 250 characters)
                  </label>
                  <input
                    id="checkout-gift-message"
                    type="text"
                    data-testid="checkout-gift-message-input"
                    maxLength={250}
                    value={formData.giftMessage}
                    onChange={(e) => setFormData((prev) => ({ ...prev, giftMessage: e.target.value }))}
                    placeholder="Warm Diwali greetings from Indiranagar team"
                    className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-xs border border-stone-300 rounded-lg"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="checkout-company-name" className="block font-medium text-stone-700 mb-1">
                      Company / Organization (Optional)
                    </label>
                    <input
                      id="checkout-company-name"
                      type="text"
                      maxLength={120}
                      value={formData.companyName}
                      onChange={(e) => setFormData((prev) => ({ ...prev, companyName: e.target.value }))}
                      placeholder="Optional"
                      className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-xs border border-stone-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label htmlFor="checkout-gstin" className="block font-medium text-stone-700 mb-1">
                      Company GSTIN (Optional)
                    </label>
                    <input
                      id="checkout-gstin"
                      type="text"
                      maxLength={15}
                      data-testid="checkout-gstin-input"
                      value={formData.gstin}
                      onChange={(e) => setFormData((prev) => ({ ...prev, gstin: e.target.value.toUpperCase() }))}
                      placeholder="29ABCDE1234F1Z5"
                      className="w-full min-h-[44px] px-3.5 py-2 font-mono text-base sm:text-xs border border-stone-300 rounded-lg"
                    />
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* 3. Payment Method (Only selected row expands) */}
          <section className="bg-white rounded-xl border border-stone-200 p-5 sm:p-6 shadow-xs space-y-4">
            <h2 className="font-serif text-lg font-medium text-stone-900 border-b border-stone-100 pb-2.5">
              3. Payment Method
            </h2>

            <div className="space-y-3">
              {/* UPI Row */}
              <div
                className={`rounded-xl border transition-all ${
                  formData.paymentMethod === 'UPI_MERCHANT_QR'
                    ? 'border-brand-maroon bg-brand-cream/40 ring-1 ring-brand-maroon'
                    : 'border-stone-200 hover:border-stone-300'
                }`}
              >
                <label className="flex items-start gap-3 p-4 cursor-pointer min-h-[44px]">
                  <input
                    type="radio"
                    name="paymentMethod"
                    value="UPI_MERCHANT_QR"
                    disabled={!paymentSettings.isMerchantConfirmed}
                    checked={formData.paymentMethod === 'UPI_MERCHANT_QR'}
                    onChange={handleInputChange}
                    className="mt-1 text-brand-maroon focus:ring-brand-maroon h-4 w-4"
                  />
                  <div className="flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-stone-900">
                        UPI (Recommended)
                      </span>
                      <span className="text-xs px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded font-medium">
                        No extra fees
                      </span>
                    </div>
                    <p className="text-xs text-stone-600">
                      Pay with UPI. No extra fees.
                    </p>
                  </div>
                </label>

                {formData.paymentMethod === 'UPI_MERCHANT_QR' && (
                  <div className="px-4 pb-4 pt-2 border-t border-brand-sand/50 space-y-3">
                    {paymentSettings.upiVpa && (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white border border-stone-200 rounded text-xs font-mono text-stone-800">
                        <span>UPI ID:</span>
                        <span className="font-semibold text-brand-maroon">{paymentSettings.upiVpa}</span>
                      </div>
                    )}

                    {/* Desktop QR view — intent app buttons strictly hidden on desktop */}
                    <div
                      data-testid="checkout-desktop-upi-qr"
                      className="hidden md:flex items-center gap-4 p-3 bg-white rounded-lg border border-stone-200"
                    >
                      {desktopQrUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={desktopQrUrl}
                          alt="Merchant UPI QR preview"
                          className="w-24 h-24 rounded border border-stone-100 flex-shrink-0"
                        />
                      )}
                      <div className="text-xs text-stone-700 space-y-1">
                        <p className="font-semibold text-stone-900">
                          Scan the full UPI QR on the next step
                        </p>
                        <p>
                          After clicking Pay, scan with any UPI app (Google Pay, PhonePe, Paytm, BHIM) on your phone to complete your payment.
                        </p>
                      </div>
                    </div>

                    {/* Mobile UPI app selector — visible ONLY below md (768px) */}
                    <div className="md:hidden space-y-2" data-testid="checkout-mobile-upi-apps">
                      <span className="text-xs font-medium text-stone-700 block">
                        Preferred UPI App on This Phone
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        {[
                          { id: 'gpay', label: 'Google Pay', testId: 'upi-app-gpay' },
                          { id: 'phonepe', label: 'PhonePe', testId: 'upi-app-phonepe' },
                          { id: 'paytm', label: 'Paytm', testId: 'upi-app-paytm' },
                          { id: 'other', label: 'Other UPI App', testId: 'upi-app-other' },
                        ].map((app) => (
                          <button
                            key={app.id}
                            type="button"
                            data-testid={app.testId}
                            onClick={() => setSelectedUpiApp(app.id as any)}
                            className={`min-h-[44px] px-3 py-2 rounded-lg border text-xs font-semibold transition-all ${
                              selectedUpiApp === app.id
                                ? 'border-brand-maroon bg-white text-brand-maroon ring-1 ring-brand-maroon'
                                : 'border-stone-200 bg-white text-stone-800 hover:border-stone-300'
                            }`}
                          >
                            {app.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* COD Row */}
              {paymentSettings.codEnabled && (
                <div
                  className={`rounded-xl border transition-all ${
                    formData.paymentMethod === 'COD'
                      ? 'border-brand-maroon bg-brand-cream/40 ring-1 ring-brand-maroon'
                      : 'border-stone-200 hover:border-stone-300'
                  } ${codDisabled ? 'opacity-65' : ''}`}
                >
                  <label className="flex items-start gap-3 p-4 cursor-pointer min-h-[44px]">
                    <input
                      type="radio"
                      name="paymentMethod"
                      value="COD"
                      disabled={codDisabled}
                      checked={formData.paymentMethod === 'COD'}
                      onChange={handleInputChange}
                      className="mt-1 text-brand-maroon focus:ring-brand-maroon h-4 w-4"
                    />
                    <div className="flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-stone-900">
                          Cash on Delivery (COD)
                        </span>
                        {paymentSettings.codCourierChargePaise > 0 && (
                          <span className="text-xs px-2 py-0.5 bg-stone-100 text-stone-700 rounded font-medium">
                            + {formatPrice(paymentSettings.codCourierChargePaise)} COD handling
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-stone-600" data-testid={codDisabled ? 'cod-ineligible-reason' : undefined}>
                        {codDisabledByCap
                          ? `Available for orders up to ${formatPrice(paymentSettings.codMaxPaise)}. Please pay via UPI.`
                          : !codEligibility.eligible && codEligibility.reason
                          ? codEligibility.reason
                          : 'Pay in cash when your parcel arrives.'}
                      </p>
                    </div>
                  </label>

                  {formData.paymentMethod === 'COD' && !codDisabled && (
                    <div className="px-4 pb-4 pt-2 border-t border-brand-sand/50 space-y-2.5 text-xs">
                      {needsCodOtpSafeguard ? (
                        <div
                          data-testid="cod-otp-safeguard-banner"
                          className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-950 space-y-2"
                        >
                          <p className="font-semibold">
                            Confirmation required above {formatPrice(paymentSettings.codOtpThresholdPaise)}
                          </p>
                          <p className="text-amber-900">
                            Cash on Delivery orders over {formatPrice(paymentSettings.codOtpThresholdPaise)} require a quick WhatsApp / OTP confirmation before dispatch.
                          </p>
                          <label className="flex items-start gap-2.5 cursor-pointer pt-1">
                            <input
                              type="checkbox"
                              data-testid="cod-otp-confirm-checkbox"
                              checked={codSafeguardConfirmed}
                              onChange={(e) => {
                                setCodSafeguardConfirmed(e.target.checked);
                                setFieldErrors((prev) => ({ ...prev, codConfirm: undefined }));
                              }}
                              className="mt-0.5 rounded border-amber-400 text-brand-maroon focus:ring-brand-maroon h-4 w-4"
                            />
                            <span className="font-medium text-stone-900">
                              I agree to confirm this COD order on WhatsApp / OTP before dispatch.
                            </span>
                          </label>
                          {fieldErrors.codConfirm && (
                            <p className="text-xs text-red-700 font-medium">{fieldErrors.codConfirm}</p>
                          )}
                        </div>
                      ) : (
                        <p className="text-stone-600">
                          Pay with cash at doorstep delivery. Exact change is appreciated.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Right Column: Compact Summary & ONE Primary CTA */}
        <div className="lg:col-span-5">
          <div className="bg-white rounded-xl border border-stone-200 p-5 sm:p-6 shadow-xs space-y-4 lg:sticky lg:top-6">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h2 className="font-serif text-lg font-medium text-stone-900">
                Order Summary ({totalItems} {totalItems === 1 ? 'piece' : 'pieces'})
              </h2>
              {totalSavingsPaise > 0 && (
                <span
                  data-testid="checkout-you-save"
                  className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold"
                >
                  You save {formatPrice(totalSavingsPaise)}
                </span>
              )}
            </div>

            {/* Items with Thumbnail, Size, Qty, Remove */}
            <div className="divide-y divide-stone-100 max-h-64 overflow-y-auto space-y-3 pr-1">
              {items.map((item) => (
                <div key={item.id} className="pt-3 first:pt-0 flex items-start gap-3 text-xs">
                  <div className="w-12 h-12 rounded-lg overflow-hidden border border-stone-200 bg-brand-cream flex-shrink-0">
                    <SafeImage
                      src={item.imageUrl}
                      alt={item.name}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="flex-1 min-w-0 space-y-1">
                    <span className="font-semibold text-stone-900 block truncate">{item.name}</span>
                    <div className="flex items-center gap-2 text-stone-600">
                      {item.size && (
                        <span className="px-1.5 py-0.5 bg-brand-cream text-brand-maroon font-semibold rounded border border-brand-sand">
                          Size {item.size}
                        </span>
                      )}
                      <span>Qty: {item.quantity}</span>
                      <button
                        type="button"
                        data-testid={`checkout-remove-item-${item.id}`}
                        onClick={() => removeItem(item.id)}
                        className="text-stone-500 hover:text-red-700 inline-flex items-center gap-1 ml-1"
                        aria-label={`Remove ${item.name}`}
                      >
                        <TrashIcon className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    </div>
                  </div>
                  <span className="font-semibold text-stone-900 flex-shrink-0">
                    {formatPrice(item.pricePaise * item.quantity)}
                  </span>
                </div>
              ))}
            </div>

            {/* Coupon Code Collapsed by Default */}
            <div className="border-t border-stone-100 pt-3">
              {!showCouponBox && !appliedCoupon ? (
                <button
                  type="button"
                  data-testid="toggle-coupon-btn"
                  onClick={() => setShowCouponBox(true)}
                  className="text-xs font-semibold text-brand-maroon hover:underline"
                >
                  + Have a coupon code?
                </button>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                      placeholder="Enter coupon code"
                      className="flex-1 min-h-[44px] px-3 py-2 text-base sm:text-xs uppercase border border-stone-300 rounded-lg bg-stone-50 focus:bg-white focus:outline-none focus:border-brand-maroon"
                      disabled={isCheckingCoupon || Boolean(appliedCoupon)}
                    />
                    {appliedCoupon ? (
                      <button
                        type="button"
                        onClick={() => {
                          setAppliedCoupon(null);
                          setCouponMsg(null);
                          setCouponError(null);
                        }}
                        className="px-3 py-2 text-xs text-red-700 font-semibold hover:underline"
                      >
                        Remove
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleApplyCoupon}
                        disabled={isCheckingCoupon || !couponInput.trim()}
                        className="px-4 py-2 bg-stone-900 text-white rounded-lg text-xs font-semibold hover:bg-stone-800 disabled:opacity-50"
                      >
                        {isCheckingCoupon ? 'Checking...' : 'Apply'}
                      </button>
                    )}
                  </div>
                  {couponMsg && <p className="text-xs text-emerald-700 font-medium">{couponMsg}</p>}
                  {couponError && <p className="text-xs text-red-700 font-medium">{couponError}</p>}
                </div>
              )}
            </div>

            {/* NAVA Wallet Redemption */}
            <div data-testid="wallet-redemption-box" className="border-t border-stone-100 pt-3">
              {walletBalancePaise > 0 ? (
                <div className="p-3 bg-gradient-to-r from-amber-50 to-brand-cream/60 rounded-xl border border-amber-200 space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-stone-900">
                    <span className="flex items-center gap-1.5">
                      <SparklesIcon className="w-4 h-4 text-brand-maroon" />
                      NAVA Wallet
                    </span>
                    <span className="font-mono text-brand-maroon">{walletBalanceFormatted}</span>
                  </div>
                  <label className="flex items-center gap-2.5 cursor-pointer min-h-[44px]">
                    <input
                      type="checkbox"
                      data-testid="apply-wallet-toggle"
                      checked={applyWallet}
                      onChange={(e) => setApplyWallet(e.target.checked)}
                      className="rounded border-stone-300 text-brand-maroon focus:ring-brand-maroon h-4 w-4"
                    />
                    <span className="text-xs font-medium text-stone-900">
                      Use wallet credit (-{formatPrice(Math.min(walletBalancePaise, totalBeforeWalletPaise))})
                    </span>
                  </label>
                </div>
              ) : customerUser ? (
                <div className="p-3 bg-stone-50 rounded-xl border border-stone-200 text-xs text-stone-700 flex items-center justify-between">
                  <span>NAVA Wallet Balance</span>
                  <span className="font-mono font-semibold text-stone-900">{walletBalanceFormatted}</span>
                </div>
              ) : (
                <Link
                  href="/login?redirect=/checkout"
                  className="block mb-6 p-3.5 bg-amber-50/90 hover:bg-amber-100/80 rounded-xl border border-amber-200 transition-colors text-xs text-brand-maroon font-semibold"
                >
                  Have an account? Sign in to use wallet balance &rarr;
                </Link>
              )}
            </div>

            {/* Totals Breakdown */}
            <div className="space-y-2 text-xs border-t border-stone-100 pt-4">
              <div className="flex justify-between text-stone-700">
                <span>Subtotal</span>
                <span className="font-semibold text-stone-900">{formatPrice(subtotalPaise)}</span>
              </div>

              {appliedCoupon && (
                <div className="space-y-1">
                  <div className="flex justify-between text-emerald-700 font-medium">
                    <span>
                      Coupon ({appliedCoupon.couponCode})
                      {appliedCoupon.shippingWaived ? ' + Free Shipping' : ''}
                    </span>
                    <span>
                      {appliedCoupon.discountPaise > 0
                        ? `-${formatPrice(appliedCoupon.discountPaise)}`
                        : appliedCoupon.freeGift
                        ? 'Gift Included'
                        : 'Applied'}
                    </span>
                  </div>
                  {appliedCoupon.explanation && (
                    <p className="text-[11px] text-emerald-700/90" data-testid="applied-coupon-explanation">
                      {appliedCoupon.explanation}
                    </p>
                  )}
                </div>
              )}

              <div className="flex justify-between text-stone-700">
                <span>Delivery</span>
                <span className="font-medium text-stone-900">
                  {shippingPaise === 0 ? (
                    <span className="text-emerald-700 font-semibold">
                      {isTrialOrder ? 'FREE (₹1 Trial SKU)' : 'FREE'}
                    </span>
                  ) : (
                    formatPrice(shippingPaise)
                  )}
                </span>
              </div>

              {codFeePaise > 0 && (
                <div className="flex justify-between text-stone-700">
                  <span>COD Handling</span>
                  <span className="font-medium text-stone-900">{formatPrice(codFeePaise)}</span>
                </div>
              )}

              {applyWallet && walletDeductionPaise > 0 && (
                <div className="flex justify-between text-brand-maroon font-semibold">
                  <span>Wallet Applied</span>
                  <span>-{formatPrice(walletDeductionPaise)}</span>
                </div>
              )}

              <div className="border-t border-stone-100 pt-3 flex justify-between items-baseline">
                <span className="text-sm font-semibold text-stone-900">Total Payable</span>
                <span className="font-serif text-2xl font-bold text-brand-maroon">
                  {formatPrice(totalPayablePaise)}
                </span>
              </div>
            </div>

            {/* ONE Primary Submit Button */}
            <button
              type="submit"
              data-testid={isFullyPaidByWallet ? 'pay-with-wallet-btn' : 'checkout-submit-btn'}
              disabled={
                isSubmitting ||
                (formData.paymentMethod === 'UPI_MERCHANT_QR' && !paymentSettings.isMerchantConfirmed && !isFullyPaidByWallet) ||
                (formData.paymentMethod === 'COD' && (!paymentSettings.codEnabled || codDisabledByCap))
              }
              className="w-full min-h-[48px] py-3.5 px-4 rounded-xl text-sm font-semibold bg-brand-maroon hover:bg-brand-deepMaroon text-white transition-all shadow-sm flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <span>{primaryButtonLabel}</span>
            </button>

            {/* Verified Trust Strip */}
            <div
              data-testid="checkout-trust-strip"
              className="p-3 bg-stone-50 rounded-lg border border-stone-200 text-xs text-stone-700 flex items-center justify-center gap-2 text-center"
            >
              <ShieldCheckIcon className="w-4 h-4 text-brand-maroon flex-shrink-0" />
              <span>7-day size exchange · Secure payment · Made in Bengaluru</span>
            </div>

            <p className="text-xs text-stone-600 text-center">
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
                Returns
              </Link>
              .
            </p>
          </div>
        </div>
      </form>

      {/* Sticky Mobile Bottom Checkout Bar */}
      <div
        data-testid="checkout-mobile-sticky-bar"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-stone-200 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-lg flex items-center justify-between gap-3"
      >
        <div>
          <span className="text-xs text-stone-600 block">Total</span>
          <span className="font-serif text-lg font-bold text-brand-maroon">
            {formatPrice(totalPayablePaise)}
          </span>
        </div>
        <button
          type="submit"
          form="checkout-form"
          data-testid="checkout-mobile-submit-btn"
          disabled={isSubmitting}
          className="flex-1 min-h-[44px] py-2.5 px-4 bg-brand-maroon text-white rounded-xl text-xs font-semibold hover:bg-brand-deepMaroon disabled:opacity-60"
        >
          {primaryButtonLabel}
        </button>
      </div>
    </div>
  );
}
