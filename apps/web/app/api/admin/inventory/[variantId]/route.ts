import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminSession } from '@/lib/auth';
import { CatalogService, DatabaseUnavailableError } from '@/lib/catalog-service';
import { revalidateCatalogPaths } from '@/lib/catalog-revalidate';
import { prisma } from '@nava/db';
import { ValidationError, NotFoundError } from '@nava/shared';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ variantId: string }> }
) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json(
      { error: 'Unauthorized: Valid administrative session required for inventory mutation' },
      { status: 401 }
    );
  }
  if (session.role === 'ORDER_OPERATOR') {
    return NextResponse.json(
      { error: 'Forbidden: Read-only operator role cannot adjust inventory' },
      { status: 403 }
    );
  }

  try {
    const { variantId } = await params;
    const body = await request.json();
    await CatalogService.updateInventory(variantId, body.availableQty, body.safetyStock);
    if (typeof body.lowStockThreshold === 'number' && body.lowStockThreshold >= 0) {
      await prisma.productVariant.update({
        where: { id: variantId },
        data: { lowStockThreshold: Math.round(body.lowStockThreshold) },
      });
    }
    const variant = await prisma.productVariant.findUnique({
      where: { id: variantId },
      select: { sku: true, product: { select: { slug: true } } },
    });
    await prisma.auditLog
      .create({
        data: {
          userId: session.userId && session.userId !== 'dev-store-manager' ? session.userId : null,
          action: 'INVENTORY_ADJUSTED',
          entity: 'INVENTORY',
          entityId: variant?.sku || variantId,
          newValues: {
            availableQty: body.availableQty,
            safetyStock: body.safetyStock,
            lowStockThreshold: body.lowStockThreshold,
            reason: typeof body.reason === 'string' ? body.reason.trim() : 'Manual studio adjustment',
            actorRole: session.role,
          } as never,
        },
      })
      .catch(() => {});
    revalidateCatalogPaths([variant?.product?.slug]);
    return NextResponse.json({ success: true, message: 'Inventory updated successfully' }, { status: 200 });
  } catch (error) {
    if (error instanceof DatabaseUnavailableError) {
      return NextResponse.json(
        { error: 'Database service is currently unconfigured or unavailable' },
        { status: 503 }
      );
    }
    if (error instanceof ValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof NotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }

    const message = error instanceof Error ? error.message : 'Internal Server Error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
