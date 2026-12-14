import { NextRequest, NextResponse } from 'next/server';
import { verifyCustomerSession } from '@/lib/customer-auth';
import { CustomerPortalService } from '@/lib/customer-portal-service';
import { ValidationError } from '@nava/shared';

export async function GET(request: NextRequest) {
  const session = await verifyCustomerSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const profiles = await CustomerPortalService.listSizeProfiles(session.userId);
    return NextResponse.json({ success: true, profiles });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Failed to fetch saved bangle size profiles';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const session = await verifyCustomerSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const profile = await CustomerPortalService.createSizeProfile(session.userId, {
      profileName: body.profileName || '',
      bangleSize: String(body.bangleSize || ''),
      innerDiameterMm:
        typeof body.innerDiameterMm === 'number'
          ? body.innerDiameterMm
          : body.innerDiameterMm
          ? Number(body.innerDiameterMm)
          : null,
      foldedHandCircumferenceCm:
        typeof body.foldedHandCircumferenceCm === 'number'
          ? body.foldedHandCircumferenceCm
          : body.foldedHandCircumferenceCm
          ? Number(body.foldedHandCircumferenceCm)
          : null,
      measurementMethod: body.measurementMethod,
      fitPreference: body.fitPreference,
      notes: body.notes ?? null,
      isDefault: Boolean(body.isDefault),
    });
    return NextResponse.json({ success: true, profile }, { status: 201 });
  } catch (error) {
    if (error instanceof ValidationError) {
      return NextResponse.json({ error: error.message }, { status: 422 });
    }
    const msg = error instanceof Error ? error.message : 'Failed to save bangle size profile';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
