import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { SAMPLE_PRODUCTS } from '@/lib/sample-data';
import { isDatabaseAvailable } from '@/lib/catalog-service';

export async function GET(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (isDatabaseAvailable()) {
    try {
      const variants = await prisma.productVariant.findMany({
        include: {
          product: { select: { id: true, name: true, slug: true, status: true } },
          inventoryItem: true,
        },
        orderBy: [{ product: { name: 'asc' } }, { size: 'asc' }],
      });

      const items = variants.map((v) => ({
        id: v.id,
        productName: v.product?.name || v.title || 'Piece',
        productSlug: v.product?.slug || '',
        size: v.size || null,
        sku: v.sku,
        availableQty: v.inventoryItem?.availableQty ?? 0,
        reservedQty: v.inventoryItem?.reservedQty ?? 0,
        safetyStock: v.inventoryItem?.safetyStock ?? 0,
      }));
      return NextResponse.json({ success: true, items });
    } catch {
      // Fallback below
    }
  }

  const fallback = SAMPLE_PRODUCTS.flatMap((p) =>
    (p.variants || []).map((v) => ({
      id: v.id,
      productName: p.name,
      productSlug: p.slug,
      size: v.size,
      sku: v.sku,
      availableQty: v.availableStock ?? 10,
      reservedQty: 0,
      safetyStock: 2,
    }))
  );
  return NextResponse.json({ success: true, items: fallback });
}
