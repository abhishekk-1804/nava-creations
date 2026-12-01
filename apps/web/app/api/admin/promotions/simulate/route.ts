import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminSession } from '@/lib/auth';
import { PromotionService } from '@/lib/promotion-service';
import { NotFoundError, ValidationError } from '@nava/shared';

export async function POST(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await request.json();
    const simulation = await PromotionService.simulate({
      couponId: typeof body.couponId === 'string' ? body.couponId : undefined,
      code: typeof body.code === 'string' ? body.code : undefined,
      draftCoupon: body.draftCoupon || undefined,
      subtotalPaise: body.subtotalPaise !== undefined ? Number(body.subtotalPaise) : undefined,
      shippingPaise: body.shippingPaise !== undefined ? Number(body.shippingPaise) : 0,
      paymentMethod: typeof body.paymentMethod === 'string' ? body.paymentMethod : null,
      items: Array.isArray(body.items) ? body.items : [],
      customerSegment: typeof body.customerSegment === 'string' ? body.customerSegment : null,
      priorVerifiedOrderCount:
        body.priorVerifiedOrderCount !== undefined ? Number(body.priorVerifiedOrderCount) : undefined,
      customerRedemptionCount:
        body.customerRedemptionCount !== undefined ? Number(body.customerRedemptionCount) : undefined,
      customerPhone: typeof body.customerPhone === 'string' ? body.customerPhone : null,
      customerEmail: typeof body.customerEmail === 'string' ? body.customerEmail : null,
    });

    return NextResponse.json({
      success: true,
      nonConsuming: true,
      ...simulation,
    });
  } catch (err: unknown) {
    if (err instanceof NotFoundError) {
      return NextResponse.json({ error: 'Not found', message: err.message }, { status: 404 });
    }
    if (err instanceof ValidationError) {
      return NextResponse.json({ error: 'Validation failed', message: err.message }, { status: 422 });
    }
    const message = err instanceof Error ? err.message : 'Simulation failed';
    return NextResponse.json({ error: 'Simulation failed', message }, { status: 400 });
  }
}
