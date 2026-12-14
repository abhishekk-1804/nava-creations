import { NextRequest, NextResponse } from 'next/server';
import { OrderService } from '@/lib/order-service';
import { authorizeOrderApiRequest } from '@/lib/order-access';
import { verifyAdminSession } from '@/lib/auth';
import { SettingsService } from '@/lib/settings-service';
import { isPaymentVerified } from '@/lib/orders/state';

function maskPaymentRef(ref?: string | null): string | null {
  if (!ref || typeof ref !== 'string') return null;
  const clean = ref.trim();
  if (!clean) return null;
  if (clean.length <= 4) return clean;
  return `••••${clean.slice(-4)}`;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orderNumber: string }> }
) {
  try {
    const { orderNumber } = await params;
    const cleanOrderNumber = (orderNumber || '').trim();
    if (!cleanOrderNumber) {
      return NextResponse.json(
        { error: 'Unauthorized', message: 'Authentication required.' },
        { status: 401 }
      );
    }

    const order = await OrderService.getOrder(cleanOrderNumber);
    if (!order) {
      const isAdmin = Boolean(await verifyAdminSession(request));
      if (isAdmin) {
        return NextResponse.json({ error: 'Order not found' }, { status: 404 });
      }
      return NextResponse.json(
        { error: 'Unauthorized', message: 'Authentication required.' },
        { status: 401 }
      );
    }

    const access = await authorizeOrderApiRequest(request, order, {
      requiredScope: 'FULL',
      isMutation: false,
    });
    if (!access.authorized) {
      return NextResponse.json(
        {
          error: access.statusCode === 403 ? 'Forbidden' : 'Unauthorized',
          message:
            access.statusCode === 403
              ? 'You do not have permission to access this invoice.'
              : 'Authentication required.',
        },
        { status: access.statusCode }
      );
    }

    const isCod = order.paymentMethod === 'COD';
    const isCodDispatchedOrCollected =
      isCod &&
      (['SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'RETURN_REQUESTED', 'RETURNED', 'CLOSED'].includes(
        order.status
      ) ||
        order.payment?.status === 'COLLECTED');
    const canDownload = (!isCod && isPaymentVerified(order)) || isCodDispatchedOrCollected;

    if (!canDownload) {
      return NextResponse.json(
        {
          error: 'Forbidden',
          message: 'Invoice is available only after payment verification or COD dispatch/collection.',
        },
        { status: 403 }
      );
    }

    const settings = await SettingsService.getSettings();
    const gstNote =
      settings.gstStatus === 'regular'
        ? 'GST Inclusive Handcrafted Jewellery Receipt'
        : settings.gstStatus === 'composition'
        ? 'GST Composition Scheme — Regular Order Receipt'
        : 'Handcrafted Atelier Order Receipt';

    return NextResponse.json(
      {
        success: true,
        invoice: {
          orderNumber: order.orderNumber,
          issuedAt: order.createdAt,
          paymentMethod: order.paymentMethod,
          paymentStatus: order.payment?.status || order.status,
          maskedPaymentRef: maskPaymentRef(
            order.payment?.verifiedTransactionId || order.payment?.claimedUtr
          ),
          gstNote,
          subtotalPaise: order.subtotalPaise,
          shippingPaise: order.shippingPaise,
          discountPaise: order.discountPaise,
          totalPaise: order.totalPaise,
          items: order.items,
          shippingAddress: order.shippingAddress,
          courierName: order.courierName || null,
          courierAwb: order.courierAwb || order.payment?.courierAwb || null,
        },
      },
      {
        status: 200,
        headers: {
          'Referrer-Policy': 'no-referrer',
          'Cache-Control': 'no-store',
        },
      }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to generate invoice';
    return NextResponse.json({ error: 'Internal Server Error', message }, { status: 500 });
  }
}
