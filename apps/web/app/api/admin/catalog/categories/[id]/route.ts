import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { CatalogService, DatabaseUnavailableError } from '@/lib/catalog-service';
import { revalidateCatalogPaths } from '@/lib/catalog-revalidate';
import { ValidationError, ConflictError, NotFoundError } from '@nava/shared';

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json(
      { error: 'Unauthorized: Valid administrative session required' },
      { status: 401 }
    );
  }

  const { id } = await params;

  try {
    const body = await request.json();
    const category = await CatalogService.updateCategory(id, body);
    await prisma.auditLog
      .create({
        data: {
          userId: session.userId,
          action: 'CATEGORY_UPDATED',
          entity: 'CATEGORY',
          entityId: category.id,
          newValues: {
            name: category.name,
            isActive: category.isActive,
            displayOrder: category.displayOrder ?? 0,
          },
        },
      })
      .catch(() => {});
    revalidateCatalogPaths();
    return NextResponse.json({ success: true, category });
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
