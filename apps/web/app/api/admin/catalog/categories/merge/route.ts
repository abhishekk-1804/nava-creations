import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { CatalogService, DatabaseUnavailableError } from '@/lib/catalog-service';
import { revalidateCatalogPaths } from '@/lib/catalog-revalidate';
import { ValidationError, ConflictError, NotFoundError } from '@nava/shared';

export async function POST(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json(
      { error: 'Unauthorized: Valid administrative session required' },
      { status: 401 }
    );
  }

  try {
    const body = (await request.json()) as { sourceId?: string; targetId?: string };
    if (!body.sourceId || !body.targetId) {
      return NextResponse.json(
        { error: 'Both source and destination categories are required.' },
        { status: 400 }
      );
    }

    const result = await CatalogService.mergeCategories(body.sourceId, body.targetId);
    await prisma.auditLog
      .create({
        data: {
          userId: session.userId,
          action: 'CATEGORY_MERGED',
          entity: 'CATEGORY',
          entityId: result.targetCategory.id,
          newValues: {
            sourceName: result.sourceCategory.name,
            targetName: result.targetCategory.name,
            mergedProductsCount: result.mergedProductsCount,
          },
        },
      })
      .catch(() => {});
    revalidateCatalogPaths();
    return NextResponse.json({ success: true, ...result });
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
    const message = error instanceof Error ? error.message : 'Failed to merge categories';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
