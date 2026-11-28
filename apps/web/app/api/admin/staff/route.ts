import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { hashPassword } from '@/lib/customer-auth';
import { hasZzTestPrefix } from '@/lib/test-markers';

const STAFF_ROLES = ['SUPER_ADMIN', 'STORE_MANAGER', 'ORDER_OPERATOR', 'CATALOG_EDITOR'] as const;
type StaffRole = (typeof STAFF_ROLES)[number];

function generateTemporaryPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$';
  const bytes = crypto.randomBytes(14);
  let out = '';
  for (let i = 0; i < 14; i++) {
    out += alphabet[bytes[i]! % alphabet.length];
  }
  return out;
}

export async function GET(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (session.role !== 'SUPER_ADMIN') {
    return NextResponse.json({ error: 'Forbidden: Only SUPER_ADMIN can manage staff.' }, { status: 403 });
  }

  const includeTestData = request.nextUrl.searchParams.get('includeTestData') === 'true';

  const staff = await prisma.user.findMany({
    where: {
      role: { in: [...STAFF_ROLES] },
      ...(!includeTestData
        ? {
            isTest: false,
            NOT: [
              { email: { startsWith: 'zz-test-', mode: 'insensitive' } },
              { name: { startsWith: 'zz-test-', mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
    select: {
      id: true,
      email: true,
      name: true,
      phone: true,
      role: true,
      isActive: true,
      isTest: true,
      totpEnabled: true,
      mustChangePassword: true,
      lastLoginAt: true,
      createdAt: true,
    },
  });

  return NextResponse.json({ success: true, staff });
}

export async function POST(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (session.role !== 'SUPER_ADMIN') {
    return NextResponse.json({ error: 'Forbidden: Only SUPER_ADMIN can manage staff.' }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    action?: 'create' | 'toggle_active' | 'change_role' | 'reset_password';
    userId?: string;
    email?: string;
    name?: string;
    phone?: string;
    role?: StaffRole;
    isActive?: boolean;
    isTest?: boolean;
  };

  if (body.action === 'create') {
    const email = (body.email || '').trim().toLowerCase();
    const name = (body.name || '').trim();
    const phone = (body.phone || '').trim() || null;
    const role = body.role;

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'Valid staff email address is required.' }, { status: 400 });
    }
    if (!name || name.length < 2) {
      return NextResponse.json({ error: 'Staff name must be at least 2 characters.' }, { status: 400 });
    }
    if (!role || !STAFF_ROLES.includes(role)) {
      return NextResponse.json({ error: 'Valid staff role is required.' }, { status: 400 });
    }

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      return NextResponse.json({ error: 'An account with this email already exists.' }, { status: 409 });
    }

    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await hashPassword(temporaryPassword);

    const created = await prisma.user.create({
      data: {
        email,
        name,
        phone,
        role,
        passwordHash,
        isActive: true,
        isTest: Boolean(body.isTest) || hasZzTestPrefix(email, name),
        mustChangePassword: true,
      },
      select: {
        id: true,
        email: true,
        name: true,
        phone: true,
        role: true,
        isActive: true,
        totpEnabled: true,
        mustChangePassword: true,
        lastLoginAt: true,
        createdAt: true,
      },
    });

    await prisma.auditLog
      .create({
        data: {
          userId: session.userId,
          action: 'STAFF_CREATED',
          entity: 'STAFF_USER',
          entityId: created.id,
          newValues: { email: created.email, role: created.role, mustChangePassword: true },
        },
      })
      .catch(() => {});

    return NextResponse.json(
      {
        success: true,
        user: created,
        temporaryPassword,
      },
      { status: 201 }
    );
  }

  if (!body.userId) {
    return NextResponse.json({ error: 'userId is required.' }, { status: 400 });
  }

  const target = await prisma.user.findUnique({
    where: { id: body.userId },
    select: { id: true, email: true, role: true, isActive: true },
  });
  if (!target || !STAFF_ROLES.includes(target.role as StaffRole)) {
    return NextResponse.json({ error: 'Staff member not found.' }, { status: 404 });
  }

  if (body.action === 'toggle_active') {
    const nextActive = typeof body.isActive === 'boolean' ? body.isActive : !target.isActive;
    if (!nextActive && target.role === 'SUPER_ADMIN' && target.isActive) {
      const activeSuperAdmins = await prisma.user.count({
        where: { role: 'SUPER_ADMIN', isActive: true },
      });
      if (activeSuperAdmins <= 1) {
        return NextResponse.json(
          { error: 'Cannot disable the last active SUPER_ADMIN account.' },
          { status: 409 }
        );
      }
    }

    await prisma.user.update({
      where: { id: target.id },
      data: { isActive: nextActive },
    });

    // Immediately terminate all active sessions when disabling a user
    if (!nextActive) {
      await prisma.adminSession.updateMany({
        where: { userId: target.id, isRevoked: false },
        data: { isRevoked: true },
      });
    }

    await prisma.auditLog
      .create({
        data: {
          userId: session.userId,
          action: nextActive ? 'STAFF_ENABLED' : 'STAFF_DISABLED',
          entity: 'STAFF_USER',
          entityId: target.id,
          oldValues: { isActive: target.isActive },
          newValues: { isActive: nextActive },
        },
      })
      .catch(() => {});

    return NextResponse.json({ success: true, isActive: nextActive });
  }

  if (body.action === 'change_role') {
    const nextRole = body.role;
    if (!nextRole || !STAFF_ROLES.includes(nextRole)) {
      return NextResponse.json({ error: 'Valid staff role is required.' }, { status: 400 });
    }
    if (target.role === 'SUPER_ADMIN' && nextRole !== 'SUPER_ADMIN' && target.isActive) {
      const activeSuperAdmins = await prisma.user.count({
        where: { role: 'SUPER_ADMIN', isActive: true },
      });
      if (activeSuperAdmins <= 1) {
        return NextResponse.json(
          { error: 'Cannot demote the last active SUPER_ADMIN account.' },
          { status: 409 }
        );
      }
    }

    await prisma.user.update({
      where: { id: target.id },
      data: { role: nextRole },
    });

    await prisma.auditLog
      .create({
        data: {
          userId: session.userId,
          action: 'STAFF_ROLE_CHANGED',
          entity: 'STAFF_USER',
          entityId: target.id,
          oldValues: { role: target.role },
          newValues: { role: nextRole },
        },
      })
      .catch(() => {});

    return NextResponse.json({ success: true, role: nextRole });
  }

  if (body.action === 'reset_password') {
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await hashPassword(temporaryPassword);

    await prisma.user.update({
      where: { id: target.id },
      data: { passwordHash, mustChangePassword: true },
    });
    await prisma.adminSession.updateMany({
      where: { userId: target.id, isRevoked: false },
      data: { isRevoked: true },
    });

    await prisma.auditLog
      .create({
        data: {
          userId: session.userId,
          action: 'STAFF_PASSWORD_RESET',
          entity: 'STAFF_USER',
          entityId: target.id,
          newValues: { mustChangePassword: true },
        },
      })
      .catch(() => {});

    return NextResponse.json({ success: true, temporaryPassword });
  }

  return NextResponse.json({ error: 'Unsupported staff action.' }, { status: 400 });
}
