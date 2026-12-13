import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { PaymentConfigService, type PaymentVerificationStatus } from '@/lib/payment-config-service';
import { ConflictError, ValidationError } from '@nava/shared';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (session.role !== 'SUPER_ADMIN') {
    return NextResponse.json(
      { error: 'Forbidden: Only Studio Owner (SUPER_ADMIN) can alter payment verification status.' },
      { status: 403 }
    );
  }

  const { id } = await params;

  try {
    const contentType = request.headers.get('content-type') || '';
    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData();
      const qrFile = form.get('qrFile') as File | null;
      if (!qrFile || qrFile.size === 0) {
        return NextResponse.json({ error: 'QR image file is required.' }, { status: 400 });
      }
      const updated = await PaymentConfigService.verifyVersionQr(
        id,
        Buffer.from(await qrFile.arrayBuffer()),
        { userId: session.userId, role: session.role }
      );
      return NextResponse.json({ success: true, version: updated });
    }

    const body = (await request.json().catch(() => ({}))) as {
      nextStatus?: PaymentVerificationStatus;
      reason?: string;
      confirmDestination?: string;
      totpCode?: string;
    };

    if (!body.nextStatus) {
      return NextResponse.json({ error: 'nextStatus is required.' }, { status: 400 });
    }

    const adminSess = session.sessionId
      ? await prisma.adminSession.findUnique({
          where: { id: session.sessionId },
          select: { reauthAt: true },
        })
      : null;
    const actorUser = session.userId
      ? await prisma.user.findUnique({ where: { id: session.userId }, select: { email: true } })
      : null;
    const hasFreshReauth = Boolean(
      adminSess?.reauthAt && Date.now() - adminSess.reauthAt.getTime() <= 5 * 60 * 1000
    );

    const updated = await PaymentConfigService.transitionVersion(id, body.nextStatus, {
      actorUserId: session.userId,
      actorEmail: actorUser?.email || '',
      actorRole: session.role,
      reason: body.reason || '',
      confirmDestination: body.confirmDestination,
      totpCode: body.totpCode,
      hasFreshReauth,
    });

    try {
      revalidatePath('/checkout');
      revalidatePath('/api/settings');
      revalidatePath('/orders/[orderNumber]', 'page');
      revalidatePath('/admin/settings');
      revalidatePath('/admin/payments');
    } catch {
      // Ignore outside Next request lifecycle
    }

    return NextResponse.json({ success: true, version: updated });
  } catch (err) {
    if (err instanceof ConflictError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    if (err instanceof ValidationError) {
      const status = /re-authentication required/i.test(err.message) ? 403 : 400;
      return NextResponse.json({ error: err.message }, { status });
    }
    const msg = err instanceof Error ? err.message : 'Payment configuration transition failed.';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
