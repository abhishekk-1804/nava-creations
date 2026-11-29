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
                product: {
                  select: {
                    name: true,
                    slug: true,
                    images: {
                      select: { url: true, isPrimary: true },
                      orderBy: { displayOrder: 'asc' },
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
      },
    });

    const serializedOrders = orders.map((order) => {
      const latestPayment = order.payments?.[0];
      const paymentStatus = latestPayment?.status === 'VERIFIED' ? 'PAID' : (latestPayment?.status || 'PENDING');
      let fulfillmentStatus = 'PROCESSING';
      if (order.status === 'DELIVERED') fulfillmentStatus = 'DELIVERED';
      else if (order.status === 'SHIPPED' || order.status === 'OUT_FOR_DELIVERY') fulfillmentStatus = 'DISPATCHED';

      return {
        ...order,
        paymentStatus,
        fulfillmentStatus,
        createdAt: order.createdAt.toISOString(),
        updatedAt: order.updatedAt.toISOString(),
        items: order.items.map((item) => {
          const primaryImg = item.variant?.product?.images?.[0]?.url || null;
          return {
            id: item.id,
            title: item.title,
            variantTitle: item.variant?.title || null,
            sku: item.sku,
            quantity: item.quantity,
            unitPricePaise: item.unitPricePaise,
            totalPricePaise: item.totalPaise,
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
