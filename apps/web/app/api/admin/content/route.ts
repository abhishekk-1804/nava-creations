import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { verifyAdminSession } from '@/lib/auth';
import { SettingsService } from '@/lib/settings-service';
import {
  DEFAULT_STOREFRONT_CONTENT,
  type StorefrontContentSettings,
} from '@/lib/content-settings';
import { ValidationError } from '@nava/shared';
import { prisma } from '@nava/db';

const CONTENT_REVALIDATE_PATHS = ['/', '/shop', '/corporate-gifting', '/contact'];

function revalidateStorefrontContent() {
  try {
    revalidatePath('/', 'layout');
    for (const p of CONTENT_REVALIDATE_PATHS) {
      revalidatePath(p);
    }
  } catch {
    // Ignore revalidatePath errors outside Next request lifecycle
  }
}

export async function GET(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const [settings, recentChanges] = await Promise.all([
    SettingsService.getSettings(),
    SettingsService.getRecentContentChanges(20),
  ]);

  const allowedRoles = settings.contentEditorRoles || DEFAULT_STOREFRONT_CONTENT.contentEditorRoles;
  const canEdit = allowedRoles.includes(session.role);

  return NextResponse.json({
    success: true,
    canEdit,
    role: session.role,
    settings,
    defaults: DEFAULT_STOREFRONT_CONTENT,
    recentChanges,
  });
}

export async function PATCH(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as Partial<StorefrontContentSettings>;
    const { settings, changedFields } = await SettingsService.updateContentSettings(body, {
      userId: session.userId,
      role: session.role,
      action: 'CONTENT_UPDATED',
    });

    revalidateStorefrontContent();
    const recentChanges = await SettingsService.getRecentContentChanges(20);

    return NextResponse.json({
      success: true,
      settings,
      changedFields,
      recentChanges,
      message: 'Storefront content updated and published.',
    });
  } catch (err: unknown) {
    const status = (err as { status?: number })?.status;
    if (status === 403) {
      return NextResponse.json(
        { error: 'Forbidden', message: err instanceof Error ? err.message : 'Role not permitted to edit content.' },
        { status: 403 }
      );
    }
    if (err instanceof ValidationError) {
      return NextResponse.json({ error: 'Validation failed', message: err.message }, { status: 422 });
    }
    const message = err instanceof Error ? err.message : 'Failed to update content settings';
    return NextResponse.json({ error: 'Failed to update content settings', message }, { status: 400 });
  }
}

export async function POST(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      action?: 'restore' | 'resetField';
      auditId?: string;
      field?: keyof StorefrontContentSettings;
    };

    if (body.action === 'resetField' && body.field) {
      if (!(body.field in DEFAULT_STOREFRONT_CONTENT)) {
        return NextResponse.json({ error: 'Validation failed', message: 'Unknown content field.' }, { status: 422 });
      }
      const defaultVal = DEFAULT_STOREFRONT_CONTENT[body.field];
      const { settings, changedFields } = await SettingsService.updateContentSettings(
        { [body.field]: defaultVal },
        { userId: session.userId, role: session.role, action: 'CONTENT_RESTORED' }
      );
      revalidateStorefrontContent();
      const recentChanges = await SettingsService.getRecentContentChanges(20);
      return NextResponse.json({
        success: true,
        settings,
        changedFields,
        recentChanges,
        message: `Reset "${body.field}" to default.`,
      });
    }

    if (body.action === 'restore' && body.auditId) {
      const log = await prisma.auditLog.findUnique({ where: { id: body.auditId } });
      if (!log || log.entity !== 'STOREFRONT_CONTENT') {
        return NextResponse.json({ error: 'Not found', message: 'Content audit entry not found.' }, { status: 404 });
      }
      const oldObj = (log.oldValues && typeof log.oldValues === 'object' ? log.oldValues : {}) as {
        field?: keyof StorefrontContentSettings;
        value?: unknown;
      };
      if (!oldObj.field || !(oldObj.field in DEFAULT_STOREFRONT_CONTENT)) {
        return NextResponse.json({ error: 'Validation failed', message: 'Audit entry cannot be restored.' }, { status: 422 });
      }

      const { settings, changedFields } = await SettingsService.updateContentSettings(
        { [oldObj.field]: oldObj.value },
        { userId: session.userId, role: session.role, action: 'CONTENT_RESTORED' }
      );
      revalidateStorefrontContent();
      const recentChanges = await SettingsService.getRecentContentChanges(20);
      return NextResponse.json({
        success: true,
        settings,
        changedFields,
        recentChanges,
        message: `Restored previous value for "${oldObj.field}".`,
      });
    }

    return NextResponse.json({ error: 'Bad request', message: 'Invalid action payload.' }, { status: 400 });
  } catch (err: unknown) {
    const status = (err as { status?: number })?.status;
    if (status === 403) {
      return NextResponse.json(
        { error: 'Forbidden', message: err instanceof Error ? err.message : 'Role not permitted to restore content.' },
        { status: 403 }
      );
    }
    if (err instanceof ValidationError) {
      return NextResponse.json({ error: 'Validation failed', message: err.message }, { status: 422 });
    }
    const message = err instanceof Error ? err.message : 'Failed to restore content settings';
    return NextResponse.json({ error: 'Failed to restore content settings', message }, { status: 400 });
  }
}
