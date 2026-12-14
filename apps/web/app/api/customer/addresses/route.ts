import { NextRequest, NextResponse } from 'next/server';
import { verifyCustomerSession } from '@/lib/customer-auth';
import { CustomerPortalService } from '@/lib/customer-portal-service';
import { ValidationError } from '@nava/shared';

export async function GET(request: NextRequest) {
  try {
    const session = await verifyCustomerSession(request);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const addresses = await CustomerPortalService.listAddresses(session.userId);
    return NextResponse.json({ addresses });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to fetch addresses';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await verifyCustomerSession(request);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const newAddress = await CustomerPortalService.createAddress(session.userId, {
      recipientName: body.recipientName ?? body.name,
      phone: body.phone,
      label: body.label,
      addressLine1: body.addressLine1 || body.streetLine1 || '',
      addressLine2: body.addressLine2 || body.streetLine2 || null,
      landmark: body.landmark || null,
      city: body.city || '',
      stateName: body.stateName || body.state || '',
      stateCode: body.stateCode || '29',
      postalCode: body.postalCode || '',
      isDefault: Boolean(body.isDefault),
    });

    return NextResponse.json({ success: true, address: newAddress }, { status: 201 });
  } catch (error) {
    if (error instanceof ValidationError) {
      return NextResponse.json({ error: error.message }, { status: 422 });
    }
    const message = error instanceof Error ? error.message : 'Failed to save address';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
