import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { createProductTestToken } from '@/lib/test-product-link';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await params;
  const product = await prisma.product.findUnique({
    where: { id },
    select: { id: true, slug: true, status: true },
  });
  if (!product) {
    return NextResponse.json({ error: 'Product not found.' }, { status: 404 });
  }

  const token = createProductTestToken(product.slug, 24 * 60 * 60 * 1000);
  const previewPath = `/products/preview/${encodeURIComponent(product.slug)}?testToken=${encodeURIComponent(token)}`;
  const configuredOrigin = (process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || '').trim().replace(/\/+$/, '');

  return NextResponse.json({
    success: true,
    previewPath,
    previewUrl: configuredOrigin ? `${configuredOrigin}${previewPath}` : previewPath,
    expiresInHours: 24,
    warning: 'Private preview link expires in 24 hours. Share only for internal studio review.',
  });
}
