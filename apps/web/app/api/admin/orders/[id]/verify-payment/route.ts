import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminSession } from '@/lib/auth';
import { OrderService } from '@/lib/order-service';
import { SettingsService } from '@/lib/settings-service';
import { ValidationError, NotFoundError, ConflictError } from '@nava/shared';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const settings = await SettingsService.getSettings();
  const allowedApproverRoles = settings.paymentApproverRoles?.length
    ? settings.paymentApproverRoles
    : ['SUPER_ADMIN', 'STORE_MANAGER'];

  if (!allowedApproverRoles.includes(session.role)) {
    return NextResponse.json(
      {
        error: 'Forbidden',
        message: `Role "${session.role}" may view the payment queue but is not authorized to approve or reject payments.`,
      },
      { status: 403 }
    );
  }

  if (
    settings.require2faForApprovers &&
    (session.role === 'SUPER_ADMIN' || session.role === 'STORE_MANAGER') &&
    (!session.totpEnabled || !session.totpVerifiedAt)
  ) {
    return NextResponse.json(
      {
        error: 'Two-factor authentication is required before approving or rejecting payments.',
        code: 'TOTP_REQUIRED',
      },
      { status: 403 }
    );
  }

  try {
    const { id } = await params;
    const body = await request.json();

    if (body.action === 'REJECT' || body.status === 'REJECTED') {
      const rejectReason = typeof body.reason === 'string' ? body.reason.trim() : '';
      if (!rejectReason) {
        return NextResponse.json(
          { error: 'Rejection reason is required.', message: 'Rejection reason is required.' },
          { status: 422 }
        );
      }
      const targetOrder = await OrderService.getAdminOrder(id);
      if (!targetOrder) {
        return NextResponse.json({ error: 'Order not found' }, { status: 404 });
      }
      const rejected = await OrderService.rejectPayment(targetOrder.orderNumber, {
        reason: rejectReason,
        rejectedByUserId: session.userId,
        notes: typeof body.notes === 'string' ? body.notes.trim() || undefined : undefined,
      });
      return NextResponse.json({
        success: true,
        order: OrderService.sanitizeOrder(rejected),
        message: 'Payment reference rejected and reserved stock released.',
      });
    }

    if (!body.verifiedTransactionId || String(body.verifiedTransactionId).trim() === '') {
      return NextResponse.json(
        { error: 'Authoritative bank transaction reference ID is required' },
        { status: 422 }
      );
    }

    let lateResolution: 'REFUND' | 'BACKORDER' | undefined;
    if (body.lateResolution !== undefined && body.lateResolution !== null) {
      const normalized = String(body.lateResolution).trim().toUpperCase();
      if (normalized !== 'REFUND' && normalized !== 'BACKORDER') {
        return NextResponse.json(
          { error: 'Validation failed', message: 'lateResolution must be "REFUND" or "BACKORDER".' },
          { status: 422 }
        );
      }
      lateResolution = normalized;
    }

    const order = await OrderService.getAdminOrder(id);
    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    const verified = await OrderService.verifyPayment(order.orderNumber, {
      verifiedTransactionId: String(body.verifiedTransactionId).trim(),
      verifiedByUserId: session.userId,
      amountPaise: body.amountPaise || order.totalPaise,
      notes: typeof body.notes === 'string' ? body.notes.trim() || undefined : undefined,
      lateResolution,
      viaAdminApproval: true,
    });

    return NextResponse.json({
      success: true,
      order: OrderService.sanitizeOrder(verified),
      message:
        verified.paymentState === 'refund_pending'
          ? 'Late payment recorded and customer refund initiated (stock exhausted).'
          : 'Payment verified successfully and credited to order.',
    });
  } catch (err: unknown) {
    if (err instanceof ConflictError) {
      const requiresResolution = err.message.startsWith('STOCK_EXHAUSTED:');
      return NextResponse.json(
        {
          error: requiresResolution ? 'STOCK_UNAVAILABLE' : 'Conflict',
          ...(requiresResolution ? { code: 'STOCK_EXHAUSTED', requiresResolution: true } : {}),
          message: err.message,
        },
        { status: 409 }
      );
    }
    if (err instanceof ValidationError) {
      return NextResponse.json({ error: 'Validation failed', message: err.message }, { status: 422 });
    }
    if (err instanceof NotFoundError) {
      return NextResponse.json({ error: 'Order not found', message: err.message }, { status: 404 });
    }
    const message = err instanceof Error ? err.message : 'Failed to verify payment';
    return NextResponse.json({ error: 'Payment verification failed', message }, { status: 400 });
  }
}
