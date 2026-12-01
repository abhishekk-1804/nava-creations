import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';

const ALLOWED_ROLES = new Set(['SUPER_ADMIN', 'STORE_MANAGER']);
const ALLOWED_CHANNELS = ['Instagram', 'Facebook', 'Google', 'WhatsApp', 'Influencer', 'Other'];

export async function GET(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!ALLOWED_ROLES.has(session.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const includeTest = request.nextUrl.searchParams.get('includeTestData') === 'true';
  const entries = await prisma.adSpendEntry.findMany({
    where: includeTest ? {} : { isTest: false },
    orderBy: [{ spendDate: 'desc' }, { createdAt: 'desc' }],
    take: 100,
  });

  return NextResponse.json({
    success: true,
    entries: entries.map((e) => ({
      id: e.id,
      spendDate: e.spendDate.toISOString(),
      channel: e.channel,
      campaignName: e.campaignName,
      amountPaise: e.amountPaise,
      amountRupees: Math.round(e.amountPaise / 100),
      notes: e.notes,
      isTest: e.isTest,
      createdAt: e.createdAt.toISOString(),
    })),
  });
}

export async function POST(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!ALLOWED_ROLES.has(session.role)) {
    return NextResponse.json(
      { error: 'Forbidden: Only Super Admin and Store Manager can record ad spend.' },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const channelRaw = String(body.channel || '').trim();
    const channel = ALLOWED_CHANNELS.includes(channelRaw) ? channelRaw : null;
    if (!channel) {
      return NextResponse.json(
        { error: 'Validation failed', message: `Channel must be one of: ${ALLOWED_CHANNELS.join(', ')}` },
        { status: 422 }
      );
    }

    const amountRupees = Number(body.amountRupees);
    if (!Number.isFinite(amountRupees) || amountRupees <= 0 || amountRupees > 10_000_000) {
      return NextResponse.json(
        { error: 'Validation failed', message: 'Amount (INR) must be greater than ₹0.' },
        { status: 422 }
      );
    }

    const spendDate = body.spendDate ? new Date(String(body.spendDate)) : new Date();
    if (Number.isNaN(spendDate.getTime())) {
      return NextResponse.json(
        { error: 'Validation failed', message: 'Invalid spend date.' },
        { status: 422 }
      );
    }

    const campaignName = body.campaignName ? String(body.campaignName).trim().slice(0, 100) : null;
    const notes = body.notes ? String(body.notes).trim().slice(0, 240) : null;
    const amountPaise = Math.round(amountRupees * 100);
    const isTest =
      Boolean(body.isTest) ||
      Boolean(campaignName && campaignName.toLowerCase().startsWith('zz-test-'));

    const created = await prisma.adSpendEntry.create({
      data: {
        spendDate,
        channel,
        campaignName,
        amountPaise,
        notes,
        isTest,
        createdByUserId: session.userId,
      },
    });

    await prisma.auditLog
      .create({
        data: {
          userId: session.userId,
          action: 'AD_SPEND_RECORDED',
          entity: 'AdSpendEntry',
          entityId: created.id,
          newValues: {
            channel: created.channel,
            amountPaise: created.amountPaise,
            campaignName: created.campaignName,
            spendDate: created.spendDate.toISOString(),
            actorRole: session.role,
          },
        },
      })
      .catch(() => {});

    return NextResponse.json(
      {
        success: true,
        entry: {
          id: created.id,
          spendDate: created.spendDate.toISOString(),
          channel: created.channel,
          campaignName: created.campaignName,
          amountPaise: created.amountPaise,
          amountRupees: Math.round(created.amountPaise / 100),
          notes: created.notes,
          isTest: created.isTest,
        },
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to record ad spend';
    return NextResponse.json({ error: 'Failed to record ad spend', message }, { status: 400 });
  }
}

export async function DELETE(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!ALLOWED_ROLES.has(session.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const id = (request.nextUrl.searchParams.get('id') || '').trim();
  if (!id) {
    return NextResponse.json({ error: 'Missing id parameter' }, { status: 400 });
  }

  const existing = await prisma.adSpendEntry.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: 'Entry not found' }, { status: 404 });
  }

  await prisma.adSpendEntry.delete({ where: { id } });
  await prisma.auditLog
    .create({
      data: {
        userId: session.userId,
        action: 'AD_SPEND_DELETED',
        entity: 'AdSpendEntry',
        entityId: id,
        oldValues: { channel: existing.channel, amountPaise: existing.amountPaise },
      },
    })
    .catch(() => {});

  return NextResponse.json({ success: true });
}
