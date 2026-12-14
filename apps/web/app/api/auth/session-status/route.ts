import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyCustomerSession } from '@/lib/customer-auth';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const session = await verifyCustomerSession(request);
    if (!session) {
      return NextResponse.json(
        { authenticated: false, user: null, wishlistCount: 0 },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const wishlistCount = await prisma.wishlistItem.count({
      where: {
        userId: session.userId,
        product: { status: 'PUBLISHED', isTest: false, archivedAt: null },
      },
    });

    const trimmedName = (session.name || '').trim();
    const firstName = trimmedName ? trimmedName.split(/\s+/)[0] : null;

    return NextResponse.json(
      {
        authenticated: true,
        user: {
          id: session.userId,
          name: session.name,
          firstName,
          email: session.email,
          phone: session.phone,
        },
        wishlistCount,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      { authenticated: false, user: null, wishlistCount: 0 },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
