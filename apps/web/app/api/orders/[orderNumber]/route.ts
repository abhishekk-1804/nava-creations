import { NextRequest, NextResponse } from 'next/server';
import { OrderService } from '@/lib/order-service';
import { authorizeOrderApiRequest } from '@/lib/order-access';
import { verifyAdminSession } from '@/lib/auth';
import { authRateLimiter } from '@/lib/rate-limiter';
import { resolveClientIp } from '@/lib/proxy-trust';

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

    // Shared-Store Rate Limiting: 30 requests per 10 minutes per client IP to prevent automated IDOR enumeration
    const clientIp = resolveClientIp(request).clientIp;
    const rateKey = `order-track:${clientIp}`;
    const rateCheck = await authRateLimiter.checkDistributed(rateKey, 30, 600);
    if (!rateCheck.allowed) {
      const rateLimitRes = NextResponse.json(
        {
          error: 'Rate limit exceeded',
          message: 'Too many order tracking attempts. Please wait a few minutes.',
        },
        {
          status: 429,
        }
      );
      rateLimitRes.headers.set('Retry-After', String(rateCheck.resetInSeconds));
      rateLimitRes.headers.set('X-RateLimit-Backend', rateCheck.backend);
      if (rateCheck.simulationTag) {
        rateLimitRes.headers.set('X-RateLimit-Simulation', rateCheck.simulationTag);
      }
      return rateLimitRes;
    }

    const order = await OrderService.getOrder(cleanOrderNumber);
    if (!order) {
      await authRateLimiter.recordFailure(rateKey, 600);
      const isAdmin = Boolean(await verifyAdminSession(request));
      if (isAdmin) {
        return NextResponse.json(
          { error: 'Order not found', message: 'Order not found' },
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
      isMutation: false,
    });
    if (!access.authorized) {
      await authRateLimiter.recordFailure(rateKey, 600);
      return NextResponse.json(
        {
          error: access.statusCode === 403 ? 'Forbidden' : 'Unauthorized',
          message:
            access.statusCode === 403
              ? 'You do not have permission to access this order.'
              : 'Authentication required.',
        },
        { status: access.statusCode }
      );
    }

    // Sanitize order payload to prevent disclosing raw authorization tokens
    const { guestAccessToken: _token, ...sanitizedOrder } = order;

    const response = NextResponse.json(
      {
        success: true,
        order: sanitizedOrder,
      },
      {
        status: 200,
      }
    );

    response.headers.set('Cache-Control', 'private, no-store');
    response.headers.set('Referrer-Policy', 'no-referrer');

    if (rateCheck.simulationTag) {
      response.headers.set('X-RateLimit-Simulation', rateCheck.simulationTag);
    }

    return response;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to retrieve order';
    return NextResponse.json({ error: 'Failed to retrieve order', message }, { status: 500 });
  }
}
