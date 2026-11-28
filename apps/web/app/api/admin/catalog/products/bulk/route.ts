import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { revalidateCatalogPaths } from '@/lib/catalog-revalidate';

const ALLOWED_ROLES = new Set(['SUPER_ADMIN', 'STORE_MANAGER', 'CATALOG_EDITOR']);
const REAUTH_WINDOW_MS = 5 * 60 * 1000;

function sanitizeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export async function POST(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!ALLOWED_ROLES.has(session.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    action?: 'publish' | 'archive' | 'price_adjust' | 'export_csv';
    productIds?: string[];
    percentChange?: number;
    preview?: boolean;
  };

  const productIds = Array.isArray(body.productIds)
    ? body.productIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    : [];

  if (body.action !== 'export_csv' && productIds.length === 0) {
    return NextResponse.json({ error: 'Select at least one product.' }, { status: 400 });
  }

  if (body.action === 'publish') {
    const products = await prisma.product.findMany({
      where: { id: { in: productIds } },
      select: { id: true, name: true, slug: true, _count: { select: { images: true } } },
    });
    const missingPhotos = products.filter((p) => p._count.images === 0);
    if (missingPhotos.length > 0) {
      return NextResponse.json(
        {
          error: `Cannot publish products without photos: ${missingPhotos.map((p) => p.name).join(', ')}`,
        },
        { status: 400 }
      );
    }
    await prisma.product.updateMany({
      where: { id: { in: productIds } },
      data: { status: 'PUBLISHED', archivedAt: null },
    });
    revalidateCatalogPaths(products.map((p) => p.slug));
    return NextResponse.json({ success: true, updatedCount: productIds.length });
  }

  if (body.action === 'archive') {
    const targets = await prisma.product.findMany({
      where: { id: { in: productIds } },
      select: { slug: true },
    });
    await prisma.$transaction(async (tx) => {
      await tx.product.updateMany({
        where: { id: { in: productIds } },
        data: { status: 'ARCHIVED', archivedAt: new Date() },
      });
      await tx.cartItem.deleteMany({
        where: { variant: { productId: { in: productIds } } },
      });
    });
    revalidateCatalogPaths(targets.map((p) => p.slug));
    return NextResponse.json({ success: true, updatedCount: productIds.length });
  }

  if (body.action === 'price_adjust') {
    const pct = Number(body.percentChange);
    if (!Number.isFinite(pct) || pct === 0 || pct <= -90 || pct > 500) {
      return NextResponse.json({ error: 'Invalid percentChange (-89 to +500, non-zero).' }, { status: 400 });
    }

    const products = await prisma.product.findMany({
      where: { id: { in: productIds } },
      select: { id: true, name: true, slug: true, pricePaise: true },
    });

    const previewItems = products.map((p) => {
      const nextPricePaise = Math.max(100, Math.round(p.pricePaise * (1 + pct / 100)));
      return {
        id: p.id,
        name: p.name,
        slug: p.slug,
        beforePaise: p.pricePaise,
        afterPaise: nextPricePaise,
      };
    });

    if (body.preview) {
      return NextResponse.json({
        success: true,
        requiresReauth: Math.abs(pct) > 25,
        preview: previewItems,
      });
    }

    if (Math.abs(pct) > 25) {
      if (session.role !== 'SUPER_ADMIN') {
        return NextResponse.json(
          { error: 'Only SUPER_ADMIN may apply bulk price changes exceeding 25%.' },
          { status: 403 }
        );
      }
      const reauthFresh =
        session.reauthAt && Date.now() - new Date(session.reauthAt).getTime() <= REAUTH_WINDOW_MS;
      if (!reauthFresh) {
        return NextResponse.json(
          { error: 'REAUTH_REQUIRED', message: 'Re-authentication required for bulk price changes over 25%.' },
          { status: 403 }
        );
      }
    }

    await prisma.$transaction(async (tx) => {
      for (const item of previewItems) {
        await tx.product.update({
          where: { id: item.id },
          data: { pricePaise: item.afterPaise },
        });
      }
      await tx.auditLog.create({
        data: {
          userId: session.userId,
          action: 'BULK_PRICE_ADJUST',
          entity: 'PRODUCT',
          entityId: productIds.join(',').slice(0, 64),
          newValues: { percentChange: pct, count: previewItems.length },
        },
      });
    });

    revalidateCatalogPaths(previewItems.map((p) => p.slug));
    return NextResponse.json({ success: true, updatedCount: previewItems.length, items: previewItems });
  }

  if (body.action === 'export_csv') {
    const products = await prisma.product.findMany({
      where: productIds.length > 0 ? { id: { in: productIds } } : undefined,
      include: { category: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });

    const canSeeCost = session.role === 'SUPER_ADMIN' || session.role === 'STORE_MANAGER';
    const headers = ['ID', 'Name', 'Slug', 'SKU', 'Category', 'Status', 'Price (INR)', ...(canSeeCost ? ['Cost (INR)'] : [])];
    const rows = products.map((p) => {
      const cols = [
        p.id,
        p.name,
        p.slug,
        p.sku || '',
        p.category?.name || '',
        p.status,
        (p.pricePaise / 100).toFixed(2),
        ...(canSeeCost ? [p.costPricePaise != null ? (p.costPricePaise / 100).toFixed(2) : ''] : []),
      ];
      return cols.map(sanitizeCsvCell).join(',');
    });

    const csv = [headers.map(sanitizeCsvCell).join(','), ...rows].join('\r\n');
    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="nava-products-export.csv"',
      },
    });
  }

  return NextResponse.json({ error: 'Unsupported bulk action' }, { status: 400 });
}
