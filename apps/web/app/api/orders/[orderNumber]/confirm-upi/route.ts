import { NextResponse } from 'next/server';

/**
 * Disabled endpoint: Client callers can never mark an order PAID or VERIFIED.
 * Customers must submit their 12-digit UTR via `/api/orders/[orderNumber]/submit-utr`
 * (which transitions the order to `under_review`), and only signed bank webhooks
 * or authenticated Studio Administrators can confirm payment.
 */
export async function POST() {
  return NextResponse.json(
    {
      error: 'Forbidden',
      message:
        'Direct client payment confirmation is disabled. Submit your 12-digit UTR reference for studio review or await automated bank confirmation.',
    },
    { status: 403 }
  );
}
