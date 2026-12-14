import { NextRequest, NextResponse } from 'next/server';
import { verifyCustomerSession } from '@/lib/customer-auth';
import { CustomerPortalService } from '@/lib/customer-portal-service';
import { NotFoundError, ValidationError } from '@nava/shared';

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await verifyCustomerSession(request);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));
    const updated = await CustomerPortalService.updateAddress(session.userId, id, {
      recipientName: body.recipientName ?? body.name,
      phone: body.phone,
      label: body.label,
      addressLine1: body.addressLine1 ?? body.streetLine1,
      addressLine2: body.addressLine2 ?? body.streetLine2,
      landmark: body.landmark,
      city: body.city,
      stateName: body.stateName ?? body.state,
      stateCode: body.stateCode,
      postalCode: body.postalCode,
      isDefault: body.isDefault,
    });

    return NextResponse.json({ success: true, address: updated });
  } catch (error) {
    if (error instanceof NotFoundError) {
      return NextResponse.json({ error: 'Address not found or unauthorized' }, { status: 404 });
    }
    if (error instanceof ValidationError) {
      return NextResponse.json({ error: error.message }, { status: 422 });
    }
    const message = error instanceof Error ? error.message : 'Failed to update address';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await verifyCustomerSession(request);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await context.params;
    await CustomerPortalService.deleteAddress(session.userId, id);

    return NextResponse.json({ success: true, message: 'Address removed successfully' });
  } catch (error) {
    if (error instanceof NotFoundError) {
      return NextResponse.json({ error: 'Address not found or unauthorized' }, { status: 404 });
    }
    const message = error instanceof Error ? error.message : 'Failed to delete address';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
