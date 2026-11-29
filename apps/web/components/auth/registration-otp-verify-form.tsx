'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRightIcon, CheckIcon } from '@/components/icons';
import { sanitizeRedirectPath } from '@/lib/redirect-utils';

interface RegistrationOtpVerifyFormProps {
  identifier: string;
  notice: string;
  redirectUrl: string;
  onError: (msg: string | null) => void;
  onSuccess: (msg: string) => void;
  onBack: () => void;
}

export function RegistrationOtpVerifyForm({
  identifier,
  notice,
  redirectUrl,
  onError,
  onSuccess,
  onBack,
}: RegistrationOtpVerifyFormProps) {
  const router = useRouter();
  const [otp, setOtp] = useState('');
  const [verifying, setVerifying] = useState(false);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    onError(null);
    const cleanOtp = otp.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      onError('Please enter the 6-digit verification code.');
      return;
    }

    setVerifying(true);
    try {
      const res = await fetch('/api/auth/verify-registration', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier,
          otp: cleanOtp,
          redirect: redirectUrl,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || data.message || 'Verification failed.');
      }

      onSuccess('Verification complete! Redirecting...');
      const safeTarget = sanitizeRedirectPath(data.redirectTo || redirectUrl, '/account');
      router.refresh();
      window.location.assign(safeTarget);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <form onSubmit={handleVerify} className="space-y-4">
      <div
        role="status"
        data-testid="registration-verification-notice"
        className="p-3.5 bg-amber-50 border border-amber-200 text-amber-900 text-xs rounded-xl leading-relaxed flex items-start gap-2.5"
      >
        <CheckIcon className="w-4 h-4 mt-0.5 flex-shrink-0 text-amber-700" />
        <span>{notice}</span>
      </div>

      <div>
        <label
          htmlFor="reg-verify-otp"
          className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1.5"
        >
          6-Digit Verification Code *
        </label>
        <input
          id="reg-verify-otp"
          name="otp"
          data-testid="reg-verify-otp-input"
          type="text"
          inputMode="numeric"
          pattern="\d{6}"
          maxLength={6}
          required
          value={otp}
          onChange={(e) => setOtp(e.target.value)}
          placeholder="Enter 6-digit code"
          className="w-full px-4 py-2.5 text-sm bg-stone-50 border border-stone-200 rounded-xl focus:border-brand-maroon focus:bg-white focus:outline-none transition-colors tracking-widest"
        />
      </div>

      <button
        type="submit"
        disabled={verifying}
        data-testid="reg-verify-submit-btn"
        className="w-full py-3 px-4 min-h-[44px] bg-brand-maroon hover:bg-brand-deepMaroon text-white font-medium text-xs rounded-xl tracking-wider uppercase transition-colors shadow-sm disabled:opacity-60 flex items-center justify-center gap-2"
      >
        <span>{verifying ? 'Verifying...' : 'Verify & Complete Account'}</span>
        <ArrowRightIcon className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onClick={onBack}
        className="w-full min-h-[44px] text-xs text-stone-600 hover:text-brand-maroon underline-offset-2 hover:underline"
      >
        Use a different email or mobile number
      </button>
    </form>
  );
}
