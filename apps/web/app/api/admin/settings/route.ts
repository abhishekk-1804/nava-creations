import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { verifyAdminSession } from '@/lib/auth';
import { SettingsService, maskBankAccountNumber, type StudioSettingsDto } from '@/lib/settings-service';
import { PaymentConfigService } from '@/lib/payment-config-service';
import { DEFAULT_STOREFRONT_CONTENT } from '@/lib/content-settings';
import { NotificationService } from '@/lib/notification-service';
import { OwnerAlertsService } from '@/lib/owner-alerts-service';
import { ConflictError, ValidationError } from '@nava/shared';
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
  'taxInvoiceCaConfirmed',
  'receiptLegalTitle',
  'receiptFooterNote',
  'studioGstin',
  'studioAddress',
]);

export async function GET(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const settings = await SettingsService.getSettings();
  const messagingStatus = NotificationService.getChannelConfigurationStatus();
  return NextResponse.json(
    {
      success: true,
      settings,
      messagingStatus,
      actorRole: session.role,
      activePaymentVersionNumber: settings.activePaymentVersionNumber ?? null,
    },
    {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    }
  );
}

const META_REQUEST_KEYS = new Set([
  'confirmVpaOrBank',
  'reason',
  'activateImmediately',
  'expectedUpdatedAt',
  'expectedPaymentVersionNumber',
  'totpCode',
]);

const PAYMENT_SYNC_KEYS = new Set([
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

export async function PATCH(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as Record<string, unknown>;
    const before = await SettingsService.getSettings();

    const changedKeys = Object.keys(body).filter((key) => {
      if (META_REQUEST_KEYS.has(key)) return false;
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
    const upiMetaChanged = changedKeys.some((k) =>
      ['upiMode', 'merchantCategoryCode', 'upiInstructions', 'merchantName'].includes(k)
    );
    const bankChanged = changedKeys.some((k) =>
      [
        'bankTransferAccountName',
        'bankTransferAccountNumber',
        'bankTransferIfsc',
        'bankTransferBankName',
      ].includes(k)
    );
    const activateImmediately = body.activateImmediately === true;
    const rawReason = typeof body.reason === 'string' ? body.reason.trim() : '';

    if ((vpaChanged || bankChanged) && (activateImmediately || body.reason !== undefined)) {
      if (rawReason.length < 5) {
        return NextResponse.json(
          {
            error: 'Validation failed',
            message: 'Please provide an audit reason (at least 5 characters) before saving UPI or bank changes.',
          },
          { status: 422 }
        );
      }
    }

    if (vpaChanged || bankChanged) {
      const typedConfirm = typeof body.confirmVpaOrBank === 'string' ? body.confirmVpaOrBank.trim() : '';
      const expectedTarget = vpaChanged
        ? String(body.upiVpa || '').trim()
        : String(body.bankTransferAccountNumber || before.bankTransferAccountNumber || '').trim();
      if (!typedConfirm || typedConfirm !== expectedTarget) {
        return NextResponse.json(
          {
            error: 'Typed confirmation does not match the updated UPI ID or bank account number.',
            message: 'Typed confirmation does not match the updated UPI ID or bank account number.',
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

    const expectedUpdatedAt =
      typeof body.expectedUpdatedAt === 'string' && body.expectedUpdatedAt.trim()
        ? body.expectedUpdatedAt.trim()
        : null;
    const expectedPaymentVersionNumber =
      typeof body.expectedPaymentVersionNumber === 'number'
        ? body.expectedPaymentVersionNumber
        : null;

    const payload: Partial<StudioSettingsDto> = { ...(body as Partial<StudioSettingsDto>) };
    for (const metaKey of META_REQUEST_KEYS) {
      delete (payload as Record<string, unknown>)[metaKey];
    }

    if (vpaChanged || bankChanged) {
      payload.isMerchantConfirmed = activateImmediately;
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

    const paymentFieldsChanged = changedKeys.some((k) => PAYMENT_SYNC_KEYS.has(k));
    const changeReason =
      rawReason ||
      (vpaChanged || bankChanged || upiMetaChanged
        ? 'Updated studio payment configuration via Admin Settings'
        : 'Updated payment settings via Admin Settings');

    if (paymentFieldsChanged) {
      await PaymentConfigService.ensureInitialActiveVersion(session.userId);
    }

    let createdVersionNumber: number | null = before.activePaymentVersionNumber ?? null;

    const updated = await prisma.$transaction(async (tx) => {
      const saved = await SettingsService.updateSettings(payload, {
        tx,
        expectedUpdatedAt,
      });

      if (paymentFieldsChanged) {
        const versionRes = await PaymentConfigService.recordImmutableVersionFromSettings({
          tx,
          settings: saved,
          actorUserId: session.userId,
          actorRole: session.role,
          reason: changeReason,
          activateImmediately: activateImmediately || saved.isMerchantConfirmed,
          expectedVersionNumber: expectedPaymentVersionNumber,
        });
        createdVersionNumber = versionRes.versionNumber;
        saved.activePaymentVersionNumber = versionRes.versionNumber;
      }

      const diffOld: Record<string, unknown> = {};
      const diffNew: Record<string, unknown> = {};
      for (const key of Object.keys(body)) {
        if (META_REQUEST_KEYS.has(key)) continue;
        const k = key as keyof StudioSettingsDto;
        if (JSON.stringify(before[k]) !== JSON.stringify(saved[k])) {
          if (key === 'bankTransferAccountNumber') {
            diffOld[key] = maskBankAccountNumber(String(before[k] ?? ''));
            diffNew[key] = maskBankAccountNumber(String(saved[k] ?? ''));
          } else {
            diffOld[key] = before[k];
            diffNew[key] = saved[k];
          }
        }
      }

      if (Object.keys(diffNew).length > 0) {
        const safeUserId =
          session.userId &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(session.userId)
            ? session.userId
            : null;
        await tx.auditLog.create({
          data: {
            userId: safeUserId,
            action: 'SETTINGS_UPDATED',
            entity: 'STUDIO_SETTINGS',
            entityId: 'studio_settings',
            oldValues: diffOld as never,
            newValues: { ...diffNew, reason: rawReason || undefined, actorRole: session.role } as never,
          },
        });
        if (before.storeStatus !== saved.storeStatus) {
          await tx.auditLog.create({
            data: {
              userId: safeUserId,
              action: 'STORE_STATUS_CHANGED',
              entity: 'STUDIO_SETTINGS',
              entityId: 'store_status',
              oldValues: { storeStatus: before.storeStatus } as never,
              newValues: {
                storeStatus: saved.storeStatus,
                storePausedMessage: saved.storePausedMessage,
                storeResumeDate: saved.storeResumeDate,
                actorRole: session.role,
              } as never,
            },
          });
        }
      }

      return saved;
    });

    await SettingsService.getSettings().catch(() => {});

    if (vpaChanged || bankChanged) {
      const actorRecord = session.userId
        ? await prisma.user.findUnique({ where: { id: session.userId }, select: { email: true } }).catch(() => null)
        : null;
      await OwnerAlertsService.sendOwnerAlert({
        event: 'VPA_OR_BANK_CHANGED',
        subject: 'NAVA Studio Alert: Payment ID or Bank Details Changed',
        message: `Payment collection settings (${vpaChanged ? 'UPI ID' : 'Bank Account'}) were updated.${activateImmediately ? ' New payment configuration is active for checkout.' : ' Merchant verification confirmation is required before live UPI acceptance.'}`,
        actorUserId: session.userId,
        actorEmail: actorRecord?.email || null,
        linkUrl: '/admin/settings?tab=payments',
        metadata: {
          vpaChanged,
          bankChanged,
          newVpa: updated.upiVpa,
          versionNumber: createdVersionNumber,
          reason: changeReason,
        },
      }).catch(() => {});
    }

    try {
      revalidatePath('/', 'layout');
      revalidatePath('/');
      revalidatePath('/shop');
      revalidatePath('/checkout');
      revalidatePath('/api/settings');
      revalidatePath('/orders/[orderNumber]', 'page');
      revalidatePath('/corporate-gifting');
      revalidatePath('/products/[slug]', 'page');
      revalidatePath('/admin');
      revalidatePath('/admin/settings');
      revalidatePath('/admin/payments');
    } catch {
      // Ignore outside Next request lifecycle
    }

    return NextResponse.json({
      success: true,
      settings: updated,
      activePaymentVersionNumber: createdVersionNumber,
      message: 'Studio configuration updated successfully.',
    });
  } catch (err: unknown) {
    if (err instanceof ConflictError) {
      return NextResponse.json(
        { error: 'Conflict', code: 'CONFLICT', message: err.message },
        { status: 409 }
      );
    }
    if (err instanceof ValidationError) {
      return NextResponse.json({ error: 'Validation failed', message: err.message }, { status: 422 });
    }
    const message = err instanceof Error ? err.message : 'Failed to update settings';
    return NextResponse.json({ error: 'Failed to update settings', message }, { status: 400 });
  }
}
