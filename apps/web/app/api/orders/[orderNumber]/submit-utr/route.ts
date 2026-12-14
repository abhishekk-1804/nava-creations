import { NextRequest, NextResponse } from 'next/server';
import { OrderService } from '@/lib/order-service';
import { authorizeOrderApiRequest } from '@/lib/order-access';
import { verifyAdminSession } from '@/lib/auth';
import { MemoryRateLimiter } from '@/lib/rate-limiter';
import { resolveClientIp } from '@/lib/proxy-trust';
import { normalizeUtrReference } from '@nava/domain';
import { ValidationError, NotFoundError, ConflictError } from '@nava/shared';

const utrRateLimiter = new MemoryRateLimiter();

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ orderNumber: string }> }
) {
  try {
    const { orderNumber } = await params;
    const cleanOrderNumber = (orderNumber || '').trim();

    const clientIp = resolveClientIp(request).clientIp;
    const rateCheck = utrRateLimiter.check(`utr-submit:${clientIp}`, 5, 10 * 60 * 1000);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          error: 'Rate limit exceeded',
          message: 'Too many reference submissions. Please wait before submitting again.',
        },
        {
          status: 429,
          headers: { 'Retry-After': String(rateCheck.resetInSeconds) },
        }
      );
    }

    const body = await request.json();
    const rawInput = body.claimedUtr || body.upiTransactionRef || '';
    const claimedUtr = normalizeUtrReference(String(rawInput));

    if (!claimedUtr) {
      return NextResponse.json(
        { error: 'Validation failed', message: 'Please enter a valid 12-digit numeric UPI reference number (RRN).' },
        { status: 422 }
      );
    }

    const existingOrder = await OrderService.getOrder(cleanOrderNumber);
    if (!existingOrder) {
      const isAdmin = Boolean(await verifyAdminSession(request));
      if (isAdmin) {
        return NextResponse.json(
          { error: 'Order not found', message: `Order ${cleanOrderNumber} does not exist.` },
          { status: 404 }
        );
      }
      return NextResponse.json(
        { error: 'Unauthorized', message: 'Authentication required.' },
        { status: 401 }
      );
    }

    const access = await authorizeOrderApiRequest(request, existingOrder, {
      requiredScope: 'FULL',
      isMutation: true,
    });
    if (!access.authorized) {
      return NextResponse.json(
        {
          error: access.statusCode === 403 ? 'Forbidden' : 'Unauthorized',
          message:
            access.statusCode === 403
              ? 'You do not have permission to update this order.'
              : 'Authentication required.',
        },
        { status: access.statusCode }
      );
    }

    const order = await OrderService.submitCustomerUtr(cleanOrderNumber, claimedUtr);
    const { guestAccessToken: _token, ...sanitizedOrder } = order;

    return NextResponse.json(
      {
        success: true,
        order: sanitizedOrder,
        message: 'Your UPI reference has been submitted for studio verification against bank records.',
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    if (err instanceof ValidationError) {
      return NextResponse.json(
        { error: 'Validation failed', message: err.message },
        { status: 422 }
      );
    }
    if (err instanceof NotFoundError) {
      return NextResponse.json(
        { error: 'Order not found', message: err.message },
        { status: 404 }
      );
    }
    if (err instanceof ConflictError) {
      return NextResponse.json(
        { error: 'Conflict', message: err.message },
        { status: 409 }
      );
    }
    const message = err instanceof Error ? err.message : 'Failed to submit UPI reference';
    return NextResponse.json(
      { error: 'Submission failed', message },
      { status: 400 }
    );
  }
}
