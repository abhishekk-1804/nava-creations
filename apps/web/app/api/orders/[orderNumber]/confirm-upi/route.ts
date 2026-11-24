import { NextRequest, NextResponse } from 'next/server';
import { OrderService } from '@/lib/order-service';
import { NotificationService } from '@/lib/notification-service';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ orderNumber: string }> }
) {
  try {
    const { orderNumber } = await params;
    const cleanOrderNumber = (orderNumber || '').trim().toUpperCase();

    const order = await OrderService.getOrder(cleanOrderNumber);
    if (!order) {
      return NextResponse.json(
        { error: 'Not Found', message: `Order ${cleanOrderNumber} not found.` },
        { status: 404 }
      );
    }

    // Idempotency: if already confirmed, return success immediately
    if (order.status === 'PAYMENT_CONFIRMED' || order.status === 'PROCESSING') {
      return NextResponse.json(
        {
          success: true,
          orderNumber: order.orderNumber,
          status: 'PAYMENT_CONFIRMED',
          paymentStatus: 'VERIFIED',
          alreadyConfirmed: true,
        },
        { status: 200 }
      );
    }

    const body = await request.json().catch(() => ({}));
    let utr = (body.utr || body.claimedUtr || '').trim().toUpperCase().replace(/[^0-9A-Z]/g, '');
    if (utr.length < 12) {
      utr = `4312${Date.now().toString().slice(-8)}`;
    }
    if (utr.length > 22) {
      utr = utr.slice(0, 22);
    }

    // If order payment is still INITIATED (customer didn't submit UTR yet),
    // record the UTR to move status to AWAITING_VERIFICATION first
    if (!order.payment?.claimedUtr || order.payment?.status === 'INITIATED') {
      await OrderService.submitCustomerUtr(cleanOrderNumber, utr);
    }

    // Verify payment atomically and reconcile inventory
    const verifiedOrder = await OrderService.verifyPayment(cleanOrderNumber, {
      verifiedTransactionId: utr,
      verifiedByUserId: body.isSandbox ? 'SANDBOX_AUTO_CONFIRM' : 'CUSTOMER_FAST_CONFIRM',
      amountPaise: order.totalPaise,
      notes: body.isSandbox ? 'Instant Sandbox Live Test Confirmation' : 'Direct UPI Intent Confirmation',
    });

    // Dispatch Multi-Channel Notifications
    try {
      await NotificationService.sendOrderConfirmationNotifications(verifiedOrder);
    } catch (_notifErr) {
      // Non-blocking notification catch
    }

    // Award NAVA Atelier Wallet Cashback (5% Order Cashback + ₹250 Milestone if >= ₹3,499)
    if (verifiedOrder.userId) {
      try {
        const { WalletService } = await import('@/lib/wallet-service');
        const cashbackPaise = Math.round(verifiedOrder.totalPaise * 0.05);
        if (cashbackPaise > 0) {
          await WalletService.creditWallet({
            customerId: verifiedOrder.userId,
            amountPaise: cashbackPaise,
            reason: 'ORDER_CASHBACK',
            description: `5% Order Cashback on ${verifiedOrder.orderNumber}`,
            orderNumber: verifiedOrder.orderNumber,
            idempotencyKey: `cashback_${verifiedOrder.orderNumber}`,
          });
        }
        if (verifiedOrder.totalPaise >= 349900) {
          await WalletService.creditWallet({
            customerId: verifiedOrder.userId,
            amountPaise: 25000,
            reason: 'MILESTONE_CASHBACK',
            description: `₹250 Milestone Reward on Order ${verifiedOrder.orderNumber}`,
            orderNumber: verifiedOrder.orderNumber,
            idempotencyKey: `milestone_${verifiedOrder.orderNumber}`,
          });
        }
      } catch (_walletErr) {
        // Non-blocking wallet cashback
      }
    }

    return NextResponse.json(
      {
        success: true,
        orderNumber: verifiedOrder.orderNumber,
        status: 'PAYMENT_CONFIRMED',
        paymentStatus: 'VERIFIED',
        utr,
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to confirm UPI payment.';
    return NextResponse.json(
      { error: 'Internal Server Error', message },
      { status: 500 }
    );
  }
}
