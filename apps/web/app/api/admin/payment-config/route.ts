import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminSession } from '@/lib/auth';
import { prisma } from '@nava/db';
import { PaymentConfigService, generateUpiVerificationQrPng } from '@/lib/payment-config-service';
import { ValidationError } from '@nava/shared';

export async function GET(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const versions = await PaymentConfigService.listVersions();
  const active = versions.find((v) => v.verificationStatus === 'ACTIVE') || null;
  return NextResponse.json({
    success: true,
    activeVersion: active,
    versions,
  });
}

export async function POST(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (session.role !== 'SUPER_ADMIN') {
    return NextResponse.json(
      { error: 'Forbidden: Only Studio Owner (SUPER_ADMIN) can modify payment configurations.' },
      { status: 403 }
    );
  }

  try {
    const contentType = request.headers.get('content-type') || '';
    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData();
      const action = String(form.get('action') || 'create');
      if (action === 'generate_test_qr') {
        const vpa = String(form.get('upiVpa') || '').trim();
        const name = String(form.get('merchantName') || 'NAVA CREATIONS').trim();
        const upiMode =
          String(form.get('upiMode') || 'STANDARD_VPA').trim().toUpperCase() === 'VERIFIED_MERCHANT'
            ? 'VERIFIED_MERCHANT'
            : 'STANDARD_VPA';
        const mcc = String(form.get('merchantCategoryCode') || '').trim() || null;
        const qr = await generateUpiVerificationQrPng(vpa, name, {
          upiMode,
          merchantCategoryCode: mcc,
        });
        return NextResponse.json({ success: true, ...qr });
      }
      const qrFile = form.get('qrFile') as File | null;
      const qrBuf = qrFile && qrFile.size > 0 ? Buffer.from(await qrFile.arrayBuffer()) : null;
      const version = await PaymentConfigService.createDraftVersion(
        {
          upiMode: String(form.get('upiMode') || 'STANDARD_VPA'),
          merchantCategoryCode: String(form.get('merchantCategoryCode') || ''),
          upiInstructions: String(form.get('upiInstructions') || ''),
          whatsappConciergeNumber: String(form.get('whatsappConciergeNumber') || ''),
          upiVpa: String(form.get('upiVpa') || ''),
          merchantName: String(form.get('merchantName') || 'NAVA CREATIONS'),
          merchantQrUrl: String(form.get('merchantQrUrl') || ''),
          bankName: String(form.get('bankName') || ''),
          bankAccountName: String(form.get('bankAccountName') || ''),
          bankAccountNumber: String(form.get('bankAccountNumber') || ''),
          bankIfsc: String(form.get('bankIfsc') || ''),
          upiEnabled: form.get('upiEnabled') !== 'false',
          upiMinPaise: Number(form.get('upiMinPaise') || 100),
          upiMaxPaise: Number(form.get('upiMaxPaise') || 10000000),
          upiDisplayOrder: Number(form.get('upiDisplayOrder') || 1),
          upiSurchargePaise: Number(form.get('upiSurchargePaise') || 0),
          upiMaintenance: form.get('upiMaintenance') === 'true',
          bankTransferEnabled: form.get('bankTransferEnabled') === 'true',
          bankMinPaise: Number(form.get('bankMinPaise') || 2500000),
          bankDisplayOrder: Number(form.get('bankDisplayOrder') || 2),
          bankSurchargePaise: Number(form.get('bankSurchargePaise') || 0),
          bankMaintenance: form.get('bankMaintenance') === 'true',
          codEnabled: form.get('codEnabled') !== 'false',
          codMinPaise: Number(form.get('codMinPaise') || 0),
          codMaxPaise: Number(form.get('codMaxPaise') || 1500000),
          codDisplayOrder: Number(form.get('codDisplayOrder') || 3),
          codSurchargePaise: Number(form.get('codSurchargePaise') || 4900),
          codMaintenance: form.get('codMaintenance') === 'true',
          reason: String(form.get('reason') || ''),
          qrImageBuffer: qrBuf,
        },
        { userId: session.userId, role: session.role }
      );
      return NextResponse.json({ success: true, version }, { status: 201 });
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (body.action === 'generate_test_qr') {
      const upiMode =
        String(body.upiMode || 'STANDARD_VPA').trim().toUpperCase() === 'VERIFIED_MERCHANT'
          ? 'VERIFIED_MERCHANT'
          : 'STANDARD_VPA';
      const qr = await generateUpiVerificationQrPng(
        String(body.upiVpa || ''),
        String(body.merchantName || 'NAVA CREATIONS'),
        {
          upiMode,
          merchantCategoryCode: body.merchantCategoryCode ? String(body.merchantCategoryCode).trim() : null,
        }
      );
      return NextResponse.json({ success: true, ...qr });
    }

    // Verify 5-minute reauth if required by policy or provided cleanly
    const adminSess = session.sessionId
      ? await prisma.adminSession.findUnique({
          where: { id: session.sessionId },
          select: { reauthAt: true },
        })
      : null;
    if (!adminSess?.reauthAt || Date.now() - adminSess.reauthAt.getTime() > 5 * 60 * 1000) {
      return NextResponse.json(
        { error: 'Re-authentication required before creating a new payment configuration version.' },
        { status: 403 }
      );
    }

    const version = await PaymentConfigService.createDraftVersion(body as never, {
      userId: session.userId,
      role: session.role,
    });
    return NextResponse.json({ success: true, version }, { status: 201 });
  } catch (err) {
    if (err instanceof ValidationError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    const msg = err instanceof Error ? err.message : 'Failed to create payment configuration version.';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
