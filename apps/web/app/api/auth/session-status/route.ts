import { NextRequest, NextResponse } from 'next/server';
import { verifyCustomerSession } from '@/lib/customer-auth';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const session = await verifyCustomerSession(request);
    return NextResponse.json(
      { authenticated: Boolean(session) },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      { authenticated: false },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
