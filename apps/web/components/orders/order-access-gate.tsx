'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ShieldCheckIcon, AlertCircleIcon, ArrowRightIcon, CheckIcon } from '@/components/icons';

interface OrderAccessGateProps {
  orderNumber: string;
}

export function OrderAccessGate({ orderNumber }: OrderAccessGateProps) {
  const [hydrated, setHydrated] = useState(false);
  const [contact, setContact] = useState('');

  useEffect(() => {
    setHydrated(true);
  }, []);
  const [otp, setOtp] = useState('');
  const [step, setStep] = useState<'request' | 'verify'>('request');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    if (!contact.trim()) {
      setError('Please enter your order email or 10-digit mobile number.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderNumber)}/otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'send', contact: contact.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Unable to dispatch verification code.');
      }
      setInfoMsg(data.message || 'Verification instructions sent.');
      setStep('verify');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send verification code.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!/^\d{6}$/.test(otp.trim())) {
      setError('Please enter the 6-digit verification code.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderNumber)}/otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'verify',
          contact: contact.trim(),
          otp: otp.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Invalid or expired verification code.');
      }
      window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setLoading(false);
    }
  };

  if (!hydrated) {
    return (
      <div className="max-w-md mx-auto px-4 py-16">
        <div className="bg-white rounded-2xl border border-brand-sand shadow-sm p-8 text-center text-xs text-stone-500">
          Loading verification options...
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto px-4 py-16 space-y-6" data-testid="order-access-gate">
      <div className="bg-white rounded-2xl border border-brand-sand shadow-sm p-6 sm:p-8 space-y-5 text-center">
        <div className="w-12 h-12 rounded-full bg-brand-cream border border-brand-gold/40 flex items-center justify-center text-brand-maroon mx-auto">
          <ShieldCheckIcon className="w-6 h-6" />
        </div>

        <div className="space-y-1.5">
          <span className="text-[11px] uppercase tracking-widest text-brand-darkGold font-semibold block">
            Protected Order Record
          </span>
          <h1 className="font-serif text-2xl font-normal text-stone-900">
            Verify Order Access
          </h1>
          <p className="text-xs text-stone-600 leading-relaxed">
            Order details for <span className="font-mono font-semibold text-stone-800">{orderNumber}</span> are protected. Sign in to your account or verify with your registered email/phone OTP.
          </p>
        </div>

        {error && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-center gap-2 text-left">
            <AlertCircleIcon className="w-4 h-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {infoMsg && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 flex items-center gap-2 text-left">
            <CheckIcon className="w-4 h-4 flex-shrink-0" />
            <span>{infoMsg}</span>
          </div>
        )}

        {step === 'request' ? (
          <form onSubmit={handleRequestOtp} className="space-y-3 text-left">
            <div>
              <label htmlFor="order-otp-contact" className="block text-xs font-medium text-stone-700 mb-1">
                Order Email or Phone Number
              </label>
              <input
                id="order-otp-contact"
                type="text"
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                placeholder="e.g. ananya@example.in or +919886011223"
                className="w-full px-3 py-2.5 text-xs border border-stone-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-brand-maroon"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              data-testid="request-order-otp-btn"
              className="w-full py-2.5 bg-brand-maroon hover:bg-brand-deepMaroon text-white rounded-lg text-xs font-semibold transition-colors disabled:opacity-50"
            >
              {loading ? 'Sending Verification Code...' : 'Send 6-Digit Verification OTP'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-3 text-left">
            <div>
              <label htmlFor="order-otp-code" className="block text-xs font-medium text-stone-700 mb-1">
                6-Digit Verification Passcode
              </label>
              <input
                id="order-otp-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="Enter 6-digit OTP"
                className="w-full min-h-[44px] px-3 py-2.5 text-base sm:text-sm font-mono tracking-widest border border-stone-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-brand-maroon"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              data-testid="verify-order-otp-btn"
              className="w-full py-2.5 bg-brand-maroon hover:bg-brand-deepMaroon text-white rounded-lg text-xs font-semibold transition-colors disabled:opacity-50"
            >
              {loading ? 'Verifying...' : 'Unlock Order View'}
            </button>
            <button
              type="button"
              onClick={() => {
                setStep('request');
                setOtp('');
                setError(null);
              }}
              className="w-full text-[11px] text-stone-500 hover:text-stone-800 py-1"
            >
              Change contact or resend code
            </button>
          </form>
        )}

        <div className="pt-4 border-t border-stone-100 flex flex-col gap-2">
          <Link
            href={`/login?redirect=${encodeURIComponent(`/orders/${orderNumber}`)}`}
            className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-4 bg-stone-900 hover:bg-stone-800 text-white rounded-lg text-xs font-semibold transition-colors"
          >
            <span>Sign In to View Account Orders</span>
            <ArrowRightIcon className="w-3.5 h-3.5" />
          </Link>
          <Link
            href="/track"
            className="text-xs text-stone-500 hover:text-brand-maroon py-1"
          >
            Or check public shipment milestone on Track Order
          </Link>
        </div>
      </div>
    </div>
  );
}
