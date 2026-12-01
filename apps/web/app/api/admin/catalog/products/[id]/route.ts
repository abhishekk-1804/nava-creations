import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminSession } from '@/lib/auth';
import { CatalogService, DatabaseUnavailableError } from '@/lib/catalog-service';
import { revalidateCatalogPaths } from '@/lib/catalog-revalidate';
import { prisma } from '@nava/db';
import { ValidationError, NotFoundError, ConflictError } from '@nava/shared';

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json(
      { error: 'Unauthorized: Valid administrative session required for catalog mutation' },
      { status: 401 }
    );
  }

  try {
    const { id } = await params;
    const before = await prisma.product.findUnique({
      where: { id },
      select: { slug: true, name: true, costPricePaise: true, pricePaise: true, status: true },
    });
    const body = await request.json();
    await CatalogService.updateProduct(id, body);
    const after = await prisma.product.findUnique({
      where: { id },
      select: { slug: true, name: true, costPricePaise: true, pricePaise: true, status: true },
    });
    if (before && after && before.costPricePaise !== after.costPricePaise) {
      await prisma.auditLog
        .create({
          data: {
            userId: session.userId,
            action: 'PRODUCT_COGS_UPDATED',
            entity: 'Product',
            entityId: id,
            oldValues: { name: before.name, costPricePaise: before.costPricePaise },
            newValues: { name: after.name, costPricePaise: after.costPricePaise, actorRole: session.role },
          },
        })
        .catch(() => {});
    }
    revalidateCatalogPaths([before?.slug, after?.slug]);
    return NextResponse.json({ success: true, message: 'Product updated successfully' }, { status: 200 });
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
    if (error instanceof ConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }

    const message = error instanceof Error ? error.message : 'Internal Server Error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json(
      { error: 'Unauthorized: Valid administrative session required for catalog mutation' },
      { status: 401 }
    );
  }

  try {
    const { id } = await params;
    const before = await prisma.product.findUnique({ where: { id }, select: { slug: true } });
    await CatalogService.archiveProduct(id);
    revalidateCatalogPaths([before?.slug]);
    return NextResponse.json({ success: true, message: 'Product archived successfully' }, { status: 200 });
  } catch (error) {
    if (error instanceof DatabaseUnavailableError) {
      return NextResponse.json(
        { error: 'Database service is currently unconfigured or unavailable' },
        { status: 503 }
      );
    }
    if (error instanceof NotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof ConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }

    const message = error instanceof Error ? error.message : 'Internal Server Error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
