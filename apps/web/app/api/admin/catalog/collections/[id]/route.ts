import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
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
    const body = (await request.json()) as Record<string, unknown>;
    const isReorderOp =
      Boolean(body.swapWithCollectionId) || body.displayOrder !== undefined || Boolean(body.reorderSessionId);

    const previousOrder = isReorderOp
      ? await prisma.collection.findMany({
          where: { status: { not: 'ARCHIVED' } },
          orderBy: [{ displayOrder: 'asc' }, { createdAt: 'asc' }],
          select: { id: true, name: true, slug: true, displayOrder: true },
        })
      : [];

    const collection = await CatalogService.updateCollection(id, body as never);

    if (isReorderOp) {
      const finalOrder = await prisma.collection.findMany({
        where: { status: { not: 'ARCHIVED' } },
        orderBy: [{ displayOrder: 'asc' }, { createdAt: 'asc' }],
        select: { id: true, name: true, slug: true, displayOrder: true },
      });
      const reorderSessionId =
        typeof body.reorderSessionId === 'string' && body.reorderSessionId.trim()
          ? body.reorderSessionId.trim()
          : `col-reord-${Date.now()}`;

      try {
        const recentLogs = await prisma.auditLog.findMany({
          where: {
            entity: 'COLLECTION',
            action: 'COLLECTION_REORDERED',
            userId: session.userId,
          },
          orderBy: { createdAt: 'desc' },
          take: 10,
        });
        const existingConsolidated = recentLogs.find((l) => {
          const nv = (l.newValues && typeof l.newValues === 'object' ? l.newValues : {}) as Record<string, unknown>;
          return nv.reorderSessionId === reorderSessionId;
        });

        if (existingConsolidated) {
          const prevNv = (existingConsolidated.newValues && typeof existingConsolidated.newValues === 'object'
            ? existingConsolidated.newValues
            : {}) as Record<string, unknown>;
          const prevMoves = typeof prevNv.moves === 'number' ? prevNv.moves : 1;
          await prisma.auditLog.update({
            where: { id: existingConsolidated.id },
            data: {
              newValues: {
                reorderSessionId,
                finalOrder: finalOrder.map((c) => ({ id: c.id, name: c.name, displayOrder: c.displayOrder })),
                moves: prevMoves + 1,
                lastMovedCollection: collection.name,
              },
            },
          });
        } else {
          await prisma.auditLog.create({
            data: {
              userId: session.userId,
              action: 'COLLECTION_REORDERED',
              entity: 'COLLECTION',
              entityId: collection.id,
              oldValues: {
                reorderSessionId,
                previousOrder: previousOrder.map((c) => ({ id: c.id, name: c.name, displayOrder: c.displayOrder })),
              },
              newValues: {
                reorderSessionId,
                finalOrder: finalOrder.map((c) => ({ id: c.id, name: c.name, displayOrder: c.displayOrder })),
                moves: 1,
                lastMovedCollection: collection.name,
              },
            },
          });
        }
      } catch {
        // Non-blocking audit write
      }
    } else {
      await prisma.auditLog
        .create({
          data: {
            userId: session.userId,
            action: 'COLLECTION_UPDATED',
            entity: 'COLLECTION',
            entityId: collection.id,
            newValues: {
              name: collection.name,
              status: collection.status,
              displayOrder: collection.displayOrder,
            },
          },
        })
        .catch(() => {});
    }

    revalidateCatalogPaths([], { collectionSlugs: [collection.slug] });
    try {
      revalidatePath(`/collections/${collection.slug}`);
    } catch {
      // ignore outside Next lifecycle
    }
    return NextResponse.json({ success: true, collection });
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
