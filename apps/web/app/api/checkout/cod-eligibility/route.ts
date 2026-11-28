import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { SettingsService } from '@/lib/settings-service';
import { evaluateCodEligibility } from '@/lib/cod-eligibility';

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    postalCode?: string;
    phone?: string;
    payablePaise?: number;
    productIds?: string[];
  };

  const settings = await SettingsService.getSettings();
  const productIds = Array.isArray(body.productIds)
    ? body.productIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    : [];

  const products =
    productIds.length > 0
      ? await prisma.product.findMany({
          where: { id: { in: productIds } },
          select: { id: true, name: true, categoryId: true, codEligibility: true, isMadeToOrder: true, isCustomisable: true },
        })
      : [];

  const result = evaluateCodEligibility({
    settings,
    payablePaise: Number(body.payablePaise) || 0,
    postalCode: body.postalCode,
    customerPhone: body.phone,
    products,
  });

  return NextResponse.json(result);
}
