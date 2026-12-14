import { NextRequest, NextResponse } from 'next/server';
import {
  verifyCustomerSession,
  extractCustomerSessionTokenFromRequest,
  listActiveCustomerSessions,
  revokeAllCustomerSessions,
  CUSTOMER_SESSION_COOKIE,
} from '@/lib/customer-auth';

export async function GET(request: NextRequest) {
  const session = await verifyCustomerSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const currentToken = extractCustomerSessionTokenFromRequest(request);
  const sessions = await listActiveCustomerSessions(session.userId, currentToken);
  return NextResponse.json({ success: true, sessions });
}

export async function DELETE(request: NextRequest) {
  const session = await verifyCustomerSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as { keepCurrent?: boolean };
  const currentToken = extractCustomerSessionTokenFromRequest(request);
  const revokedCount = await revokeAllCustomerSessions(
    session.userId,
    body.keepCurrent ? currentToken : undefined
  );

  const response = NextResponse.json({
    success: true,
    revokedCount,
    signedOutCurrent: !body.keepCurrent,
    message: body.keepCurrent
      ? 'Signed out of all other devices.'
      : 'Signed out of all devices.',
  });

  if (!body.keepCurrent) {
    response.cookies.set({
      name: CUSTOMER_SESSION_COOKIE,
      value: '',
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 0,
    });
  }

  return response;
}
