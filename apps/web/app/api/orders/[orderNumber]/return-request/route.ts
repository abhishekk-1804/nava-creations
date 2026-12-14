import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { OrderService } from '@/lib/order-service';
import { authorizeOrderApiRequest } from '@/lib/order-access';
import { verifyAdminSession } from '@/lib/auth';
import { verifyCustomerSession } from '@/lib/customer-auth';
import { isDatabaseAvailable } from '@/lib/catalog-service';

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

    // 1. Fetch order
    const order = await OrderService.getOrder(cleanOrderNumber);
    if (!order) {
      const isAdmin = Boolean(await verifyAdminSession(request));
      if (isAdmin) {
        return NextResponse.json({ error: 'Order not found' }, { status: 404 });
      }
      return NextResponse.json({ error: 'Unauthorized', message: 'Authentication required.' }, { status: 401 });
    }

    const [adminSession, customerSession, access] = await Promise.all([
      verifyAdminSession(request),
      verifyCustomerSession(request),
      authorizeOrderApiRequest(request, order, {
        requiredScope: 'FULL',
        isMutation: true,
      }),
    ]);
    if (!access.authorized) {
      return NextResponse.json(
        {
          error: access.statusCode === 403 ? 'Forbidden' : 'Unauthorized',
          message:
            access.statusCode === 403
              ? 'You are not authorized to request a return for this order.'
              : 'Authentication required.',
        },
        { status: access.statusCode }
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

    // Reverse any post-delivery cashback or referral rewards tied to this returned order
    try {
      const { WalletService } = await import('@/lib/wallet-service');
      await WalletService.reverseOrderRewards(cleanOrderNumber, 'ORDER_RETURN_REQUESTED');
    } catch {
      // Non-blocking reward reversal
    }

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
