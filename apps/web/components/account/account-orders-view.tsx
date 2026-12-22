'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { SafeImage } from '@/components/safe-image';
import { useCart } from '@/lib/cart-context';
import { buildWhatsAppLink } from '@/lib/config';
import { WhatsAppIcon, TruckIcon, ShoppingBagIcon, CheckIcon } from '@/components/icons';

interface CustomerOrderItem {
  id: string;
  productId?: string | null;
  variantId: string;
  size?: string | null;
  title: string;
  variantTitle?: string | null;
  sku: string;
  quantity: number;
  unitPricePaise: number;
  totalPricePaise: number;
  availableStock?: number;
  imageUrl?: string | null;
  productSlug?: string | null;
}

interface CustomerOrder {
  id: string;
  orderNumber: string;
  status: string;
  paymentState: string;
  paymentMethod: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  totalPaise: number;
  courierAwb?: string | null;
  trackingUrl?: string | null;
  invoiceAvailable?: boolean;
  documentNumber?: string | null;
  documentType?: string | null;
  hasCreditNote?: boolean;
  giftWrap?: boolean;
  giftMessage?: string | null;
  hidePriceOnPackingSlip?: boolean;
  createdAt: string;
  items: CustomerOrderItem[];
}

type OrderFilter = 'ALL' | 'ACTIVE' | 'DELIVERED' | 'CANCELLED';

const TIMELINE_STEPS = [
  'Order Placed',
  'Payment Verified',
  'Handcrafted & Packed',
  'Shipped',
  'Delivered',
] as const;

function computeTimelineIndex(order: CustomerOrder): number {
  const st = String(order.status || '').toUpperCase();
  const ps = String(order.paymentState || '').toLowerCase();
  if (st === 'DELIVERED' || st === 'CLOSED') return 4;
  if (st === 'SHIPPED' || st === 'OUT_FOR_DELIVERY') return 3;
  if (st === 'PROCESSING') return 2;
  if (ps === 'paid' || st === 'PAYMENT_CONFIRMED' || order.paymentMethod === 'COD') return 1;
  return 0;
}

function formatIst(iso: string): string {
  return `${new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })} IST`;
}

export function AccountOrdersView() {
  const { addItem, openDrawer, formatPrice } = useCart();
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<OrderFilter>('ALL');
  const [reorderFeedback, setReorderFeedback] = useState<{
    orderNumber: string;
    message: string;
    tone: 'ok' | 'warn';
  } | null>(null);
  const [invoiceModal, setInvoiceModal] = useState<{
    orderNumber: string;
    invoice: Record<string, any>;
  } | null>(null);

  useEffect(() => {
    fetch('/api/customer/orders', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { orders: [] }))
      .then((data) => {
        setOrders(Array.isArray(data.orders) ? data.orders : []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const filteredOrders = orders.filter((o) => {
    const st = String(o.status || '').toUpperCase();
    if (filter === 'DELIVERED') return st === 'DELIVERED' || st === 'CLOSED';
    if (filter === 'CANCELLED') return st === 'CANCELLED' || st === 'RTO_DELIVERED';
    if (filter === 'ACTIVE') {
      return !['DELIVERED', 'CLOSED', 'CANCELLED', 'RTO_DELIVERED'].includes(st);
    }
    return true;
  });

  const handleReorderPreservingSize = (order: CustomerOrder) => {
    const added: string[] = [];
    const unavailable: string[] = [];

    for (const item of order.items) {
      const stock = item.availableStock ?? 0;
      if (!item.productId || !item.variantId || stock <= 0) {
        unavailable.push(`${item.title}${item.size ? ` (Size ${item.size})` : ''}`);
        continue;
      }
      addItem(
        {
          productId: item.productId,
          variantId: item.variantId,
          name: item.title,
          size: item.size || null,
          sku: item.sku,
          pricePaise: item.unitPricePaise,
          compareAtPricePaise: null,
          imageUrl: item.imageUrl || null,
          quantity: Math.min(item.quantity, stock),
          maxStock: stock,
        },
        false
      );
      added.push(`${item.title}${item.size ? ` (${item.size})` : ''}`);
    }

    if (added.length > 0 && unavailable.length === 0) {
      setReorderFeedback({
        orderNumber: order.orderNumber,
        message: `Added ${added.join(', ')} to your bag in your exact original bangle size.`,
        tone: 'ok',
      });
      openDrawer();
    } else if (added.length > 0) {
      setReorderFeedback({
        orderNumber: order.orderNumber,
        message: `Added available items (${added.join(', ')}). Unavailable in original size: ${unavailable.join(', ')}.`,
        tone: 'warn',
      });
      openDrawer();
    } else {
      setReorderFeedback({
        orderNumber: order.orderNumber,
        message: `Your original ordered size is currently unavailable or out of stock (${unavailable.join(', ')}). Please visit the product page to pick another size manually.`,
        tone: 'warn',
      });
    }
  };

  const handleViewInvoice = async (orderNumber: string) => {
    const res = await fetch(`/api/orders/${encodeURIComponent(orderNumber)}/invoice`);
    if (res.ok) {
      const data = await res.json();
      if (data.invoice) {
        setInvoiceModal({ orderNumber, invoice: data.invoice });
      }
    }
  };

  return (
    <div className="space-y-6" data-testid="account-orders-page">
      <div className="bg-white rounded-2xl border border-brand-sand p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-2xl font-medium text-stone-900">My Orders</h1>
          <p className="text-[13px] text-stone-600 mt-0.5">
            Track Bengaluru studio verification, handcrafted packing, courier AWB, invoices, and instant reorder.
          </p>
        </div>
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter orders">
          {(['ALL', 'ACTIVE', 'DELIVERED', 'CANCELLED'] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              data-testid={`orders-filter-${key.toLowerCase()}`}
              className={`min-h-[44px] px-4 py-2 rounded-xl text-[13px] font-medium border transition-colors ${
                filter === key
                  ? 'bg-brand-maroon text-white border-brand-maroon'
                  : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-white'
              }`}
            >
              {key === 'ALL' ? 'All' : key.charAt(0) + key.slice(1).toLowerCase()}
            </button>
          ))}
        </div>
      </div>

      {reorderFeedback && (
        <div
          data-testid="reorder-feedback-banner"
          className={`p-4 rounded-xl border text-[13px] ${
            reorderFeedback.tone === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          {reorderFeedback.message}
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-brand-sand p-8 text-center text-[13px] text-stone-500">
          Loading your orders...
        </div>
      ) : filteredOrders.length === 0 ? (
        <div className="bg-white rounded-2xl border border-brand-sand p-8 text-center space-y-3">
          <ShoppingBagIcon className="w-8 h-8 text-stone-300 mx-auto" />
          <p className="text-[13px] text-stone-600">No orders found in this view.</p>
          <Link
            href="/shop"
            className="inline-flex min-h-[44px] items-center px-5 py-2.5 bg-brand-maroon text-white rounded-xl text-[13px] font-medium hover:bg-brand-deepMaroon"
          >
            Browse Bangles &amp; Sets
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredOrders.map((order) => {
            const isCancelled = order.status === 'CANCELLED' || order.status === 'RTO_DELIVERED';
            const needsPaymentAction =
              order.paymentMethod !== 'COD' &&
              order.paymentState !== 'paid' &&
              !isCancelled &&
              order.status !== 'DELIVERED';
            const timelineIdx = computeTimelineIndex(order);

            return (
              <div
                key={order.id}
                data-testid={`account-order-card-${order.orderNumber}`}
                className="bg-white rounded-2xl border border-brand-sand shadow-xs overflow-hidden"
              >
                <div className="px-5 py-4 bg-brand-cream/40 border-b border-brand-sand/70 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-sm text-brand-maroon">
                        {order.orderNumber}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-white border border-stone-200 text-stone-800">
                        {isCancelled ? 'Cancelled' : TIMELINE_STEPS[timelineIdx]}
                      </span>
                    </div>
                    <span className="text-xs text-stone-500 block mt-0.5">
                      Placed {formatIst(order.createdAt)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="font-serif text-lg font-semibold text-stone-900">
                      {formatPrice(order.totalPaise)}
                    </span>
                    <span className="text-xs text-stone-500 block">
                      {order.paymentMethod === 'COD' ? 'Cash on Delivery' : 'UPI Payment'}
                    </span>
                  </div>
                </div>

                <div className="p-5 space-y-4">
                  {/* Real Backend Timeline */}
                  {!isCancelled && (
                    <div className="grid grid-cols-5 gap-1.5 text-center text-[11px]" aria-label="Order progress">
                      {TIMELINE_STEPS.map((label, idx) => {
                        const reached = idx <= timelineIdx;
                        return (
                          <div key={label} className="space-y-1">
                            <div
                              className={`h-1.5 rounded-full ${
                                reached ? 'bg-brand-maroon' : 'bg-stone-200'
                              }`}
                            />
                            <span className={reached ? 'text-brand-maroon font-semibold' : 'text-stone-400'}>
                              {label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Line Items */}
                  <div className="divide-y divide-stone-100">
                    {order.items.map((item) => (
                      <div key={item.id} className="py-2.5 flex items-center gap-3.5">
                        <div className="w-14 h-14 rounded-lg bg-stone-100 border border-stone-200 overflow-hidden flex-shrink-0">
                          <SafeImage
                            src={item.imageUrl || '/branding/nava-product-placeholder.jpg'}
                            alt={item.title}
                            width={56}
                            height={56}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <Link
                            href={item.productSlug ? `/products/${item.productSlug}` : '/shop'}
                            className="text-[13px] font-medium text-stone-900 hover:text-brand-maroon truncate block"
                          >
                            {item.title}
                          </Link>
                          <div className="text-xs text-stone-600 flex flex-wrap gap-2 mt-0.5">
                            {item.size && (
                              <span
                                data-testid={`order-item-size-${item.id}`}
                                className="px-2 py-0.5 rounded bg-brand-cream border border-brand-sand text-brand-maroon font-medium"
                              >
                                Size {item.size}
                              </span>
                            )}
                            <span>Qty: {item.quantity}</span>
                          </div>
                        </div>
                        <div className="text-[13px] font-semibold text-stone-900">
                          {formatPrice(item.totalPricePaise)}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* AWB Tracking Bar */}
                  {order.courierAwb && (
                    <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 flex flex-wrap items-center justify-between gap-2 text-xs text-blue-900">
                      <span className="flex items-center gap-2">
                        <TruckIcon className="w-4 h-4" />
                        Courier AWB: <strong className="font-mono">{order.courierAwb}</strong>
                      </span>
                      {order.trackingUrl && (
                        <a
                          href={order.trackingUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold underline"
                        >
                          Open Courier Tracking &rarr;
                        </a>
                      )}
                    </div>
                  )}

                  {/* Actions */}
                  <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-stone-100">
                    <Link
                      href={`/orders/${order.orderNumber}`}
                      data-testid={`account-order-view-${order.orderNumber}`}
                      className="min-h-[44px] inline-flex items-center px-4 py-2 rounded-xl bg-brand-maroon text-white text-[13px] font-medium hover:bg-brand-deepMaroon"
                    >
                      {needsPaymentAction ? 'Complete Payment / Submit UTR' : 'View Order Details'}
                    </Link>

                    <button
                      type="button"
                      onClick={() => handleReorderPreservingSize(order)}
                      data-testid={`reorder-btn-${order.orderNumber}`}
                      className="min-h-[44px] inline-flex items-center px-4 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-stone-900 text-[13px] font-medium"
                    >
                      Reorder in Same Size
                    </button>

                    {order.invoiceAvailable && (
                      <>
                        <a
                          href={`/api/orders/${encodeURIComponent(order.orderNumber)}/invoice?format=pdf`}
                          download
                          data-testid={`download-receipt-pdf-btn-${order.orderNumber}`}
                          className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-brand-sand bg-brand-cream hover:bg-brand-sand text-brand-maroon text-[13px] font-medium"
                        >
                          <CheckIcon className="w-4 h-4 text-emerald-700" />
                          <span>Download Receipt (PDF)</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => handleViewInvoice(order.orderNumber)}
                          data-testid={`invoice-btn-${order.orderNumber}`}
                          className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-stone-800 text-[13px] font-medium"
                        >
                          <span>View Receipt</span>
                        </button>
                      </>
                    )}

                    {(order.giftWrap || order.giftMessage || order.hidePriceOnPackingSlip) && !isCancelled && (
                      <a
                        href={`/api/orders/${encodeURIComponent(order.orderNumber)}/invoice?format=pdf&type=gift`}
                        download
                        data-testid={`download-gift-slip-pdf-btn-${order.orderNumber}`}
                        className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-brand-sand bg-white hover:bg-brand-cream text-brand-maroon text-[13px] font-medium"
                      >
                        <span>Download Gift Slip</span>
                      </a>
                    )}

                    <a
                      href={buildWhatsAppLink(`Namaste NAVA CREATIONS, I need help with Order ${order.orderNumber}.`)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-[13px] font-medium"
                    >
                      <WhatsAppIcon className="w-4 h-4" />
                      <span>WhatsApp Support</span>
                    </a>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {invoiceModal && (
        <div
          data-testid="account-invoice-modal"
          className="fixed inset-0 z-50 bg-stone-950/60 flex items-center justify-center p-4"
          onClick={() => setInvoiceModal(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-3 border border-brand-sand shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-stone-200 pb-2">
              <h3 className="font-serif text-lg font-medium text-stone-900">
                Receipt &bull; {invoiceModal.orderNumber}
              </h3>
              <button
                type="button"
                onClick={() => setInvoiceModal(null)}
                className="min-h-[40px] px-3 text-xs font-semibold text-stone-600 hover:text-stone-900"
              >
                Close
              </button>
            </div>
            <div className="text-[13px] text-stone-700 space-y-1.5">
              <div>Status: {invoiceModal.invoice.gstNote}</div>
              <div>Recipient: {invoiceModal.invoice.shippingAddress?.name || 'Patron'}</div>
              <div>Total Paid: {formatPrice(invoiceModal.invoice.totalPaise || 0)}</div>
              {invoiceModal.invoice.maskedPaymentRef && (
                <div>Payment Ref: {invoiceModal.invoice.maskedPaymentRef}</div>
              )}
            </div>
            <div className="flex flex-col gap-2">
              <a
                href={`/api/orders/${encodeURIComponent(invoiceModal.orderNumber)}/invoice?format=pdf`}
                download
                className="w-full min-h-[44px] inline-flex items-center justify-center py-2.5 bg-brand-maroon text-white rounded-xl text-[13px] font-semibold hover:bg-brand-deepMaroon"
              >
                Download Receipt (PDF)
              </a>
              <button
                type="button"
                onClick={() => window.print()}
                className="w-full min-h-[44px] py-2.5 border border-stone-300 text-stone-800 rounded-xl text-[13px] font-medium hover:bg-stone-50"
              >
                Print Summary
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
