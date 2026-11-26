import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { id } = await params;
    const lookupKey = decodeURIComponent(id || '').trim();
    if (!lookupKey) {
      return NextResponse.json({ error: 'Customer identifier is required' }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const reason =
      typeof body?.reason === 'string' && body.reason.trim()
        ? body.reason.trim().slice(0, 200)
        : 'Customer data erasure request (DPDP Act 2023)';

    const isUuid = /^[a-f0-9-]{36}$/i.test(lookupKey);
    const user = await prisma.user.findFirst({
      where: isUuid
        ? { id: lookupKey }
        : { email: { equals: lookupKey.toLowerCase(), mode: 'insensitive' } },
      select: { id: true, role: true },
    });

    if (!user) {
      return NextResponse.json({ error: 'Customer account not found' }, { status: 404 });
    }

    if (user.role !== 'CUSTOMER') {
      return NextResponse.json(
        { error: 'Staff or admin accounts cannot be anonymized via customer erasure.' },
        { status: 400 }
      );
    }

    const anonymizedEmail = `anon-${user.id.slice(0, 8)}-${Date.now()}@anonymized.local`;

    const summary = await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          name: 'Anonymized Customer',
          email: anonymizedEmail,
          phone: null,
          passwordHash: null,
          isActive: false,
        },
      });

      const deletedSessions = await tx.customerSession.deleteMany({
        where: { userId: user.id },
      });

      const deletedAddresses = await tx.customerAddress.deleteMany({
        where: { userId: user.id },
      });

      const orders = await tx.order.findMany({
        where: { userId: user.id },
        select: { id: true, shippingAddress: true, billingAddress: true },
      });

      for (const ord of orders) {
        const ship = (ord.shippingAddress as Record<string, unknown>) || {};
        const bill = (ord.billingAddress as Record<string, unknown>) || {};
        await tx.order.update({
          where: { id: ord.id },
          data: {
            shippingAddress: {
              ...ship,
              name: 'Anonymized Customer',
              phone: '0000000000',
              email: null,
              addressLine1: '[Anonymized]',
              addressLine2: null,
            },
            billingAddress: {
              ...bill,
              name: 'Anonymized Customer',
              phone: '0000000000',
              email: null,
              addressLine1: '[Anonymized]',
              addressLine2: null,
            },
          },
        });
      }

      await tx.auditLog.create({
        data: {
          userId: session.userId,
          action: 'CUSTOMER_DATA_ANONYMIZED',
          entity: 'Customer',
          entityId: user.id,
          newValues: {
            anonymizedAt: new Date().toISOString(),
            reason,
            deletedSessionsCount: deletedSessions.count,
            deletedAddressesCount: deletedAddresses.count,
            redactedOrdersCount: orders.length,
          },
        },
      });

      return {
        customerId: user.id,
        deletedSessionsCount: deletedSessions.count,
        deletedAddressesCount: deletedAddresses.count,
        redactedOrdersCount: orders.length,
      };
    });

    return NextResponse.json({
      success: true,
      ...summary,
      message: `Customer profile anonymized (${summary.redactedOrdersCount} orders redacted, ${summary.deletedAddressesCount} addresses deleted).`,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Customer anonymization failed';
    console.error('[API:CustomerAnonymize] Failed:', message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
