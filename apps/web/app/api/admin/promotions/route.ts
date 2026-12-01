import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { PromotionService } from '@/lib/promotion-service';
import { computeCouponDisplayStatus } from '@/lib/promotion-status';
import { hasZzTestPrefix } from '@/lib/test-markers';
import { istDateTimeLocalToIso } from '@/lib/format-utils';
import { ValidationError } from '@nava/shared';

export async function GET(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const sp = request.nextUrl.searchParams;
  const statusFilter = (sp.get('status') || 'ALL').toUpperCase();
  const campaignId = (sp.get('campaignId') || '').trim();
  const search = (sp.get('search') || '').trim().toLowerCase();
  const includeTestData = sp.get('includeTestData') === 'true';
  const rawPage = parseInt(sp.get('page') || '1', 10);
  const rawPageSize = parseInt(sp.get('pageSize') || '50', 10);
  const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
  const pageSize = Number.isFinite(rawPageSize) && rawPageSize > 0 ? Math.min(100, rawPageSize) : 50;

  const all = await PromotionService.listCoupons();
  const now = new Date();
  const enriched = all.map((c) => ({
    ...c,
    computedStatus: computeCouponDisplayStatus(c, now),
  }));

  const filtered = enriched.filter((c) => {
    const isTestCoupon = Boolean(c.isTest) || hasZzTestPrefix(c.code, c.description);
    if (!includeTestData && isTestCoupon) return false;
    if (statusFilter !== 'ALL' && c.computedStatus !== statusFilter) return false;
    if (campaignId && c.campaignId !== campaignId) return false;
    if (search && !`${c.code} ${c.title || ''} ${c.description || ''} ${c.promoKind || ''}`.toLowerCase().includes(search)) {
      return false;
    }
    return true;
  });

  const totalCount = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const safePage = Math.min(page, totalPages);
  const paged = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  return NextResponse.json({
    success: true,
    coupons: paged,
    totalCount,
    page: safePage,
    pageSize,
    totalPages,
  });
}

export async function POST(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await request.json();
    const created = await PromotionService.createCoupon({
      campaignId: body.campaignId || null,
      code: body.code,
      title: body.title || null,
      description: body.description || '',
      type: body.type || 'PERCENTAGE',
      promoKind: body.promoKind || body.type || 'PERCENTAGE',
      value: Number(body.value ?? 0),
      minOrderPaise: Number(body.minOrderPaise || 0),
      maxDiscountPaise: body.maxDiscountPaise ? Number(body.maxDiscountPaise) : null,
      usageLimit: body.usageLimit ? Number(body.usageLimit) : null,
      perCustomerLimit: body.perCustomerLimit ? Number(body.perCustomerLimit) : null,
      stackingMode: body.stackingMode || 'EXCLUSIVE',
      priority: body.priority !== undefined ? Number(body.priority) : 100,
      autoApply: Boolean(body.autoApply),
      firstOrderOnly: Boolean(body.firstOrderOnly),
      eligiblePaymentMethods: Array.isArray(body.eligiblePaymentMethods) ? body.eligiblePaymentMethods : [],
      eligibleCategoryIds: Array.isArray(body.eligibleCategoryIds) ? body.eligibleCategoryIds : [],
      eligibleCollectionIds: Array.isArray(body.eligibleCollectionIds) ? body.eligibleCollectionIds : [],
      eligibleProductIds: Array.isArray(body.eligibleProductIds) ? body.eligibleProductIds : [],
      rulesConfig: body.rulesConfig || null,
      marginFloorPct: body.marginFloorPct !== undefined ? Number(body.marginFloorPct) : 15,
      marginOverrideApprovedBy: body.marginOverrideReason ? session.userId : null,
      marginOverrideReason: body.marginOverrideReason || null,
      actorRole: session.role,
      validFrom: body.validFrom ? istDateTimeLocalToIso(String(body.validFrom)) : null,
      validUntil: body.validUntil ? istDateTimeLocalToIso(String(body.validUntil)) : null,
      isTest: Boolean(body.isTest) || hasZzTestPrefix(body.code, body.description),
    });

    await prisma.auditLog
      .create({
        data: {
          userId: session.userId,
          action: created.marginOverrideReason ? 'PROMOTION_MARGIN_OVERRIDE' : 'COUPON_CREATED',
          entity: 'Coupon',
          entityId: created.id,
          newValues: {
            code: created.code,
            promoKind: created.promoKind,
            marginOverrideReason: created.marginOverrideReason || null,
            actorRole: session.role,
          },
        },
      })
      .catch(() => {});

    return NextResponse.json(
      { success: true, coupon: created, message: 'Coupon created successfully' },
      { status: 201 }
    );
  } catch (err: unknown) {
    if (err instanceof ValidationError) {
      return NextResponse.json({ error: 'Validation failed', message: err.message }, { status: 422 });
    }
    const message = err instanceof Error ? err.message : 'Failed to create coupon';
    return NextResponse.json({ error: 'Failed to create coupon', message }, { status: 400 });
  }
}
