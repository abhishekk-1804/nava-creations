import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { revalidateCatalogPaths } from '@/lib/catalog-revalidate';
import { getImageStorageAdapter } from '@/lib/image-storage';

const ALLOWED_ROLES = new Set(['SUPER_ADMIN', 'STORE_MANAGER', 'CATALOG_EDITOR']);

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ imageId: string }> }
) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!ALLOWED_ROLES.has(session.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { imageId } = await params;
  const img = await prisma.productImage.findUnique({ where: { id: imageId } });
  if (!img) {
    return NextResponse.json({ error: 'Image not found' }, { status: 404 });
  }

  // Prevent removing the last photo from a published product
  const product = await prisma.product.findUnique({
    where: { id: img.productId },
    select: { slug: true, status: true, _count: { select: { images: true } } },
  });
  if (product?.status === 'PUBLISHED' && product._count.images <= 1) {
    return NextResponse.json(
      { error: 'Published products must keep at least one photo. Unpublish or upload another photo first.' },
      { status: 400 }
    );
  }

  if (img.publicId) {
    try {
      const adapter = getImageStorageAdapter();
      await adapter.deleteByKeyPrefix(img.publicId);
    } catch {
      // Best-effort storage cleanup if adapter is unconfigured in test cleanup
    }
  }

  await prisma.productImage.delete({ where: { id: imageId } });
  revalidateCatalogPaths([product?.slug]);
  return NextResponse.json({ success: true });
}
