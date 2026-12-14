import { NextRequest, NextResponse } from 'next/server';
import { verifyCustomerSession } from '@/lib/customer-auth';
import { CustomerPortalService } from '@/lib/customer-portal-service';

export async function GET(request: NextRequest) {
  const session = await verifyCustomerSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const overview = await CustomerPortalService.getAccountOverview(session.userId);
    return NextResponse.json({
      success: true,
      user: {
        id: session.userId,
        name: session.name,
        email: session.email,
        phone: session.phone,
      },
      ...overview,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to load account overview';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
