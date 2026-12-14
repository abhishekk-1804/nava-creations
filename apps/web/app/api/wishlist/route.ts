import { NextRequest, NextResponse } from 'next/server';
import { verifyCustomerSession } from '@/lib/customer-auth';
import { CustomerPortalService } from '@/lib/customer-portal-service';
import { NotFoundError, ValidationError } from '@nava/shared';

export async function GET(request: NextRequest) {
  const session = await verifyCustomerSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const items = await CustomerPortalService.listWishlist(session.userId);
    return NextResponse.json({ success: true, items });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Failed to load wishlist';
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
    if (Array.isArray(body.items)) {
      const items = await CustomerPortalService.mergeGuestWishlist(session.userId, body.items);
      return NextResponse.json({ success: true, merged: true, items });
    }

    const productId = String(body.productId || '').trim();
    if (!productId) {
      return NextResponse.json({ error: 'productId is required' }, { status: 422 });
    }

    const saved = await CustomerPortalService.upsertWishlistItem(session.userId, {
      productId,
      variantId: body.variantId || null,
      preferredSize: body.preferredSize || null,
    });
    const items = await CustomerPortalService.listWishlist(session.userId);
    return NextResponse.json({ success: true, item: saved, items }, { status: 201 });
  } catch (error) {
    if (error instanceof NotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof ValidationError) {
      return NextResponse.json({ error: error.message }, { status: 422 });
    }
    const msg = error instanceof Error ? error.message : 'Failed to update wishlist';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const session = await verifyCustomerSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const productId = request.nextUrl.searchParams.get('productId') || '';
    if (!productId) {
      return NextResponse.json({ error: 'productId query parameter is required' }, { status: 400 });
    }
    await CustomerPortalService.removeWishlistItem(session.userId, productId);
    const items = await CustomerPortalService.listWishlist(session.userId);
    return NextResponse.json({ success: true, items });
  } catch (error) {
    if (error instanceof NotFoundError) {
      return NextResponse.json({ error: 'Wishlist item not found' }, { status: 404 });
    }
    const msg = error instanceof Error ? error.message : 'Failed to remove wishlist item';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
