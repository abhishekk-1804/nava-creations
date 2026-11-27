import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { ValidationError } from '@nava/shared';
import { verifyAdminSession } from '@/lib/auth';
import { SettingsService } from '@/lib/settings-service';
import {
  matchStatementToPendingPayments,
  parseBankStatementCsv,
} from '@/lib/bank-statement-matcher';

export async function POST(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const settings = await SettingsService.getSettings();
  const approverRoles = settings.paymentApproverRoles?.length
    ? settings.paymentApproverRoles
    : ['SUPER_ADMIN', 'STORE_MANAGER'];

  if (!approverRoles.includes(session.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  if (!settings.bankMatcherEnabled) {
    return NextResponse.json(
      { error: 'Bank statement matcher is disabled in Settings.' },
      { status: 400 }
    );
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      csvText?: string;
      amountColumn?: string;
      referenceColumn?: string;
      dateColumn?: string;
    };

    const rows = parseBankStatementCsv(body.csvText || '', {
      amountColumn: body.amountColumn || 'Amount',
      referenceColumn: body.referenceColumn || 'Reference',
      dateColumn: body.dateColumn,
    });

    const pendingPayments = await prisma.payment.findMany({
      where: {
        status: { in: ['AWAITING_VERIFICATION', 'INITIATED'] },
        order: { isTestOrder: false },
      },
      include: {
        order: { select: { id: true, orderNumber: true } },
      },
      take: 200,
    });

    const matches = matchStatementToPendingPayments(
      rows,
      pendingPayments.map((p) => ({
        paymentId: p.id,
        orderId: p.order.id,
        orderNumber: p.order.orderNumber,
        amountPaise: p.amountPaise,
        claimedUtr: p.claimedUtr,
      }))
    );

    return NextResponse.json({
      success: true,
      parsedRowCount: rows.length,
      matches,
      autoApproved: false,
    });
  } catch (error) {
    if (error instanceof ValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    const msg = error instanceof Error ? error.message : 'Statement matching failed';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
