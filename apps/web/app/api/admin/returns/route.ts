import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';

export async function GET(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const returns = await prisma.returnRequest.findMany({
      include: {
        order: {
          select: {
            id: true,
            orderNumber: true,
            totalPaise: true,
            status: true,
            shippingAddress: true,
            createdAt: true,
          },
        },
        items: {
          include: {
            orderItem: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json({ success: true, returns });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to fetch returns';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
