import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminSession } from '@/lib/auth';
import { revalidateCatalogPaths } from '@/lib/catalog-revalidate';
import { prisma } from '@nava/db';

class InventoryConflictError extends Error {
  currentAvailableQty: number;
  currentReservedQty: number;
  currentVersion: number;
  constructor(message: string, currentAvailableQty: number, currentReservedQty: number, currentVersion: number) {
    super(message);
    this.currentAvailableQty = currentAvailableQty;
    this.currentReservedQty = currentReservedQty;
    this.currentVersion = currentVersion;
  }
}

class InventoryValidationError extends Error {}
class InventoryNotFoundError extends Error {}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ variantId: string }> }
) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json(
      { error: 'Unauthorized: Valid administrative session required for inventory mutation' },
      { status: 401 }
    );
  }
  if (session.role === 'ORDER_OPERATOR' || session.role === 'SUPPORT_AGENT') {
    return NextResponse.json(
      { error: 'Forbidden: Role cannot adjust inventory stock.' },
      { status: 403 }
    );
  }

  try {
    const { variantId } = await params;
    const body = (await request.json()) as {
      mode?: 'DELTA' | 'SET';
      delta?: number;
      availableQty?: number;
      targetQty?: number;
      safetyStock?: number;
      lowStockThreshold?: number;
      reason?: string;
      expectedVersion?: number;
    };

    const isTransactionalAdjustment =
      body.mode === 'DELTA' ||
      body.mode === 'SET' ||
      body.targetQty !== undefined ||
      body.expectedVersion !== undefined;

    const cleanReason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (isTransactionalAdjustment && cleanReason.length < 3) {
      return NextResponse.json(
        { error: 'Please provide an audit reason (minimum 3 characters) for stock adjustments.' },
        { status: 400 }
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        Array<{
          id: string;
          available_qty: number;
          reserved_qty: number;
          safety_stock: number;
          version: number;
        }>
      >`SELECT id, available_qty, reserved_qty, safety_stock, version FROM inventory_items WHERE variant_id = ${variantId} FOR UPDATE`;

      const row = rows[0];
      if (!row) {
        throw new InventoryNotFoundError('Inventory record not found for this variant.');
      }

      if (body.expectedVersion !== undefined && Number(body.expectedVersion) !== row.version) {
        throw new InventoryConflictError(
          `Stock changed concurrently (live available: ${row.available_qty}, reserved: ${row.reserved_qty}). Review the updated stock and retry.`,
          row.available_qty,
          row.reserved_qty,
          row.version
        );
      }

      let nextAvailable = row.available_qty;
      if (body.mode === 'DELTA' && typeof body.delta === 'number') {
        nextAvailable = row.available_qty + Math.round(body.delta);
      } else if (body.targetQty !== undefined) {
        nextAvailable = Math.round(Number(body.targetQty));
      } else if (body.availableQty !== undefined) {
        nextAvailable = Math.round(Number(body.availableQty));
      }

      if (!Number.isFinite(nextAvailable) || nextAvailable < 0) {
        throw new InventoryValidationError('Stock quantity cannot be negative.');
      }
      if (nextAvailable < row.reserved_qty) {
        throw new InventoryConflictError(
          `Cannot set stock (${nextAvailable}) below active reserved units (${row.reserved_qty}).`,
          row.available_qty,
          row.reserved_qty,
          row.version
        );
      }

      const nextSafety =
        body.safetyStock !== undefined
          ? Math.max(0, Math.round(Number(body.safetyStock)))
          : row.safety_stock;
      const nextVersion = row.version + 1;

      await tx.inventoryItem.update({
        where: { id: row.id },
        data: {
          availableQty: nextAvailable,
          safetyStock: nextSafety,
          version: nextVersion,
        },
      });

      if (typeof body.lowStockThreshold === 'number' && body.lowStockThreshold >= 0) {
        await tx.productVariant.update({
          where: { id: variantId },
          data: { lowStockThreshold: Math.round(body.lowStockThreshold) },
        });
      }

      return {
        previousAvailableQty: row.available_qty,
        availableQty: nextAvailable,
        reservedQty: row.reserved_qty,
        safetyStock: nextSafety,
        version: nextVersion,
      };
    });

    const variant = await prisma.productVariant.findUnique({
      where: { id: variantId },
      select: { sku: true, product: { select: { slug: true, name: true } } },
    });

    await prisma.auditLog
      .create({
        data: {
          userId: session.userId && session.userId !== 'dev-store-manager' ? session.userId : null,
          action: 'INVENTORY_ADJUSTED',
          entity: 'INVENTORY',
          entityId: variant?.sku || variantId,
          oldValues: {
            availableQty: result.previousAvailableQty,
          } as never,
          newValues: {
            availableQty: result.availableQty,
            reservedQty: result.reservedQty,
            version: result.version,
            lowStockThreshold: body.lowStockThreshold,
            reason: cleanReason || 'Manual studio adjustment',
            actorRole: session.role,
          } as never,
        },
      })
      .catch(() => {});

    revalidateCatalogPaths([variant?.product?.slug]);

    return NextResponse.json({
      success: true,
      message: 'Inventory updated successfully',
      availableQty: result.availableQty,
      reservedQty: result.reservedQty,
      version: result.version,
    });
  } catch (error) {
    if (error instanceof InventoryConflictError) {
      return NextResponse.json(
        {
          error: error.message,
          conflict: true,
          currentAvailableQty: error.currentAvailableQty,
          currentReservedQty: error.currentReservedQty,
          currentVersion: error.currentVersion,
        },
        { status: 409 }
      );
    }
    if (error instanceof InventoryValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof InventoryNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    const message = error instanceof Error ? error.message : 'Internal Server Error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
