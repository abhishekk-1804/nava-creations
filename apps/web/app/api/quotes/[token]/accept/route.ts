import { NextRequest, NextResponse } from 'next/server';
import { ValidationError, NotFoundError } from '@nava/shared';
import { QuoteService } from '@/lib/quote-service';
import { verifyCustomerSession } from '@/lib/customer-auth';
import { attachScopedOrderViewCookies } from '@/lib/order-access';
import { SettingsService } from '@/lib/settings-service';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  try {
    const settings = await SettingsService.getSettings();
    if (settings.storeStatus === 'PAUSED') {
      return NextResponse.json(
        {
          error: 'STORE_PAUSED',
          message: settings.storePausedMessage,
          storeResumeDate: settings.storeResumeDate,
        },
        { status: 503 }
      );
    }
    const { token } = await params;
    const body = await request.json();
    const customerSession = await verifyCustomerSession(request);

    const paymentMethod = body.paymentMethod;
    if (!['UPI_MERCHANT_QR', 'COD', 'NET_BANKING_DIRECT'].includes(paymentMethod)) {
      return NextResponse.json(
        { error: 'Valid paymentMethod required (UPI_MERCHANT_QR, COD, NET_BANKING_DIRECT).' },
        { status: 422 }
      );
    }

    const result = await QuoteService.acceptQuoteAndCreateOrder(token, {
      shippingAddress: body.shippingAddress,
      paymentMethod,
      giftWrap: Boolean(body.giftWrap),
      giftMessage: typeof body.giftMessage === 'string' ? body.giftMessage : undefined,
      hidePriceOnPackingSlip: Boolean(body.hidePriceOnPackingSlip),
      companyName: typeof body.companyName === 'string' ? body.companyName : undefined,
      gstin: typeof body.gstin === 'string' ? body.gstin : undefined,
      userId: customerSession?.userId,
    });

    const order = result.order;
    if (!order) {
      return NextResponse.json({ error: 'Order record unavailable for accepted quotation.' }, { status: 500 });
    }

    const { guestAccessToken, ...sanitizedOrder } = order;
    const response = NextResponse.json(
      {
        success: true,
        alreadyAccepted: result.alreadyAccepted,
        order: sanitizedOrder,
        redirectUrl: `/orders/${encodeURIComponent(order.orderNumber)}`,
      },
      { status: result.alreadyAccepted ? 200 : 201 }
    );

    if (guestAccessToken) {
      attachScopedOrderViewCookies(response, order.orderNumber, 3600, guestAccessToken, 'FULL', request);
    }
    return response;
  } catch (err: unknown) {
    if (err instanceof NotFoundError) {
      return NextResponse.json({ error: err.message }, { status: 404 });
    }
    if (err instanceof ValidationError) {
      return NextResponse.json({ error: err.message }, { status: 422 });
    }
    const message = err instanceof Error ? err.message : 'Failed to accept quotation.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
