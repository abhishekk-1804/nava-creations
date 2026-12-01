import { prisma } from '@nava/db';
import { isDatabaseAvailable } from './catalog-service';
import { SettingsService } from './settings-service';

export interface DailyFinancialMetric {
  date: string;
  fullDate: string;
  revenue: number;
  cogs: number;
  profit: number;
  ebitda: number;
  orderCount: number;
  upiOrders: number;
  codOrders: number;
  marginPercent: number;
}

export interface CategoryRevenueBreakdown {
  name: string;
  revenueRupees: number;
  sharePercent: number;
  color: string;
}

export interface SizeDistributionItem {
  size: string;
  count: number;
  sharePercent: number;
  color: string;
}

export interface PaymentSplitItem {
  name: string;
  count: number;
  revenueRupees: number;
  sharePercent: number;
  color: string;
}

export interface StockoutRadarItem {
  id: string;
  title: string;
  size: string;
  sku: string;
  availableStock: number;
  dailySalesRate: number;
  daysOfCover: number | null;
  status: 'Critical' | 'Reorder Soon' | 'Healthy' | 'No sales yet';
}

export interface FunnelStep {
  step: string;
  label: string;
  count: number;
  conversionPercent: number;
  dropOffPercent: number;
  color: string;
}

export interface UtmTouchSummary {
  channel: string;
  campaign: string;
  orders: number;
  revenueRupees: number;
  sharePercent: number;
}

export interface AdSpendChannelSummary {
  channel: string;
  spendRupees: number;
  entriesCount: number;
}

export interface AdSpendEntryDto {
  id: string;
  spendDate: string;
  channel: string;
  campaignName: string | null;
  amountRupees: number;
  notes: string | null;
}

export interface UtmAttributionReport {
  firstTouch: UtmTouchSummary[];
  lastTouch: UtmTouchSummary[];
  adSpendByChannel: AdSpendChannelSummary[];
  recentAdSpendEntries: AdSpendEntryDto[];
  adSpendLedgerTotalRupees: number;
  attributedOrdersCount: number;
}

export interface ExecutiveAnalyticsDto {
  grossRevenueRupees: number;
  totalOrders: number;
  averageOrderValueRupees: number;
  grossMarginPercent: number | null;
  grossProfitRupees: number | null;
  ebitdaPercent: number | null;
  estimatedEbitdaRupees: number | null;
  netMarginPercent: number | null;
  netMarginRupees: number | null;
  hasMissingCost: boolean;
  costMissingCount: number;
  isEstimateBasedOnAssumptions: boolean;
  assumptionPackagingRupees: number;
  assumptionShippingRupees: number;
  assumptionReturnReserveRupees: number;
  adSpendRupees: number;
  cacRupees: number | null;
  marketingConversionRate: number | null;
  marketingRoas: number | null;
  hasConsistentFunnel: boolean;
  includeTestOrders?: boolean;
  testOrdersExcludedCount?: number;
  dailyTrends: DailyFinancialMetric[];
  categoryBreakdown: CategoryRevenueBreakdown[];
  sizeDistribution: SizeDistributionItem[];
  paymentSplit: PaymentSplitItem[];
  stockoutRadar: StockoutRadarItem[];
  conversionFunnel: FunnelStep[];
  utmAttribution?: UtmAttributionReport;
  generatedAt: string;
}

const CHART_PALETTE = ['#4A1525', '#B38038', '#C5A265', '#1C1917', '#78716C', '#047857'];

function buildEmpty30DayBuckets(now: Date): Map<string, DailyFinancialMetric> {
  const dayMap = new Map<string, DailyFinancialMetric>();
  for (let i = 29; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86400000);
    const fullDate = d.toISOString().split('T')[0] || '';
    const dateLabel = d.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      timeZone: 'Asia/Kolkata',
    });
    dayMap.set(fullDate, {
      date: dateLabel,
      fullDate,
      revenue: 0,
      cogs: 0,
      profit: 0,
      ebitda: 0,
      orderCount: 0,
      upiOrders: 0,
      codOrders: 0,
      marginPercent: 0,
    });
  }
  return dayMap;
}

export class AnalyticsService {
  static async getExecutiveAnalytics(options?: {
    includeTestOrders?: boolean;
  }): Promise<ExecutiveAnalyticsDto> {
    const includeTestOrders = Boolean(options?.includeTestOrders);
    const now = new Date();
    const settings = await SettingsService.getSettings();

    if (!isDatabaseAvailable()) {
      return {
        grossRevenueRupees: 0,
        totalOrders: 0,
        averageOrderValueRupees: 0,
        grossMarginPercent: null,
        grossProfitRupees: null,
        ebitdaPercent: null,
        estimatedEbitdaRupees: null,
        netMarginPercent: null,
        netMarginRupees: null,
        hasMissingCost: false,
        costMissingCount: 0,
        isEstimateBasedOnAssumptions: true,
        assumptionPackagingRupees: 0,
        assumptionShippingRupees: 0,
        assumptionReturnReserveRupees: 0,
        adSpendRupees: Math.round((settings.adSpendPaise || 0) / 100),
        cacRupees: null,
        marketingConversionRate: null,
        marketingRoas: null,
        hasConsistentFunnel: false,
        includeTestOrders,
        testOrdersExcludedCount: 0,
        dailyTrends: Array.from(buildEmpty30DayBuckets(now).values()),
        categoryBreakdown: [],
        sizeDistribution: [],
        paymentSplit: [],
        stockoutRadar: [],
        conversionFunnel: [],
        utmAttribution: {
          firstTouch: [],
          lastTouch: [],
          adSpendByChannel: [],
          recentAdSpendEntries: [],
          adSpendLedgerTotalRupees: 0,
          attributedOrdersCount: 0,
        },
        generatedAt: now.toISOString(),
      };
    }

    const thirtyDaysAgo = new Date(now.getTime() - 30 * 86400000);

    const nonTestOrderWhere = includeTestOrders
      ? {}
      : {
          isTestOrder: false,
          items: { none: { variant: { product: { isTest: true } } } },
        };

    const testOrdersExcludedCount = await prisma.order.count({
      where: {
        status: { not: 'CANCELLED' },
        OR: [
          { isTestOrder: true },
          { items: { some: { variant: { product: { isTest: true } } } } },
        ],
      },
    });

    const orders = await prisma.order.findMany({
      where: {
        status: { not: 'CANCELLED' },
        ...nonTestOrderWhere,
      },
      include: {
        items: {
          include: {
            variant: {
              select: {
                id: true,
                size: true,
                sku: true,
                costPricePaise: true,
                product: {
                  select: {
                    id: true,
                    name: true,
                    slug: true,
                    costPricePaise: true,
                    category: { select: { name: true } },
                  },
                },
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    const totalOrders = orders.length;
    const grossRevenuePaise = orders.reduce((acc, o) => acc + o.totalPaise, 0);
    const grossRevenueRupees = Math.round(grossRevenuePaise / 100);
    const averageOrderValueRupees = totalOrders > 0 ? Math.round(grossRevenueRupees / totalOrders) : 0;

    let totalCogsPaise = 0;
    let costMissingCount = 0;
    const dayMap = buildEmpty30DayBuckets(now);

    const categoryRevMap = new Map<string, number>();
    const sizeQtyMap = new Map<string, number>();
    const variantSales30d = new Map<string, number>();

    let upiCount = 0;
    let upiRevPaise = 0;
    let codCount = 0;
    let codRevPaise = 0;

    for (const o of orders) {
      const isCod = o.paymentMethod === 'COD';
      if (isCod) {
        codCount += 1;
        codRevPaise += o.totalPaise;
      } else {
        upiCount += 1;
        upiRevPaise += o.totalPaise;
      }

      let orderCogsPaise = 0;
      let orderMissingCost = false;

      for (const item of o.items) {
        const unitCost = item.variant?.costPricePaise ?? item.variant?.product?.costPricePaise ?? null;
        if (unitCost == null) {
          costMissingCount += 1;
          orderMissingCost = true;
        } else {
          orderCogsPaise += unitCost * item.quantity;
        }

        const catName = item.variant?.product?.category?.name || 'Uncategorized';
        categoryRevMap.set(catName, (categoryRevMap.get(catName) || 0) + item.totalPaise);

        const sizeLabel = item.variant?.size || 'Standard';
        sizeQtyMap.set(sizeLabel, (sizeQtyMap.get(sizeLabel) || 0) + item.quantity);

        if (o.createdAt >= thirtyDaysAgo && item.variantId) {
          variantSales30d.set(item.variantId, (variantSales30d.get(item.variantId) || 0) + item.quantity);
        }
      }

      if (!orderMissingCost) {
        totalCogsPaise += orderCogsPaise;
      }

      const fullDate = o.createdAt.toISOString().split('T')[0] || '';
      const bucket = dayMap.get(fullDate);
      if (bucket) {
        const revR = Math.round(o.totalPaise / 100);
        const cogsR = Math.round(orderCogsPaise / 100);
        bucket.revenue += revR;
        bucket.cogs += cogsR;
        bucket.profit += revR - cogsR;
        bucket.orderCount += 1;
        if (isCod) bucket.codOrders += 1;
        else bucket.upiOrders += 1;
      }
    }

    const hasMissingCost = totalOrders === 0 || costMissingCount > 0;
    const grossProfitRupees =
      !hasMissingCost && grossRevenuePaise > 0
        ? Math.round((grossRevenuePaise - totalCogsPaise) / 100)
        : null;
    const grossMarginPercent =
      !hasMissingCost && grossRevenuePaise > 0 && grossProfitRupees != null
        ? Number(((grossProfitRupees / grossRevenueRupees) * 100).toFixed(1))
        : null;

    const adSpendEntries = await prisma.adSpendEntry.findMany({
      where: includeTestOrders ? {} : { isTest: false },
      orderBy: [{ spendDate: 'desc' }, { createdAt: 'desc' }],
      take: 100,
    });
    const adSpendLedgerPaise = adSpendEntries.reduce((sum, e) => sum + e.amountPaise, 0);
    const adSpendLedgerTotalRupees = Math.round(adSpendLedgerPaise / 100);

    const assumptionPackagingRupees = Math.round(((settings.assumptionPackagingPaise || 0) * totalOrders) / 100);
    const assumptionShippingRupees = Math.round(((settings.assumptionShippingPaise || 0) * totalOrders) / 100);
    const assumptionReturnReserveRupees = Math.round(
      (grossRevenueRupees * (settings.assumptionReturnReservePct || 0)) / 100
    );
    const effectiveAdSpendPaise = adSpendLedgerPaise > 0 ? adSpendLedgerPaise : settings.adSpendPaise || 0;
    const adSpendRupees = Math.round(effectiveAdSpendPaise / 100);

    const estimatedEbitdaRupees =
      grossProfitRupees != null
        ? grossProfitRupees -
          assumptionPackagingRupees -
          assumptionShippingRupees -
          assumptionReturnReserveRupees -
          adSpendRupees
        : null;
    const ebitdaPercent =
      estimatedEbitdaRupees != null && grossRevenueRupees > 0
        ? Number(((estimatedEbitdaRupees / grossRevenueRupees) * 100).toFixed(1))
        : null;

    for (const bucket of dayMap.values()) {
      bucket.marginPercent =
        bucket.revenue > 0 ? Number(((bucket.profit / bucket.revenue) * 100).toFixed(1)) : 0;
      const pkgR = Math.round(((settings.assumptionPackagingPaise || 0) * bucket.orderCount) / 100);
      const shipR = Math.round(((settings.assumptionShippingPaise || 0) * bucket.orderCount) / 100);
      const retR = Math.round((bucket.revenue * (settings.assumptionReturnReservePct || 0)) / 100);
      bucket.ebitda = bucket.profit - pkgR - shipR - retR;
    }

    const totalCategoryPaise = Array.from(categoryRevMap.values()).reduce((a, b) => a + b, 0);
    const categoryBreakdown: CategoryRevenueBreakdown[] = Array.from(categoryRevMap.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, paise], idx) => ({
        name,
        revenueRupees: Math.round(paise / 100),
        sharePercent: totalCategoryPaise > 0 ? Math.round((paise / totalCategoryPaise) * 100) : 0,
        color: CHART_PALETTE[idx % CHART_PALETTE.length] || '#4A1525',
      }));

    const totalSizeQty = Array.from(sizeQtyMap.values()).reduce((a, b) => a + b, 0);
    const sizeDistribution: SizeDistributionItem[] = Array.from(sizeQtyMap.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([size, count], idx) => ({
        size,
        count,
        sharePercent: totalSizeQty > 0 ? Math.round((count / totalSizeQty) * 100) : 0,
        color: CHART_PALETTE[idx % CHART_PALETTE.length] || '#4A1525',
      }));

    const paymentSplit: PaymentSplitItem[] =
      totalOrders > 0
        ? [
            {
              name: 'UPI / Direct Bank',
              count: upiCount,
              revenueRupees: Math.round(upiRevPaise / 100),
              sharePercent: Math.round((upiCount / totalOrders) * 100),
              color: '#4A1525',
            },
            {
              name: 'Cash on Delivery (COD)',
              count: codCount,
              revenueRupees: Math.round(codRevPaise / 100),
              sharePercent: Math.round((codCount / totalOrders) * 100),
              color: '#C5A265',
            },
          ]
        : [];

    const activeVariants = await prisma.productVariant.findMany({
      where: {
        isActive: true,
        product: {
          status: 'PUBLISHED',
        },
      },
      include: {
        product: { select: { name: true } },
        inventoryItem: { select: { availableQty: true } },
      },
      orderBy: { inventoryItem: { availableQty: 'asc' } },
      take: 12,
    });

    const stockoutRadar: StockoutRadarItem[] = activeVariants.map((v) => {
      const availableStock = v.inventoryItem?.availableQty ?? 0;
      const sold30d = variantSales30d.get(v.id) || 0;
      const dailyRate = Number((sold30d / 30).toFixed(2));
      const daysOfCover = dailyRate > 0 ? Math.round(availableStock / dailyRate) : null;
      let status: StockoutRadarItem['status'] = 'No sales yet';
      if (daysOfCover !== null) {
        status = daysOfCover < 12 ? 'Critical' : daysOfCover < 25 ? 'Reorder Soon' : 'Healthy';
      }
      return {
        id: v.id,
        title: v.product?.name || v.title,
        size: v.size || 'Standard',
        sku: v.sku,
        availableStock,
        dailySalesRate: dailyRate,
        daysOfCover,
        status,
      };
    });

    const funnelCountsRaw = await prisma.auditLog.findMany({
      where: { action: 'FUNNEL_EVENT' },
      select: { entityId: true },
      take: 5000,
    });

    const eventCounts: Record<string, number> = {
      view_product: 0,
      select_size: 0,
      add_to_bag: 0,
      start_checkout: 0,
      upi_intent_open: 0,
      order_paid: totalOrders,
    };

    for (const ev of funnelCountsRaw) {
      if (ev.entityId && ev.entityId in eventCounts) {
        eventCounts[ev.entityId] = (eventCounts[ev.entityId] ?? 0) + 1;
      }
    }

    const viewProductCount = eventCounts.view_product ?? 0;
    const selectSizeCount = eventCounts.select_size ?? 0;
    const addToBagCount = eventCounts.add_to_bag ?? 0;
    const startCheckoutCount = eventCounts.start_checkout ?? 0;
    const upiIntentCount = eventCounts.upi_intent_open ?? 0;
    const orderPaidCount = eventCounts.order_paid ?? 0;

    const rawCounts = [
      viewProductCount,
      selectSizeCount,
      addToBagCount,
      startCheckoutCount,
      upiIntentCount,
      orderPaidCount,
    ];

    let hasConsistentFunnel = viewProductCount > 0;
    if (hasConsistentFunnel) {
      for (let i = 1; i < rawCounts.length; i++) {
        if ((rawCounts[i] ?? 0) > (rawCounts[i - 1] ?? 0)) {
          hasConsistentFunnel = false;
          break;
        }
      }
    }

    const conversionFunnel: FunnelStep[] = [
      {
        step: 'view_product',
        label: '1. Product Views',
        count: viewProductCount,
        conversionPercent: viewProductCount > 0 ? 100 : 0,
        dropOffPercent: 0,
        color: '#4A1525',
      },
      {
        step: 'select_size',
        label: '2. Bangle Size Selected',
        count: selectSizeCount,
        conversionPercent:
          viewProductCount > 0 ? Math.min(100, Math.round((selectSizeCount / viewProductCount) * 100)) : 0,
        dropOffPercent:
          viewProductCount > 0
            ? Math.max(0, Math.round(((viewProductCount - selectSizeCount) / viewProductCount) * 100))
            : 0,
        color: '#6D243A',
      },
      {
        step: 'add_to_bag',
        label: '3. Added to Bag',
        count: addToBagCount,
        conversionPercent:
          viewProductCount > 0 ? Math.min(100, Math.round((addToBagCount / viewProductCount) * 100)) : 0,
        dropOffPercent:
          selectSizeCount > 0
            ? Math.max(0, Math.round(((selectSizeCount - addToBagCount) / selectSizeCount) * 100))
            : 0,
        color: '#B38038',
      },
      {
        step: 'start_checkout',
        label: '4. Checkout Started',
        count: startCheckoutCount,
        conversionPercent:
          viewProductCount > 0 ? Math.min(100, Math.round((startCheckoutCount / viewProductCount) * 100)) : 0,
        dropOffPercent:
          addToBagCount > 0
            ? Math.max(0, Math.round(((addToBagCount - startCheckoutCount) / addToBagCount) * 100))
            : 0,
        color: '#C5A265',
      },
      {
        step: 'upi_intent_open',
        label: '5. UPI payment started',
        count: upiIntentCount,
        conversionPercent:
          viewProductCount > 0 ? Math.min(100, Math.round((upiIntentCount / viewProductCount) * 100)) : 0,
        dropOffPercent:
          startCheckoutCount > 0
            ? Math.max(0, Math.round(((startCheckoutCount - upiIntentCount) / startCheckoutCount) * 100))
            : 0,
        color: '#8C6239',
      },
      {
        step: 'order_paid',
        label: '6. Payment Confirmed',
        count: orderPaidCount,
        conversionPercent:
          viewProductCount > 0
            ? Math.min(100, Number(((orderPaidCount / viewProductCount) * 100).toFixed(1)))
            : 0,
        dropOffPercent:
          upiIntentCount > 0
            ? Math.max(0, Math.round(((upiIntentCount - orderPaidCount) / upiIntentCount) * 100))
            : 0,
        color: '#047857',
      },
    ];

    const marketingRoas =
      adSpendRupees > 0 ? Number((grossRevenueRupees / adSpendRupees).toFixed(2)) : null;
    const cacRupees =
      adSpendRupees > 0 && totalOrders > 0 ? Math.round(adSpendRupees / totalOrders) : null;
    const marketingConversionRate =
      hasConsistentFunnel && viewProductCount > 0
        ? Number(((orderPaidCount / viewProductCount) * 100).toFixed(1))
        : null;

    // Build honest First-Touch & Last-Touch UTM Attribution tables (distinct from ledger totals)
    const buildTouchBreakdown = (pick: 'firstTouchUtm' | 'lastTouchUtm'): UtmTouchSummary[] => {
      const bucket = new Map<string, { channel: string; campaign: string; orders: number; paise: number }>();
      for (const o of orders) {
        const raw = (o as Record<string, unknown>)[pick] as
          | { source?: string | null; medium?: string | null; campaign?: string | null }
          | null
          | undefined;
        const channel = raw?.source ? String(raw.source) : 'Direct / Unattributed';
        const campaign = raw?.campaign ? String(raw.campaign) : '—';
        const key = `${channel}::${campaign}`;
        const cur = bucket.get(key) || { channel, campaign, orders: 0, paise: 0 };
        cur.orders += 1;
        cur.paise += o.totalPaise;
        bucket.set(key, cur);
      }
      return Array.from(bucket.values())
        .sort((a, b) => b.paise - a.paise)
        .map((row) => ({
          channel: row.channel,
          campaign: row.campaign,
          orders: row.orders,
          revenueRupees: Math.round(row.paise / 100),
          sharePercent: grossRevenuePaise > 0 ? Math.round((row.paise / grossRevenuePaise) * 100) : 0,
        }));
    };

    const spendByChanMap = new Map<string, { paise: number; count: number }>();
    for (const e of adSpendEntries) {
      const cur = spendByChanMap.get(e.channel) || { paise: 0, count: 0 };
      cur.paise += e.amountPaise;
      cur.count += 1;
      spendByChanMap.set(e.channel, cur);
    }

    const utmAttribution: UtmAttributionReport = {
      firstTouch: buildTouchBreakdown('firstTouchUtm'),
      lastTouch: buildTouchBreakdown('lastTouchUtm'),
      adSpendByChannel: Array.from(spendByChanMap.entries()).map(([channel, v]) => ({
        channel,
        spendRupees: Math.round(v.paise / 100),
        entriesCount: v.count,
      })),
      recentAdSpendEntries: adSpendEntries.slice(0, 20).map((e) => ({
        id: e.id,
        spendDate: e.spendDate.toISOString(),
        channel: e.channel,
        campaignName: e.campaignName,
        amountRupees: Math.round(e.amountPaise / 100),
        notes: e.notes,
      })),
      adSpendLedgerTotalRupees,
      attributedOrdersCount: orders.filter(
        (o) => Boolean((o as Record<string, unknown>).firstTouchUtm || (o as Record<string, unknown>).lastTouchUtm)
      ).length,
    };

    return {
      grossRevenueRupees,
      totalOrders,
      averageOrderValueRupees,
      grossMarginPercent,
      grossProfitRupees,
      ebitdaPercent,
      estimatedEbitdaRupees,
      netMarginPercent: ebitdaPercent,
      netMarginRupees: estimatedEbitdaRupees,
      hasMissingCost,
      costMissingCount,
      isEstimateBasedOnAssumptions: true,
      assumptionPackagingRupees,
      assumptionShippingRupees,
      assumptionReturnReserveRupees,
      adSpendRupees,
      cacRupees,
      marketingConversionRate,
      marketingRoas,
      hasConsistentFunnel,
      includeTestOrders,
      testOrdersExcludedCount,
      dailyTrends: Array.from(dayMap.values()),
      categoryBreakdown,
      sizeDistribution,
      paymentSplit,
      stockoutRadar,
      conversionFunnel,
      utmAttribution,
      generatedAt: now.toISOString(),
    };
  }
}
