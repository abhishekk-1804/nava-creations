import { NextResponse } from 'next/server';
import { ReviewService } from '@/lib/review-service';
import { getVerifiedUserContactChannels, verifyCustomerSession } from '@/lib/customer-auth';
import { revalidateCatalogPaths } from '@/lib/catalog-revalidate';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    if (!slug) {
      return NextResponse.json({ error: 'Product slug is required' }, { status: 400 });
    }

    const summary = await ReviewService.getProductReviews(slug);
    return NextResponse.json({ summary });
  } catch (error) {
    console.error('[API GET /api/products/[slug]/reviews] Error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    if (!slug) {
      return NextResponse.json({ error: 'Product slug is required' }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const customer = await verifyCustomerSession(request);
    const verified = customer
      ? await getVerifiedUserContactChannels(customer.userId)
      : { emailVerified: false, phoneVerified: false };

    const verifiedEmail = verified.emailVerified ? customer?.email ?? undefined : undefined;
    const verifiedPhone = verified.phoneVerified ? customer?.phone ?? undefined : undefined;

    const review = await ReviewService.submitReview({
      productSlug: slug,
      rating: Number(body.rating),
      title: body.title,
      comment: body.comment,
      reviewerName: body.reviewerName || customer?.name || 'Verified Patron',
      reviewerEmail: verifiedEmail,
      reviewerPhone: verifiedPhone,
      verifiedContacts: Boolean(verifiedEmail || verifiedPhone),
      bangleSize: body.bangleSize,
      wristFit: body.wristFit,
      orderNumber: body.orderNumber,
      photos: Array.isArray(body.photos) ? body.photos : undefined,
      userId: customer?.userId,
      isTest: Boolean(body.isTest),
    });

    const updatedSummary = await ReviewService.getProductReviews(slug);
    revalidateCatalogPaths([slug]);

    try {
      const { OwnerAlertsService } = await import('@/lib/owner-alerts-service');
      await OwnerAlertsService.sendOwnerAlert({
        event: 'NEW_REVIEW',
        eventKey: `new-review:${review.id}`,
        subject: 'New Product Review Received',
        message: `New ${Number(body.rating)}-star review submitted for moderation.`,
        severity: 'INFO',
        linkUrl: '/admin/reviews',
        metadata: { isTest: Boolean(body.isTest) },
      });
    } catch {
      // Non-blocking bell alert
    }

    return NextResponse.json(
      {
        success: true,
        message: 'Thank you! Your verified review has been published.',
        review,
        summary: updatedSummary,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('[API POST /api/products/[slug]/reviews] Error:', error);
    const message = error instanceof Error ? error.message : 'Failed to submit review';
    const status = message.includes('required') || message.includes('Rating') ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
