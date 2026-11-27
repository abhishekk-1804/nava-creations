import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { SettingsService } from '@/lib/settings-service';
import {
  generateTotpSetup,
  verifyTotpCode,
  generateRecoveryCodes,
  verifyAndConsumeRecoveryCode,
} from '@/lib/totp-service';

function signSetupToken(userId: string, encryptedSecret: string): string {
  const secret = process.env.ADMIN_AUTH_SECRET?.trim() || 'nava-totp-setup-fallback';
  const payload = Buffer.from(
    JSON.stringify({ userId, encryptedSecret, exp: Date.now() + 10 * 60_000 })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function verifySetupToken(
  token: string,
  expectedUserId: string
): { encryptedSecret: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const secret = process.env.ADMIN_AUTH_SECRET?.trim() || 'nava-totp-setup-fallback';
  const expectedSig = crypto.createHmac('sha256', secret).update(parts[0]).digest('hex');
  const a = Buffer.from(parts[1], 'hex');
  const b = Buffer.from(expectedSig, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as {
      userId: string;
      encryptedSecret: string;
      exp: number;
    };
    if (parsed.userId !== expectedUserId || Date.now() > parsed.exp) return null;
    return { encryptedSecret: parsed.encryptedSecret };
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const [user, settings] = await Promise.all([
    prisma.user.findUnique({
      where: { id: session.userId },
      select: { totpEnabled: true, totpRecoveryHashes: true },
    }),
    SettingsService.getSettings(),
  ]);

  return NextResponse.json({
    success: true,
    totpEnabled: Boolean(user?.totpEnabled),
    recoveryCodesRemaining: Array.isArray(user?.totpRecoveryHashes)
      ? user.totpRecoveryHashes.length
      : 0,
    require2faForApprovers: settings.require2faForApprovers,
  });
}

export async function POST(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    action?: 'setup' | 'enable' | 'disable';
    setupToken?: string;
    totpCode?: string;
    recoveryCode?: string;
  };

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { id: true, email: true, totpEnabled: true, totpSecretEncrypted: true },
  });
  if (!user) {
    return NextResponse.json({ error: 'User not found' }, { status: 404 });
  }

  if (body.action === 'setup') {
    const setup = await generateTotpSetup(user.email || user.id);
    const setupToken = signSetupToken(user.id, setup.encryptedSecret);
    return NextResponse.json({
      success: true,
      qrDataUrl: setup.qrDataUrl,
      manualSecret: setup.plainBase32,
      setupToken,
    });
  }

  if (body.action === 'enable') {
    if (!body.setupToken || !body.totpCode) {
      return NextResponse.json({ error: 'setupToken and 6-digit totpCode are required.' }, { status: 400 });
    }
    const verifiedSetup = verifySetupToken(body.setupToken, user.id);
    if (!verifiedSetup) {
      return NextResponse.json({ error: 'Setup session expired. Please generate a new QR code.' }, { status: 400 });
    }
    const ok = verifyTotpCode(verifiedSetup.encryptedSecret, user.email || user.id, body.totpCode);
    if (!ok) {
      return NextResponse.json({ error: 'Invalid 6-digit authenticator code.' }, { status: 401 });
    }

    const { plainCodes, hashedCodes } = generateRecoveryCodes(10);
    await prisma.user.update({
      where: { id: user.id },
      data: {
        totpSecretEncrypted: verifiedSetup.encryptedSecret,
        totpEnabled: true,
        totpRecoveryHashes: hashedCodes,
      },
    });

    if (session.sessionId) {
      await prisma.adminSession
        .update({
          where: { id: session.sessionId },
          data: { totpVerifiedAt: new Date() },
        })
        .catch(() => {});
    }

    await prisma.auditLog
      .create({
        data: {
          userId: user.id,
          action: 'ADMIN_2FA_ENABLED',
          entity: 'USER_SECURITY',
          entityId: user.id,
          newValues: { totpEnabled: true, recoveryCodesCount: plainCodes.length },
        },
      })
      .catch(() => {});

    return NextResponse.json({
      success: true,
      totpEnabled: true,
      recoveryCodes: plainCodes,
    });
  }

  if (body.action === 'disable') {
    const reauthValid =
      session.reauthAt && Date.now() - new Date(session.reauthAt).getTime() <= 5 * 60_000;
    if (!reauthValid) {
      return NextResponse.json(
        { error: 'Password re-authentication required within the last 5 minutes.', code: 'REAUTH_REQUIRED' },
        { status: 403 }
      );
    }
    if (!user.totpEnabled || !user.totpSecretEncrypted) {
      return NextResponse.json({ error: '2FA is not currently enabled.' }, { status: 400 });
    }
    const valid = body.totpCode
      ? verifyTotpCode(user.totpSecretEncrypted, user.email || user.id, body.totpCode)
      : body.recoveryCode
        ? await verifyAndConsumeRecoveryCode(user.id, body.recoveryCode)
        : false;
    if (!valid) {
      return NextResponse.json({ error: 'Valid 2FA code or recovery code is required.' }, { status: 401 });
    }

    await prisma.user.update({
      where: { id: user.id },
      data: {
        totpSecretEncrypted: null,
        totpEnabled: false,
        totpRecoveryHashes: [],
      },
    });

    await prisma.auditLog
      .create({
        data: {
          userId: user.id,
          action: 'ADMIN_2FA_DISABLED',
          entity: 'USER_SECURITY',
          entityId: user.id,
          newValues: { totpEnabled: false },
        },
      })
      .catch(() => {});

    return NextResponse.json({ success: true, totpEnabled: false });
  }

  return NextResponse.json({ error: 'Unsupported 2FA action.' }, { status: 400 });
}
