import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { hashPassword, verifyPassword } from '@/lib/customer-auth';

export async function POST(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    currentPassword?: string;
    newPassword?: string;
  };
  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

  if (!currentPassword || newPassword.length < 10) {
    return NextResponse.json(
      { error: 'Current password and a new password of at least 10 characters are required.' },
      { status: 400 }
    );
  }

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { id: true, passwordHash: true, isActive: true },
  });
  if (!user || !user.isActive || !user.passwordHash) {
    return NextResponse.json({ error: 'Account unavailable.' }, { status: 403 });
  }

  const valid = await verifyPassword(currentPassword, user.passwordHash);
  if (!valid) {
    return NextResponse.json({ error: 'Current password is incorrect.' }, { status: 401 });
  }

  const passwordHash = await hashPassword(newPassword);
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash, mustChangePassword: false },
  });

  await prisma.auditLog
    .create({
      data: {
        userId: user.id,
        action: 'ADMIN_PASSWORD_CHANGED',
        entity: 'USER_SECURITY',
        entityId: user.id,
        newValues: { mustChangePassword: false, changedAt: new Date().toISOString() },
      },
    })
    .catch(() => {});

  return NextResponse.json({ success: true, mustChangePassword: false });
}
