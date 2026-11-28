import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { ConflictError, NotFoundError } from '@nava/shared';
import { verifyAdminSession } from '@/lib/auth';
import { CatalogService } from '@/lib/catalog-service';
import { revalidateCatalogPaths } from '@/lib/catalog-revalidate';
import { getImageStorageAdapter } from '@/lib/image-storage';

const REAUTH_WINDOW_MS = 5 * 60 * 1000;

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (session.role !== 'SUPER_ADMIN') {
    return NextResponse.json(
      { error: 'Forbidden: Only SUPER_ADMIN can permanently delete products.' },
      { status: 403 }
    );
  }

  const reauthFresh =
    session.reauthAt && Date.now() - new Date(session.reauthAt).getTime() <= REAUTH_WINDOW_MS;
  if (!reauthFresh) {
    return NextResponse.json(
      { error: 'REAUTH_REQUIRED', message: 'Please confirm your password to permanently delete a product.' },
      { status: 403 }
    );
  }

  const { id } = await params;
  const body = (await request.json().catch(() => ({}))) as {
    confirmName?: string;
    reason?: string;
  };

  const reason = (body.reason || '').trim();
  if (reason.length < 5) {
    return NextResponse.json(
      { error: 'A deletion reason of at least 5 characters is required.' },
      { status: 400 }
    );
  }

  const product = await prisma.product.findUnique({
    where: { id },
    select: { id: true, name: true, slug: true },
  });
  if (!product) {
    return NextResponse.json({ error: 'Product not found' }, { status: 404 });
  }

  if ((body.confirmName || '').trim() !== product.name) {
    return NextResponse.json(
      { error: `Typed product name does not match "${product.name}".` },
      { status: 400 }
    );
  }

  try {
    const keyPrefixes = await CatalogService.permanentDeleteProduct(id);

    for (const keyPrefix of keyPrefixes) {
      try {
        const adapter = getImageStorageAdapter();
        await adapter.deleteByKeyPrefix(keyPrefix);
      } catch {
        // Best-effort storage cleanup
      }
    }

    await prisma.auditLog.create({
      data: {
        userId: session.userId,
        action: 'PRODUCT_PERMANENT_DELETE',
        entity: 'PRODUCT',
        entityId: id,
        newValues: {
          name: product.name,
          slug: product.slug,
          reason,
        },
      },
    });

    revalidateCatalogPaths([product.slug]);
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof ConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    if (error instanceof NotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    const msg = error instanceof Error ? error.message : 'Permanent delete failed';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
