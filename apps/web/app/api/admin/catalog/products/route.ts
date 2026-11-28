import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { CatalogService, DatabaseUnavailableError } from '@/lib/catalog-service';
import { revalidateCatalogPaths } from '@/lib/catalog-revalidate';
import { ValidationError, ConflictError, NotFoundError } from '@nava/shared';

export async function GET(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const checkSku = request.nextUrl.searchParams.get('checkSku')?.trim();
  const excludeProductId = request.nextUrl.searchParams.get('excludeProductId')?.trim() || undefined;
  if (checkSku) {
    const existing = await prisma.productVariant.findFirst({
      where: {
        sku: checkSku,
        ...(excludeProductId ? { productId: { not: excludeProductId } } : {}),
      },
      select: { id: true, sku: true, product: { select: { name: true } } },
    });
    return NextResponse.json({
      available: !existing,
      conflictProductName: existing?.product?.name || null,
    });
  }
  const listMode = request.nextUrl.searchParams.get('list');
  const limitParam = request.nextUrl.searchParams.get('limit');
  if (listMode === 'summary' || limitParam !== null) {
    const canSeeCost = session.role === 'SUPER_ADMIN' || session.role === 'STORE_MANAGER';
    const parsedLimit = limitParam ? Number.parseInt(limitParam, 10) : NaN;
    const take =
      Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 200) : undefined;
    const products = await prisma.product.findMany({
      where: { status: { not: 'ARCHIVED' } },
      orderBy:
        listMode === 'summary' ? [{ name: 'asc' }] : [{ updatedAt: 'desc' }, { name: 'asc' }],
      ...(take ? { take } : {}),
      select: {
        id: true,
        name: true,
        slug: true,
        pricePaise: true,
        status: true,
        ...(canSeeCost ? { costPricePaise: true } : {}),
      },
    });
    return NextResponse.json({ success: true, products, items: products });
  }
  return NextResponse.json({ ok: true });
}

export async function POST(request: NextRequest) {
  // Enforce mandatory administrative session
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json(
      { error: 'Unauthorized: Valid administrative session required for catalog mutation' },
      { status: 401 }
    );
  }

  try {
    const body = await request.json();
    const product = await CatalogService.createProduct(body);
    revalidateCatalogPaths([product.slug]);
    return NextResponse.json({ product }, { status: 201 });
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
    if (error instanceof ConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    if (error instanceof NotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }

    const message = error instanceof Error ? error.message : 'Internal Server Error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
