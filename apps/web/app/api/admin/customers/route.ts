import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';

export async function GET(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (session.role === 'CATALOG_EDITOR') {
    return NextResponse.json(
      { error: 'Forbidden: Customer records are restricted to operations and management roles.' },
      { status: 403 }
    );
  }

  const sp = request.nextUrl.searchParams;
  const includeTestData = sp.get('includeTestData') === 'true';
  const search = (sp.get('search') || '').trim();
  const page = Math.max(1, parseInt(sp.get('page') || '1', 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(sp.get('pageSize') || '50', 10) || 50));

  const whereClause: Record<string, unknown> = {
    role: 'CUSTOMER',
  };

  if (!includeTestData) {
    whereClause.isTest = false;
    whereClause.NOT = [
      { name: { startsWith: 'zz-test-', mode: 'insensitive' } },
      { email: { startsWith: 'zz-test-', mode: 'insensitive' } },
    ];
  }

  if (search) {
    whereClause.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { email: { contains: search, mode: 'insensitive' } },
      { phone: { contains: search, mode: 'insensitive' } },
    ];
  }

  const [customers, totalCount] = await Promise.all([
    prisma.user.findMany({
      where: whereClause as never,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        isActive: true,
        isTest: true,
        createdAt: true,
        _count: {
          select: { orders: true },
        },
      },
    }),
    prisma.user.count({ where: whereClause as never }),
  ]);

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  return NextResponse.json({
    success: true,
    customers: customers.map((c) => ({
      id: c.id,
      name: c.name,
      email: c.email,
      phone: c.phone,
      isActive: c.isActive,
      isTest: c.isTest,
      ordersCount: c._count.orders,
      createdAt: c.createdAt.toISOString(),
    })),
    totalCount,
    page,
    pageSize,
    totalPages,
  });
}
