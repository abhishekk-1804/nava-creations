import React from 'react';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import { OrderService } from '@/lib/order-service';
import { AdminPaymentQueueClient } from '@/components/admin/admin-payment-queue-client';

export const dynamic = 'force-dynamic';

export default async function AdminPaymentsQueuePage() {
  await requireAdminPageSession();
  const result = await OrderService.listOrders({
    paymentState: 'under_review',
    limit: 100,
  });

  const serializableOrders = JSON.parse(
    JSON.stringify(result.items.map((item) => OrderService.sanitizeOrder(item)))
  );

  return <AdminPaymentQueueClient initialOrders={serializableOrders} />;
}
