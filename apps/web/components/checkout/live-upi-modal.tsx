'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { CheckIcon, AlertCircleIcon } from '@/components/icons';

export interface LiveUpiModalProps {
  isOpen: boolean;
  onClose: () => void;
  orderNumber: string;
  amountRupees: string;
  amountFormatted: string;
  upiVpa: string;
  merchantName: string;
  upiUri: string;
  qrDataUrl: string;
  appDeepLinks: {
    gpay: string;
    phonepe: string;
    paytm: string;
    bhim: string;
    genericUpi: string;
  };
  selectedApp?: 'gpay' | 'phonepe' | 'paytm' | 'bhim' | 'qr';
  paymentMode?: 'UPI' | 'NET_BANKING_DIRECT';
  onPaymentConfirmed?: () => void;
}

export function LiveUpiModal({
  isOpen,
  onClose,
  orderNumber,
  amountRupees,
  amountFormatted,
  upiVpa,
  merchantName,
  upiUri,
  qrDataUrl,
  appDeepLinks,
  selectedApp = 'gpay',
  paymentMode = 'UPI',
  onPaymentConfirmed,
}: LiveUpiModalProps) {
  const router = useRouter();

  // 15-Minute Countdown Timer (in seconds)
  const [timeLeftSeconds, setTimeLeftSeconds] = useState(15 * 60);
  const [isCopied, setIsCopied] = useState(false);

  // UTR Drawer State
  const [showUtrDrawer, setShowUtrDrawer] = useState(false);
  const [utrInput, setUtrInput] = useState('');
  const [isSubmittingUtr, setIsSubmittingUtr] = useState(false);
  const [utrError, setUtrError] = useState<string | null>(null);

  // Simulation State
  const [isSimulating, setIsSimulating] = useState(false);
  const [isConfirmed, setIsConfirmed] = useState(false);

  // Countdown timer effect
  useEffect(() => {
    if (!isOpen) return;
    const timer = setInterval(() => {
      setTimeLeftSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [isOpen]);

  const formatTimer = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  // Live 2-second status poller
  useEffect(() => {
    if (!isOpen || isConfirmed) return;

    let isMounted = true;
    const pollInterval = setInterval(async () => {
      try {
        const res = await fetch(`/api/orders/${orderNumber}/payment-status`, { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (data.paymentStatus === 'PAID' || data.orderStatus === 'PAYMENT_CONFIRMED' || data.paymentStatus === 'CONFIRMED' || data.paymentStatus === 'VERIFIED') {
            if (isMounted) {
              setIsConfirmed(true);
              setTimeout(() => {
                if (onPaymentConfirmed) {
                  onPaymentConfirmed();
                } else {
                  window.location.href = `/checkout/success?order=${encodeURIComponent(orderNumber)}`;
                }
              }, 500);
            }
          }
        }
      } catch (_e) {
        // Silently retry on next tick
      }
    }, 2000);

    return () => {
      isMounted = false;
      clearInterval(pollInterval);
    };
  }, [isOpen, orderNumber, isConfirmed, router, onPaymentConfirmed]);

  const handleCopyVpa = async () => {
    try {
      await navigator.clipboard.writeText(upiVpa);
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2000);
    } catch {
      // Fallback
    }
  };

  const handleManualUtrSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUtrError(null);

    const cleanUtr = utrInput.trim();
    if (!/^[0-9A-Za-z]{12,22}$/.test(cleanUtr)) {
      setUtrError('Please enter a valid 12-digit Indian Bank UTR.');
      return;
    }

    setIsSubmittingUtr(true);
    try {
      const res = await fetch(`/api/orders/${orderNumber}/confirm-upi`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ utr: cleanUtr }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Payment confirmation failed');
      }
      setIsConfirmed(true);
      setTimeout(() => {
        if (onPaymentConfirmed) {
          onPaymentConfirmed();
        } else {
          window.location.href = `/checkout/success?order=${encodeURIComponent(orderNumber)}`;
        }
      }, 500);
    } catch (err) {
      setUtrError(err instanceof Error ? err.message : 'Failed to confirm UTR.');
    } finally {
      setIsSubmittingUtr(false);
    }
  };

  const handleSimulateBankWebhook = async () => {
    setIsSimulating(true);
    try {
      const res = await fetch(`/api/orders/${orderNumber}/confirm-upi`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isSandbox: true, utr: `4312${Date.now().toString().slice(-8)}` }),
      });
      if (res.ok) {
        setIsConfirmed(true);
        setTimeout(() => {
          if (onPaymentConfirmed) {
            onPaymentConfirmed();
          } else {
            window.location.href = `/checkout/success?order=${encodeURIComponent(orderNumber)}`;
          }
        }, 500);
      }
    } catch (_e) {
      // Ignore
    } finally {
      setIsSimulating(false);
    }
  };

  if (!isOpen) return null;

  // Selected app label & deep link
  let appName = 'UPI App';
  let appDeepLink = upiUri;
  let testId = 'generic-upi-deep-link';

  if (selectedApp === 'gpay') {
    appName = 'Google Pay';
    appDeepLink = appDeepLinks.gpay;
    testId = 'gpay-deep-link';
  } else if (selectedApp === 'phonepe') {
    appName = 'PhonePe';
    appDeepLink = appDeepLinks.phonepe;
    testId = 'phonepe-deep-link';
  } else if (selectedApp === 'paytm') {
    appName = 'Paytm';
    appDeepLink = appDeepLinks.paytm;
    testId = 'paytm-deep-link';
  } else if (selectedApp === 'bhim') {
    appName = 'BHIM / Any UPI App';
    appDeepLink = appDeepLinks.bhim;
    testId = 'bhim-deep-link';
  } else {
    appName = 'Installed UPI App';
    appDeepLink = upiUri;
    testId = 'upi-intent-link';
  }

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-stone-900/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div
        className="bg-white rounded-2xl max-w-lg w-full border border-stone-200 shadow-2xl overflow-hidden relative animate-in fade-in zoom-in-95 duration-200"
        data-testid="live-upi-payment-sheet"
      >
        {/* Luxury Header */}
        <div className="bg-brand-maroon text-white p-5 flex items-center justify-between">
          <div>
            <span className="text-[10px] tracking-widest uppercase text-brand-lightGold font-semibold block">
              {paymentMode === 'NET_BANKING_DIRECT'
                ? 'Direct Bank Wire & Cards Settlement'
                : '100% Zero-MDR Merchant Checkout'}
            </span>
            <h2 className="font-serif text-lg font-bold">
              Pay {amountFormatted}
            </h2>
            <span className="text-xs text-stone-300 font-mono">
              Order: {orderNumber}
            </span>
          </div>

          <div className="text-right">
            <span className="text-[10px] text-brand-lightGold block uppercase tracking-wider">
              Session Expires
            </span>
            <span className="font-mono text-sm font-bold bg-white/10 px-2 py-0.5 rounded border border-white/20">
              {formatTimer(timeLeftSeconds)}
            </span>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-6">
          {/* Confirmed Animation Banner */}
          {isConfirmed ? (
            <div className="p-6 bg-emerald-50 border border-emerald-200 rounded-xl text-center space-y-2">
              <div className="w-12 h-12 rounded-full bg-emerald-600 text-white flex items-center justify-center mx-auto shadow">
                <CheckIcon className="w-7 h-7" />
              </div>
              <h3 className="font-serif text-lg font-bold text-emerald-900">
                Payment Received &amp; Verified!
              </h3>
              <p className="text-xs text-emerald-700">
                Automated multi-channel confirmation dispatched. Redirecting to receipt...
              </p>
            </div>
          ) : (
            <>
              {paymentMode === 'NET_BANKING_DIRECT' && (
                <div className="p-4 bg-brand-cream/60 border border-brand-sand/80 rounded-xl space-y-2.5 text-xs text-stone-700">
                  <div className="flex items-center justify-between border-b border-brand-sand/50 pb-2">
                    <span className="font-serif font-bold text-stone-900">Direct Studio Settlement Details</span>
                    <span className="text-[10px] bg-blue-100 text-blue-800 font-semibold px-2 py-0.5 rounded">IMPS / NEFT / Cards</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div>
                      <span className="text-stone-400 block uppercase tracking-wider text-[9px] font-semibold">Beneficiary Name</span>
                      <span className="font-bold text-stone-900">{merchantName}</span>
                    </div>
                    <div>
                      <span className="text-stone-400 block uppercase tracking-wider text-[9px] font-semibold">Account / UPI VPA</span>
                      <span className="font-mono font-bold text-brand-maroon select-all">{upiVpa}</span>
                    </div>
                    <div>
                      <span className="text-stone-400 block uppercase tracking-wider text-[9px] font-semibold">Bank / Partner</span>
                      <span className="font-medium text-stone-800">HDFC Bank / BharatPe</span>
                    </div>
                    <div>
                      <span className="text-stone-400 block uppercase tracking-wider text-[9px] font-semibold">Transfer Reference</span>
                      <span className="font-mono font-bold text-stone-900 select-all">NAVA-{orderNumber}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Primary 1-Tap App Deep-Link Button */}
              <div className="space-y-2">
                <a
                  href={appDeepLink}
                  data-testid={testId}
                  className="w-full py-3.5 px-4 bg-brand-maroon hover:bg-brand-deepMaroon text-white font-semibold rounded-xl text-sm flex items-center justify-center gap-2 shadow-md transition-all"
                >
                  <span>1-Tap Pay with {appName}</span>
                  <span className="font-mono text-xs opacity-90">({amountFormatted})</span>
                </a>
                <p className="text-[11px] text-stone-500 text-center">
                  Opens directly in {appName} on mobile devices with exact ₹{amountRupees} locked in.
                </p>
              </div>

              {/* High-Contrast Dynamic Scannable QR Code */}
              <div className="bg-stone-50 border border-stone-200 rounded-xl p-4 text-center space-y-3">
                <span className="text-xs font-semibold text-stone-800 block">
                  Or Scan Merchant QR Code from Desktop / Another Device
                </span>

                <div className="inline-block p-2 bg-white rounded-xl border border-stone-200 shadow-inner">
                  {qrDataUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={qrDataUrl}
                      alt="Scannable Dynamic NPCI UPI QR"
                      data-testid="upi-qr-image"
                      className="w-48 h-48 mx-auto rounded-lg"
                    />
                  ) : (
                    <div className="w-48 h-48 bg-stone-100 flex items-center justify-center text-xs text-stone-400">
                      Generating QR...
                    </div>
                  )}
                </div>

                {/* Beneficiary VPA Info */}
                <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 text-xs">
                  <span className="text-stone-500">Merchant:</span>
                  <span className="font-semibold text-stone-900">{merchantName}</span>
                  <span className="text-stone-300">|</span>
                  <span className="text-stone-500">VPA:</span>
                  <span className="font-mono font-bold text-stone-900 break-all">{upiVpa}</span>
                  <button
                    type="button"
                    onClick={handleCopyVpa}
                    className="text-[11px] text-brand-maroon font-semibold underline hover:text-brand-deepMaroon"
                  >
                    {isCopied ? 'Copied!' : 'Copy'}
                  </button>
                </div>

                <div className="text-[10px] text-stone-500">
                  Accepted on Google Pay, PhonePe, Paytm, BHIM, Cred, Navi &amp; All NPCI UPI Apps
                </div>
              </div>

              {/* Automatic Live Polling Indicator */}
              <div className="flex items-center justify-center gap-2 text-xs text-stone-500">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                <span>Waiting for UPI bank credit... (Auto-confirms instantly)</span>
              </div>

              {/* Expandable Manual UTR Drawer */}
              <div className="border-t border-stone-100 pt-3">
                <button
                  type="button"
                  data-testid="toggle-manual-utr"
                  onClick={() => setShowUtrDrawer(!showUtrDrawer)}
                  className="w-full text-xs text-stone-600 hover:text-stone-900 font-semibold flex items-center justify-between py-1"
                >
                  <span>Already Paid? Confirm / Enter 12-Digit Bank UTR</span>
                  <span>{showUtrDrawer ? '▲' : '▼'}</span>
                </button>

                {showUtrDrawer && (
                  <form onSubmit={handleManualUtrSubmit} className="mt-3 space-y-2">
                    <input
                      type="text"
                      maxLength={22}
                      placeholder="Enter 12-digit UPI UTR / RRN (e.g. 431289123456)"
                      value={utrInput}
                      onChange={(e) => setUtrInput(e.target.value.toUpperCase())}
                      data-testid="modal-utr-input"
                      className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-brand-maroon font-mono uppercase"
                    />
                    {utrError && (
                      <p className="text-[11px] text-red-600 flex items-center gap-1">
                        <AlertCircleIcon className="w-3.5 h-3.5" />
                        <span>{utrError}</span>
                      </p>
                    )}
                    <button
                      type="submit"
                      disabled={isSubmittingUtr || !utrInput.trim()}
                      data-testid="modal-utr-submit-btn"
                      className="w-full py-2 bg-stone-900 hover:bg-stone-800 text-white rounded-lg text-xs font-semibold disabled:opacity-50"
                    >
                      {isSubmittingUtr ? 'Verifying Reference...' : 'Submit 12-Digit UTR'}
                    </button>
                  </form>
                )}
              </div>

              {/* Testing / Sandbox Simulation Trigger */}
              <div className="border-t border-stone-100 pt-3 flex flex-col sm:flex-row items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handleSimulateBankWebhook}
                  disabled={isSimulating}
                  data-testid="simulate-bank-webhook-btn"
                  className="text-[11px] text-brand-darkGold hover:text-brand-maroon font-semibold underline flex items-center gap-1"
                >
                  <span>⚡ Simulate Bank Credit Webhook (Test)</span>
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  className="text-xs text-stone-500 hover:text-stone-800 font-medium"
                >
                  Close &amp; View Details
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
