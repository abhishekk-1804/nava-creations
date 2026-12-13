import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { verifyAdminSession } from '@/lib/auth';
import { SettingsService, type StudioSettingsDto } from '@/lib/settings-service';
import { PaymentConfigService } from '@/lib/payment-config-service';
import { DEFAULT_STOREFRONT_CONTENT } from '@/lib/content-settings';
import { OwnerAlertsService } from '@/lib/owner-alerts-service';
import { ValidationError } from '@nava/shared';
import { prisma } from '@nava/db';

const HIGH_RISK_SETTING_KEYS = new Set([
  'upiVpa',
  'upiMode',
  'merchantCategoryCode',
  'upiInstructions',
  'merchantName',
  'merchantQrUrl',
  'bankTransferAccountName',
  'bankTransferAccountNumber',
  'bankTransferIfsc',
  'bankTransferBankName',
  'bankTransferThresholdPaise',
  'paymentApproverRoles',
  'isMerchantConfirmed',
  'upiEnabled',
  'bankTransferEnabled',
  'codEnabled',
  'codBlockedPincodes',
  'codAllowedPincodes',
  'codBlockedCategoryIds',
  'codRiskPhones',
  'codBlockCustomised',
  'ownerAlertEmail',
  'ownerAlertWhatsapp',
]);

const REAUTH_WINDOW_MS = 5 * 60 * 1000;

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
  'cashbackRatePct',
  'cashbackMinOrderPaise',
  'cashbackMaxPerOrderPaise',
  'adSpendPaise',
  'assumptionPackagingPaise',
  'assumptionShippingPaise',
  'assumptionReturnReservePct',
  'storeStatus',
  'storePausedMessage',
  'storeResumeDate',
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

    const changedKeys = Object.keys(body).filter((key) => {
      if (key === 'confirmVpaOrBank') return false;
      const k = key as keyof StudioSettingsDto;
      return JSON.stringify(before[k]) !== JSON.stringify(body[key]);
    });

    const changedHighRiskKeys = changedKeys.filter((k) => HIGH_RISK_SETTING_KEYS.has(k));
    if (changedHighRiskKeys.length > 0) {
      if (session.role !== 'SUPER_ADMIN') {
        return NextResponse.json(
          {
            error: 'Forbidden',
            message: `Only SUPER_ADMIN may modify high-risk money or alert settings (${changedHighRiskKeys.join(', ')}).`,
          },
          { status: 403 }
        );
      }

      const reauthFresh =
        session.reauthAt &&
        Date.now() - new Date(session.reauthAt).getTime() <= REAUTH_WINDOW_MS;
      if (!reauthFresh) {
        return NextResponse.json(
          {
            error: 'REAUTH_REQUIRED',
            code: 'REAUTH_REQUIRED',
            message: 'Please re-enter your password within the last 5 minutes before changing high-risk settings.',
          },
          { status: 403 }
        );
      }
    }

    const vpaChanged = changedKeys.includes('upiVpa');
    const bankChanged = changedKeys.some((k) =>
      [
        'bankTransferAccountName',
        'bankTransferAccountNumber',
        'bankTransferIfsc',
        'bankTransferBankName',
      ].includes(k)
    );

    if (vpaChanged || bankChanged) {
      const typedConfirm = typeof body.confirmVpaOrBank === 'string' ? body.confirmVpaOrBank.trim() : '';
      const expectedTarget = vpaChanged
        ? String(body.upiVpa || '').trim()
        : String(body.bankTransferAccountNumber || before.bankTransferAccountNumber || '').trim();
      if (!typedConfirm || typedConfirm !== expectedTarget) {
        return NextResponse.json(
          {
            error: 'Typed confirmation does not match the updated UPI VPA or bank account number.',
            code: 'CONFIRMATION_REQUIRED',
          },
          { status: 422 }
        );
      }
    }

    const hasRestrictedKeys = changedKeys.some((k) => RESTRICTED_SETTING_KEYS.has(k));
    if (hasRestrictedKeys) {
      const allowed = before.contentEditorRoles || DEFAULT_STOREFRONT_CONTENT.contentEditorRoles;
      if (!allowed.includes(session.role)) {
        return NextResponse.json(
          { error: 'Forbidden', message: `Role "${session.role}" is not permitted to edit studio policy or gifting settings.` },
          { status: 403 }
        );
      }
    }

    const payload: Partial<StudioSettingsDto> = { ...(body as Partial<StudioSettingsDto>) };
    delete (payload as Record<string, unknown>).confirmVpaOrBank;

    if (vpaChanged || bankChanged) {
      payload.isMerchantConfirmed = false;
      payload.vpaChangedAt = new Date().toISOString();
      payload.vpaChangedBy = session.userId;
    }

    if (payload.merchantQrUrl && payload.merchantQrUrl.startsWith('/')) {
      const fs = await import('node:fs');
      const path = await import('node:path');
      const cwd = process.cwd();
      const publicRoot = fs.existsSync(path.join(cwd, 'public'))
        ? path.join(cwd, 'public')
        : path.join(cwd, 'apps', 'web', 'public');
      const rel = payload.merchantQrUrl.replace(/^\/+/, '');
      const resolved = path.resolve(publicRoot, rel);
      if (!resolved.startsWith(path.resolve(publicRoot)) || !fs.existsSync(resolved)) {
        return NextResponse.json(
          { error: 'Fallback QR image file does not exist in public assets.' },
          { status: 422 }
        );
      }
    }

    const updated = await SettingsService.updateSettings(payload);

    const paymentSyncKeys = new Set([
      'upiVpa',
      'upiMode',
      'merchantCategoryCode',
      'upiInstructions',
      'whatsappDisplay',
      'merchantName',
      'merchantQrUrl',
      'isMerchantConfirmed',
      'upiEnabled',
      'upiLimitThresholdPaise',
      'bankTransferEnabled',
      'bankTransferThresholdPaise',
      'bankTransferBankName',
      'bankTransferAccountName',
      'bankTransferAccountNumber',
      'bankTransferIfsc',
      'codEnabled',
      'codMaxPaise',
      'codCourierChargePaise',
    ]);
    if (changedKeys.some((k) => paymentSyncKeys.has(k))) {
      await PaymentConfigService.syncActiveFromSettings(updated, session.userId);
    }

    if (vpaChanged || bankChanged) {
      const actorRecord = session.userId
        ? await prisma.user.findUnique({ where: { id: session.userId }, select: { email: true } }).catch(() => null)
        : null;
      await OwnerAlertsService.sendOwnerAlert({
        event: 'VPA_OR_BANK_CHANGED',
        subject: 'NAVA Studio Alert: Payment VPA or Bank Details Changed',
        message: `Payment collection settings (${vpaChanged ? 'UPI VPA' : 'Bank Account'}) were updated. Live merchant confirmation was automatically cleared.`,
        actorUserId: session.userId,
        actorEmail: actorRecord?.email || null,
        linkUrl: '/admin/settings?tab=payments',
        metadata: {
          vpaChanged,
          bankChanged,
          newVpa: updated.upiVpa,
        },
      }).catch(() => {});
    }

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
        if (before.storeStatus !== updated.storeStatus) {
          await prisma.auditLog.create({
            data: {
              userId: session.userId && session.userId !== 'dev-store-manager' ? session.userId : null,
              action: 'STORE_STATUS_CHANGED',
              entity: 'STUDIO_SETTINGS',
              entityId: 'store_status',
              oldValues: { storeStatus: before.storeStatus } as never,
              newValues: {
                storeStatus: updated.storeStatus,
                storePausedMessage: updated.storePausedMessage,
                storeResumeDate: updated.storeResumeDate,
                actorRole: session.role,
              } as never,
            },
          });
        }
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
