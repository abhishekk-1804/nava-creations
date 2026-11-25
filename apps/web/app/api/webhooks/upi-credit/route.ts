import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { prisma } from '@nava/db';
import { OrderService } from '@/lib/order-service';
import { NotificationService } from '@/lib/notification-service';
import { assertPaymentLifecycleTransition } from '@/lib/orders/state';

function timingSafeSecretEqual(provided: string | null, expected: string): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  try {
    // 1. Verify Webhook Secret Security (strict timing-safe match, zero hardcoded fallbacks or NODE_ENV bypasses)
    const configuredSecret = (process.env.UPI_WEBHOOK_SECRET || process.env.ADMIN_AUTH_SECRET || '').trim();
    if (!configuredSecret || configuredSecret.length < 16) {
      return NextResponse.json(
        { error: 'Service Unavailable', message: 'Webhook verification secret is not configured.' },
        { status: 503 }
      );
    }

    const providedSecret = request.headers.get('x-upi-webhook-secret');
    if (!timingSafeSecretEqual(providedSecret, configuredSecret)) {
      return NextResponse.json(
        { error: 'Unauthorized', message: 'Invalid or missing x-upi-webhook-secret header.' },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const { amountRupees, amountPaise: rawAmountPaise, utr, rawText, eventId, gatewayEventId } = body;

    // Require explicit bank/UTR reference or gateway event identifier
    const cleanUtr = typeof utr === 'string' ? utr.trim().toUpperCase() : '';
    const digitsUtr = cleanUtr.replace(/\D/g, '');
    if (!cleanUtr || digitsUtr.length !== 12) {
      return NextResponse.json(
        { error: 'Validation Failed', message: 'A valid 12-digit UTR reference is required in webhook payload.' },
        { status: 422 }
      );
    }

    // Require explicit amount match in webhook payload (amountPaise or amountRupees)
    let creditedPaise: number | null = null;
    if (rawAmountPaise !== undefined && rawAmountPaise !== null && Number.isInteger(Number(rawAmountPaise))) {
      creditedPaise = Number(rawAmountPaise);
    } else if (amountRupees !== undefined && amountRupees !== null) {
      const parsedRupees = parseFloat(String(amountRupees));
      if (Number.isFinite(parsedRupees) && parsedRupees > 0) {
        creditedPaise = Math.round(parsedRupees * 100);
      }
    }

    if (creditedPaise === null || creditedPaise <= 0) {
      return NextResponse.json(
        { error: 'Amount Required', message: 'Credited amount (amountPaise or amountRupees) is required for reconciliation.' },
        { status: 422 }
      );
    }

    const explicitEventKey = String(gatewayEventId || eventId || cleanUtr).trim().toUpperCase();
    const webhookEventKey = `BHARATPE:${explicitEventKey}`;

    // Replay protection via WebhookEvent table (handles duplicate & out-of-order replays idempotently)
    const existingWebhook = await prisma.webhookEvent.findUnique({
      where: {
        gatewayEventId: webhookEventKey,
      },
    });
    if (existingWebhook && existingWebhook.status === 'PROCESSED') {
      return NextResponse.json(
        {
          success: true,
          alreadyProcessed: true,
          message: 'Webhook event already processed.',
          utr: digitsUtr,
        },
        { status: 200 }
      );
    }

    // Also reject replay of any identical 12-digit UTR event even under a different eventId
    const utrReplay =
      webhookEventKey !== `BHARATPE:${digitsUtr}`
        ? await prisma.webhookEvent.findUnique({ where: { gatewayEventId: `BHARATPE:${digitsUtr}` } })
        : null;
    if (utrReplay && utrReplay.status === 'PROCESSED') {
      return NextResponse.json(
        {
          success: true,
          alreadyProcessed: true,
          message: 'Webhook UTR already processed.',
          utr: digitsUtr,
        },
        { status: 200 }
      );
    }

    // 2. Identify Target Order explicitly by orderNumber or rawText NAV-* token
    let matchedOrderNumber: string | null = null;

    if (body.orderNumber) {
      matchedOrderNumber = String(body.orderNumber).trim().toUpperCase();
    } else if (rawText && typeof rawText === 'string') {
      const match = rawText.match(/NAV-[A-Z0-9-]+/i);
      if (match) {
        matchedOrderNumber = match[0].toUpperCase();
      }
    }

    const targetOrder = matchedOrderNumber ? await OrderService.getOrder(matchedOrderNumber) : null;

    if (!targetOrder) {
      return NextResponse.json(
        {
          error: 'Order Required',
          message: 'Webhook must reference a valid NAV-* order number matching a pending order.',
        },
        { status: 404 }
      );
    }

    // Strict exact amount verification against authoritative order total
    if (creditedPaise !== targetOrder.totalPaise) {
      await prisma.webhookEvent.upsert({
        where: { gatewayEventId: webhookEventKey },
        update: { status: 'FAILED', errorMessage: 'AMOUNT_MISMATCH', payload: body },
        create: {
          gateway: 'BHARATPE_UPI',
          gatewayEventId: webhookEventKey,
          eventType: 'UPI_CREDIT',
          status: 'FAILED',
          errorMessage: 'AMOUNT_MISMATCH',
          payload: body,
        },
      });
      await prisma.auditLog.create({
        data: {
          action: 'WEBHOOK_AMOUNT_MISMATCH',
          entity: 'Order',
          entityId: targetOrder.id,
          newValues: {
            orderNumber: targetOrder.orderNumber,
            expectedPaise: targetOrder.totalPaise,
            receivedPaise: creditedPaise,
            utr: digitsUtr,
          },
        },
      });
      return NextResponse.json(
        {
          error: 'Amount Mismatch',
          message: 'Credited amount does not match the order total.',
        },
        { status: 422 }
      );
    }

    // Idempotent check for already confirmed / out-of-order duplicate event
    if (
      targetOrder.status === 'PAYMENT_CONFIRMED' ||
      targetOrder.status === 'PROCESSING' ||
      targetOrder.paymentState === 'paid'
    ) {
      await prisma.webhookEvent.upsert({
        where: { gatewayEventId: webhookEventKey },
        update: { status: 'PROCESSED', processedAt: new Date(), payload: body },
        create: {
          gateway: 'BHARATPE_UPI',
          gatewayEventId: webhookEventKey,
          eventType: 'UPI_CREDIT',
          status: 'PROCESSED',
          processedAt: new Date(),
          payload: body,
        },
      });
      return NextResponse.json(
        {
          success: true,
          message: 'Order was already verified and confirmed.',
          matchedOrderNumber: targetOrder.orderNumber,
          status: 'PAYMENT_CONFIRMED',
          alreadyConfirmed: true,
        },
        { status: 200 }
      );
    }

    // Reject webhook attempt against cancelled / non-payable order without matching payment
    if (targetOrder.status === 'CANCELLED' && targetOrder.paymentState === 'failed') {
      return NextResponse.json(
        { error: 'Conflict', message: 'Order was already cancelled or rejected.' },
        { status: 409 }
      );
    }

    const validUtr = digitsUtr;

    // Section 2 rule: expired -> paid is NEVER automatic; move expired -> paid_late for admin approval + stock check.
    // amount_mismatch -> paid and paid_late -> paid ONLY via admin approval route.
    if (
      targetOrder.paymentState === 'expired' ||
      targetOrder.paymentState === 'paid_late' ||
      targetOrder.paymentState === 'amount_mismatch'
    ) {
      if (targetOrder.paymentState === 'expired') {
        assertPaymentLifecycleTransition('expired', 'paid_late');
        await prisma.$transaction(async (tx) => {
          await tx.order.update({
            where: { id: targetOrder.id },
            data: {
              paymentState: 'paid_late',
              status: 'AWAITING_PAYMENT_VERIFICATION',
              timerPausedAt: new Date(),
            },
          });
          await tx.payment.updateMany({
            where: { orderId: targetOrder.id },
            data: {
              claimedUtr: validUtr,
              status: 'AWAITING_VERIFICATION',
              verificationNotes: 'LATE_UTR_REVIEW: Credit arrived after 15m expiry; awaiting admin approval and stock check.',
            },
          });
          await tx.auditLog.create({
            data: {
              action: 'LATE_WEBHOOK_TO_PAID_LATE',
              entity: 'Order',
              entityId: targetOrder.id,
              newValues: {
                orderNumber: targetOrder.orderNumber,
                claimedUtr: validUtr,
                from: 'expired',
                to: 'paid_late',
              },
            },
          });
        });
      }

      await prisma.webhookEvent.upsert({
        where: { gatewayEventId: webhookEventKey },
        update: { status: 'PROCESSED', processedAt: new Date(), payload: body },
        create: {
          gateway: 'BHARATPE_UPI',
          gatewayEventId: webhookEventKey,
          eventType: 'UPI_CREDIT',
          status: 'PROCESSED',
          processedAt: new Date(),
          payload: body,
        },
      });

      return NextResponse.json(
        {
          success: true,
          requiresAdminApproval: true,
          matchedOrderNumber: targetOrder.orderNumber,
          paymentState: targetOrder.paymentState === 'expired' ? 'paid_late' : targetOrder.paymentState,
          message: 'Payment recorded for manual admin approval and inventory verification.',
        },
        { status: 200 }
      );
    }

    if (!targetOrder.payment?.claimedUtr || targetOrder.payment?.status === 'INITIATED') {
      await OrderService.submitCustomerUtr(targetOrder.orderNumber, validUtr);
    }

    // Atomically verify payment and reconcile inventory
    const verifiedOrder = await OrderService.verifyPayment(targetOrder.orderNumber, {
      verifiedTransactionId: validUtr,
      verifiedByUserId: 'SYSTEM_BANK_WEBHOOK',
      amountPaise: targetOrder.totalPaise,
      notes: 'Automated BharatPe / Bank SMS Webhook Credit',
    });

    await prisma.webhookEvent.upsert({
      where: {
        gatewayEventId: webhookEventKey,
      },
      update: { status: 'PROCESSED', processedAt: new Date(), payload: body },
      create: {
        gateway: 'BHARATPE_UPI',
        gatewayEventId: webhookEventKey,
        eventType: 'UPI_CREDIT',
        status: 'PROCESSED',
        processedAt: new Date(),
        payload: body,
      },
    });

    // 4. Dispatch Multi-Channel Notifications
    try {
      await NotificationService.sendOrderConfirmationNotifications(verifiedOrder);
    } catch (_notifErr) {
      // Non-blocking notification catch
    }

    return NextResponse.json(
      {
        success: true,
        matchedOrderNumber: verifiedOrder.orderNumber,
        status: 'PAYMENT_CONFIRMED',
        paymentStatus: 'VERIFIED',
        utr: cleanUtr,
        amountRupees: (verifiedOrder.totalPaise / 100).toFixed(2),
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Webhook credit processing failed.';
    return NextResponse.json(
      { error: 'Internal Server Error', message },
      { status: 500 }
    );
  }
}
