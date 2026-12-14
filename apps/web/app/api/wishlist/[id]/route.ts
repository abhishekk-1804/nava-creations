import { NextRequest, NextResponse } from 'next/server';
import { verifyCustomerSession } from '@/lib/customer-auth';
import { CustomerPortalService } from '@/lib/customer-portal-service';
import { NotFoundError } from '@nava/shared';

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
    await CustomerPortalService.removeWishlistItem(session.userId, id);
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof NotFoundError) {
      return NextResponse.json({ error: 'Wishlist item not found' }, { status: 404 });
    }
    const msg = error instanceof Error ? error.message : 'Failed to remove wishlist item';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
