import { prisma, type Prisma } from '@nava/db';
import sharp from 'sharp';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import fs from 'node:fs';
import path from 'node:path';
import { SettingsService, isBankTransferConfigured, maskBankAccountNumber } from './settings-service';
import { safeResolveLocalMediaPath } from './image-storage';
import { verifyTotpCode, verifyAndConsumeRecoveryCode } from './totp-service';
import { OwnerAlertsService } from './owner-alerts-service';
import { ConflictError, ValidationError } from '@nava/shared';
import { buildUpiPaymentUri, type UpiAccountMode } from '@nava/domain';

export type PaymentVerificationStatus =
  | 'DRAFT'
  | 'PENDING_VERIFICATION'
  | 'VERIFIED'
  | 'ACTIVE'
  | 'SUSPENDED'
  | 'RETIRED';

export interface PaymentInstructionSnapshot {
  versionId: string | null;
  versionNumber: number | null;
  paymentMethod: string;
  upiMode: UpiAccountMode;
  merchantCategoryCode?: string | null;
  upiInstructions?: string | null;
  whatsappConciergeNumber?: string | null;
  upiVpa: string;
  merchantName: string;
  merchantQrUrl: string;
  bankAccountName: string;
  bankName: string;
  bankAccountNumber: string;
  bankIfsc: string;
  capturedAt: string;
  reissuedCount?: number;
  reissueReason?: string | null;
  reissuedAt?: string | null;
  previousSnapshots?: Array<{
    upiVpa: string;
    bankAccountNumber: string;
    capturedAt: string;
    retiredAt: string;
  }>;
}

const VALID_TRANSITIONS: Record<PaymentVerificationStatus, PaymentVerificationStatus[]> = {
  DRAFT: ['PENDING_VERIFICATION', 'VERIFIED', 'RETIRED'],
  PENDING_VERIFICATION: ['VERIFIED', 'DRAFT', 'RETIRED'],
  VERIFIED: ['ACTIVE', 'RETIRED'],
  ACTIVE: ['SUSPENDED', 'RETIRED'],
  SUSPENDED: ['ACTIVE', 'RETIRED'],
  RETIRED: ['ACTIVE'],
};

/**
 * Decodes an uploaded QR image buffer (PNG/JPEG/WebP) using sharp + jsQR and verifies
 * that its payload is a valid NPCI UPI URI whose `pa` parameter matches `expectedVpa`.
 */
export async function decodeAndVerifyUpiQrBuffer(
  imageBuffer: Buffer,
  expectedVpa: string
): Promise<{ valid: boolean; payload?: string; decodedVpa?: string; error?: string }> {
  try {
    const { data, info } = await sharp(imageBuffer)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const code = jsQR(new Uint8ClampedArray(data), info.width, info.height);
    if (!code || !code.data) {
      return {
        valid: false,
        error: 'Could not detect a scannable QR code in the uploaded image.',
      };
    }

    const rawPayload = code.data.trim();
    if (!rawPayload.toLowerCase().startsWith('upi://pay')) {
      return {
        valid: false,
        payload: rawPayload,
        error: 'QR code payload must be a valid upi://pay payment URI.',
      };
    }

    const qIdx = rawPayload.indexOf('?');
    if (qIdx < 0) {
      return {
        valid: false,
        payload: rawPayload,
        error: 'UPI QR payload is missing query parameters (pa=...).',
      };
    }

    const params = new URLSearchParams(rawPayload.slice(qIdx + 1));
    const decodedPa = (params.get('pa') || '').trim();
    if (!decodedPa || !decodedPa.includes('@')) {
      return {
        valid: false,
        payload: rawPayload,
        error: 'UPI QR payload is missing a valid payee VPA (`pa`).',
      };
    }

    if (expectedVpa.trim() && decodedPa.toLowerCase() !== expectedVpa.trim().toLowerCase()) {
      return {
        valid: false,
        payload: rawPayload,
        decodedVpa: decodedPa,
        error: `QR code contains VPA "${decodedPa}", which does not match configured studio VPA "${expectedVpa}".`,
      };
    }

    return {
      valid: true,
      payload: rawPayload,
      decodedVpa: decodedPa,
    };
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? `QR decode failed: ${err.message}` : 'Unable to read QR image.',
    };
  }
}

export async function generateUpiVerificationQrPng(
  upiVpa: string,
  merchantName: string,
  options?: { upiMode?: UpiAccountMode; merchantCategoryCode?: string | null }
): Promise<{
  upiUri: string;
  dataUrl: string;
}> {
  const built = buildUpiPaymentUri({
    upiVpa,
    merchantName: merchantName || 'NAVA CREATIONS',
    amountPaise: 100,
    orderNumber: 'VERIFY',
    upiMode: options?.upiMode || 'STANDARD_VPA',
    merchantCategoryCode: options?.merchantCategoryCode || null,
    note: 'NAVA-VERIFY',
  });
  const dataUrl = await QRCode.toDataURL(built.upiUri, { width: 260, margin: 2 });
  return { upiUri: built.upiUri, dataUrl };
}

async function resolveQrImageBytes(qrUrl: string): Promise<Buffer | null> {
  const clean = qrUrl.trim();
  if (!clean) return null;
  if (clean.startsWith('/api/media/')) {
    const relKey = clean.replace(/^\/api\/media\//, '');
    const filePath = safeResolveLocalMediaPath(relKey, { allowProbePrefix: false });
    if (fs.existsSync(filePath)) return fs.readFileSync(filePath);
    return null;
  }
  if (clean.startsWith('/')) {
    const cwd = process.cwd();
    const pubRoot = fs.existsSync(path.join(cwd, 'public'))
      ? path.join(cwd, 'public')
      : path.join(cwd, 'apps', 'web', 'public');
    const resolved = path.resolve(pubRoot, clean.replace(/^\/+/, ''));
    if (resolved.startsWith(path.resolve(pubRoot)) && fs.existsSync(resolved)) {
      return fs.readFileSync(resolved);
    }
  }
  if (clean.startsWith('data:image/')) {
    const b64Idx = clean.indexOf('base64,');
    if (b64Idx >= 0) {
      return Buffer.from(clean.slice(b64Idx + 7), 'base64');
    }
  }
  return null;
}

export class PaymentConfigService {
  static async ensureInitialActiveVersion(actorUserId?: string) {
    const existing = await prisma.paymentConfigVersion.findMany({
      orderBy: { versionNumber: 'desc' },
      take: 1,
    });
    if (existing.length > 0) {
      return existing;
    }

    const s = await SettingsService.getSettings();
    const created = await prisma.paymentConfigVersion.create({
      data: {
        versionNumber: 1,
        upiMode: s.upiMode || 'STANDARD_VPA',
        merchantCategoryCode: s.upiMode === 'VERIFIED_MERCHANT' ? (s.merchantCategoryCode || null) : null,
        upiInstructions: s.upiInstructions || null,
        whatsappConciergeNumber: s.whatsappDisplay || null,
        upiVpa: s.upiVpa || 'nava.creations@okaxis',
        merchantName: s.merchantName || 'NAVA CREATIONS',
        merchantQrUrl: s.merchantQrUrl || null,
        verificationStatus: s.isMerchantConfirmed ? 'ACTIVE' : 'PENDING_VERIFICATION',
        qrPayloadVerified: Boolean(s.isMerchantConfirmed),
        bankName: s.bankTransferBankName || null,
        bankAccountName: s.bankTransferAccountName || null,
        bankAccountNumber: s.bankTransferAccountNumber || null,
        bankIfsc: s.bankTransferIfsc || null,
        upiEnabled: s.upiEnabled,
        upiMinPaise: 100,
        upiMaxPaise: s.upiLimitThresholdPaise ?? 10000000,
        upiDisplayOrder: 1,
        upiSurchargePaise: 0,
        upiMaintenance: false,
        bankTransferEnabled: Boolean(s.bankTransferEnabled && isBankTransferConfigured(s)),
        bankMinPaise: s.bankTransferThresholdPaise ?? 2500000,
        bankMaxPaise: null,
        bankDisplayOrder: 2,
        bankSurchargePaise: 0,
        bankMaintenance: false,
        codEnabled: s.codEnabled,
        codMinPaise: 0,
        codMaxPaise: s.codMaxPaise,
        codDisplayOrder: 3,
        codSurchargePaise: s.codCourierChargePaise,
        codMaintenance: false,
        reason: 'Initial baseline payment configuration synced from studio settings',
        createdByUserId: actorUserId || null,
        activatedAt: s.isMerchantConfirmed ? new Date() : null,
      },
    });
    return [created];
  }

  static async listVersions() {
    await this.ensureInitialActiveVersion();
    return prisma.paymentConfigVersion.findMany({
      orderBy: { versionNumber: 'desc' },
    });
  }

  static async getActiveVersion() {
    await this.ensureInitialActiveVersion();
    const active = await prisma.paymentConfigVersion.findFirst({
      where: { verificationStatus: 'ACTIVE' },
      orderBy: { versionNumber: 'desc' },
    });
    return active;
  }

  static async buildSnapshotForOrder(paymentMethod: string): Promise<PaymentInstructionSnapshot> {
    const [active, settings] = await Promise.all([
      this.getActiveVersion().catch(() => null),
      SettingsService.getSettings(),
    ]);

    const activeUpiMode: UpiAccountMode =
      (active?.upiMode || settings.upiMode) === 'VERIFIED_MERCHANT' ? 'VERIFIED_MERCHANT' : 'STANDARD_VPA';
    return {
      versionId: active?.id ?? null,
      versionNumber: active?.versionNumber ?? null,
      paymentMethod,
      upiMode: activeUpiMode,
      merchantCategoryCode:
        activeUpiMode === 'VERIFIED_MERCHANT'
          ? (active?.merchantCategoryCode ?? settings.merchantCategoryCode ?? null) || null
          : null,
      upiInstructions:
        (active?.upiInstructions ?? settings.upiInstructions ?? '').trim() || null,
      whatsappConciergeNumber:
        (active?.whatsappConciergeNumber ?? settings.whatsappDisplay ?? '').trim() || null,
      upiVpa: active?.upiVpa || settings.upiVpa || '',
      merchantName: active?.merchantName || settings.merchantName || 'NAVA CREATIONS',
      merchantQrUrl: active?.merchantQrUrl || settings.merchantQrUrl || '',
      bankAccountName: active?.bankAccountName || settings.bankTransferAccountName || 'NAVA CREATIONS',
      bankName: active?.bankName || settings.bankTransferBankName || '',
      bankAccountNumber: active?.bankAccountNumber || settings.bankTransferAccountNumber || '',
      bankIfsc: active?.bankIfsc || settings.bankTransferIfsc || '',
      capturedAt: new Date().toISOString(),
      reissuedCount: 0,
    };
  }

  static async createDraftVersion(
    input: {
      upiMode?: UpiAccountMode | string;
      merchantCategoryCode?: string | null;
      upiInstructions?: string | null;
      whatsappConciergeNumber?: string | null;
      upiVpa: string;
      merchantName: string;
      merchantQrUrl?: string | null;
      bankName?: string | null;
      bankAccountName?: string | null;
      bankAccountNumber?: string | null;
      bankIfsc?: string | null;
      upiEnabled?: boolean;
      upiMinPaise?: number;
      upiMaxPaise?: number;
      upiDisplayOrder?: number;
      upiSurchargePaise?: number;
      upiMaintenance?: boolean;
      bankTransferEnabled?: boolean;
      bankMinPaise?: number;
      bankMaxPaise?: number | null;
      bankDisplayOrder?: number;
      bankSurchargePaise?: number;
      bankMaintenance?: boolean;
      codEnabled?: boolean;
      codMinPaise?: number;
      codMaxPaise?: number;
      codDisplayOrder?: number;
      codSurchargePaise?: number;
      codMaintenance?: boolean;
      reason: string;
      qrImageBuffer?: Buffer | null;
    },
    actor: { userId: string; role: string }
  ) {
    if (actor.role !== 'SUPER_ADMIN') {
      throw new ValidationError('Only Studio Owner (SUPER_ADMIN) can create payment configuration drafts.');
    }

    const cleanVpa = String(input.upiVpa || '').trim();
    if (!cleanVpa || !/^[\w.\-]+@[\w.\-]+$/.test(cleanVpa)) {
      throw new ValidationError('Valid UPI VPA format required (e.g. nava@okaxis).');
    }
    const cleanReason = String(input.reason || '').trim();
    if (cleanReason.length < 5) {
      throw new ValidationError('Provide an audit reason (minimum 5 characters) for this configuration version.');
    }

    const upiEnabled = input.upiEnabled !== false;
    const codEnabled = input.codEnabled !== false;
    const bankTransferEnabled = Boolean(input.bankTransferEnabled);
    if (!upiEnabled && !codEnabled && !bankTransferEnabled) {
      throw new ValidationError('At least one payment method must remain enabled.');
    }

    if (bankTransferEnabled) {
      const bankOk = isBankTransferConfigured({
        bankTransferAccountName: input.bankAccountName || 'NAVA CREATIONS',
        bankTransferBankName: input.bankName || '',
        bankTransferAccountNumber: input.bankAccountNumber || '',
        bankTransferIfsc: input.bankIfsc || '',
      });
      if (!bankOk) {
        throw new ValidationError(
          'Bank Transfer cannot be enabled without valid beneficiary, bank name, account number, and IFSC.'
        );
      }
    }

    let qrPayloadVerified = false;
    let decodedQrPayload: string | null = null;
    const rawQrBuf =
      input.qrImageBuffer || (input.merchantQrUrl ? await resolveQrImageBytes(input.merchantQrUrl) : null);
    if (rawQrBuf) {
      const qrCheck = await decodeAndVerifyUpiQrBuffer(rawQrBuf, cleanVpa);
      if (!qrCheck.valid) {
        throw new ValidationError(qrCheck.error || 'Uploaded UPI QR code does not match the configured VPA.');
      }
      qrPayloadVerified = true;
      decodedQrPayload = qrCheck.payload || null;
    }

    const latest = await prisma.paymentConfigVersion.findFirst({
      orderBy: { versionNumber: 'desc' },
      select: { versionNumber: true },
    });
    const nextVersion = (latest?.versionNumber ?? 0) + 1;

    const rawMode = String(input.upiMode || 'STANDARD_VPA').trim().toUpperCase();
    if (rawMode !== 'STANDARD_VPA' && rawMode !== 'VERIFIED_MERCHANT') {
      throw new ValidationError('Account type must be STANDARD_VPA or VERIFIED_MERCHANT.');
    }
    const upiMode: UpiAccountMode = rawMode;
    const cleanMcc = input.merchantCategoryCode ? String(input.merchantCategoryCode).trim() : '';
    if (upiMode === 'VERIFIED_MERCHANT' && cleanMcc && !/^\d{4}$/.test(cleanMcc)) {
      throw new ValidationError('Verified Merchant Category Code (MCC) must be a valid 4-digit numeric code.');
    }
    const cleanInstructions = input.upiInstructions ? String(input.upiInstructions).trim().slice(0, 600) : null;
    const cleanConcierge = input.whatsappConciergeNumber
      ? String(input.whatsappConciergeNumber).trim().slice(0, 32)
      : null;
    if (cleanConcierge) {
      const digits = cleanConcierge.replace(/[^\d]/g, '');
      if (digits.length < 10 || digits.length > 15) {
        throw new ValidationError('WhatsApp Concierge number must contain 10 to 15 digits.');
      }
    }

    const created = await prisma.paymentConfigVersion.create({
      data: {
        versionNumber: nextVersion,
        upiMode,
        merchantCategoryCode: upiMode === 'VERIFIED_MERCHANT' ? (cleanMcc || null) : null,
        upiInstructions: cleanInstructions,
        whatsappConciergeNumber: cleanConcierge,
        upiVpa: cleanVpa,
        merchantName: (input.merchantName || 'NAVA CREATIONS').trim(),
        merchantQrUrl: input.merchantQrUrl?.trim() || null,
        verificationStatus: 'DRAFT',
        qrPayloadVerified,
        decodedQrPayload,
        bankName: input.bankName?.trim() || null,
        bankAccountName: input.bankAccountName?.trim() || null,
        bankAccountNumber: input.bankAccountNumber?.trim() || null,
        bankIfsc: input.bankIfsc?.trim().toUpperCase() || null,
        upiEnabled,
        upiMinPaise: Math.max(100, Math.round(input.upiMinPaise ?? 100)),
        upiMaxPaise: Math.max(100, Math.round(input.upiMaxPaise ?? 10000000)),
        upiDisplayOrder: Math.round(input.upiDisplayOrder ?? 1),
        upiSurchargePaise: Math.max(0, Math.round(input.upiSurchargePaise ?? 0)),
        upiMaintenance: Boolean(input.upiMaintenance),
        bankTransferEnabled,
        bankMinPaise: Math.max(0, Math.round(input.bankMinPaise ?? 2500000)),
        bankMaxPaise: input.bankMaxPaise != null ? Math.max(0, Math.round(input.bankMaxPaise)) : null,
        bankDisplayOrder: Math.round(input.bankDisplayOrder ?? 2),
        bankSurchargePaise: Math.max(0, Math.round(input.bankSurchargePaise ?? 0)),
        bankMaintenance: Boolean(input.bankMaintenance),
        codEnabled,
        codMinPaise: Math.max(0, Math.round(input.codMinPaise ?? 0)),
        codMaxPaise: Math.max(0, Math.round(input.codMaxPaise ?? 1500000)),
        codDisplayOrder: Math.round(input.codDisplayOrder ?? 3),
        codSurchargePaise: Math.max(0, Math.round(input.codSurchargePaise ?? 4900)),
        codMaintenance: Boolean(input.codMaintenance),
        reason: cleanReason,
        createdByUserId: actor.userId,
      },
    });

    await prisma.auditLog
      .create({
        data: {
          userId: actor.userId,
          action: 'PAYMENT_CONFIG_CREATED',
          entity: 'PaymentConfigVersion',
          entityId: created.id,
          newValues: {
            versionNumber: created.versionNumber,
            upiVpa: created.upiVpa,
            verificationStatus: created.verificationStatus,
            qrPayloadVerified,
            reason: cleanReason,
          },
        },
      })
      .catch(() => {});

    return created;
  }

  static async verifyVersionQr(
    versionId: string,
    qrBuffer: Buffer,
    actor: { userId: string; role: string }
  ) {
    if (actor.role !== 'SUPER_ADMIN') {
      throw new ValidationError('Only Studio Owner (SUPER_ADMIN) can verify merchant QR codes.');
    }
    const existing = await prisma.paymentConfigVersion.findUnique({ where: { id: versionId } });
    if (!existing) throw new ValidationError('Payment configuration version not found.');

    const decoded = await decodeAndVerifyUpiQrBuffer(qrBuffer, existing.upiVpa);
    if (!decoded.valid) {
      throw new ValidationError(decoded.error || 'QR payload mismatch against VPA.');
    }

    const updated = await prisma.paymentConfigVersion.update({
      where: { id: versionId },
      data: {
        qrPayloadVerified: true,
        decodedQrPayload: decoded.payload || null,
        verificationStatus:
          existing.verificationStatus === 'DRAFT' || existing.verificationStatus === 'PENDING_VERIFICATION'
            ? 'VERIFIED'
            : existing.verificationStatus,
        verifiedByUserId: actor.userId,
      },
    });

    await prisma.auditLog
      .create({
        data: {
          userId: actor.userId,
          action: 'PAYMENT_QR_VERIFIED',
          entity: 'PaymentConfigVersion',
          entityId: updated.id,
          newValues: {
            versionNumber: updated.versionNumber,
            upiVpa: updated.upiVpa,
            decodedQrPayload: decoded.payload,
          },
        },
      })
      .catch(() => {});

    return updated;
  }

  static async transitionVersion(
    versionId: string,
    nextStatus: PaymentVerificationStatus,
    opts: {
      actorUserId: string;
      actorEmail: string;
      actorRole: string;
      reason: string;
      confirmDestination?: string;
      totpCode?: string;
      hasFreshReauth: boolean;
    }
  ) {
    if (opts.actorRole !== 'SUPER_ADMIN') {
      throw new ValidationError('Only Studio Owner (SUPER_ADMIN) may transition payment configuration lifecycle.');
    }
    if (!opts.hasFreshReauth) {
      throw new ValidationError('Fresh 5-minute password re-authentication required before changing live payment configuration.');
    }
    const cleanReason = String(opts.reason || '').trim();
    if (cleanReason.length < 5) {
      throw new ValidationError('Audit reason (minimum 5 characters) is mandatory.');
    }

    const existing = await prisma.paymentConfigVersion.findUnique({ where: { id: versionId } });
    if (!existing) throw new ValidationError('Payment configuration version not found.');

    const currentStatus = existing.verificationStatus as PaymentVerificationStatus;
    const allowed = VALID_TRANSITIONS[currentStatus] || [];
    if (!allowed.includes(nextStatus)) {
      throw new ValidationError(`Invalid transition from ${currentStatus} to ${nextStatus}.`);
    }

    // Require 2FA TOTP verification if the owner has 2FA enabled on their account
    const user = await prisma.user.findUnique({
      where: { id: opts.actorUserId },
      select: { totpEnabled: true, totpSecretEncrypted: true, email: true },
    });
    if (user?.totpEnabled && user.totpSecretEncrypted) {
      const code = String(opts.totpCode || '').trim();
      if (!code) {
        throw new ValidationError('2FA TOTP authenticator or recovery code required for payment changes.');
      }
      const okTotp = verifyTotpCode(user.totpSecretEncrypted, user.email || opts.actorEmail, code);
      const okRec = !okTotp ? await verifyAndConsumeRecoveryCode(opts.actorUserId, code) : false;
      if (!okTotp && !okRec) {
        throw new ValidationError('Invalid 2FA verification code.');
      }
    }

    // Require typed confirmation matching UPI VPA or Bank Account when moving to VERIFIED / ACTIVE / SUSPENDED / RETIRED
    if (['VERIFIED', 'ACTIVE', 'SUSPENDED', 'RETIRED'].includes(nextStatus)) {
      const typed = String(opts.confirmDestination || '').trim().toLowerCase();
      const expectedUpi = existing.upiVpa.trim().toLowerCase();
      const expectedBank = (existing.bankAccountNumber || '').trim().toLowerCase();
      if (!typed || (typed !== expectedUpi && (!expectedBank || typed !== expectedBank))) {
        throw new ValidationError(
          `Confirmation mismatch: type "${existing.upiVpa}" exactly to confirm ${nextStatus}.`
        );
      }
    }

    if (nextStatus === 'ACTIVE' && existing.bankTransferEnabled) {
      const bankOk = isBankTransferConfigured({
        bankTransferAccountName: existing.bankAccountName || 'NAVA CREATIONS',
        bankTransferBankName: existing.bankName || '',
        bankTransferAccountNumber: existing.bankAccountNumber || '',
        bankTransferIfsc: existing.bankIfsc || '',
      });
      if (!bankOk) {
        throw new ValidationError('Cannot activate Bank Transfer without valid bank account & IFSC.');
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))', 'payment_config_singleton');
      if (nextStatus === 'ACTIVE') {
        await tx.paymentConfigVersion.updateMany({
          where: { verificationStatus: 'ACTIVE', id: { not: versionId } },
          data: { verificationStatus: 'RETIRED', retiredAt: new Date() },
        });
      }

      const transitioned = await tx.paymentConfigVersion.update({
        where: { id: versionId },
        data: {
          verificationStatus: nextStatus,
          verifiedByUserId:
            nextStatus === 'VERIFIED' || nextStatus === 'ACTIVE'
              ? opts.actorUserId
              : existing.verifiedByUserId,
          activatedAt: nextStatus === 'ACTIVE' ? new Date() : existing.activatedAt,
          retiredAt: nextStatus === 'RETIRED' ? new Date() : existing.retiredAt,
          reason: cleanReason,
        },
      });

      if (nextStatus === 'ACTIVE') {
        const activeMode: UpiAccountMode =
          transitioned.upiMode === 'VERIFIED_MERCHANT' ? 'VERIFIED_MERCHANT' : 'STANDARD_VPA';
        await SettingsService.updateSettings(
          {
            upiVpa: transitioned.upiVpa,
            upiMode: activeMode,
            merchantCategoryCode:
              activeMode === 'VERIFIED_MERCHANT' ? transitioned.merchantCategoryCode || '' : '',
            ...(transitioned.upiInstructions ? { upiInstructions: transitioned.upiInstructions } : {}),
            ...(transitioned.whatsappConciergeNumber
              ? { whatsappDisplay: transitioned.whatsappConciergeNumber }
              : {}),
            merchantName: transitioned.merchantName,
            merchantQrUrl: transitioned.merchantQrUrl || '',
            isMerchantConfirmed: true,
            upiEnabled: transitioned.upiEnabled && !transitioned.upiMaintenance,
            upiLimitThresholdPaise: transitioned.upiMaxPaise,
            bankTransferEnabled: transitioned.bankTransferEnabled && !transitioned.bankMaintenance,
            bankTransferThresholdPaise: transitioned.bankMinPaise,
            bankTransferAccountName: transitioned.bankAccountName || 'NAVA CREATIONS',
            bankTransferBankName: transitioned.bankName || '',
            bankTransferAccountNumber: transitioned.bankAccountNumber || '',
            bankTransferIfsc: transitioned.bankIfsc || '',
            codEnabled: transitioned.codEnabled && !transitioned.codMaintenance,
            codMaxPaise: transitioned.codMaxPaise,
            codCourierChargePaise: transitioned.codSurchargePaise,
            vpaChangedAt: new Date().toISOString(),
            vpaChangedBy: opts.actorEmail,
          },
          { tx }
        );
      } else if (nextStatus === 'SUSPENDED' && currentStatus === 'ACTIVE') {
        await SettingsService.updateSettings(
          {
            isMerchantConfirmed: false,
          },
          { tx }
        );
      }

      return transitioned;
    });

    await SettingsService.getSettings().catch(() => {});

    await prisma.auditLog
      .create({
        data: {
          userId: opts.actorUserId,
          action: `PAYMENT_CONFIG_${nextStatus}`,
          entity: 'PaymentConfigVersion',
          entityId: updated.id,
          oldValues: { verificationStatus: currentStatus, versionNumber: updated.versionNumber },
          newValues: {
            verificationStatus: nextStatus,
            versionNumber: updated.versionNumber,
            upiVpa: updated.upiVpa,
            reason: cleanReason,
            actorRole: opts.actorRole,
          },
        },
      })
      .catch(() => {});

    await OwnerAlertsService.sendOwnerAlert({
      event: 'VPA_OR_BANK_CHANGED',
      subject: `Payment Configuration v${updated.versionNumber} -> ${nextStatus}`,
      message: `UPI/Payment config v${updated.versionNumber} (${updated.upiVpa}) transitioned from ${currentStatus} to ${nextStatus}. Reason: ${cleanReason}`,
      actorUserId: opts.actorUserId,
      actorEmail: opts.actorEmail,
      linkUrl: '/admin/payments',
    }).catch(() => {});

    return updated;
  }

  /**
   * Creates a new immutable PaymentConfigVersion (retiring any prior ACTIVE row only by status)
   * inside the caller's database transaction. Never mutates historical version payloads in place.
   */
  static async recordImmutableVersionFromSettings(
    input: {
      tx: Prisma.TransactionClient;
      settings: {
        upiVpa: string;
        upiMode: UpiAccountMode | string;
        merchantCategoryCode?: string | null;
        upiInstructions?: string | null;
        whatsappDisplay?: string | null;
        merchantName: string;
        merchantQrUrl?: string | null;
        isMerchantConfirmed: boolean;
        upiEnabled: boolean;
        upiLimitThresholdPaise?: number;
        bankTransferEnabled: boolean;
        bankTransferThresholdPaise?: number;
        bankTransferBankName?: string | null;
        bankTransferAccountName?: string | null;
        bankTransferAccountNumber?: string | null;
        bankTransferIfsc?: string | null;
        codEnabled: boolean;
        codMaxPaise: number;
        codCourierChargePaise: number;
      };
      actorUserId: string | null;
      actorRole: string;
      reason: string;
      activateImmediately: boolean;
      expectedVersionNumber?: number | null;
    }
  ): Promise<{ versionNumber: number; versionId: string }> {
    const { tx, settings } = input;
    await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))', 'payment_config_singleton');

    const latest = await tx.paymentConfigVersion.findFirst({
      orderBy: { versionNumber: 'desc' },
    });
    const currentActive = await tx.paymentConfigVersion.findFirst({
      where: { verificationStatus: 'ACTIVE' },
      orderBy: { versionNumber: 'desc' },
    });

    if (
      input.expectedVersionNumber !== undefined &&
      input.expectedVersionNumber !== null &&
      currentActive &&
      currentActive.versionNumber !== input.expectedVersionNumber
    ) {
      throw new ConflictError(
        'Payment configuration was updated by another administrator. Reload before saving.'
      );
    }

    const upiMode: UpiAccountMode =
      settings.upiMode === 'VERIFIED_MERCHANT' ? 'VERIFIED_MERCHANT' : 'STANDARD_VPA';
    const now = new Date();
    const shouldActivate = Boolean(input.activateImmediately || settings.isMerchantConfirmed);

    // Retire previously ACTIVE version(s) without mutating their historical VPA/name/bank values
    if (currentActive) {
      await tx.paymentConfigVersion.updateMany({
        where: { verificationStatus: 'ACTIVE' },
        data: { verificationStatus: 'RETIRED', retiredAt: now },
      });
    }

    const nextVersionNumber = (latest?.versionNumber ?? 0) + 1;
    const cleanVpa = (settings.upiVpa || currentActive?.upiVpa || 'unconfigured@upi').trim();
    const safeActorId =
      input.actorUserId &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.actorUserId)
        ? input.actorUserId
        : null;

    const created = await tx.paymentConfigVersion.create({
      data: {
        versionNumber: nextVersionNumber,
        upiMode,
        merchantCategoryCode:
          upiMode === 'VERIFIED_MERCHANT' ? settings.merchantCategoryCode?.trim() || null : null,
        upiInstructions: settings.upiInstructions?.trim() || null,
        whatsappConciergeNumber: settings.whatsappDisplay?.trim() || null,
        upiVpa: cleanVpa,
        merchantName: settings.merchantName || 'NAVA CREATIONS',
        merchantQrUrl: settings.merchantQrUrl?.trim() || null,
        verificationStatus: shouldActivate ? 'ACTIVE' : 'PENDING_VERIFICATION',
        qrPayloadVerified: shouldActivate,
        bankName: settings.bankTransferBankName?.trim() || null,
        bankAccountName: settings.bankTransferAccountName?.trim() || null,
        bankAccountNumber: settings.bankTransferAccountNumber?.trim() || null,
        bankIfsc: settings.bankTransferIfsc?.trim().toUpperCase() || null,
        upiEnabled: settings.upiEnabled,
        upiMinPaise: 100,
        upiMaxPaise: settings.upiLimitThresholdPaise ?? 10000000,
        upiDisplayOrder: 1,
        upiSurchargePaise: 0,
        upiMaintenance: false,
        bankTransferEnabled: Boolean(
          settings.bankTransferEnabled &&
            isBankTransferConfigured({
              bankTransferAccountName: settings.bankTransferAccountName || 'NAVA CREATIONS',
              bankTransferBankName: settings.bankTransferBankName || '',
              bankTransferAccountNumber: settings.bankTransferAccountNumber || '',
              bankTransferIfsc: settings.bankTransferIfsc || '',
            })
        ),
        bankMinPaise: settings.bankTransferThresholdPaise ?? 2500000,
        bankMaxPaise: null,
        bankDisplayOrder: 2,
        bankSurchargePaise: 0,
        bankMaintenance: false,
        codEnabled: settings.codEnabled,
        codMinPaise: 0,
        codMaxPaise: settings.codMaxPaise,
        codDisplayOrder: 3,
        codSurchargePaise: settings.codCourierChargePaise,
        codMaintenance: false,
        reason: input.reason.slice(0, 500),
        createdByUserId: safeActorId,
        verifiedByUserId: shouldActivate ? safeActorId : null,
        activatedAt: shouldActivate ? now : null,
      },
    });

    await tx.auditLog.create({
      data: {
        userId: safeActorId,
        action: shouldActivate ? 'PAYMENT_CONFIG_ACTIVE' : 'PAYMENT_CONFIG_PENDING_VERIFICATION',
        entity: 'PaymentConfigVersion',
        entityId: created.id,
        oldValues: currentActive
          ? ({
              versionNumber: currentActive.versionNumber,
              upiVpa: currentActive.upiVpa,
              upiMode: currentActive.upiMode,
              merchantName: currentActive.merchantName,
              bankAccountMasked: maskBankAccountNumber(currentActive.bankAccountNumber),
            } as never)
          : undefined,
        newValues: {
          versionNumber: created.versionNumber,
          upiVpa: created.upiVpa,
          upiMode: created.upiMode,
          merchantName: created.merchantName,
          bankAccountMasked: maskBankAccountNumber(created.bankAccountNumber),
          verificationStatus: created.verificationStatus,
          reason: input.reason,
          actorRole: input.actorRole,
        } as never,
      },
    });

    return {
      versionNumber: created.versionNumber,
      versionId: created.id,
    };
  }
}
