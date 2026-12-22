import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { prisma } from '@nava/db';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import { getHumanOrderStatus } from '@/lib/orders/fulfilment-rules';
import { OrderReissuePaymentButton } from '@/components/admin/order-reissue-payment-btn';
import {
  AdminOrderNotificationsCard,
  type QuickSendWhatsappLink,
} from '@/components/admin/admin-order-notifications-card';
import { NotificationService, type NotificationOrderPayload } from '@/lib/notification-service';
import { isOrderEligibleForOfficialReceipt } from '@/lib/order-document-service';
import type { PaymentInstructionSnapshot } from '@/lib/payment-config-service';

export const dynamic = 'force-dynamic';

export default async function AdminOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireAdminPageSession();
  const { id } = await params;

  const order = await prisma.order.findFirst({
    where: { OR: [{ id }, { orderNumber: id }] },
    include: {
      items: true,
      payments: { orderBy: { createdAt: 'desc' } },
      documents: { orderBy: { issuedAt: 'asc' } },
    },
  });

  if (!order) {
    notFound();
  }

  const auditLogs = await prisma.auditLog.findMany({
    where: { OR: [{ entityId: order.id }, { entityId: order.orderNumber }] },
    orderBy: { createdAt: 'desc' },
    take: 50,
    include: { user: { select: { name: true, email: true, role: true } } },
  });

  const addr = (order.shippingAddress || {}) as Record<string, string>;
  const awb = order.payments[0]?.courierAwb || '';
  const notifPayload: NotificationOrderPayload = {
    id: order.id,
    orderNumber: order.orderNumber,
    userId: order.userId,
    status: order.status,
    paymentState: order.paymentState,
    totalPaise: order.totalPaise,
    paymentMethod: order.paymentMethod,
    shippingAddress: {
      name: addr.name,
      phone: addr.phone,
      email: addr.email,
      city: addr.city,
      stateName: addr.stateName,
      postalCode: addr.postalCode,
    },
    items: order.items.map((item) => ({
      title: item.title,
      sku: item.sku,
      quantity: item.quantity,
      unitPricePaise: item.unitPricePaise,
      totalPaise: item.totalPaise,
    })),
    courierAwb: awb || null,
    courierName: awb ? 'BlueDart Express' : null,
    trackingNumber: awb || null,
    trackingUrl: awb ? `https://www.bluedart.com/tracking?awb=${encodeURIComponent(awb)}` : null,
    payment: {
      claimedUtr: order.payments[0]?.claimedUtr || null,
      verifiedTransactionId: order.payments[0]?.verifiedTransactionId || null,
      courierAwb: awb || null,
    },
    createdAt: order.createdAt,
  };

  const [notificationLogs, waReminder, waConfirmation, waShipping, waCancellation] =
    await Promise.all([
      NotificationService.getOrderNotificationLogs(order.orderNumber),
      NotificationService.buildManualWhatsappUrlForEvent(
        order.paymentState === 'under_review' ? 'PAYMENT_UTR_SUBMITTED' : 'ORDER_CREATED_UPI_PENDING',
        notifPayload
      ),
      NotificationService.buildManualWhatsappUrlForEvent(
        order.paymentMethod === 'COD' ? 'ORDER_CREATED_COD_CONFIRMED' : 'PAYMENT_VERIFIED_CONFIRMED',
        notifPayload
      ),
      NotificationService.buildManualWhatsappUrlForEvent('ORDER_DISPATCHED', notifPayload),
      NotificationService.buildManualWhatsappUrlForEvent('ORDER_CANCELLED', notifPayload),
    ]);

  const quickWhatsappLinks: QuickSendWhatsappLink[] = [
    { key: 'payment_reminder', label: 'WhatsApp: Payment Reminder', url: waReminder.url },
    { key: 'confirmation', label: 'WhatsApp: Order Confirmed', url: waConfirmation.url },
    { key: 'shipping', label: 'WhatsApp: Shipping / AWB', url: waShipping.url },
    { key: 'cancellation', label: 'WhatsApp: Cancellation', url: waCancellation.url },
  ];
  const canManageNotifications = ['SUPER_ADMIN', 'STORE_MANAGER', 'ORDER_OPERATOR'].includes(
    session.role
  );
  const canDownloadReceipt =
    order.documents.some(
      (d) => d.documentType === 'ORDER_RECEIPT' || d.documentType === 'TAX_INVOICE'
    ) ||
    isOrderEligibleForOfficialReceipt({
      status: order.status,
      paymentState: order.paymentState,
      paymentMethod: order.paymentMethod,
      payments: order.payments,
    });
  const docTypeLabel = (t: string) =>
    t === 'TAX_INVOICE' ? 'Tax Invoice' : t === 'CREDIT_NOTE' ? 'Credit Note' : 'Order Receipt';

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex items-center justify-between">
        <div>
          <Link href="/admin/orders" className="text-xs text-brand-maroon hover:underline">
            &larr; Back to Orders
          </Link>
          <h1 className="font-serif text-2xl font-medium text-stone-900 mt-1">
            Order {order.orderNumber}
          </h1>
          <p className="text-xs text-stone-500 mt-0.5">
            {getHumanOrderStatus(order.status, order.paymentState)} &middot; Placed{' '}
            {new Date(order.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canDownloadReceipt && (
            <a
              href={`/api/orders/${encodeURIComponent(order.orderNumber)}/invoice?format=pdf`}
              download
              data-testid="admin-download-receipt-pdf-btn"
              className="inline-flex items-center min-h-[44px] px-4 py-2 bg-brand-maroon hover:bg-brand-deepMaroon text-white rounded text-[13px] font-semibold"
            >
              Download Receipt (PDF)
            </a>
          )}
          {order.status !== 'CANCELLED' && (
            <a
              href={`/api/orders/${encodeURIComponent(order.orderNumber)}/invoice?format=pdf&type=gift`}
              download
              data-testid="admin-download-gift-slip-btn"
              className="inline-flex items-center min-h-[44px] px-4 py-2 border border-brand-sand bg-brand-cream hover:bg-brand-sand rounded text-[13px] font-semibold text-brand-maroon"
            >
              Download Gift Slip
            </a>
          )}
          <Link
            href={`/admin/orders/${order.id}/packing-slip`}
            className="inline-flex items-center min-h-[44px] px-4 py-2 border border-stone-300 rounded text-[13px] font-semibold text-stone-800 hover:bg-stone-50"
          >
            Print Packing Slip
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div className="bg-white rounded-xl border border-stone-200 p-4 space-y-1">
          <div className="font-semibold text-stone-900 mb-1">Shipping &amp; Recipient</div>
          <div>{addr.name}</div>
          <div>{addr.phone}</div>
          <div>{addr.addressLine1}</div>
          <div>
            {addr.city}, {addr.stateName} - {addr.postalCode}
          </div>
          {awb && (
            <div className="pt-2 font-mono text-stone-800">
              AWB: {awb}
            </div>
          )}
        </div>
        <div className="bg-white rounded-xl border border-stone-200 p-4 space-y-1">
          <div className="font-semibold text-stone-900 mb-1">Payment Summary</div>
          <div>Method: {order.paymentMethod}</div>
          <div>State: {order.paymentState}</div>
          <div>Total: Rs.{(order.totalPaise / 100).toFixed(2)}</div>
          {order.payments[0]?.codRemittanceStatus && (
            <div>COD Remittance: {order.payments[0].codRemittanceStatus}</div>
          )}
          <OrderReissuePaymentButton
            orderId={order.id}
            orderNumber={order.orderNumber}
            canReissue={
              ['SUPER_ADMIN', 'STORE_MANAGER'].includes(session.role) &&
              order.paymentState !== 'paid' &&
              !['CANCELLED', 'DELIVERED'].includes(order.status) &&
              order.paymentMethod !== 'COD'
            }
            currentSnapshotVpa={
              (order.paymentInstructionSnapshot as unknown as PaymentInstructionSnapshot | null)?.upiVpa || null
            }
            currentSnapshotVersion={
              (order.paymentInstructionSnapshot as unknown as PaymentInstructionSnapshot | null)?.versionNumber ?? null
            }
          />
        </div>
      </div>

      <div className="bg-white rounded-xl border border-stone-200 p-4">
        <h2 className="text-sm font-semibold text-stone-900 mb-3">Line Items</h2>
        <div className="divide-y divide-stone-100 text-xs">
          {order.items.map((item) => (
            <div key={item.id} className="py-2 flex justify-between">
              <span>
                {item.title} ({item.sku}) &times; {item.quantity}
              </span>
              <span className="font-medium">Rs.{(item.totalPaise / 100).toFixed(2)}</span>
            </div>
          ))}
        </div>
      </div>

      {order.documents.length > 0 && (
        <div className="bg-white rounded-xl border border-stone-200 p-4" data-testid="admin-issued-documents-card">
          <h2 className="text-sm font-semibold text-stone-900 mb-3">
            Issued Documents ({order.documents.length})
          </h2>
          <div className="space-y-2 text-[13px]">
            {order.documents.map((doc) => {
              const pdfHref =
                doc.documentType === 'CREDIT_NOTE'
                  ? `/api/orders/${encodeURIComponent(order.orderNumber)}/invoice?format=pdf&type=credit-note&docId=${encodeURIComponent(doc.id)}`
                  : `/api/orders/${encodeURIComponent(order.orderNumber)}/invoice?format=pdf`;
              return (
                <div
                  key={doc.id}
                  className="p-3 bg-stone-50 rounded border border-stone-200 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <span className="font-semibold text-stone-900">{docTypeLabel(doc.documentType)}</span>
                    <span className="font-mono text-stone-700 ml-2">{doc.documentNumber}</span>
                    {doc.reason && (
                      <span className="block text-[13px] text-stone-600 mt-0.5">{doc.reason}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-stone-600">
                      {new Date(doc.issuedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
                    </span>
                    <a
                      href={pdfHref}
                      download
                      className="inline-flex items-center min-h-[44px] px-3 py-1.5 border border-stone-300 bg-white rounded text-[13px] font-medium text-brand-maroon hover:bg-brand-cream"
                    >
                      Download PDF
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <AdminOrderNotificationsCard
        orderId={order.id}
        orderNumber={order.orderNumber}
        customerEmail={addr.email || null}
        customerPhone={addr.phone || null}
        canManageNotifications={canManageNotifications}
        initialLogs={notificationLogs}
        quickWhatsappLinks={quickWhatsappLinks}
      />

      <div className="bg-white rounded-xl border border-stone-200 p-4" data-testid="order-audit-trail">
        <h2 className="text-sm font-semibold text-stone-900 mb-3">Order Audit Trail ({auditLogs.length})</h2>
        {auditLogs.length === 0 ? (
          <p className="text-xs text-stone-500">No audit entries recorded yet.</p>
        ) : (
          <div className="space-y-2 text-xs">
            {auditLogs.map((log) => (
              <div key={log.id} className="p-2.5 bg-stone-50 rounded border border-stone-200 flex justify-between gap-4">
                <div>
                  <span className="font-semibold text-stone-900">{log.action}</span>
                  <span className="text-stone-500 ml-2">
                    by {log.user?.email || 'System'}
                  </span>
                </div>
                <span className="text-stone-500">
                  {new Date(log.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
