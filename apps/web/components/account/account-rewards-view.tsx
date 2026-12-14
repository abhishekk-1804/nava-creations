'use client';

import React, { useEffect, useState } from 'react';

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
  balancePaise: number;
  balanceFormatted: string;
  totalEarnedFormatted: string;
  totalSpentFormatted: string;
  referralCode: string;
  transactions: WalletTransaction[];
}

export function AccountRewardsView() {
  const [wallet, setWallet] = useState<WalletSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [codeInput, setCodeInput] = useState('');
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/customer/wallet', { cache: 'no-store' });
      const data = await res.json();
      if (data.wallet) setWallet(data.wallet);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleCopyShare = async () => {
    if (!wallet?.referralCode) return;
    const msg = `Shop handcrafted Bengaluru bangles at NAVA CREATIONS with my referral code ${wallet.referralCode} for ₹200 off!`;
    await navigator.clipboard.writeText(msg).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeInput.trim()) return;
    setFeedback(null);
    const res = await fetch('/api/customer/wallet/redeem-referral', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: codeInput.trim() }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setFeedback({ type: 'ok', text: data.message || 'Referral applied!' });
      if (data.wallet) setWallet(data.wallet);
      setCodeInput('');
    } else {
      setFeedback({ type: 'err', text: data.error || 'Could not redeem referral code.' });
    }
  };

  return (
    <div className="space-y-6" data-testid="account-rewards-page">
      <div className="bg-brand-burgundy text-white rounded-2xl p-6 space-y-4">
        <div>
          <span className="text-xs uppercase tracking-widest text-brand-lightGold block">
            NAVA Atelier Wallet
          </span>
          <div className="font-serif text-3xl font-semibold mt-1" data-testid="rewards-wallet-balance">
            {loading ? '₹0.00' : wallet?.balanceFormatted || '₹0.00'}
          </div>
          <p className="text-[13px] text-stone-200 mt-1">
            Ledger-backed studio cashback and referral credits. Apply directly at checkout.
          </p>
        </div>

        {wallet?.referralCode && (
          <div className="p-4 rounded-xl bg-white/10 border border-white/20 flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-xs text-stone-200 block">Your Personal Referral Code</span>
              <span className="font-mono text-base font-bold text-brand-lightGold">
                {wallet.referralCode}
              </span>
            </div>
            <button
              type="button"
              onClick={handleCopyShare}
              data-testid="copy-referral-share-btn"
              className="min-h-[44px] px-4 py-2 bg-amber-400 hover:bg-amber-300 text-stone-950 rounded-xl text-[13px] font-semibold"
            >
              {copied ? 'Copied Invite!' : 'Share Referral Invite'}
            </button>
          </div>
        )}
      </div>

      <form onSubmit={handleRedeem} className="bg-white rounded-2xl border border-brand-sand p-5 space-y-3 text-[13px]">
        <label htmlFor="redeem-referral-input" className="block font-semibold text-stone-900">
          Have a Friend&apos;s Referral Code?
        </label>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            id="redeem-referral-input"
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
            placeholder="Enter referral code"
            className="flex-1 min-h-[44px] px-3.5 py-2 text-base sm:text-[13px] border border-stone-300 rounded-xl"
          />
          <button
            type="submit"
            className="min-h-[44px] px-5 py-2 bg-brand-maroon text-white rounded-xl font-semibold hover:bg-brand-deepMaroon"
          >
            Apply Code
          </button>
        </div>
        {feedback && (
          <p className={feedback.type === 'ok' ? 'text-emerald-700' : 'text-rose-700'}>{feedback.text}</p>
        )}
      </form>

      <div className="bg-white rounded-2xl border border-brand-sand p-5 space-y-3">
        <h2 className="font-serif text-lg font-medium text-stone-900">Wallet Ledger History</h2>
        {loading ? (
          <p className="text-[13px] text-stone-500">Loading transactions...</p>
        ) : !wallet || wallet.transactions.length === 0 ? (
          <p className="text-[13px] text-stone-600" data-testid="wallet-empty-state">
            No wallet transactions yet. Cashback is credited automatically after delivered orders clear return protection.
          </p>
        ) : (
          <div className="divide-y divide-stone-100 text-[13px]">
            {wallet.transactions.map((tx) => (
              <div key={tx.id} className="py-3 flex items-center justify-between gap-3">
                <div>
                  <div className="font-medium text-stone-900">{tx.description}</div>
                  <div className="text-xs text-stone-500">
                    {new Date(tx.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
                  </div>
                </div>
                <span className={tx.type === 'CREDIT' ? 'font-semibold text-emerald-700' : 'font-semibold text-stone-900'}>
                  {tx.type === 'CREDIT' ? '+' : '-'}{tx.amountFormatted}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
