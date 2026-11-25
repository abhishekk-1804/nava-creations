import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';

export async function GET(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const entity = request.nextUrl.searchParams.get('entity') || undefined;
  const logs = await prisma.auditLog.findMany({
    where: entity && entity !== 'ALL' ? { entity } : undefined,
    orderBy: { createdAt: 'desc' },
    take: 100,
  });

  return NextResponse.json({
    success: true,
    logs: logs.map((l) => ({
      id: l.id,
      entity: l.entity,
      entityId: l.entityId,
      action: l.action,
      userId: l.userId,
      newValues: l.newValues,
      createdAt: l.createdAt.toISOString(),
    })),
  });
}
