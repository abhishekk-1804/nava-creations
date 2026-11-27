import React from 'react';
import { prisma } from '@nava/db';
import { requireAdminPageSession } from '@/lib/admin-page-guard';

export const dynamic = 'force-dynamic';

export default async function BulkShippingLabelsPage({
  searchParams,
}: {
  searchParams: Promise<{ ids?: string }>;
}) {
  await requireAdminPageSession();
  const sp = await searchParams;
  const ids = (sp.ids || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 50);

  const orders =
    ids.length > 0
      ? await prisma.order.findMany({
          where: { id: { in: ids } },
          include: { payments: { orderBy: { createdAt: 'desc' }, take: 1 } },
          orderBy: { createdAt: 'desc' },
        })
      : [];

  return (
    <div className="space-y-6 p-6 max-w-3xl mx-auto">
      <div className="print:hidden border-b border-stone-200 pb-4">
        <h1 className="font-serif text-xl font-medium text-stone-900">
          Printable Shipping Labels ({orders.length})
        </h1>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {orders.map((order) => {
          const addr = (order.shippingAddress || {}) as Record<string, string>;
          const awb = order.payments[0]?.courierAwb;
          return (
            <div
              key={order.id}
              data-testid={`shipping-label-${order.orderNumber}`}
              className="border-2 border-stone-900 rounded-lg p-5 bg-white space-y-3 text-xs"
            >
              <div className="flex justify-between items-center border-b border-stone-300 pb-2">
                <span className="font-bold uppercase tracking-wider">NAVA CREATIONS</span>
                <span className="px-2 py-0.5 bg-stone-900 text-white font-bold rounded">
                  {order.paymentMethod === 'COD'
                    ? `COD Rs.${(order.totalPaise / 100).toFixed(0)}`
                    : 'PREPAID'}
                </span>
              </div>
              <div className="space-y-0.5">
                <div className="text-[10px] uppercase text-stone-500">Deliver To</div>
                <div className="font-bold text-sm">{addr.name}</div>
                <div>{addr.addressLine1}</div>
                <div>
                  {addr.city}, {addr.stateName}
                </div>
                <div className="font-bold text-sm">PIN: {addr.postalCode}</div>
                <div>Ph: {addr.phone}</div>
              </div>
              <div className="pt-2 border-t border-stone-200 flex justify-between font-mono text-[11px]">
                <span>ORD: {order.orderNumber}</span>
                <span>AWB: {awb || 'PENDING'}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
