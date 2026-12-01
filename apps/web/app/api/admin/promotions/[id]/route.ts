import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { PromotionService } from '@/lib/promotion-service';
import { istDateTimeLocalToIso } from '@/lib/format-utils';
import { ValidationError, NotFoundError } from '@nava/shared';

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { id } = await params;
    const body = await request.json();

    const updated = await PromotionService.updateCoupon(id, {
      isActive: body.isActive,
      description: body.description,
      type: body.type,
      value: body.value,
      minOrderPaise: body.minOrderPaise,
      maxDiscountPaise: body.maxDiscountPaise,
      usageLimit: body.usageLimit,
      validFrom:
        body.validFrom === undefined
          ? undefined
          : body.validFrom === null || body.validFrom === ''
          ? null
          : istDateTimeLocalToIso(String(body.validFrom)),
      validUntil:
        body.validUntil === undefined
          ? undefined
          : body.validUntil === null || body.validUntil === ''
          ? null
          : istDateTimeLocalToIso(String(body.validUntil)),
    });

    await prisma.auditLog
      .create({
        data: {
          userId: session.userId,
          action: 'COUPON_UPDATED',
          entity: 'Coupon',
          entityId: updated.id,
          newValues: { code: updated.code, isActive: updated.isActive, actorRole: session.role },
        },
      })
      .catch(() => {});

    return NextResponse.json({
      success: true,
      coupon: updated,
      message: 'Coupon updated successfully',
    });
  } catch (err: unknown) {
    if (err instanceof NotFoundError) {
      return NextResponse.json({ error: 'Not found', message: err.message }, { status: 404 });
    }
    if (err instanceof ValidationError) {
      return NextResponse.json({ error: 'Validation failed', message: err.message }, { status: 422 });
    }
    const message = err instanceof Error ? err.message : 'Failed to update coupon';
    return NextResponse.json({ error: 'Failed to update coupon', message }, { status: 400 });
  }
}
