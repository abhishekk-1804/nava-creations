import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminSession } from '@/lib/auth';
import { prisma } from '@nava/db';
import { isDatabaseAvailable } from '@/lib/catalog-service';

const VALID_ENQUIRY_STATUSES = ['NEW', 'CONTACTED', 'QUOTED', 'ACCEPTED', 'CONVERTED', 'LOST'] as const;

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { id } = await params;
    const body = (await request.json()) as {
      status?: string;
      assignedToUserId?: string | null;
      followUpAt?: string | null;
      internalNotes?: string | null;
    };

    if (
      body.status !== undefined &&
      !VALID_ENQUIRY_STATUSES.includes(body.status as (typeof VALID_ENQUIRY_STATUSES)[number])
    ) {
      return NextResponse.json(
        { error: 'Valid status required (NEW, CONTACTED, QUOTED, ACCEPTED, CONVERTED, LOST)' },
        { status: 422 }
      );
    }

    const updateData: Record<string, unknown> = {};
    if (body.status !== undefined) {
      updateData.status = body.status;
    }
    if (body.assignedToUserId !== undefined) {
      updateData.assignedToUserId = body.assignedToUserId ? String(body.assignedToUserId).trim() : null;
    }
    if (body.followUpAt !== undefined) {
      updateData.followUpAt = body.followUpAt ? new Date(body.followUpAt) : null;
    }
    if (body.internalNotes !== undefined) {
      updateData.internalNotes = body.internalNotes ? String(body.internalNotes).trim() : null;
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json({ error: 'No fields provided to update' }, { status: 400 });
    }

    if (isDatabaseAvailable()) {
      const updated = await prisma.enquiry.update({
        where: { enquiryNumber: id },
        data: updateData,
      });

      await prisma.auditLog
        .create({
          data: {
            userId: session.userId,
            action: 'ENQUIRY_UPDATED',
            entity: 'Enquiry',
            entityId: updated.enquiryNumber,
            newValues: {
              status: updated.status,
              assignedToUserId: updated.assignedToUserId,
              actorRole: session.role,
            },
          },
        })
        .catch(() => {});

      return NextResponse.json({
        success: true,
        enquiry: updated,
        message: 'Enquiry updated successfully',
      });
    }

    const globalForEnquiryRegistry = globalThis as unknown as {
      memoryEnquiries?: Map<string, Record<string, unknown>>;
    };
    const registry = globalForEnquiryRegistry.memoryEnquiries;
    if (registry && registry.has(id)) {
      const enq = registry.get(id)!;
      Object.assign(enq, updateData, { updatedAt: new Date() });
      registry.set(id, enq);
      return NextResponse.json({
        success: true,
        enquiry: enq,
        message: 'Enquiry updated successfully',
      });
    }

    return NextResponse.json({ error: 'Enquiry not found' }, { status: 404 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to update enquiry';
    return NextResponse.json({ error: 'Failed to update enquiry', message }, { status: 400 });
  }
}
