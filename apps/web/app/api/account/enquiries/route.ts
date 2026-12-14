import { NextRequest, NextResponse } from 'next/server';
import { verifyCustomerSession } from '@/lib/customer-auth';
import { CustomerPortalService } from '@/lib/customer-portal-service';

export async function GET(request: NextRequest) {
  const session = await verifyCustomerSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const enquiries = await CustomerPortalService.listCustomerEnquiries(session.userId);
    return NextResponse.json({ success: true, enquiries });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to load enquiries';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
