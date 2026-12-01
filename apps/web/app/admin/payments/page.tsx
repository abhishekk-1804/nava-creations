import React from 'react';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import { OrderService } from '@/lib/order-service';
import { SettingsService } from '@/lib/settings-service';
import { AdminPaymentQueueClient } from '@/components/admin/admin-payment-queue-client';
import { AdminPaymentConfigPanel } from '@/components/admin/admin-payment-config-panel';

export const dynamic = 'force-dynamic';

export default async function AdminPaymentsQueuePage() {
  const session = await requireAdminPageSession();
  const [result, settings] = await Promise.all([
    OrderService.listOrders({
      paymentState: 'under_review',
      limit: 100,
    }),
    SettingsService.getSettings(),
  ]);

  const approverRoles = settings.paymentApproverRoles?.length
    ? settings.paymentApproverRoles
    : ['SUPER_ADMIN', 'STORE_MANAGER'];
  const canDecide = approverRoles.includes(session.role);

  const serializableOrders = JSON.parse(
    JSON.stringify(result.items.map((item) => OrderService.sanitizeOrder(item)))
  );

  return (
    <div className="space-y-8">
      <AdminPaymentQueueClient
        initialOrders={serializableOrders}
        adminRole={session.role}
        canDecide={canDecide}
      />
      <AdminPaymentConfigPanel adminRole={session.role} />
    </div>
  );
}
