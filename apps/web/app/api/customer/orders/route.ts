import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import {
  verifyCustomerSession,
  autoLinkGuestOrders,
  getVerifiedUserContactChannels,
} from '@/lib/customer-auth';

export async function GET(request: NextRequest) {
  try {
    const session = await verifyCustomerSession(request);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized: Please log in to view your orders' }, { status: 401 });
    }

    // Only link unassigned guest orders matching verified contact channels
    const verified = await getVerifiedUserContactChannels(session.userId);
    if (verified.emailVerified || verified.phoneVerified) {
      await autoLinkGuestOrders({
        userId: session.userId,
        email: verified.emailVerified ? session.email : null,
        phone: verified.phoneVerified ? session.phone : null,
      });
    }

    const orders = await prisma.order.findMany({
      where: { userId: session.userId },
      orderBy: { createdAt: 'desc' },
      include: {
        items: {
          include: {
            variant: {
              include: {
                inventoryItem: true,
                product: {
                  select: {
                    id: true,
                    name: true,
                    slug: true,
                    status: true,
                    isMadeToOrder: true,
                    images: {
                      select: { url: true, isPrimary: true },
                      orderBy: [{ isPrimary: 'desc' }, { displayOrder: 'asc' }],
                      take: 1,
                    },
                  },
                },
              },
            },
          },
        },
        payments: {
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
        refunds: true,
        documents: {
          select: {
            id: true,
            documentNumber: true,
            documentType: true,
            status: true,
          },
          orderBy: { issuedAt: 'asc' },
        },
      },
    });

    const serializedOrders = orders.map((order) => {
      const latestPayment = order.payments?.[0];
      const paymentStatus = latestPayment?.status === 'VERIFIED' ? 'PAID' : (latestPayment?.status || 'PENDING');
      let fulfillmentStatus = 'PROCESSING';
      if (order.status === 'DELIVERED') fulfillmentStatus = 'DELIVERED';
      else if (order.status === 'SHIPPED' || order.status === 'OUT_FOR_DELIVERY') fulfillmentStatus = 'DISPATCHED';
      const isCod = order.paymentMethod === 'COD';
      const isCodReady =
        isCod &&
        (['SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'RETURN_REQUESTED', 'RETURNED', 'CLOSED'].includes(
          order.status
        ) ||
          latestPayment?.status === 'COLLECTED');
      const primaryDoc = order.documents.find(
        (d) => d.documentType === 'ORDER_RECEIPT' || d.documentType === 'TAX_INVOICE'
      );
      const hasCreditNote = order.documents.some((d) => d.documentType === 'CREDIT_NOTE');
      const invoiceAvailable = Boolean(primaryDoc) || (!isCod && latestPayment?.status === 'VERIFIED') || isCodReady;
      const courierAwb = latestPayment?.courierAwb || null;

      return {
        ...order,
        paymentStatus,
        fulfillmentStatus,
        courierAwb,
        trackingUrl: courierAwb ? `https://www.bluedart.com/tracking?awb=${encodeURIComponent(courierAwb)}` : null,
        invoiceAvailable,
        documentNumber: primaryDoc?.documentNumber ?? null,
        documentType: primaryDoc?.documentType ?? null,
        hasCreditNote,
        giftWrap: Boolean(order.giftWrap),
        giftMessage: order.giftMessage || null,
        hidePriceOnPackingSlip: Boolean(order.hidePriceOnPackingSlip),
        createdAt: order.createdAt.toISOString(),
        updatedAt: order.updatedAt.toISOString(),
        items: order.items.map((item) => {
          const primaryImg = item.variant?.product?.images?.[0]?.url || null;
          const liveAvail = item.variant?.product?.isMadeToOrder
            ? 20
            : Math.max(
                0,
                (item.variant?.inventoryItem?.availableQty ?? 0) -
                  (item.variant?.inventoryItem?.reservedQty ?? 0)
              );
          return {
            id: item.id,
            productId: item.variant?.product?.id || null,
            variantId: item.variantId,
            size: item.variant?.size || null,
            title: item.title,
            variantTitle: item.variant?.title || null,
            sku: item.sku,
            quantity: item.quantity,
            unitPricePaise: item.unitPricePaise,
            totalPricePaise: item.totalPaise,
            availableStock: item.variant?.product?.status === 'PUBLISHED' && item.variant?.isActive !== false ? liveAvail : 0,
            imageUrl: primaryImg,
            productSlug: item.variant?.product?.slug || null,
          };
        }),
        payments: order.payments.map((p) => ({
          ...p,
          createdAt: p.createdAt.toISOString(),
          updatedAt: p.updatedAt.toISOString(),
          verifiedAt: p.verifiedAt ? p.verifiedAt.toISOString() : null,
          collectedAt: p.collectedAt ? p.collectedAt.toISOString() : null,
        })),
        refunds: order.refunds.map((r) => ({
          ...r,
          createdAt: r.createdAt.toISOString(),
          updatedAt: r.updatedAt.toISOString(),
        })),
      };
    });

    return NextResponse.json({ orders: serializedOrders });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to retrieve orders';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
