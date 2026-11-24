import { NextRequest, NextResponse } from 'next/server';
import { OrderService } from '@/lib/order-service';
import { NotificationService } from '@/lib/notification-service';
import { compareIndianPhones } from '@/lib/format-utils';

function maskEmail(email?: string | null): string {
  if (!email || typeof email !== 'string') return '';
  const clean = email.trim();
  const atIndex = clean.indexOf('@');
  if (atIndex <= 1) return clean ? `${clean[0]}***@***` : '';
  const username = clean.slice(0, atIndex);
  const domain = clean.slice(atIndex);
  const visible = username.slice(0, 1);
  return `${visible}***${domain}`;
}

function maskPhone(phone?: string | null): string {
  if (!phone || typeof phone !== 'string') return '';
  const clean = phone.replace(/[\s\-\(\)]/g, '');
  if (clean.length <= 4) return '******';
  const last4 = clean.slice(-4);
  return `******${last4}`;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const orderNumber = (body.orderNumber || '').trim().toUpperCase();
    const identifier = (body.identifier || '').trim();

    if (!orderNumber || !identifier) {
      return NextResponse.json(
        { error: 'Bad Request', message: 'Order Number and verification contact (Phone or Email) are required.' },
        { status: 400 }
      );
    }

    const order = await OrderService.getOrder(orderNumber);
    if (!order) {
      return NextResponse.json(
        { error: 'Not Found', message: `Order ${orderNumber} does not exist.` },
        { status: 404 }
      );
    }

    // SECURITY CHECK: Verify identifier matches order phone or email
    const orderPhone = order.shippingAddress?.phone || '';
    const orderEmail = order.shippingAddress?.email || '';

    const isPhoneMatch = Boolean(orderPhone && compareIndianPhones(identifier, orderPhone));

    const inputEmail = identifier.toLowerCase().trim();
    const isEmailMatch = inputEmail.includes('@') && inputEmail === orderEmail.toLowerCase().trim();

    if (!isPhoneMatch && !isEmailMatch) {
      return NextResponse.json(
        {
          error: 'Forbidden',
          message: 'Contact verification failed. Please enter the mobile number or email associated with this order.',
        },
        { status: 403 }
      );
    }

    // Determine 5-stage shipment progress index (1 to 5)
    // Stage 1: Order & Payment Confirmed
    // Stage 2: Artisan Craft & QC
    // Stage 3: Packed in Keepsake Box
    // Stage 4: Dispatched via Courier + AWB
    // Stage 5: Delivered
    let currentStage = 1;
    if (order.status === 'DELIVERED') {
      currentStage = 5;
    } else if (order.status === 'SHIPPED' || order.status === 'OUT_FOR_DELIVERY') {
      currentStage = 4;
    } else if (order.status === 'PROCESSING') {
      currentStage = 2;
    } else if (order.status === 'PAYMENT_CONFIRMED') {
      currentStage = 1;
    } else {
      currentStage = 0; // Unpaid / Pending
    }

    const notifications = await NotificationService.getOrderNotificationLogs(order.orderNumber);

    const courierAwb = order.courierAwb || order.payment?.courierAwb || null;
    const courierName = order.courierName || (courierAwb ? 'BlueDart Express' : null);
    const trackingUrl = order.trackingUrl || (courierAwb ? `https://www.bluedart.com/tracking?awb=${courierAwb}` : null);
    const totalFormatted = `₹${((order.totalPaise || 0) / 100).toLocaleString('en-IN')}`;

    const customerName = order.shippingAddress?.name || order.billingAddress?.name || 'Valued Patron';
    const rawPhone = order.shippingAddress?.phone || order.billingAddress?.phone || (isPhoneMatch ? identifier : null);
    const rawEmail = order.shippingAddress?.email || (isEmailMatch ? identifier : null);
    const customerPhone = maskPhone(rawPhone);
    const customerEmail = maskEmail(rawEmail);

    return NextResponse.json(
      {
        success: true,
        order: {
          id: order.id,
          orderNumber: order.orderNumber,
          customerName,
          customerEmail,
          customerPhone,
          status: order.status,
          totalPaise: order.totalPaise,
          totalFormatted,
          subtotalPaise: order.subtotalPaise,
          shippingPaise: order.shippingPaise,
          discountPaise: order.discountPaise,
          paymentMethod: order.paymentMethod,
          createdAt: order.createdAt instanceof Date ? order.createdAt.toISOString() : order.createdAt,
          items: order.items,
          shippingAddress: order.shippingAddress,
          payment: order.payment
            ? {
                status: order.payment.status,
                claimedUtr: order.payment.claimedUtr,
                verifiedTransactionId: order.payment.verifiedTransactionId,
                courierAwb,
                verifiedAt: order.payment.verifiedAt instanceof Date ? order.payment.verifiedAt.toISOString() : order.payment.verifiedAt,
              }
            : null,
          currentStage,
          courierName,
          trackingNumber: courierAwb,
          trackingUrl,
          notifications,
        },
        notifications,
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Lookup failed.';
    return NextResponse.json(
      { error: 'Internal Server Error', message },
      { status: 500 }
    );
  }
}
