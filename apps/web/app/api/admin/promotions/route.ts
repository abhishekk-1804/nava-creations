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
    if (search && !`${c.code} ${c.description || ''}`.toLowerCase().includes(search)) return false;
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
      code: body.code,
      description: body.description || '',
      type: body.type || 'PERCENTAGE',
      value: body.value,
      minOrderPaise: body.minOrderPaise || 0,
      maxDiscountPaise: body.maxDiscountPaise || null,
      usageLimit: body.usageLimit || null,
      validFrom: body.validFrom ? istDateTimeLocalToIso(String(body.validFrom)) : null,
      validUntil: body.validUntil ? istDateTimeLocalToIso(String(body.validUntil)) : null,
      isTest: Boolean(body.isTest) || hasZzTestPrefix(body.code, body.description),
    });

    await prisma.auditLog
      .create({
        data: {
          userId: session.userId,
          action: 'COUPON_CREATED',
          entity: 'Coupon',
          entityId: created.id,
          newValues: { code: created.code, actorRole: session.role },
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
