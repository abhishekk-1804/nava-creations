import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminSession } from '@/lib/auth';
import { QuoteService } from '@/lib/quote-service';
import { prisma } from '@nava/db';
import { ValidationError } from '@nava/shared';

export async function GET(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const quotes = await prisma.quote.findMany({
    include: { items: true },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });

  return NextResponse.json({ success: true, quotes });
}

export async function POST(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await request.json();
    const result = await QuoteService.createQuote({
      enquiryId: body.enquiryId,
      enquiryNumber: body.enquiryNumber,
      customerName: body.customerName,
      customerPhone: body.customerPhone,
      customerEmail: body.customerEmail,
      companyName: body.companyName,
      gstin: body.gstin,
      city: body.city,
      notes: body.notes,
      discountPaise: body.discountPaise,
      shippingPaise: body.shippingPaise,
      validDays: body.validDays,
      adminUserId: session.userId,
      items: body.items,
    });

    return NextResponse.json(
      {
        success: true,
        quote: result.quote,
        shareUrl: result.shareUrl,
        whatsappShareUrl: result.whatsappShareUrl,
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    if (err instanceof ValidationError) {
      return NextResponse.json({ error: 'Validation failed', message: err.message }, { status: 422 });
    }
    const message = err instanceof Error ? err.message : 'Failed to create quote.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
