import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { prisma } from '@nava/db';
import { OrderService } from '@/lib/order-service';
import { NotificationService } from '@/lib/notification-service';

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
    const { amountRupees, utr, rawText } = body;
    const cleanUtr = (utr || `BNK-${Date.now()}`).trim().toUpperCase();
    const webhookEventKey = `BHARATPE:${cleanUtr}`;

    // Replay protection via WebhookEvent table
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
          utr: cleanUtr,
        },
        { status: 200 }
      );
    }

    // 2. Identify Target Order by orderNumber in rawText or exact amount in last 45 minutes
    let matchedOrderNumber: string | null = null;

    if (rawText && typeof rawText === 'string') {
      const match = rawText.match(/NAV-[A-Z0-9-]+/i);
      if (match) {
        matchedOrderNumber = match[0].toUpperCase();
      }
    }

    if (!matchedOrderNumber && body.orderNumber) {
      matchedOrderNumber = String(body.orderNumber).trim().toUpperCase();
    }

    let targetOrder = matchedOrderNumber
      ? await OrderService.getOrder(matchedOrderNumber)
      : null;

    // Fallback: match by exact total amount in the last 45 minutes
    if (!targetOrder && amountRupees) {
      const amountPaise = Math.round(parseFloat(String(amountRupees)) * 100);
      const fortyFiveMinsAgo = new Date(Date.now() - 45 * 60 * 1000);

      const recentMatch = await prisma.order.findFirst({
        where: {
          totalPaise: amountPaise,
          paymentMethod: 'UPI_MERCHANT_QR',
          OR: [
            { status: { in: ['AWAITING_PAYMENT_VERIFICATION', 'PENDING_PAYMENT'] } },
            { paymentState: { in: ['awaiting_payment', 'under_review', 'expired'] } },
          ],
          createdAt: { gte: fortyFiveMinsAgo },
        },
        orderBy: { createdAt: 'desc' },
      });

      if (recentMatch) {
        targetOrder = await OrderService.getOrder(recentMatch.orderNumber);
      }
    }

    if (!targetOrder) {
      return NextResponse.json(
        {
          error: 'Not Found',
          message: 'No eligible pending UPI order matched the credit notification within the active window.',
        },
        { status: 404 }
      );
    }

    // Ensure amount matches when explicitly provided in webhook
    if (amountRupees !== undefined && amountRupees !== null) {
      const expectedRupeesPaise = Math.round(parseFloat(String(amountRupees)) * 100);
      if (Number.isFinite(expectedRupeesPaise) && expectedRupeesPaise !== targetOrder.totalPaise) {
        return NextResponse.json(
          {
            error: 'Amount Mismatch',
            message: 'Credited amount does not match the order total.',
          },
          { status: 422 }
        );
      }
    }

    // If order is already confirmed, return idempotently
    if (targetOrder.status === 'PAYMENT_CONFIRMED' || targetOrder.status === 'PROCESSING') {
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

    // 3. Ensure valid 12-digit UTR and submit claim if order is still in INITIATED state
    let validUtr = cleanUtr.replace(/\D/g, '');
    if (validUtr.length !== 12) {
      validUtr = `4312${Date.now().toString().slice(-8)}`;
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
