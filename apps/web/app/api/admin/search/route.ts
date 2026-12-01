import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { normalizeIndianPhone } from '@/lib/format-utils';

const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 60;
const searchRateMap = new Map<string, { count: number; resetAt: number }>();

function checkAdminSearchRateLimit(userId: string): boolean {
  const now = Date.now();
  const entry = searchRateMap.get(userId);
  if (!entry || entry.resetAt <= now) {
    searchRateMap.set(userId, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (entry.count >= RATE_LIMIT_MAX) {
    return false;
  }
  entry.count += 1;
  return true;
}

export async function GET(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (!checkAdminSearchRateLimit(session.userId)) {
    return NextResponse.json(
      { error: 'Too many search requests. Please wait a moment.' },
      { status: 429, headers: { 'Retry-After': '60' } }
    );
  }

  const rawQ = (request.nextUrl.searchParams.get('q') || '').trim();
  if (rawQ.length < 2) {
    return NextResponse.json({
      orders: [],
      enquiries: [],
      customers: [],
      products: [],
    });
  }

  const normalizedDigits = normalizeIndianPhone(rawQ);
  const rawDigits = rawQ.replace(/\D/g, '');
  const phoneTokens = Array.from(
    new Set([rawQ, normalizedDigits, rawDigits].filter((s) => s.length >= 4))
  );

  const canSeeOrdersAndEnquiries = session.role !== 'CATALOG_EDITOR';
  const canSeeCustomers = ['SUPER_ADMIN', 'STORE_MANAGER', 'SUPPORT_AGENT'].includes(session.role);

  const [orders, enquiries, customers, products] = await Promise.all([
    canSeeOrdersAndEnquiries
      ? prisma.order
          .findMany({
            where: {
              OR: [
                { orderNumber: { contains: rawQ, mode: 'insensitive' } },
                ...phoneTokens.map((tok) => ({
                  shippingAddress: { path: ['phone'], string_contains: tok },
                })),
                { shippingAddress: { path: ['name'], string_contains: rawQ } },
              ],
            },
            orderBy: { createdAt: 'desc' },
            take: 5,
            select: {
              id: true,
              orderNumber: true,
              status: true,
              totalPaise: true,
              shippingAddress: true,
            },
          })
          .catch(() => [])
      : Promise.resolve([]),

    canSeeOrdersAndEnquiries
      ? prisma.enquiry
          .findMany({
            where: {
              OR: [
                { enquiryNumber: { contains: rawQ, mode: 'insensitive' } },
                { name: { contains: rawQ, mode: 'insensitive' } },
                ...phoneTokens.map((tok) => ({ phone: { contains: tok } })),
                { email: { contains: rawQ, mode: 'insensitive' } },
              ],
            },
            orderBy: { createdAt: 'desc' },
            take: 5,
            select: {
              id: true,
              enquiryNumber: true,
              name: true,
              phone: true,
              status: true,
            },
          })
          .catch(() => [])
      : Promise.resolve([]),

    canSeeCustomers
      ? prisma.user
          .findMany({
            where: {
              role: 'CUSTOMER',
              OR: [
                { name: { contains: rawQ, mode: 'insensitive' } },
                { email: { contains: rawQ, mode: 'insensitive' } },
                ...phoneTokens.map((tok) => ({ phone: { contains: tok } })),
              ],
            },
            orderBy: { createdAt: 'desc' },
            take: 5,
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
            },
          })
          .catch(() => [])
      : Promise.resolve([]),

    prisma.product
      .findMany({
        where: {
          OR: [
            { name: { contains: rawQ, mode: 'insensitive' } },
            { slug: { contains: rawQ, mode: 'insensitive' } },
            { sku: { contains: rawQ, mode: 'insensitive' } },
            { variants: { some: { sku: { contains: rawQ, mode: 'insensitive' } } } },
          ],
        },
        orderBy: { updatedAt: 'desc' },
        take: 5,
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          pricePaise: true,
        },
      })
      .catch(() => []),
  ]);

  return NextResponse.json({
    orders: orders.map((o) => {
      const addr = (o.shippingAddress && typeof o.shippingAddress === 'object' ? o.shippingAddress : {}) as Record<
        string,
        unknown
      >;
      return {
        id: o.id,
        label: o.orderNumber,
        sublabel: `${String(addr.name || 'Customer')} · ₹${Math.round(o.totalPaise / 100).toLocaleString('en-IN')}`,
        href: `/admin/orders/${o.orderNumber}`,
      };
    }),
    enquiries: enquiries.map((e) => ({
      id: e.id,
      label: e.enquiryNumber,
      sublabel: `${e.name} (${e.phone})`,
      href: `/admin/enquiries?q=${encodeURIComponent(e.enquiryNumber)}`,
    })),
    customers: customers.map((c) => ({
      id: c.id,
      label: c.name || c.email || c.phone || 'Customer',
      sublabel: `${c.phone || c.email || ''}`,
      href: `/admin/customers?q=${encodeURIComponent(c.phone || c.email || c.name || '')}`,
    })),
    products: products.map((p) => ({
      id: p.id,
      label: p.name,
      sublabel: `₹${Math.round(p.pricePaise / 100).toLocaleString('en-IN')} · ${p.status}`,
      href: `/admin/products/${p.id}`,
    })),
  });
}
