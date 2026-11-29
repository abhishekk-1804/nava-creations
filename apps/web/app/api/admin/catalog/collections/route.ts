import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { CatalogService, DatabaseUnavailableError } from '@/lib/catalog-service';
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
    const collections = await CatalogService.getAllCollections(true);
    return NextResponse.json({ success: true, collections });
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
    const collection = await CatalogService.createCollection(body);
    await prisma.auditLog
      .create({
        data: {
          userId: session.userId,
          action: 'COLLECTION_CREATED',
          entity: 'COLLECTION',
          entityId: collection.id,
          newValues: { name: collection.name, status: collection.status, displayOrder: collection.displayOrder },
        },
      })
      .catch(() => {});
    revalidateCatalogPaths([], { collectionSlugs: [collection.slug] });
    try {
      revalidatePath(`/collections/${collection.slug}`);
    } catch {
      // ignore outside Next lifecycle
    }
    return NextResponse.json({ success: true, collection }, { status: 201 });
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
