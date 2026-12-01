'use client';

import React, { useState } from 'react';
import type { DiscountCalculationResult } from '@nava/domain';

interface SimCouponOption {
  id: string;
  code: string;
  description: string;
  promoKind?: string;
}

interface AdminCouponSimulatorTabProps {
  coupons: SimCouponOption[];
}

export function AdminCouponSimulatorTab({ coupons }: AdminCouponSimulatorTabProps) {
  const [selectedCode, setSelectedCode] = useState(coupons[0]?.code || '');
  const [subtotalRupees, setSubtotalRupees] = useState('3500');
  const [shippingRupees, setShippingRupees] = useState('150');
  const [paymentMethod, setPaymentMethod] = useState('UPI_MERCHANT_QR');
  const [customerSegment, setCustomerSegment] = useState('NEW');
  const [priorOrders, setPriorOrders] = useState('0');
  const [running, setRunning] = useState(false);
  const [simResult, setSimResult] = useState<{
    result: DiscountCalculationResult;
    effectiveSubtotalPaise: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSimulate = async (e: React.FormEvent) => {
    e.preventDefault();
    setRunning(true);
    setError(null);
    setSimResult(null);

    try {
      const res = await fetch('/api/admin/promotions/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: selectedCode.trim().toUpperCase(),
          subtotalPaise: Math.round(Number(subtotalRupees || 0) * 100),
          shippingPaise: Math.round(Number(shippingRupees || 0) * 100),
          paymentMethod,
          customerSegment,
          priorVerifiedOrderCount: Number(priorOrders || 0),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message || data.error || 'Simulation failed.');
      } else {
        setSimResult({
          result: data.result,
          effectiveSubtotalPaise: data.effectiveSubtotalPaise,
        });
      }
    } catch {
      setError('Network error running coupon simulation.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="bg-white border border-stone-200 rounded-xl p-5 sm:p-6 space-y-5" data-testid="coupon-simulator-panel">
      <div>
        <h2 className="font-serif text-lg font-bold text-stone-900">
          Interactive Coupon &amp; Margin Simulator
        </h2>
        <p className="text-[13px] text-stone-600 mt-0.5">
          Test any coupon against cart value, payment mode, and customer eligibility without incrementing usage counts.
        </p>
      </div>

      <form onSubmit={handleSimulate} className="grid grid-cols-1 md:grid-cols-3 gap-4 text-[13px]">
        <div>
          <label className="block font-semibold text-stone-800 mb-1">Coupon Code</label>
          <input
            list="simulator-coupon-list"
            value={selectedCode}
            onChange={(e) => setSelectedCode(e.target.value.toUpperCase())}
            placeholder="Enter or pick code (e.g. BRIDAL10)"
            data-testid="sim-code-input"
            className="w-full font-mono uppercase border border-stone-300 rounded px-3 py-2 min-h-[44px]"
            required
          />
          <datalist id="simulator-coupon-list">
            {coupons.map((c) => (
              <option key={c.id} value={c.code}>
                {c.promoKind || ''} - {c.description}
              </option>
            ))}
          </datalist>
        </div>

        <div>
          <label className="block font-semibold text-stone-800 mb-1">Cart Subtotal (INR)</label>
          <input
            type="number"
            min="1"
            value={subtotalRupees}
            onChange={(e) => setSubtotalRupees(e.target.value)}
            data-testid="sim-subtotal-input"
            className="w-full border border-stone-300 rounded px-3 py-2 min-h-[44px]"
          />
        </div>

        <div>
          <label className="block font-semibold text-stone-800 mb-1">Shipping Fee (INR)</label>
          <input
            type="number"
            min="0"
            value={shippingRupees}
            onChange={(e) => setShippingRupees(e.target.value)}
            className="w-full border border-stone-300 rounded px-3 py-2 min-h-[44px]"
          />
        </div>

        <div>
          <label className="block font-semibold text-stone-800 mb-1">Payment Method</label>
          <select
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value)}
            data-testid="sim-payment-method-select"
            className="w-full border border-stone-300 rounded px-3 py-2 min-h-[44px]"
          >
            <option value="UPI_MERCHANT_QR">UPI Merchant QR (Prepaid)</option>
            <option value="COD">Cash on Delivery (COD)</option>
            <option value="NET_BANKING_DIRECT">Bank Transfer (NEFT / RTGS)</option>
          </select>
        </div>

        <div>
          <label className="block font-semibold text-stone-800 mb-1">Customer Segment</label>
          <select
            value={customerSegment}
            onChange={(e) => setCustomerSegment(e.target.value)}
            data-testid="sim-segment-select"
            className="w-full border border-stone-300 rounded px-3 py-2 min-h-[44px]"
          >
            <option value="NEW">New Collector</option>
            <option value="ACTIVE">Active (1 order)</option>
            <option value="REPEAT">Repeat (2+ orders)</option>
            <option value="VIP">VIP Collector</option>
            <option value="BRIDAL">Bridal Enquiry Lead</option>
          </select>
        </div>

        <div>
          <label className="block font-semibold text-stone-800 mb-1">Prior Verified Orders</label>
          <input
            type="number"
            min="0"
            value={priorOrders}
            onChange={(e) => setPriorOrders(e.target.value)}
            data-testid="sim-prior-orders-input"
            className="w-full border border-stone-300 rounded px-3 py-2 min-h-[44px]"
          />
        </div>

        <div className="md:col-span-3 flex justify-end">
          <button
            type="submit"
            disabled={running || !selectedCode.trim()}
            data-testid="run-simulation-btn"
            className="min-h-[44px] px-5 py-2 rounded-md bg-brand-maroon hover:bg-brand-maroon-dark text-white font-semibold cursor-pointer disabled:opacity-50"
          >
            {running ? 'Simulating...' : 'Run Simulation (Zero-Consumption)'}
          </button>
        </div>
      </form>

      {error && (
        <div className="p-3 rounded-lg border border-rose-200 bg-rose-50 text-rose-900 text-[13px]">
          {error}
        </div>
      )}

      {simResult && (
        <div
          data-testid="sim-result-box"
          className={`p-4 rounded-xl border space-y-2 text-[13px] ${
            simResult.result.isValid
              ? 'bg-emerald-50/70 border-emerald-200 text-stone-900'
              : 'bg-amber-50 border-amber-200 text-stone-900'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold">
              {simResult.result.isValid
                ? `Eligible: ${simResult.result.couponCode} (${simResult.result.promoKind || 'STANDARD'})`
                : `Rejected: ${simResult.result.couponCode}`}
            </span>
            <span className="text-xs font-mono text-stone-600">Non-consuming preview</span>
          </div>

          {simResult.result.isValid ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-emerald-200/70">
              <div>
                <span className="block text-xs text-stone-600">Product Discount</span>
                <span className="font-bold text-emerald-900 text-base">
                  -₹{(simResult.result.discountPaise / 100).toLocaleString('en-IN')}
                </span>
              </div>
              <div>
                <span className="block text-xs text-stone-600">Shipping Benefit</span>
                <span className="font-semibold text-stone-900">
                  {simResult.result.shippingWaived
                    ? `FREE SHIPPING (-₹${((simResult.result.shippingDiscountPaise || 0) / 100).toLocaleString('en-IN')})`
                    : 'Standard shipping'}
                </span>
              </div>
              <div>
                <span className="block text-xs text-stone-600">Net Subtotal After Promo</span>
                <span className="font-bold text-brand-maroon text-base">
                  ₹{(simResult.result.discountedSubtotalPaise / 100).toLocaleString('en-IN')}
                </span>
              </div>
              {simResult.result.freeGift && (
                <div className="sm:col-span-3 text-emerald-900 font-semibold">
                  Free Gift Unlocked: {simResult.result.freeGift.title} (SKU: {simResult.result.freeGift.sku})
                </div>
              )}
              {simResult.result.explanation && (
                <div className="sm:col-span-3 text-xs text-stone-700">
                  Rule Summary: {simResult.result.explanation}
                </div>
              )}
            </div>
          ) : (
            <p className="text-amber-950 font-medium">{simResult.result.rejectionReason}</p>
          )}
        </div>
      )}
    </div>
  );
}
