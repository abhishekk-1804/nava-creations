import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { prisma } from '@nava/db';
import { OrderService } from '@/lib/order-service';
import { verifyAdminSession } from '@/lib/auth';
import { verifyCustomerSession } from '@/lib/customer-auth';
import { isDatabaseAvailable } from '@/lib/catalog-service';
import { compareIndianPhones } from '@/lib/format-utils';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ orderNumber: string }> }
) {
  try {
    const { orderNumber } = await params;
    const cleanOrderNumber = (orderNumber || '').trim();

    if (!cleanOrderNumber) {
      return NextResponse.json({ error: 'Order number is required' }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const reason = (body.reason || 'Size Exchange / Return Request').trim();
    const requestedSize = body.requestedSize ? String(body.requestedSize).trim() : null;
    const conditionNotes = body.conditionNotes ? String(body.conditionNotes).trim() : null;
    const providedPhone = body.phone ? String(body.phone).trim() : '';
    const providedEmail = (body.email || '').trim().toLowerCase();

    // 1. Fetch order
    const order = await OrderService.getOrder(cleanOrderNumber);
    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    // 2. Authorization & IDOR Check
    let isAuthorized = false;

    // A. Admin check
    const adminSession = await verifyAdminSession(request);
    if (adminSession) {
      isAuthorized = true;
    }

    // B. Customer session check
    const customerSession = await verifyCustomerSession(request);
    if (!isAuthorized && customerSession) {
      if (order.userId && customerSession.userId === order.userId) {
        isAuthorized = true;
      }
    }

    // C. Phone / Email verification from body
    if (!isAuthorized) {
      const orderPhone = order.shippingAddress?.phone || order.billingAddress?.phone || '';
      const orderEmail = (order.shippingAddress?.email || order.billingAddress?.email || '').toLowerCase();

      if (providedPhone && orderPhone && compareIndianPhones(providedPhone, orderPhone)) {
        isAuthorized = true;
      } else if (providedEmail && orderEmail && providedEmail === orderEmail) {
        isAuthorized = true;
      }
    }

    // D. Guest order token verification
    if (!isAuthorized) {
      const headerToken =
        request.headers.get('x-guest-order-token') ||
        request.headers.get('x-order-access-token') ||
        request.cookies.get('nava_guest_order_token')?.value ||
        request.nextUrl.searchParams.get('token');

      if (headerToken) {
        const expectedToken = OrderService.generateGuestAccessToken(order.orderNumber, order.createdAt);
        if (
          headerToken.length === expectedToken.length &&
          crypto.timingSafeEqual(Buffer.from(headerToken), Buffer.from(expectedToken))
        ) {
          isAuthorized = true;
        }
      }
    }

    if (!isAuthorized) {
      return NextResponse.json(
        { error: 'Forbidden: You are not authorized to request a return for this order.' },
        { status: 403 }
      );
    }

    if (!isDatabaseAvailable()) {
      return NextResponse.json(
        { error: 'Database service is unavailable. Please try again shortly.' },
        { status: 503 }
      );
    }

    // Fetch order with items and any existing return requests from Prisma
    const dbOrder = await prisma.order.findUnique({
      where: { id: order.id },
      include: {
        items: true,
        returnRequests: {
          include: { items: true },
        },
      },
    });

    if (!dbOrder) {
      return NextResponse.json({ error: 'Order not found in database' }, { status: 404 });
    }

    // 3. Duplicate Prevention Check: If an active return is already open, return 409 Conflict
    const activeReturn = dbOrder.returnRequests.find((r) =>
      ['REQUESTED', 'APPROVED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED_TO_STORE', 'QC_PASSED'].includes(r.status)
    );

    if (activeReturn) {
      return NextResponse.json(
        {
          error: 'An active return or size exchange request is already open for this order.',
          returnRequest: activeReturn,
        },
        { status: 409 }
      );
    }

    // 4. Status Check: Order must be in DELIVERED state to request a return
    if (order.status !== 'DELIVERED') {
      return NextResponse.json(
        {
          error: `Return or exchange can only be requested for delivered orders. Current order status is '${order.status}'.`,
        },
        { status: 400 }
      );
    }

    // Prepare items to return
    const itemsToReturn: Array<{ orderItemId: string; quantity: number; conditionNotes?: string | null }> = [];
    if (Array.isArray(body.items) && body.items.length > 0) {
      for (const item of body.items) {
        const matchedDbItem = dbOrder.items.find(
          (di) => di.id === item.orderItemId || di.variantId === item.variantId
        );
        if (matchedDbItem) {
          itemsToReturn.push({
            orderItemId: matchedDbItem.id,
            quantity: Math.min(item.quantity || matchedDbItem.quantity, matchedDbItem.quantity),
            conditionNotes: item.conditionNotes || conditionNotes,
          });
        }
      }
    }

    // If no specific item passed, return all items by default
    if (itemsToReturn.length === 0) {
      for (const di of dbOrder.items) {
        itemsToReturn.push({
          orderItemId: di.id,
          quantity: di.quantity,
          conditionNotes: conditionNotes || (requestedSize ? `Requested Size: ${requestedSize}` : null),
        });
      }
    }

    const fullReason = requestedSize
      ? `${reason} (Exchange requested for size: ${requestedSize})`
      : reason;

    // Create ReturnRequest and ReturnItems inside transaction
    const returnRequest = await prisma.$transaction(async (tx) => {
      const createdReturn = await tx.returnRequest.create({
        data: {
          orderId: dbOrder.id,
          userId: dbOrder.userId || customerSession?.userId || null,
          status: 'REQUESTED',
          reason: fullReason,
          evidenceUrls: Array.isArray(body.evidenceUrls) ? body.evidenceUrls : [],
          qcStatus: 'PENDING',
          restockingDisposition: 'PENDING',
          refundAmountPaise: dbOrder.totalPaise,
          items: {
            create: itemsToReturn.map((it) => ({
              orderItemId: it.orderItemId,
              quantity: it.quantity,
              conditionNotes: it.conditionNotes || null,
            })),
          },
        },
        include: {
          items: true,
        },
      });

      // Update Order Status to RETURN_REQUESTED
      await tx.order.update({
        where: { id: dbOrder.id },
        data: { status: 'RETURN_REQUESTED' },
      });

      // Safe foreign key lookup for AuditLog
      let auditUserId: string | null = null;
      const candidateActorId = customerSession?.userId || adminSession?.userId || dbOrder.userId;
      if (candidateActorId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(candidateActorId)) {
        const userRec = await tx.user.findUnique({
          where: { id: candidateActorId },
          select: { id: true },
        });
        if (userRec) auditUserId = userRec.id;
      }

      await tx.auditLog.create({
        data: {
          userId: auditUserId,
          action: 'RETURN_REQUESTED',
          entity: 'ReturnRequest',
          entityId: createdReturn.id,
          oldValues: { orderStatus: dbOrder.status },
          newValues: {
            orderNumber: dbOrder.orderNumber,
            status: 'REQUESTED',
            reason: fullReason,
            requestedSize,
            returnedItemCount: itemsToReturn.reduce((acc, it) => acc + it.quantity, 0),
          },
        },
      });

      return createdReturn;
    });

    // Update in-memory state if active
    order.status = 'RETURN_REQUESTED';
    order.updatedAt = new Date();

    return NextResponse.json(
      {
        success: true,
        returnRequest,
        message: 'Return / size exchange request has been successfully registered.',
      },
      { status: 201 }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to create return request';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
