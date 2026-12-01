import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { revalidateCatalogPaths } from '@/lib/catalog-revalidate';

/**
 * POST /api/admin/catalog/products/[id]/test-flag
 *
 * Marks or unmarks a product as a studio test item (`Product.isTest`).
 * Requires an authenticated admin role (`SUPER_ADMIN`, `STORE_MANAGER`, or `CATALOG_EDITOR`),
 * a mandatory reason + confirmation flag, and an extra confirmation when the product already
 * appears inside verified non-test paid orders.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!['SUPER_ADMIN', 'STORE_MANAGER', 'CATALOG_EDITOR'].includes(session.role)) {
    return NextResponse.json({ error: 'Forbidden: Role cannot modify test product status.' }, { status: 403 });
  }

  const { id } = await params;
  const body = (await request.json().catch(() => ({}))) as {
    isTest?: boolean;
    reason?: string;
    confirmed?: boolean;
    confirmVerifiedOrders?: boolean;
  };

  if (typeof body.isTest !== 'boolean') {
    return NextResponse.json({ error: 'isTest boolean flag is required.' }, { status: 400 });
  }
  if (!body.confirmed) {
    return NextResponse.json({ error: 'Explicit confirmation is required before changing test status.' }, { status: 400 });
  }
  const cleanReason = String(body.reason || '').trim();
  if (cleanReason.length < 3) {
    return NextResponse.json(
      { error: 'Please provide a brief reason (at least 3 characters) for the audit log.' },
      { status: 400 }
    );
  }

  const product = await prisma.product.findUnique({
    where: { id },
    select: { id: true, name: true, slug: true, isTest: true },
  });
  if (!product) {
    return NextResponse.json({ error: 'Product not found.' }, { status: 404 });
  }

  // Check whether any verified non-test orders reference a variant of this product
  const verifiedOrderCount = await prisma.order.count({
    where: {
      isTestOrder: false,
      paymentState: 'paid',
      items: {
        some: {
          variant: { productId: id },
        },
      },
    },
  });

  if (body.isTest && verifiedOrderCount > 0 && !body.confirmVerifiedOrders) {
    return NextResponse.json(
      {
        error: `This product appears in ${verifiedOrderCount} verified paid order(s). Confirm again to mark it as test without rewriting historical orders.`,
        requiresVerifiedOrderConfirmation: true,
        verifiedOrderCount,
      },
      { status: 409 }
    );
  }

  const updated = await prisma.product.update({
    where: { id },
    data: { isTest: body.isTest },
    select: { id: true, name: true, slug: true, isTest: true },
  });

  await prisma.auditLog
    .create({
      data: {
        userId: session.userId,
        action: body.isTest ? 'PRODUCT_MARKED_TEST' : 'PRODUCT_UNMARKED_TEST',
        entity: 'Product',
        entityId: product.id,
        oldValues: { isTest: product.isTest, name: product.name },
        newValues: {
          isTest: updated.isTest,
          reason: cleanReason,
          verifiedOrderCount,
          actorRole: session.role,
        },
      },
    })
    .catch(() => {});

  revalidateCatalogPaths([product.slug]);

  return NextResponse.json({
    success: true,
    product: updated,
    verifiedOrderCount,
  });
}
