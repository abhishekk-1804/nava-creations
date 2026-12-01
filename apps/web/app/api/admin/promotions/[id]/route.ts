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
      campaignId: body.campaignId,
      title: body.title,
      isActive: body.isActive,
      description: body.description,
      type: body.type,
      promoKind: body.promoKind,
      value: body.value,
      minOrderPaise: body.minOrderPaise,
      maxDiscountPaise: body.maxDiscountPaise,
      usageLimit: body.usageLimit,
      perCustomerLimit: body.perCustomerLimit,
      stackingMode: body.stackingMode,
      priority: body.priority,
      autoApply: body.autoApply,
      firstOrderOnly: body.firstOrderOnly,
      eligiblePaymentMethods: body.eligiblePaymentMethods,
      eligibleCategoryIds: body.eligibleCategoryIds,
      eligibleCollectionIds: body.eligibleCollectionIds,
      eligibleProductIds: body.eligibleProductIds,
      rulesConfig: body.rulesConfig,
      marginFloorPct: body.marginFloorPct,
      marginOverrideApprovedBy: body.marginOverrideReason ? session.userId : undefined,
      marginOverrideReason: body.marginOverrideReason,
      actorRole: session.role,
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
          action: body.marginOverrideReason ? 'PROMOTION_MARGIN_OVERRIDE' : 'COUPON_UPDATED',
          entity: 'Coupon',
          entityId: updated.id,
          newValues: {
            code: updated.code,
            isActive: updated.isActive,
            marginOverrideReason: body.marginOverrideReason || null,
            actorRole: session.role,
          },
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
