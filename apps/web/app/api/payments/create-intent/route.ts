import { NextRequest, NextResponse } from 'next/server';
import { OrderService } from '@/lib/order-service';
import { UpiIntentService } from '@/lib/upi-intent-service';
import { authorizeOrderApiRequest } from '@/lib/order-access';
import { verifyAdminSession } from '@/lib/auth';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const orderNumber = (body.orderNumber || '').trim();

    if (!orderNumber) {
      return NextResponse.json(
        { error: 'Bad Request', message: 'orderNumber is required.' },
        { status: 400 }
      );
    }

    const order = await OrderService.getOrder(orderNumber);
    if (!order) {
      const isAdmin = Boolean(await verifyAdminSession(request));
      if (isAdmin) {
        return NextResponse.json(
          { error: 'Not Found', message: 'Order not found.' },
          { status: 404 }
        );
      }
      return NextResponse.json(
        { error: 'Unauthorized', message: 'Authentication required.' },
        { status: 401 }
      );
    }

    const access = await authorizeOrderApiRequest(request, order, {
      requiredScope: 'FULL',
      isMutation: true,
    });
    if (!access.authorized) {
      return NextResponse.json(
        {
          error: access.statusCode === 403 ? 'Forbidden' : 'Unauthorized',
          message:
            access.statusCode === 403
              ? 'You do not have permission to create a payment intent for this order.'
              : 'Authentication required.',
        },
        { status: access.statusCode }
      );
    }

    const intent = await UpiIntentService.createZeroMdrUpiIntent(order);

    return NextResponse.json(intent, { status: 200 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to generate UPI payment intent.';
    return NextResponse.json(
      { error: 'Internal Server Error', message },
      { status: 500 }
    );
  }
}
