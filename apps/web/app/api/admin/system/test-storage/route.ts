import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import {
  runStorageHealthProbe,
  StorageNotConfiguredError,
  StorageOperationError,
} from '@/lib/image-storage';

export async function POST(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (session.role !== 'SUPER_ADMIN') {
    return NextResponse.json(
      { error: 'Forbidden: Only Studio Owner (SUPER_ADMIN) can run storage write/delete verification probes.' },
      { status: 403 }
    );
  }

  try {
    const result = await runStorageHealthProbe();

    await prisma.auditLog
      .create({
        data: {
          userId: session.userId && session.userId !== 'dev-store-manager' ? session.userId : null,
          action: 'STORAGE_CONNECTION_TESTED',
          entity: 'SYSTEM_STORAGE',
          entityId: result.adapter,
          newValues: {
            target: result.target,
            adapter: result.adapter,
            stepsPassed: result.steps.filter((s) => s.passed).length,
            actorRole: session.role,
          } as never,
        },
      })
      .catch(() => {});

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    if (error instanceof StorageNotConfiguredError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: 503 }
      );
    }
    if (error instanceof StorageOperationError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.httpStatus }
      );
    }
    console.error('[SYSTEM STORAGE PROBE ERROR]', {
      errorName: error instanceof Error ? error.name : 'UnknownError',
    });
    return NextResponse.json(
      { error: 'Storage health probe failed due to an unexpected storage error.' },
      { status: 500 }
    );
  }
}
