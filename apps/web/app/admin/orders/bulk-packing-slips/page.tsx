import React from 'react';
import { prisma } from '@nava/db';
import { requireAdminPageSession } from '@/lib/admin-page-guard';

export const dynamic = 'force-dynamic';

export default async function BulkPackingSlipsPage({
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
          include: { items: true },
          orderBy: { createdAt: 'desc' },
        })
      : [];

  return (
    <div className="space-y-8 p-6 max-w-3xl mx-auto">
      <div className="print:hidden flex items-center justify-between border-b border-stone-200 pb-4">
        <h1 className="font-serif text-xl font-medium text-stone-900">
          Bulk Packing Slips ({orders.length})
        </h1>
      </div>
      {orders.map((order) => {
        const hidePrices = order.hidePriceOnPackingSlip || order.giftWrap;
        const addr = (order.shippingAddress || {}) as Record<string, string>;
        return (
          <div
            key={order.id}
            data-testid={`bulk-slip-${order.orderNumber}`}
            className="border border-stone-300 rounded-xl p-6 space-y-4 break-after-page bg-white"
          >
            <div className="flex justify-between items-start border-b border-stone-200 pb-3">
              <div>
                <div className="font-serif text-lg font-bold text-stone-900">NAVA CREATIONS</div>
                <div className="text-xs text-stone-500">Bengaluru Handcrafted Jewellery</div>
              </div>
              <div className="text-right text-xs">
                <div className="font-mono font-bold">{order.orderNumber}</div>
                {hidePrices && (
                  <span className="inline-block mt-1 px-2 py-0.5 bg-amber-100 text-amber-900 rounded font-semibold">
                    Gift Order — Prices Hidden
                  </span>
                )}
              </div>
            </div>
            <div className="text-xs space-y-0.5">
              <div className="font-semibold">Ship To: {addr.name}</div>
              <div>{addr.addressLine1}</div>
              <div>
                {addr.city}, {addr.stateName} - {addr.postalCode}
              </div>
              <div>Phone: {addr.phone}</div>
            </div>
            {order.giftMessage && (
              <div className="p-3 bg-stone-50 border border-stone-200 rounded text-xs italic">
                Gift Note: &ldquo;{order.giftMessage}&rdquo;
              </div>
            )}
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-stone-200 text-left">
                  <th className="py-1.5">Item</th>
                  <th className="py-1.5">SKU</th>
                  <th className="py-1.5 text-right">Qty</th>
                  {!hidePrices && <th className="py-1.5 text-right">Amount</th>}
                </tr>
              </thead>
              <tbody>
                {order.items.map((item) => (
                  <tr key={item.id} className="border-b border-stone-100">
                    <td className="py-1.5">{item.title}</td>
                    <td className="py-1.5 font-mono">{item.sku}</td>
                    <td className="py-1.5 text-right">{item.quantity}</td>
                    {!hidePrices && (
                      <td className="py-1.5 text-right">Rs.{(item.totalPaise / 100).toFixed(2)}</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            {!hidePrices && (
              <div className="text-right text-xs font-bold pt-2">
                Total: Rs.{(order.totalPaise / 100).toFixed(2)}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
