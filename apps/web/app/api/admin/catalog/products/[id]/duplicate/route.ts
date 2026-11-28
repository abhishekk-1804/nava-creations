import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { revalidateCatalogPaths } from '@/lib/catalog-revalidate';

const ALLOWED_ROLES = new Set(['SUPER_ADMIN', 'STORE_MANAGER', 'CATALOG_EDITOR']);

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!ALLOWED_ROLES.has(session.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { id } = await params;
  const source = await prisma.product.findUnique({
    where: { id },
    include: {
      variants: { include: { inventoryItem: true } },
      images: { orderBy: { displayOrder: 'asc' } },
      collections: true,
    },
  });

  if (!source) {
    return NextResponse.json({ error: 'Product not found' }, { status: 404 });
  }

  const suffix = Date.now().toString(36).slice(-4);
  const newSlug = `${source.slug}-copy-${suffix}`;

  const copy = await prisma.product.create({
    data: {
      name: `${source.name} (Copy)`,
      slug: newSlug,
      shortDescription: source.shortDescription,
      description: source.description,
      materialsFinish: source.materialsFinish,
      pricePaise: source.pricePaise,
      compareAtPricePaise: source.compareAtPricePaise,
      costPricePaise: source.costPricePaise,
      categoryId: source.categoryId,
      status: 'DRAFT',
      isFeatured: false,
      isGenuineMrp: source.isGenuineMrp,
      isMadeToOrder: source.isMadeToOrder,
      leadTimeDays: source.leadTimeDays,
      isCustomisable: source.isCustomisable,
      codEligibility: source.codEligibility,
      occasionTags: source.occasionTags,
      colourTags: source.colourTags,
      seoTitle: source.seoTitle,
      seoDescription: source.seoDescription,
      variants: {
        create: source.variants.map((v, idx) => ({
          sku: `${v.sku}-COPY-${suffix}-${idx + 1}`,
          title: v.title,
          size: v.size,
          colour: v.colour,
          pricePaise: v.pricePaise,
          mrpPaise: v.mrpPaise,
          costPricePaise: v.costPricePaise,
          lowStockThreshold: v.lowStockThreshold,
          weightGrams: v.weightGrams,
          isActive: v.isActive,
          inventoryItem: {
            create: {
              availableQty: v.inventoryItem?.availableQty ?? 0,
              reservedQty: 0,
              safetyStock: v.inventoryItem?.safetyStock ?? 0,
            },
          },
        })),
      },
      images: {
        create: source.images.map((img) => ({
          url: img.url,
          publicId: null,
          altText: img.altText,
          isPrimary: img.isPrimary,
          displayOrder: img.displayOrder,
        })),
      },
    },
  });

  revalidateCatalogPaths([copy.slug]);

  return NextResponse.json({
    success: true,
    product: { id: copy.id, name: copy.name, slug: copy.slug, status: copy.status },
  }, { status: 201 });
}
