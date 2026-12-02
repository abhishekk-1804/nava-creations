'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import type {
  ExecutiveAnalyticsDto,
  DailyFinancialMetric,
} from '@/lib/analytics-service';
import {
  exportAnalyticsToExcel,
  exportAnalyticsToPdf,
  exportAnalyticsToWord,
} from '@/lib/export-reports';
import { formatFunnelDropOffLabel, formatPercentage } from '@/lib/format-utils';
import { AdminAttributionAdSpend } from '@/components/admin/admin-attribution-ad-spend';

interface ExecutiveAnalyticsProps {
  analytics: ExecutiveAnalyticsDto;
}

type PeriodType = '7D' | '30D' | '90D' | 'All Time';

export function ExecutiveAnalytics({ analytics }: ExecutiveAnalyticsProps) {
  const [isAnalyticsOpen, setIsAnalyticsOpen] = useState(false);
  const [selectedPeriod, setSelectedPeriod] = useState<PeriodType>('30D');
  const [activeTrendTab, setActiveTrendTab] = useState<'financial' | 'volume'>('financial');

  // Interactive What-If Simulator State
  const [simDiscount, setSimDiscount] = useState<number>(10); // 0% to 30%
  const [simRoas, setSimRoas] = useState<number>(3.0); // 2.0x to 8.0x
  const [simUpiShare, setSimUpiShare] = useState<number>(80); // 40% to 95%

  const formatRupees = (amount: number): string => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0,
    }).format(amount);
  };

  const formatShortRupees = (amount: number): string => {
    if (amount >= 10000000) return `₹${(amount / 10000000).toFixed(2)} Cr`;
    if (amount >= 100000) return `₹${(amount / 100000).toFixed(2)} Lakh`;
    if (amount >= 1000) return `₹${(amount / 1000).toFixed(1)}k`;
    return `₹${amount}`;
  };

  // Period filtering calculation (real DB figures, no synthetic multipliers)
  const periodFilteredData = useMemo(() => {
    const rawTrends = analytics.dailyTrends || [];
    let sliceDays = 30;
    if (selectedPeriod === '7D') {
      sliceDays = 7;
    } else if (selectedPeriod === '30D') {
      sliceDays = 30;
    } else {
      sliceDays = rawTrends.length;
    }

    const filteredTrends = rawTrends.slice(Math.max(0, rawTrends.length - sliceDays));
    const useTrendSum = selectedPeriod === '7D';
    const grossRev = useTrendSum
      ? filteredTrends.reduce((s, d) => s + d.revenue, 0)
      : analytics.grossRevenueRupees;
    const orders = useTrendSum
      ? filteredTrends.reduce((s, d) => s + d.orderCount, 0)
      : analytics.totalOrders;
    const ebitda = useTrendSum
      ? filteredTrends.reduce((s, d) => s + d.ebitda, 0)
      : analytics.estimatedEbitdaRupees;

    return {
      trends: filteredTrends,
      grossRevenueRupees: grossRev,
      totalOrders: orders,
      averageOrderValueRupees: orders > 0 ? Math.round(grossRev / orders) : 0,
      estimatedEbitdaRupees: ebitda,
      netMarginRupees: ebitda,
    };
  }, [analytics, selectedPeriod]);

  // What-If Simulation Calculations (Scenario Simulation)
  const simulationResults = useMemo(() => {
    const baselineMonthlyRevenue = periodFilteredData.grossRevenueRupees;
    const discountMultiplier = 1 - simDiscount / 100;
    const volumeBoost = 1 + (simDiscount * 1.5) / 100;
    const projectedGrossRevenue = Math.round(baselineMonthlyRevenue * discountMultiplier * volumeBoost);

    const cogs = Math.round(projectedGrossRevenue * 0.38);
    const cm1 = projectedGrossRevenue - cogs;

    const simulatedOrders = Math.round(periodFilteredData.totalOrders * volumeBoost);
    const packagingCost = simulatedOrders * 85;

    const upiRatio = simUpiShare / 100;
    const blendedRtoRate = (1 - upiRatio) * 0.18 + upiRatio * 0.02;
    const logisticsAndRtoCost = Math.round(projectedGrossRevenue * (0.05 + blendedRtoRate * 0.2));
    const cm2 = cm1 - packagingCost - logisticsAndRtoCost;

    const marketingSpend = simRoas > 0 ? Math.round(projectedGrossRevenue / simRoas) : 0;
    const cm3 = cm2 - marketingSpend;

    const fixedOverheads = Math.round(baselineMonthlyRevenue * 0.06);
    const projectedEbitda = cm3 - fixedOverheads;
    const projectedEbitdaMargin =
      projectedGrossRevenue > 0
        ? parseFloat(((projectedEbitda / projectedGrossRevenue) * 100).toFixed(1))
        : 0;
    const baselineEbitda = periodFilteredData.estimatedEbitdaRupees ?? 0;
    const deltaEbitda = projectedEbitda - baselineEbitda;

    return {
      projectedGrossRevenue,
      simulatedOrders,
      marketingSpend,
      logisticsAndRtoCost,
      projectedEbitda,
      projectedEbitdaMargin,
      deltaEbitda,
    };
  }, [periodFilteredData, simDiscount, simRoas, simUpiShare]);

  const handleExport = (format: 'excel' | 'pdf' | 'word') => {
    if (format === 'excel') {
      exportAnalyticsToExcel(analytics, [], selectedPeriod);
    } else if (format === 'pdf') {
      exportAnalyticsToPdf(analytics, [], selectedPeriod);
    } else if (format === 'word') {
      exportAnalyticsToWord(analytics, [], selectedPeriod);
    }
  };

  return (
    <section
      aria-labelledby="analytics-margins-heading"
      data-testid="analytics-margins-section"
      className="bg-white rounded-2xl border border-stone-200 shadow-xs overflow-hidden"
    >
      <button
        type="button"
        id="analytics-margins-toggle-btn"
        aria-expanded={isAnalyticsOpen}
        aria-controls="analytics-margins-panel"
        data-testid="analytics-margins-toggle"
        onClick={() => setIsAnalyticsOpen((prev) => !prev)}
        className="w-full px-5 sm:px-6 py-4 min-h-[56px] flex flex-wrap items-center justify-between gap-4 text-left bg-brand-cream/40 hover:bg-brand-cream/70 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-maroon focus-visible:ring-inset"
      >
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-wider text-brand-darkGold block mb-0.5">
            Financial Deep Dive &amp; Attribution
          </span>
          <h2 id="analytics-margins-heading" className="font-serif text-lg font-bold text-stone-900">
            Analytics &amp; Margins
          </h2>
          <p className="text-xs text-stone-600 mt-0.5">
            D2C contribution margin waterfall, What-If margin simulator, conversion funnel, marketing attribution, and financial charts.
          </p>
        </div>
        <span className="px-3.5 py-2 min-h-[40px] inline-flex items-center rounded-lg border border-stone-300 bg-white text-xs font-semibold text-brand-maroon shadow-2xs whitespace-nowrap">
          {isAnalyticsOpen ? 'Hide Analytics' : 'Open Analytics'}
        </span>
      </button>

      {isAnalyticsOpen && (
        <div
          id="analytics-margins-panel"
          role="region"
          aria-labelledby="analytics-margins-toggle-btn"
          className="space-y-8 p-5 sm:p-6 border-t border-stone-200/80"
          data-testid="executive-analytics-root"
        >
      {/* Interactive Period Filter & One-Click Multi-Format Export Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 bg-stone-50 border border-stone-200/80 rounded-2xl">
        {/* Period Filter Pills */}
        <div className="flex items-center gap-1.5" data-testid="period-filter-group">
          <span className="text-xs font-semibold text-stone-600 mr-2 uppercase tracking-wider">
            Period:
          </span>
          {(['7D', '30D', '90D', 'All Time'] as PeriodType[]).map((p) => (
            <button
              key={p}
              onClick={() => setSelectedPeriod(p)}
              data-testid={`period-pill-${p.toLowerCase().replace(' ', '-')}`}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                selectedPeriod === p
                  ? 'bg-brand-maroon text-white shadow-sm'
                  : 'bg-white text-stone-700 hover:bg-stone-100 border border-stone-200'
              }`}
            >
              {p}
            </button>
          ))}
        </div>

        {/* Multi-Format Export Buttons & Test Order Toggle */}
        <div className="flex items-center gap-2 flex-wrap" data-testid="export-buttons-group">
          <a
            href={analytics.includeTestOrders ? '/admin' : '/admin?includeTestOrders=1'}
            data-testid="toggle-include-test-orders"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors shadow-sm ${
              analytics.includeTestOrders
                ? 'bg-amber-100 border-amber-400 text-amber-950'
                : 'bg-white border-stone-300 text-stone-700 hover:bg-stone-100'
            }`}
          >
            <span>
              {analytics.includeTestOrders
                ? `Showing Test Orders (${analytics.testOrdersExcludedCount ?? 0})`
                : `Test Orders Excluded (${analytics.testOrdersExcludedCount ?? 0})`}
            </span>
          </a>
          <button
            onClick={() => handleExport('excel')}
            data-testid="export-csv-btn"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-emerald-300 text-emerald-800 rounded-lg text-xs font-semibold hover:bg-emerald-50 transition-colors shadow-sm"
          >
            <span className="w-2 h-2 rounded-full bg-emerald-600"></span>
            <span>Export CSV (.csv)</span>
          </button>
          <button
            onClick={() => handleExport('pdf')}
            data-testid="export-pdf-btn"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-red-300 text-red-800 rounded-lg text-xs font-semibold hover:bg-red-50 transition-colors shadow-sm"
          >
            <span className="w-2 h-2 rounded-full bg-red-600"></span>
            <span>Export PDF (.pdf)</span>
          </button>
        </div>
      </div>

      {/* Executive Financial Metric Cards (Period Responsive) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {/* Card 1: Gross Revenue */}
        <div className="bg-white p-6 rounded-2xl border border-stone-200/90 shadow-sm hover:shadow-md transition-shadow">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-stone-500 mb-2">
            <span>Gross Revenue ({selectedPeriod})</span>
            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-stone-100 text-stone-700 border border-stone-200/60">
              Recorded Orders
            </span>
          </div>
          <div className="text-2xl sm:text-3xl font-serif font-bold text-stone-900 tracking-tight" data-testid="kpi-gross-revenue">
            {formatRupees(periodFilteredData.grossRevenueRupees)}
          </div>
          <div className="flex items-center justify-between text-xs text-stone-500 mt-3 pt-3 border-t border-stone-100">
            <span>Avg Order Value (AOV)</span>
            <span className="font-semibold text-stone-800 font-mono">
              {periodFilteredData.totalOrders > 0 ? formatRupees(periodFilteredData.averageOrderValueRupees) : 'No sales yet'}
            </span>
          </div>
        </div>

        {/* Card 2: Estimated EBITDA & Margin */}
        <div className="bg-white p-6 rounded-2xl border border-stone-200/90 shadow-sm hover:shadow-md transition-shadow">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-stone-500 mb-2">
            <span>Estimated Net Margin</span>
            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200/60">
              Estimate based on assumptions
            </span>
          </div>
          <div className="text-2xl sm:text-3xl font-serif font-bold text-brand-maroon tracking-tight" data-testid="kpi-ebitda">
            {analytics.hasMissingCost || periodFilteredData.estimatedEbitdaRupees == null ? (
              <Link
                href="/admin/products?missingCost=true"
                data-testid="kpi-cost-missing-link"
                className="underline decoration-dotted hover:text-brand-deepMaroon"
              >
                Cost missing
              </Link>
            ) : (
              formatRupees(periodFilteredData.estimatedEbitdaRupees)
            )}
          </div>
          <div className="flex items-center justify-between text-xs text-stone-500 mt-3 pt-3 border-t border-stone-100">
            <span>Gross Margin</span>
            <span className="font-semibold text-stone-800 font-mono">
              {analytics.hasMissingCost || analytics.grossMarginPercent == null ? (
                <Link
                  href="/admin/products?missingCost=true"
                  data-testid="kpi-margin-cost-missing-link"
                  className="text-amber-800 underline hover:text-brand-maroon"
                >
                  {`Cost missing (${analytics.costMissingCount})`}
                </Link>
              ) : (
                `${analytics.grossMarginPercent}%`
              )}
            </span>
          </div>
        </div>

        {/* Card 3: Total Orders */}
        <div className="bg-white p-6 rounded-2xl border border-stone-200/90 shadow-sm hover:shadow-md transition-shadow">
          <div className="flex items-center justify-between text-xs font-semibold tracking-wider text-stone-500 mb-2">
            <span className="uppercase">Total Orders Placed</span>
            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-stone-100 text-stone-700 border border-stone-200/60">
              Active &amp; completed
            </span>
          </div>
          <div className="text-2xl sm:text-3xl font-serif font-bold text-stone-900 tracking-tight" data-testid="kpi-total-orders">
            {periodFilteredData.totalOrders.toLocaleString('en-IN')}
          </div>
          <div className="flex items-center justify-between text-xs text-stone-500 mt-3 pt-3 border-t border-stone-100">
            <span>Payment Method Mix</span>
            <span className="font-semibold text-stone-800">
              {analytics.paymentSplit.length >= 2 && analytics.paymentSplit[0] && analytics.paymentSplit[1]
                ? `${analytics.paymentSplit[0].sharePercent}% UPI • ${analytics.paymentSplit[1].sharePercent}% COD`
                : 'No sales yet'}
            </span>
          </div>
        </div>

        {/* Card 4: Marketing Conversion Rate & ROAS */}
        <div className="bg-white p-6 rounded-2xl border border-stone-200/90 shadow-sm hover:shadow-md transition-shadow">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-stone-500 mb-2">
            <span>Marketing Conversion</span>
            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-purple-50 text-purple-800 border border-purple-200/60">
              {analytics.marketingRoas != null ? `${analytics.marketingRoas}x ROAS` : 'Ad spend not configured'}
            </span>
          </div>
          <div className="text-2xl sm:text-3xl font-serif font-bold text-stone-900 tracking-tight">
            {analytics.marketingConversionRate != null ? `${analytics.marketingConversionRate}%` : 'Not enough data'}
          </div>
          <div className="flex items-center justify-between text-xs text-stone-500 mt-3 pt-3 border-t border-stone-100">
            <span>Customer Acquisition (CAC)</span>
            <span className="font-semibold text-stone-800 font-mono">
              {analytics.cacRupees != null ? formatRupees(analytics.cacRupees) : 'Ad spend not configured'}
            </span>
          </div>
        </div>
      </div>

      {/* 3 Executive Recharts Pie / Donut Charts Section */}
      <div className="bg-white rounded-2xl border border-stone-200/90 shadow-sm p-6 sm:p-8 space-y-6" data-testid="executive-pie-charts-section">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-wider text-brand-darkGold block mb-0.5">
            Merchandising &amp; Collection Intelligence
          </span>
          <h3 className="font-serif text-xl font-bold text-stone-900">
            Atelier Demand Breakdown &amp; Payment Mix
          </h3>
          <p className="text-xs text-stone-500 mt-0.5">
            Key distribution shares for Indian wrist sizing, verified instant UPI collections, and high-margin bridal suites.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Chart 1: Bangle Size Distribution Donut */}
          <div className="p-4 rounded-xl border border-stone-100 bg-stone-50/50 flex flex-col items-center">
            <h4 className="text-xs font-bold uppercase tracking-wider text-stone-700 mb-1 text-center">
              1. Bangle Size Distribution (Indian Sizes)
            </h4>
            <p className="text-[11px] text-stone-500 mb-3 text-center">Sizes 2.2, 2.4, 2.6, 2.8</p>
            <div className="w-full h-56" data-testid="chart-size-distribution">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={analytics.sizeDistribution}
                    dataKey="count"
                    nameKey="size"
                    cx="50%"
                    cy="50%"
                    innerRadius={45}
                    outerRadius={75}
                    paddingAngle={3}
                  >
                    {analytics.sizeDistribution.map((entry, index) => (
                      <Cell key={`cell-size-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value: any, name: any, item: any) => [
                      `${value} units (${item?.payload?.sharePercent || 0}%)`,
                      `Size ${name}`,
                    ]}
                    contentStyle={{ borderRadius: '8px', fontSize: '11px', border: '1px solid #e7e5e4' }}
                  />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-2 text-[11px] text-stone-500 font-medium text-center">
              {analytics.sizeDistribution[0]
                ? `Top size: Size ${analytics.sizeDistribution[0].size} (${analytics.sizeDistribution[0].sharePercent}% of units sold).`
                : 'No sales yet'}
            </div>
          </div>

          {/* Chart 2: Payment Mode Split Pie */}
          <div className="p-4 rounded-xl border border-stone-100 bg-stone-50/50 flex flex-col items-center">
            <h4 className="text-xs font-bold uppercase tracking-wider text-stone-700 mb-1 text-center">
              2. Payment Mode Split
            </h4>
            <p className="text-[11px] text-stone-500 mb-3 text-center">UPI QR Verified vs. COD</p>
            <div className="w-full h-56" data-testid="chart-payment-split">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={analytics.paymentSplit}
                    dataKey="count"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    outerRadius={75}
                    paddingAngle={3}
                  >
                    {analytics.paymentSplit.map((entry, index) => (
                      <Cell key={`cell-pay-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value: any, name: any, item: any) => [
                      `${value} orders (${item?.payload?.sharePercent || 0}%)`,
                      `${name}`,
                    ]}
                    contentStyle={{ borderRadius: '8px', fontSize: '11px', border: '1px solid #e7e5e4' }}
                  />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-2 text-[11px] text-stone-600 font-medium text-center">
              {(() => {
                if (periodFilteredData.totalOrders <= 0 || analytics.paymentSplit.length === 0) {
                  return 'No sales yet';
                }
                const upiRow = analytics.paymentSplit.find((p) => p.name?.toLowerCase().includes('upi'));
                const topRow = upiRow || analytics.paymentSplit[0];
                return topRow ? (
                  <>
                    <span className="font-bold text-brand-maroon">{topRow.sharePercent}%</span> via {topRow.name}
                  </>
                ) : (
                  'No sales yet'
                );
              })()}
            </div>
          </div>

          {/* Chart 3: Collection Revenue Share Donut */}
          <div className="p-4 rounded-xl border border-stone-100 bg-stone-50/50 flex flex-col items-center">
            <h4 className="text-xs font-bold uppercase tracking-wider text-stone-700 mb-1 text-center">
              3. Collection Revenue Contribution
            </h4>
            <p className="text-[11px] text-stone-500 mb-3 text-center">Bridal, Kundan, Nakshi &amp; Gifts</p>
            <div className="w-full h-56" data-testid="chart-collection-share">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={analytics.categoryBreakdown}
                    dataKey="revenueRupees"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={45}
                    outerRadius={75}
                    paddingAngle={3}
                  >
                    {analytics.categoryBreakdown.map((entry, index) => (
                      <Cell key={`cell-cat-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value: any, name: any, item: any) => [
                      `${formatRupees(Number(value))} (${item?.payload?.sharePercent || 0}%)`,
                      `${name}`,
                    ]}
                    contentStyle={{ borderRadius: '8px', fontSize: '11px', border: '1px solid #e7e5e4' }}
                  />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-2 text-[11px] text-stone-500 font-medium text-center">
              {analytics.categoryBreakdown[0]
                ? `Top category: ${analytics.categoryBreakdown[0].name} (${analytics.categoryBreakdown[0].sharePercent}% of revenue).`
                : 'No sales yet'}
            </div>
          </div>
        </div>
      </div>

      {/* D2C Unit Economics & CM1/CM2/CM3 Waterfall Section */}
      <div className="bg-white rounded-2xl border border-stone-200/90 shadow-sm p-6 sm:p-8 space-y-5" data-testid="unit-economics-waterfall-section">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-stone-100 pb-4">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-brand-darkGold block mb-0.5">
              Unit Economics Architecture
            </span>
            <h3 className="font-serif text-xl font-bold text-stone-900">
              D2C Contribution Margin Waterfall (CM1 / CM2 / CM3)
            </h3>
            <p className="text-xs text-stone-500 mt-0.5">
              Granular atelier cost accounting from artisanal raw materials to BlueDart air shipping, velvet box packaging, and Meta ROAS.
            </p>
          </div>
          <div className="text-right">
            <span className="text-xs text-stone-500 block">Estimated Net Margin (Estimate based on assumptions)</span>
            <span className="text-xl font-serif font-bold text-brand-maroon">
              {analytics.hasMissingCost || periodFilteredData.estimatedEbitdaRupees == null
                ? 'Cost missing'
                : `${formatRupees(periodFilteredData.estimatedEbitdaRupees)} (${analytics.ebitdaPercent ?? 0}%)`}
            </span>
          </div>
        </div>

        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Unit economics table">
          <table className="w-full text-xs text-left text-stone-700">
            <thead className="bg-stone-50 text-stone-500 uppercase tracking-wider font-semibold border-b border-stone-200">
              <tr>
                <th className="py-3 px-4">Financial Tier</th>
                <th className="py-3 px-4">Formula / Cost Driver</th>
                <th className="py-3 px-4 text-right">Amount ({selectedPeriod})</th>
                <th className="py-3 px-4 text-right">% of Revenue</th>
                <th className="py-3 px-4">Atelier Economic Context</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              <tr className="bg-white font-semibold text-stone-900">
                <td className="py-3 px-4">Gross Revenue</td>
                <td className="py-3 px-4 font-mono text-[11px] text-stone-600">Recorded non-cancelled orders</td>
                <td className="py-3 px-4 text-right font-mono text-sm">{formatRupees(periodFilteredData.grossRevenueRupees)}</td>
                <td className="py-3 px-4 text-right font-mono">{periodFilteredData.grossRevenueRupees > 0 ? '100.0%' : '—'}</td>
                <td className="py-3 px-4 text-stone-600">Real database order totals</td>
              </tr>
              <tr className="bg-stone-50/40 text-stone-700">
                <td className="py-2.5 px-4 pl-8">Less: Artisanal COGS (from Product Cost)</td>
                <td className="py-2.5 px-4 font-mono text-[11px] text-stone-600">Product &amp; variant unit cost</td>
                <td className="py-2.5 px-4 text-right font-mono text-red-700">
                  {analytics.hasMissingCost || analytics.grossProfitRupees == null
                    ? 'Cost missing'
                    : `-${formatRupees(Math.max(0, analytics.grossRevenueRupees - analytics.grossProfitRupees))}`}
                </td>
                <td className="py-2.5 px-4 text-right font-mono text-red-700">
                  {analytics.hasMissingCost || analytics.grossMarginPercent == null
                    ? '—'
                    : `-${(100 - analytics.grossMarginPercent).toFixed(1)}%`}
                </td>
                <td className="py-2.5 px-4 text-stone-600">
                  {analytics.hasMissingCost ? (
                    <Link
                      href="/admin/products?missingCost=true"
                      className="text-amber-800 font-semibold underline hover:text-brand-maroon"
                    >
                      {`${analytics.costMissingCount} sold line(s) missing cost`}
                    </Link>
                  ) : (
                    'Real unit cost'
                  )}
                </td>
              </tr>
              <tr className="bg-amber-50/40 font-bold text-brand-darkGold border-t border-amber-100">
                <td className="py-3 px-4">Contribution Margin 1 (CM1)</td>
                <td className="py-3 px-4 font-mono text-[11px]">Gross Revenue &minus; COGS</td>
                <td className="py-3 px-4 text-right font-mono text-sm">
                  {analytics.hasMissingCost || analytics.grossProfitRupees == null
                    ? 'Cost missing'
                    : formatRupees(analytics.grossProfitRupees)}
                </td>
                <td className="py-3 px-4 text-right font-mono">
                  {analytics.grossMarginPercent != null ? `${analytics.grossMarginPercent}%` : '—'}
                </td>
                <td className="py-3 px-4 font-normal text-stone-600">Atelier manufacturing contribution margin</td>
              </tr>
              <tr className="bg-stone-50/40 text-stone-700">
                <td className="py-2.5 px-4 pl-8">Less: Luxury Velvet Box Packaging (Estimate based on assumptions)</td>
                <td className="py-2.5 px-4 font-mono text-[11px] text-stone-600">Settings packaging assumption &times; orders</td>
                <td className="py-2.5 px-4 text-right font-mono text-red-700">-{formatRupees(analytics.assumptionPackagingRupees)}</td>
                <td className="py-2.5 px-4 text-right font-mono text-red-700">
                  {analytics.grossRevenueRupees > 0 ? `-${((analytics.assumptionPackagingRupees / analytics.grossRevenueRupees) * 100).toFixed(1)}%` : '—'}
                </td>
                <td className="py-2.5 px-4 text-stone-600">Estimate based on assumptions</td>
              </tr>
              <tr className="bg-stone-50/40 text-stone-700">
                <td className="py-2.5 px-4 pl-8">Less: Shipping &amp; Return Reserve (Estimate based on assumptions)</td>
                <td className="py-2.5 px-4 font-mono text-[11px] text-stone-600">Settings shipping + return reserve %</td>
                <td className="py-2.5 px-4 text-right font-mono text-red-700">
                  -{formatRupees(analytics.assumptionShippingRupees + analytics.assumptionReturnReserveRupees)}
                </td>
                <td className="py-2.5 px-4 text-right font-mono text-red-700">
                  {analytics.grossRevenueRupees > 0
                    ? `-${(((analytics.assumptionShippingRupees + analytics.assumptionReturnReserveRupees) / analytics.grossRevenueRupees) * 100).toFixed(1)}%`
                    : '—'}
                </td>
                <td className="py-2.5 px-4 text-stone-600">Estimate based on assumptions</td>
              </tr>
              <tr className="bg-emerald-50/40 font-bold text-emerald-800 border-t border-emerald-100">
                <td className="py-3 px-4">Contribution Margin 2 (CM2)</td>
                <td className="py-3 px-4 font-mono text-[11px]">CM1 &minus; Packaging &minus; Shipping/Return Reserve</td>
                <td className="py-3 px-4 text-right font-mono text-sm">
                  {analytics.hasMissingCost || analytics.grossProfitRupees == null
                    ? 'Cost missing'
                    : formatRupees(analytics.grossProfitRupees - analytics.assumptionPackagingRupees - analytics.assumptionShippingRupees - analytics.assumptionReturnReserveRupees)}
                </td>
                <td className="py-3 px-4 text-right font-mono">
                  {!analytics.hasMissingCost && analytics.grossProfitRupees != null && analytics.grossRevenueRupees > 0
                    ? `${(((analytics.grossProfitRupees - analytics.assumptionPackagingRupees - analytics.assumptionShippingRupees - analytics.assumptionReturnReserveRupees) / analytics.grossRevenueRupees) * 100).toFixed(1)}%`
                    : '—'}
                </td>
                <td className="py-3 px-4 font-normal text-stone-600">Estimate based on assumptions</td>
              </tr>
              <tr className="bg-stone-50/40 text-stone-700">
                <td className="py-2.5 px-4 pl-8">Less: Ad Spend (from Settings)</td>
                <td className="py-2.5 px-4 font-mono text-[11px] text-stone-600">Configured monthly/period ad spend</td>
                <td className="py-2.5 px-4 text-right font-mono text-red-600">
                  {analytics.adSpendRupees > 0 ? `-${formatRupees(analytics.adSpendRupees)}` : 'Ad spend not configured'}
                </td>
                <td className="py-2.5 px-4 text-right font-mono text-red-600">
                  {analytics.adSpendRupees > 0 && analytics.grossRevenueRupees > 0
                    ? `-${((analytics.adSpendRupees / analytics.grossRevenueRupees) * 100).toFixed(1)}%`
                    : '—'}
                </td>
                <td className="py-2.5 px-4 text-stone-500">
                  {analytics.cacRupees != null ? `Blended CAC ${formatRupees(analytics.cacRupees)}` : 'Configure in Settings'}
                </td>
              </tr>
              <tr className="bg-purple-50/40 font-bold text-purple-900 border-t border-purple-100">
                <td className="py-3 px-4">Contribution Margin 3 (CM3)</td>
                <td className="py-3 px-4 font-mono text-[11px]">CM2 &minus; Ad Spend</td>
                <td className="py-3 px-4 text-right font-mono text-sm">
                  {analytics.hasMissingCost || periodFilteredData.estimatedEbitdaRupees == null
                    ? 'Cost missing'
                    : formatRupees(periodFilteredData.estimatedEbitdaRupees)}
                </td>
                <td className="py-3 px-4 text-right font-mono">
                  {analytics.ebitdaPercent != null ? `${analytics.ebitdaPercent}%` : '—'}
                </td>
                <td className="py-3 px-4 font-normal text-stone-600">Estimate based on assumptions</td>
              </tr>
              <tr className="bg-stone-100 font-serif font-bold text-brand-maroon text-sm border-t-2 border-brand-maroon">
                <td className="py-3.5 px-4">Estimated Net Margin</td>
                <td className="py-3.5 px-4 font-mono font-sans text-xs text-stone-600 font-normal">CM1 &minus; Assumed Ops &minus; Ad Spend</td>
                <td className="py-3.5 px-4 text-right font-mono text-base">
                  {analytics.hasMissingCost || periodFilteredData.estimatedEbitdaRupees == null
                    ? 'Cost missing'
                    : formatRupees(periodFilteredData.estimatedEbitdaRupees)}
                </td>
                <td className="py-3.5 px-4 text-right font-mono">
                  {analytics.ebitdaPercent != null ? `${analytics.ebitdaPercent}%` : '—'}
                </td>
                <td className="py-3.5 px-4 font-sans text-xs text-stone-700 font-medium">Estimate based on assumptions</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Interactive "What-If" Margin Simulator */}
      <div className="bg-gradient-to-br from-stone-900 via-stone-850 to-stone-900 text-white rounded-2xl shadow-xl p-6 sm:p-8 space-y-6" data-testid="what-if-margin-simulator">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-stone-800 pb-4">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-brand-darkGold block mb-0.5">
              Live Strategic Scenario Modeler
            </span>
            <h3 className="font-serif text-xl font-bold text-white">
              Interactive &quot;What-If&quot; Margin Simulator
            </h3>
            <p className="text-xs text-stone-400 mt-0.5">
              Adjust festive promotional discount, marketing ROAS, and UPI prepaid adoption to stress-test atelier monthly profitability.
            </p>
          </div>
          <div className="px-3.5 py-1.5 rounded-lg bg-stone-800 border border-stone-700 text-xs text-stone-300">
            Real-Time Mathematical Engine Active
          </div>
        </div>

        {/* 3 Range Sliders */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Slider 1: Festive Discount % */}
          <div className="space-y-2 bg-stone-800/60 p-4 rounded-xl border border-stone-700/60">
            <div className="flex justify-between items-center text-xs">
              <span className="font-semibold text-stone-300">Festive Discount %</span>
              <span className="font-mono text-sm font-bold text-amber-400" data-testid="slider-val-discount">{simDiscount}%</span>
            </div>
            <input
              type="range"
              aria-label="Festive Discount Percentage"
              min={0}
              max={30}
              step={1}
              value={simDiscount}
              onChange={(e) => setSimDiscount(Number(e.target.value))}
              data-testid="slider-discount"
              className="w-full accent-amber-500 cursor-pointer"
            />
            <div className="flex justify-between text-[10px] text-stone-400">
              <span>0% (Full Price)</span>
              <span>15%</span>
              <span>30% (Aggressive Sale)</span>
            </div>
          </div>

          {/* Slider 2: Target ROAS */}
          <div className="space-y-2 bg-stone-800/60 p-4 rounded-xl border border-stone-700/60">
            <div className="flex justify-between items-center text-xs">
              <span className="font-semibold text-stone-300">Target Ad ROAS</span>
              <span className="font-mono text-sm font-bold text-purple-400" data-testid="slider-val-roas">{simRoas.toFixed(1)}x</span>
            </div>
            <input
              type="range"
              aria-label="Target Ad ROAS"
              min={2.0}
              max={8.0}
              step={0.2}
              value={simRoas}
              onChange={(e) => setSimRoas(Number(e.target.value))}
              data-testid="slider-roas"
              className="w-full accent-purple-500 cursor-pointer"
            />
            <div className="flex justify-between text-[10px] text-stone-400">
              <span>2.0x (High CAC)</span>
              <span>5.0x (Mid)</span>
              <span>8.0x (Viral)</span>
            </div>
          </div>

          {/* Slider 3: UPI Share % */}
          <div className="space-y-2 bg-stone-800/60 p-4 rounded-xl border border-stone-700/60">
            <div className="flex justify-between items-center text-xs">
              <span className="font-semibold text-stone-300">Prepaid UPI Share %</span>
              <span className="font-mono text-sm font-bold text-emerald-400" data-testid="slider-val-upi">{simUpiShare}%</span>
            </div>
            <input
              type="range"
              aria-label="Prepaid UPI Share Percentage"
              min={40}
              max={95}
              step={5}
              value={simUpiShare}
              onChange={(e) => setSimUpiShare(Number(e.target.value))}
              data-testid="slider-upi"
              className="w-full accent-emerald-500 cursor-pointer"
            />
            <div className="flex justify-between text-[10px] text-stone-400">
              <span>40% (Heavy COD)</span>
              <span>80% (Baseline)</span>
              <span>95% (Zero RTO)</span>
            </div>
          </div>
        </div>

        {/* Live Simulation Projected Outputs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2">
          <div className="bg-stone-800 p-4 rounded-xl border border-stone-700">
            <span className="text-[11px] text-stone-400 uppercase tracking-wider block mb-1">
              Projected Revenue
            </span>
            <div className="text-xl font-serif font-bold text-white" data-testid="sim-projected-revenue">
              {formatRupees(simulationResults.projectedGrossRevenue)}
            </div>
            <span className="text-[11px] text-stone-400 mt-1 block">
              {simulationResults.simulatedOrders} orders projected
            </span>
          </div>

          <div className="bg-stone-800 p-4 rounded-xl border border-stone-700">
            <span className="text-[11px] text-stone-400 uppercase tracking-wider block mb-1">
              Projected Ad Spend
            </span>
            <div className="text-xl font-serif font-bold text-purple-300" data-testid="sim-projected-adspend">
              {formatRupees(simulationResults.marketingSpend)}
            </div>
            <span className="text-[11px] text-stone-400 mt-1 block">
              At {simRoas.toFixed(1)}x ROAS target
            </span>
          </div>

          <div className="bg-stone-800 p-4 rounded-xl border border-stone-700">
            <span className="text-[11px] text-stone-400 uppercase tracking-wider block mb-1">
              Projected Net EBITDA
            </span>
            <div className="text-xl font-serif font-bold text-emerald-400" data-testid="sim-projected-ebitda">
              {formatRupees(simulationResults.projectedEbitda)}
            </div>
            <span className="text-[11px] text-stone-400 mt-1 block">
              {simulationResults.projectedEbitdaMargin}% EBITDA Margin
            </span>
          </div>

          <div className="bg-stone-800 p-4 rounded-xl border border-stone-700">
            <span className="text-[11px] text-stone-400 uppercase tracking-wider block mb-1">
              Profit Delta vs. Current
            </span>
            <div
              className={`text-xl font-serif font-bold ${
                simulationResults.deltaEbitda >= 0 ? 'text-emerald-400' : 'text-red-400'
              }`}
              data-testid="sim-projected-delta"
            >
              {simulationResults.deltaEbitda >= 0 ? '+' : ''}
              {formatRupees(simulationResults.deltaEbitda)}
            </div>
            <span className="text-[11px] text-stone-400 mt-1 block">
              {simulationResults.deltaEbitda >= 0 ? 'Expansion' : 'Margin compression'}
            </span>
          </div>
        </div>
      </div>

      {/* Size-Level Stockout Velocity Radar */}
      <div className="bg-white rounded-2xl border border-stone-200/90 shadow-sm p-6 sm:p-8 space-y-5" data-testid="stockout-velocity-radar-section">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-stone-100 pb-4">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-brand-darkGold block mb-0.5">
              Inventory Run-Rate Diagnostic
            </span>
            <h3 className="font-serif text-xl font-bold text-stone-900">
              Size-Level Stockout Velocity Radar
            </h3>
            <p className="text-xs text-stone-500 mt-0.5">
              Tracks days of inventory cover across Indian wrist sizes (2.2, 2.4, 2.6, 2.8) based on Bengaluru sales velocity.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded bg-red-100 text-red-800">
              <span className="w-1.5 h-1.5 rounded-full bg-red-600"></span> Critical (&lt;12d)
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded bg-amber-100 text-amber-800">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-600"></span> Reorder Soon (&lt;25d)
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded bg-emerald-100 text-emerald-800">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-600"></span> Healthy
            </span>
          </div>
        </div>

        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Inventory depletion forecast table">
          <table className="w-full text-xs text-left text-stone-700">
            <thead className="bg-stone-50 text-stone-500 uppercase tracking-wider font-semibold border-b border-stone-200">
              <tr>
                <th className="py-3 px-4">Bangle Piece &amp; Variant</th>
                <th className="py-3 px-4">Wrist Size</th>
                <th className="py-3 px-4">SKU Code</th>
                <th className="py-3 px-4 text-right">Available Stock</th>
                <th className="py-3 px-4 text-right">Sales Velocity</th>
                <th className="py-3 px-4 text-right">Days of Cover</th>
                <th className="py-3 px-4 text-center">Reorder Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {analytics.stockoutRadar.map((item) => (
                <tr key={item.id} className="hover:bg-stone-50/60 transition-colors">
                  <td className="py-3 px-4 font-medium text-stone-900">{item.title}</td>
                  <td className="py-3 px-4">
                    <span className="px-2 py-0.5 rounded bg-stone-100 text-stone-800 font-mono text-[11px]">
                      Size {item.size}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono text-[11px] text-stone-500">{item.sku}</td>
                  <td className="py-3 px-4 text-right font-mono font-bold text-stone-900">{item.availableStock} pcs</td>
                  <td className="py-3 px-4 text-right font-mono text-stone-600">{item.dailySalesRate} units/day</td>
                  <td className="py-3 px-4 text-right font-mono font-bold">
                    <span
                      className={
                        item.daysOfCover == null
                          ? 'text-stone-500'
                          : item.daysOfCover < 12
                          ? 'text-red-700'
                          : item.daysOfCover < 25
                          ? 'text-amber-700'
                          : 'text-emerald-700'
                      }
                    >
                      {item.daysOfCover == null ? 'No sales yet' : `${item.daysOfCover} Days`}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-center">
                    <span
                      className={`inline-block px-2.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                        item.status === 'Critical'
                          ? 'bg-red-100 text-red-800 border border-red-200'
                          : item.status === 'Reorder Soon'
                          ? 'bg-amber-100 text-amber-800 border border-amber-200'
                          : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                      }`}
                    >
                      {item.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 30-Day Historical Trend Line & Bar Charts Section */}
      <div className="bg-white rounded-2xl border border-stone-200/90 shadow-sm p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-stone-100 pb-5">
          <div>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-brand-maroon"></span>
              <h3 className="font-serif text-lg sm:text-xl font-bold text-stone-900">
                {activeTrendTab === 'financial'
                  ? 'Revenue vs. Operating Profit Margin'
                  : 'Daily Order Volume & Channel Distribution'}
              </h3>
            </div>
            <p className="text-xs text-stone-500 mt-1">
              Multi-dimensional analysis of gross revenue, artisan COGS, and daily order fulfillment velocity.
            </p>
          </div>

          <div className="flex items-center gap-1.5 p-1 bg-stone-100/80 rounded-xl border border-stone-200/60 self-start sm:self-auto">
            <button
              onClick={() => setActiveTrendTab('financial')}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                activeTrendTab === 'financial'
                  ? 'bg-white text-stone-900 shadow-sm'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              Revenue vs. Profit
            </button>
            <button
              onClick={() => setActiveTrendTab('volume')}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                activeTrendTab === 'volume'
                  ? 'bg-white text-stone-900 shadow-sm'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              Order Volume (30D)
            </button>
          </div>
        </div>

        {activeTrendTab === 'financial' ? (
          <div className="w-full h-80 pt-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={periodFilteredData.trends}
                margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E7E5E4" />
                <XAxis
                  dataKey="date"
                  tickLine={false}
                  axisLine={{ stroke: '#D6D3D1' }}
                  tick={{ fill: '#78716C', fontSize: 11 }}
                  interval="preserveStartEnd"
                />
                <YAxis
                  tickLine={false}
                  axisLine={{ stroke: '#D6D3D1' }}
                  tick={{ fill: '#78716C', fontSize: 11 }}
                  tickFormatter={formatShortRupees}
                />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (active && payload && payload.length && payload[0]?.payload) {
                      const data = payload[0].payload as DailyFinancialMetric;
                      return (
                        <div className="bg-white p-3.5 rounded-xl border border-stone-200 shadow-xl text-xs space-y-1.5 min-w-[200px]">
                          <span className="font-semibold text-stone-900 block border-b border-stone-100 pb-1">
                            {label} ({data.fullDate})
                          </span>
                          <div className="flex justify-between items-center text-stone-600">
                            <span>Gross Revenue:</span>
                            <span className="font-mono font-bold text-brand-maroon">
                              {formatRupees(data.revenue)}
                            </span>
                          </div>
                          <div className="flex justify-between items-center text-stone-600">
                            <span>Artisanal Profit:</span>
                            <span className="font-mono font-semibold text-emerald-700">
                              {formatRupees(data.profit)}
                            </span>
                          </div>
                          <div className="flex justify-between items-center text-stone-600">
                            <span>Estimated EBITDA:</span>
                            <span className="font-mono font-semibold text-amber-700">
                              {formatRupees(data.ebitda)}
                            </span>
                          </div>
                          <div className="flex justify-between items-center text-stone-500 border-t border-stone-100 pt-1">
                            <span>Gross Margin %:</span>
                            <span className="font-mono font-semibold">{data.marginPercent}%</span>
                          </div>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                <Legend
                  verticalAlign="top"
                  align="right"
                  iconType="circle"
                  wrapperStyle={{ paddingBottom: 16, fontSize: 12 }}
                />
                <Bar
                  dataKey="revenue"
                  name="Gross Revenue"
                  fill="#4A1525"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={28}
                />
                <Bar
                  dataKey="profit"
                  name="Gross Profit"
                  fill="#B38038"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={28}
                />
                <Line
                  type="monotone"
                  dataKey="ebitda"
                  name="EBITDA"
                  stroke="#047857"
                  strokeWidth={2.5}
                  dot={{ r: 2 }}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="w-full h-80 pt-4">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={periodFilteredData.trends}
                margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="colorUpi" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#4A1525" stopOpacity={0.8} />
                    <stop offset="95%" stopColor="#4A1525" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="colorCod" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#C5A265" stopOpacity={0.8} />
                    <stop offset="95%" stopColor="#C5A265" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E7E5E4" />
                <XAxis
                  dataKey="date"
                  tickLine={false}
                  axisLine={{ stroke: '#D6D3D1' }}
                  tick={{ fill: '#78716C', fontSize: 11 }}
                  interval="preserveStartEnd"
                />
                <YAxis
                  tickLine={false}
                  axisLine={{ stroke: '#D6D3D1' }}
                  tick={{ fill: '#78716C', fontSize: 11 }}
                  allowDecimals={false}
                />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (active && payload && payload.length && payload[0]?.payload) {
                      const data = payload[0].payload as DailyFinancialMetric;
                      return (
                        <div className="bg-white p-3.5 rounded-xl border border-stone-200 shadow-xl text-xs space-y-1.5 min-w-[180px]">
                          <span className="font-semibold text-stone-900 block border-b border-stone-100 pb-1">
                            {label} ({data.fullDate})
                          </span>
                          <div className="flex justify-between items-center text-brand-maroon">
                            <span>Total Orders:</span>
                            <span className="font-mono font-bold text-sm">{data.orderCount}</span>
                          </div>
                          <div className="flex justify-between items-center text-stone-600">
                            <span>UPI Orders:</span>
                            <span className="font-mono font-semibold">{data.upiOrders}</span>
                          </div>
                          <div className="flex justify-between items-center text-stone-600">
                            <span>COD Orders:</span>
                            <span className="font-mono font-semibold">{data.codOrders}</span>
                          </div>
                          <div className="flex justify-between items-center text-brand-darkGold border-t border-stone-100 pt-1">
                            <span>Day Revenue:</span>
                            <span className="font-mono font-semibold">{formatRupees(data.revenue)}</span>
                          </div>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                <Legend
                  verticalAlign="top"
                  align="right"
                  iconType="circle"
                  wrapperStyle={{ paddingBottom: 16, fontSize: 12 }}
                />
                <Area
                  type="monotone"
                  dataKey="upiOrders"
                  name="UPI Orders"
                  stroke="#4A1525"
                  fillOpacity={1}
                  fill="url(#colorUpi)"
                  strokeWidth={2}
                />
                <Area
                  type="monotone"
                  dataKey="codOrders"
                  name="Cash On Delivery (COD)"
                  stroke="#C5A265"
                  fillOpacity={1}
                  fill="url(#colorCod)"
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Manual Ad Spend Ledger & First/Last-Touch UTM Attribution */}
      <AdminAttributionAdSpend attribution={analytics.utmAttribution} />

      {/* Storefront Conversion Funnel & Drop-Off Card */}
      <div
        data-testid="conversion-funnel-card"
        className="bg-white rounded-2xl border border-stone-200/90 shadow-sm p-6 sm:p-8 space-y-6"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-stone-100 pb-4">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-brand-darkGold block mb-0.5">
              Storefront Funnel Diagnostics &bull; CRO &amp; Analytics
            </span>
            <h3 className="font-serif text-lg sm:text-xl font-bold text-stone-900 tracking-tight">
              Storefront Conversion Funnel &amp; Drop-Off Analysis
            </h3>
            <p className="text-xs text-stone-500 mt-0.5">
              Tracks visitor progression through the luxury jewellery buying journey from product discovery to final payment settlement.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
              ● Live Funnel Telemetry Active
            </span>
          </div>
        </div>

        {/* Funnel Step Bars */}
        <div className="space-y-4">
          {(analytics.conversionFunnel || []).map((step, idx) => {
            return (
              <div key={step.step} className="space-y-1.5 p-3.5 rounded-xl bg-stone-50/70 border border-stone-100">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between text-xs gap-1">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                      style={{ backgroundColor: step.color }}
                    />
                    <span className="font-semibold text-stone-900">{step.label}</span>
                  </div>
                  <div className="flex items-center gap-4 text-stone-600 font-mono text-[11px]">
                    <span>
                      Volume: <strong className="text-stone-900">{step.count.toLocaleString('en-IN')}</strong>
                    </span>
                    <span>
                      Funnel Share: <strong className="text-brand-maroon">{formatPercentage(step.conversionPercent)}</strong>
                    </span>
                    {idx > 0 && (
                      <span
                        data-testid={`funnel-dropoff-${step.step}`}
                        className="text-amber-800 font-medium bg-amber-100/70 px-1.5 py-0.5 rounded text-[10px]"
                      >
                        {formatFunnelDropOffLabel(step.dropOffPercent)}
                      </span>
                    )}
                  </div>
                </div>

                {/* Progress bar */}
                <div className="w-full bg-stone-200/80 rounded-full h-3 overflow-hidden">
                  <div
                    className="h-3 rounded-full transition-all duration-700"
                    style={{
                      width: `${Math.max(4, step.conversionPercent)}%`,
                      backgroundColor: step.color,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        {!analytics.hasConsistentFunnel && (
          <div
            data-testid="funnel-not-enough-data"
            className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-medium"
          >
            Not enough data for a consistent conversion funnel yet. Step counts below reflect raw recorded events.
          </div>
        )}

        {/* Funnel Health Takeaways */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-stone-100">
          <div className="p-3 bg-brand-cream/50 rounded-xl border border-brand-sand/60">
            <span className="text-[10px] uppercase font-semibold text-stone-500 block">Size Fit Engagement</span>
            <span className="text-lg font-bold text-stone-900 block mt-0.5">
              {analytics.hasConsistentFunnel && (analytics.conversionFunnel[0]?.count ?? 0) > 0
                ? `${Math.round(((analytics.conversionFunnel[1]?.count ?? 0) / (analytics.conversionFunnel[0]?.count ?? 1)) * 100)}%`
                : 'Not enough data'}
            </span>
            <span className="text-[11px] text-stone-500">Shoppers select Indian bangle size pills</span>
          </div>
          <div className="p-3 bg-brand-cream/50 rounded-xl border border-brand-sand/60">
            <span className="text-[10px] uppercase font-semibold text-stone-500 block">Bag to Checkout Velocity</span>
            <span className="text-lg font-bold text-stone-900 block mt-0.5">
              {analytics.hasConsistentFunnel && (analytics.conversionFunnel[2]?.count ?? 0) > 0
                ? `${Math.round(((analytics.conversionFunnel[3]?.count ?? 0) / (analytics.conversionFunnel[2]?.count ?? 1)) * 100)}%`
                : 'Not enough data'}
            </span>
            <span className="text-[11px] text-stone-500">Cart additions advancing to checkout</span>
          </div>
          <div className="p-3 bg-brand-cream/50 rounded-xl border border-brand-sand/60">
            <span className="text-[10px] uppercase font-semibold text-stone-500 block">End-to-End Conversion</span>
            <span className="text-lg font-bold text-emerald-800 block mt-0.5">
              {analytics.marketingConversionRate != null
                ? `${analytics.marketingConversionRate}%`
                : 'Not enough data'}
            </span>
            <span className="text-[11px] text-stone-500">Recorded views converting to paid orders</span>
          </div>
        </div>
      </div>
        </div>
      )}
    </section>
  );
}
