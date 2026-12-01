import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { prisma } from '@nava/db';
import { ValidationError } from '@nava/shared';
import { verifyAdminSession } from '@/lib/auth';
import { SettingsService } from '@/lib/settings-service';
import { DEFAULT_STOREFRONT_CONTENT } from '@/lib/content-settings';
import {
  getImageStorageAdapter,
  StorageNotConfiguredError,
  StorageOperationError,
  validateAndPrepareLookbookPdf,
} from '@/lib/image-storage';
import { isLookbookPdfAvailable } from '@/lib/lookbook-utils';

function revalidateLookbookPaths() {
  try {
    revalidatePath('/');
    revalidatePath('/collections/bridal-edit-2026');
    revalidatePath('/lookbook/bridal-edit-2026');
  } catch {
    // Ignore outside Next lifecycle
  }
}

async function assertCanEditContent(role: string): Promise<boolean> {
  const settings = await SettingsService.getSettings();
  const allowed = settings.contentEditorRoles || DEFAULT_STOREFRONT_CONTENT.contentEditorRoles;
  return allowed.includes(role);
}

export async function GET(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const canEdit = await assertCanEditContent(session.role);
  const versions = await prisma.lookbookVersion
    .findMany({
      orderBy: { versionNumber: 'desc' },
      take: 30,
    })
    .catch(() => []);

  const activeVersion = versions.find((v) => v.isActive) || null;
  const fallbackBundledAvailable = isLookbookPdfAvailable();

  return NextResponse.json({
    success: true,
    canEdit,
    activeVersion,
    versions,
    fallbackBundledAvailable,
  });
}

export async function POST(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Permission denied: please sign in.' }, { status: 401 });
  }
  if (!(await assertCanEditContent(session.role))) {
    return NextResponse.json(
      { error: 'Permission denied: your role cannot upload the Bridal Lookbook PDF.' },
      { status: 403 }
    );
  }

  try {
    const adapter = getImageStorageAdapter();
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json(
        { error: 'File too large or malformed upload payload. Maximum PDF size is 15 MB.' },
        { status: 400 }
      );
    }

    const file = formData.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Please select a PDF file in field "file".' }, { status: 400 });
    }

    const title = formData.get('title')?.toString().trim() || 'Bridal Edit 2026 Lookbook';
    const notes = formData.get('notes')?.toString().trim() || null;

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const prepared = validateAndPrepareLookbookPdf(buffer, file.name);

    const stored = await adapter.putRawObject(
      prepared.storageKey,
      buffer,
      'application/pdf',
      'no-store, must-revalidate'
    );

    const created = await prisma.$transaction(async (tx) => {
      const priorActive = await tx.lookbookVersion.findFirst({
        where: { isActive: true },
        orderBy: { versionNumber: 'desc' },
      });
      const maxRow = await tx.lookbookVersion.findFirst({
        orderBy: { versionNumber: 'desc' },
        select: { versionNumber: true },
      });
      const nextVersion = (maxRow?.versionNumber ?? 0) + 1;

      await tx.lookbookVersion.updateMany({
        where: { isActive: true },
        data: { isActive: false },
      });

      const versionRow = await tx.lookbookVersion.create({
        data: {
          versionNumber: nextVersion,
          title,
          fileName: prepared.cleanFileName,
          storageKey: stored.storageKey,
          publicUrl: stored.url,
          sizeBytes: prepared.sizeBytes,
          sha256: prepared.sha256,
          isActive: true,
          uploadedByUserId: session.userId && session.userId !== 'dev-store-manager' ? session.userId : null,
          notes,
        },
      });

      await tx.auditLog.create({
        data: {
          userId: session.userId && session.userId !== 'dev-store-manager' ? session.userId : null,
          action: 'LOOKBOOK_PDF_UPLOADED',
          entity: 'LOOKBOOK_VERSION',
          entityId: versionRow.id,
          oldValues: (priorActive
            ? {
                versionNumber: priorActive.versionNumber,
                fileName: priorActive.fileName,
                sizeBytes: priorActive.sizeBytes,
              }
            : null) as never,
          newValues: {
            versionNumber: versionRow.versionNumber,
            fileName: versionRow.fileName,
            sizeBytes: versionRow.sizeBytes,
            sha256Prefix: versionRow.sha256.slice(0, 12),
            actorRole: session.role,
          } as never,
        },
      });

      return versionRow;
    });

    revalidateLookbookPaths();
    const versions = await prisma.lookbookVersion.findMany({
      orderBy: { versionNumber: 'desc' },
      take: 30,
    });

    return NextResponse.json(
      {
        success: true,
        activeVersion: created,
        versions,
        message: `Uploaded Bridal Lookbook v${created.versionNumber} (${created.fileName}).`,
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof StorageNotConfiguredError) {
      return NextResponse.json({ error: 'Storage not configured.' }, { status: 503 });
    }
    if (error instanceof StorageOperationError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.httpStatus });
    }
    if (error instanceof ValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error('[LOOKBOOK UPLOAD ERROR]', {
      errorName: error instanceof Error ? error.name : 'UnknownError',
    });
    return NextResponse.json(
      { error: 'Failed to store Bridal Lookbook PDF.' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!(await assertCanEditContent(session.role))) {
    return NextResponse.json(
      { error: 'Permission denied: your role cannot restore the Bridal Lookbook PDF.' },
      { status: 403 }
    );
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      action?: string;
      versionId?: string;
    };
    if (body.action !== 'restore' || !body.versionId) {
      return NextResponse.json(
        { error: 'Invalid restore payload. Expected action="restore" and versionId.' },
        { status: 400 }
      );
    }

    const restored = await prisma.$transaction(async (tx) => {
      const target = await tx.lookbookVersion.findUnique({ where: { id: body.versionId } });
      if (!target) {
        return null;
      }
      const priorActive = await tx.lookbookVersion.findFirst({
        where: { isActive: true },
        orderBy: { versionNumber: 'desc' },
      });

      await tx.lookbookVersion.updateMany({
        where: { isActive: true },
        data: { isActive: false },
      });

      const activeRow = await tx.lookbookVersion.update({
        where: { id: target.id },
        data: { isActive: true },
      });

      await tx.auditLog.create({
        data: {
          userId: session.userId && session.userId !== 'dev-store-manager' ? session.userId : null,
          action: 'LOOKBOOK_PDF_RESTORED',
          entity: 'LOOKBOOK_VERSION',
          entityId: activeRow.id,
          oldValues: (priorActive
            ? {
                versionNumber: priorActive.versionNumber,
                fileName: priorActive.fileName,
              }
            : null) as never,
          newValues: {
            versionNumber: activeRow.versionNumber,
            fileName: activeRow.fileName,
            actorRole: session.role,
          } as never,
        },
      });

      return activeRow;
    });

    if (!restored) {
      return NextResponse.json({ error: 'Selected lookbook version was not found.' }, { status: 404 });
    }

    revalidateLookbookPaths();
    const versions = await prisma.lookbookVersion.findMany({
      orderBy: { versionNumber: 'desc' },
      take: 30,
    });

    return NextResponse.json({
      success: true,
      activeVersion: restored,
      versions,
      message: `Restored Bridal Lookbook v${restored.versionNumber} (${restored.fileName}).`,
    });
  } catch (error) {
    console.error('[LOOKBOOK RESTORE ERROR]', {
      errorName: error instanceof Error ? error.name : 'UnknownError',
    });
    return NextResponse.json({ error: 'Failed to restore lookbook PDF version.' }, { status: 500 });
  }
}
