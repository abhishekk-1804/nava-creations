import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { verifyAdminSession } from '@/lib/auth';
import { SettingsService, type StudioSettingsDto } from '@/lib/settings-service';
import { DEFAULT_STOREFRONT_CONTENT } from '@/lib/content-settings';
import { ValidationError } from '@nava/shared';
import { prisma } from '@nava/db';

const RESTRICTED_SETTING_KEYS = new Set([
  ...Object.keys(DEFAULT_STOREFRONT_CONTENT),
  'bulkMinQty',
  'bulkTier1DiscountPct',
  'bulkTier2MinQty',
  'bulkTier2DiscountPct',
  'bulkTier3MinQty',
  'bulkTier3DiscountPct',
  'giftingMinOrderPaise',
  'quoteValidityDays',
  'upiLimitThresholdPaise',
  'maxDirectQtyPerLine',
  'bankTransferThresholdPaise',
  'freeShippingThresholdPaise',
  'standardLeadTimeDays',
]);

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
    const before = await SettingsService.getSettings();
    const hasRestrictedKeys = Object.keys(body).some((k) => RESTRICTED_SETTING_KEYS.has(k));
    if (hasRestrictedKeys) {
      const allowed = before.contentEditorRoles || DEFAULT_STOREFRONT_CONTENT.contentEditorRoles;
      if (!allowed.includes(session.role)) {
        return NextResponse.json(
          { error: 'Forbidden', message: `Role "${session.role}" is not permitted to edit studio policy or gifting settings.` },
          { status: 403 }
        );
      }
    }

    const updated = await SettingsService.updateSettings(body as Partial<StudioSettingsDto>);

    // Audit changed settings keys
    const diffOld: Record<string, unknown> = {};
    const diffNew: Record<string, unknown> = {};
    for (const key of Object.keys(body)) {
      const k = key as keyof StudioSettingsDto;
      if (JSON.stringify(before[k]) !== JSON.stringify(updated[k])) {
        diffOld[key] = before[k];
        diffNew[key] = updated[k];
      }
    }
    if (Object.keys(diffNew).length > 0) {
      try {
        await prisma.auditLog.create({
          data: {
            userId: session.userId && session.userId !== 'dev-store-manager' ? session.userId : null,
            action: 'SETTINGS_UPDATED',
            entity: 'STUDIO_SETTINGS',
            entityId: 'studio_settings',
            oldValues: diffOld as never,
            newValues: { ...diffNew, actorRole: session.role } as never,
          },
        });
      } catch {
        // Non-fatal if audit log write fails
      }
    }

    try {
      revalidatePath('/', 'layout');
      revalidatePath('/');
      revalidatePath('/shop');
      revalidatePath('/corporate-gifting');
      revalidatePath('/products/[slug]', 'page');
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
