import { PrismaClient } from '@nava/db';

/**
 * Removes E2E-created orders by orderNumber and restores any reserved/deducted
 * inventory quantities cleanly so subsequent `--no-seed` runs never starve stock.
 */
export async function cleanupTestOrders(orderNumbers: (string | null | undefined)[]): Promise<void> {
  const validNums = Array.from(
    new Set(orderNumbers.filter((n): n is string => typeof n === 'string' && n.trim().length > 0))
  ).filter((n) => n !== 'NAV-8821K9M4P7X2');

  if (validNums.length === 0) return;
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) return;

  const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  try {
    const orders = await prisma.order.findMany({
      where: { orderNumber: { in: validNums } },
      include: {
        items: true,
        reservations: { include: { items: true } },
      },
    });
    if (orders.length === 0) return;

    const orderIds = orders.map((o) => o.id);
    const activeReserveRestore = new Map<string, number>();
    const consumedAvailRestore = new Map<string, number>();

    for (const ord of orders) {
      if (ord.status === 'CANCELLED' || ord.paymentState === 'refunded') {
        continue;
      }
      const activeRes = ord.reservations.filter((r) => r.status === 'PENDING');
      if (activeRes.length > 0) {
        for (const r of activeRes) {
          for (const ri of r.items) {
            activeReserveRestore.set(ri.variantId, (activeReserveRestore.get(ri.variantId) || 0) + ri.quantity);
          }
        }
      } else {
        const hasReleased = ord.reservations.some((r) => r.status === 'RELEASED' || r.status === 'EXPIRED');
        if (!hasReleased) {
          for (const item of ord.items) {
            consumedAvailRestore.set(item.variantId, (consumedAvailRestore.get(item.variantId) || 0) + item.quantity);
          }
        }
      }
    }

    await prisma.$transaction(async (tx) => {
      for (const [variantId, qty] of activeReserveRestore.entries()) {
        const inv = await tx.inventoryItem.findUnique({ where: { variantId } });
        if (inv) {
          await tx.inventoryItem.update({
            where: { variantId },
            data: {
              availableQty: inv.availableQty + qty,
              reservedQty: Math.max(0, inv.reservedQty - qty),
            },
          });
        }
      }
      for (const [variantId, qty] of consumedAvailRestore.entries()) {
        const inv = await tx.inventoryItem.findUnique({ where: { variantId } });
        if (inv) {
          await tx.inventoryItem.update({
            where: { variantId },
            data: { availableQty: inv.availableQty + qty },
          });
        }
      }

      await tx.returnItem.deleteMany({ where: { returnRequest: { orderId: { in: orderIds } } } });
      await tx.returnRequest.deleteMany({ where: { orderId: { in: orderIds } } });
      await tx.refund.deleteMany({ where: { orderId: { in: orderIds } } });
      await tx.orderDocument.deleteMany({ where: { orderId: { in: orderIds }, parentDocumentId: { not: null } } });
      await tx.orderDocument.deleteMany({ where: { orderId: { in: orderIds } } });
      await tx.paymentAttempt.deleteMany({ where: { payment: { orderId: { in: orderIds } } } });
      await tx.payment.deleteMany({ where: { orderId: { in: orderIds } } });
      await tx.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
      await tx.inventoryReservationItem.deleteMany({
        where: { reservation: { orderId: { in: orderIds } } },
      });
      await tx.inventoryReservation.deleteMany({ where: { orderId: { in: orderIds } } });
      await tx.walletLedger.deleteMany({ where: { orderReference: { in: validNums } } });
      await tx.quote.updateMany({
        where: { acceptedOrderId: { in: orderIds } },
        data: { acceptedOrderId: null },
      });
      await tx.notificationDelivery.deleteMany({
        where: {
          OR: [
            { orderId: { in: orderIds } },
            { orderNumber: { in: validNums } },
          ],
        },
      });
      await tx.adminNotification.deleteMany({
        where: {
          OR: [
            ...validNums.map((n) => ({ eventKey: { contains: n } })),
            ...orderIds.map((id) => ({ eventKey: { contains: id } })),
            ...orderIds.map((id) => ({ linkUrl: { contains: id } })),
          ],
        },
      });
      await tx.order.deleteMany({ where: { id: { in: orderIds } } });
    });
  } catch {
    // Best-effort test cleanup
  } finally {
    await prisma.$disconnect();
  }
}

export async function restoreSeededSampleOrder(): Promise<void> {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) return;
  const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  try {
    await prisma.order.updateMany({
      where: { orderNumber: 'NAV-8821K9M4P7X2' },
      data: {
        status: 'PROCESSING',
        paymentState: 'paid',
        isTestOrder: false,
        rtoAwb: 'DELHIVERY-BLR-99812-V2',
      },
    });
  } catch {
    // Best-effort restore
  } finally {
    await prisma.$disconnect();
  }
}

/**
 * Cleans up any E2E orders created at or after `since` (excluding NAV-8821K9M4P7X2)
 * and restores their inventory reservations/deductions.
 */
export async function cleanupOrdersCreatedSince(since: Date): Promise<void> {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) return;
  const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  try {
    const orders = await prisma.order.findMany({
      where: {
        OR: [{ createdAt: { gte: since } }, { updatedAt: { gte: since } }],
        orderNumber: { not: 'NAV-8821K9M4P7X2' },
      },
      select: { orderNumber: true },
    });
    if (orders.length > 0) {
      await cleanupTestOrders(orders.map((o) => o.orderNumber));
    }
  } catch {
    // Best-effort test cleanup
  } finally {
    await prisma.$disconnect();
  }
}

/**
 * Deletes E2E-created products (and dependent inventory items) by ID cleanly.
 */
export async function cleanupTestProducts(productIds: (string | null | undefined)[]): Promise<void> {
  const validIds = Array.from(
    new Set(productIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0))
  ).filter((id) => !id.startsWith('prod-') && !id.startsWith('demo-'));
  if (validIds.length === 0) return;

  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) return;
  const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  try {
    await prisma.inventoryReservationItem
      .deleteMany({ where: { variant: { productId: { in: validIds } } } })
      .catch(() => {});
    await prisma.inventoryItem
      .deleteMany({ where: { variant: { productId: { in: validIds } } } })
      .catch(() => {});
    await prisma.product.deleteMany({ where: { id: { in: validIds } } }).catch(() => {});
  } catch {
    // Best-effort cleanup
  } finally {
    await prisma.$disconnect();
  }
}

/**
 * Deletes AdminNotification rows created at or after `since` so owner alerts
 * emitted by E2E specs do not accumulate across unseeded verification runs.
 */
export async function cleanupNotificationsCreatedSince(since: Date): Promise<void> {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) return;
  const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  try {
    await prisma.adminNotification.deleteMany({
      where: { createdAt: { gte: since } },
    });
  } catch {
    // Best-effort test cleanup
  } finally {
    await prisma.$disconnect();
  }
}
