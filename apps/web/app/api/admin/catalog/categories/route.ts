import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { CatalogService, DatabaseUnavailableError } from '@/lib/catalog-service';
import { SettingsService } from '@/lib/settings-service';
import { revalidateCatalogPaths } from '@/lib/catalog-revalidate';
import { ValidationError, ConflictError, NotFoundError } from '@nava/shared';

export async function GET(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json(
      { error: 'Unauthorized: Valid administrative session required' },
      { status: 401 }
    );
  }

  try {
    const [categories, settings] = await Promise.all([
      CatalogService.getAllCategoriesFlat(true),
      SettingsService.getSettings(),
    ]);
    return NextResponse.json({
      success: true,
      categories,
      gstStatus: settings.gstStatus,
    });
  } catch (error) {
    if (error instanceof DatabaseUnavailableError) {
      return NextResponse.json(
        { error: 'Database service is currently unconfigured or unavailable' },
        { status: 503 }
      );
    }
    const message = error instanceof Error ? error.message : 'Internal Server Error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json(
      { error: 'Unauthorized: Valid administrative session required' },
      { status: 401 }
    );
  }

  try {
    const body = await request.json();
    const category = await CatalogService.createCategory(body);
    await prisma.auditLog
      .create({
        data: {
          userId: session.userId,
          action: 'CATEGORY_CREATED',
          entity: 'CATEGORY',
          entityId: category.id,
          newValues: { name: category.name, slug: category.slug, displayOrder: category.displayOrder ?? 0 },
        },
      })
      .catch(() => {});
    revalidateCatalogPaths();
    return NextResponse.json({ success: true, category }, { status: 201 });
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
