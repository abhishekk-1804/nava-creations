import { NextRequest, NextResponse } from 'next/server';
import { verifyCustomerSession } from '@/lib/customer-auth';
import { CustomerPortalService } from '@/lib/customer-portal-service';
import { NotFoundError, ValidationError } from '@nava/shared';

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = await verifyCustomerSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));
    const profile = await CustomerPortalService.updateSizeProfile(session.userId, id, {
      profileName: body.profileName,
      bangleSize: body.bangleSize !== undefined ? String(body.bangleSize) : undefined,
      innerDiameterMm:
        body.innerDiameterMm === null
          ? null
          : body.innerDiameterMm !== undefined
          ? Number(body.innerDiameterMm)
          : undefined,
      foldedHandCircumferenceCm:
        body.foldedHandCircumferenceCm === null
          ? null
          : body.foldedHandCircumferenceCm !== undefined
          ? Number(body.foldedHandCircumferenceCm)
          : undefined,
      measurementMethod: body.measurementMethod,
      fitPreference: body.fitPreference,
      notes: body.notes,
      isDefault: body.isDefault,
    });
    return NextResponse.json({ success: true, profile });
  } catch (error) {
    if (error instanceof NotFoundError) {
      return NextResponse.json({ error: 'Saved bangle size profile not found' }, { status: 404 });
    }
    if (error instanceof ValidationError) {
      return NextResponse.json({ error: error.message }, { status: 422 });
    }
    const msg = error instanceof Error ? error.message : 'Failed to update profile';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = await verifyCustomerSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { id } = await context.params;
    await CustomerPortalService.deleteSizeProfile(session.userId, id);
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof NotFoundError) {
      return NextResponse.json({ error: 'Saved bangle size profile not found' }, { status: 404 });
    }
    const msg = error instanceof Error ? error.message : 'Failed to delete profile';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
