import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { verifyAdminSession } from '@/lib/auth';
import { SettingsService } from '@/lib/settings-service';
import { DEFAULT_STOREFRONT_CONTENT } from '@/lib/content-settings';
import { ValidationError } from '@nava/shared';

const CONTENT_SETTING_KEYS = new Set(Object.keys(DEFAULT_STOREFRONT_CONTENT));

export async function GET(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const settings = await SettingsService.getSettings();
  return NextResponse.json({ success: true, settings });
}

export async function PATCH(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as Record<string, unknown>;
    const hasContentKeys = Object.keys(body).some((k) => CONTENT_SETTING_KEYS.has(k));
    if (hasContentKeys) {
      const current = await SettingsService.getSettings();
      const allowed = current.contentEditorRoles || DEFAULT_STOREFRONT_CONTENT.contentEditorRoles;
      if (!allowed.includes(session.role)) {
        return NextResponse.json(
          { error: 'Forbidden', message: `Role "${session.role}" is not permitted to edit storefront content.` },
          { status: 403 }
        );
      }
    }

    const updated = await SettingsService.updateSettings(body);
    try {
      revalidatePath('/', 'layout');
      revalidatePath('/');
      revalidatePath('/shop');
      revalidatePath('/corporate-gifting');
    } catch {
      // Ignore outside Next request lifecycle
    }

    return NextResponse.json({
      success: true,
      settings: updated,
      message: 'Studio settings updated successfully.',
    });
  } catch (err: unknown) {
    if (err instanceof ValidationError) {
      return NextResponse.json({ error: 'Validation failed', message: err.message }, { status: 422 });
    }
    const message = err instanceof Error ? err.message : 'Failed to update settings';
    return NextResponse.json({ error: 'Failed to update settings', message }, { status: 400 });
  }
}
