import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { verifyAdminSession } from '@/lib/auth';
import { ReviewService, ModerationStatus } from '@/lib/review-service';
import { ValidationError } from '@nava/shared';

export async function GET(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const filter = request.nextUrl.searchParams.get('status') || undefined;
  const includeTestData = request.nextUrl.searchParams.get('includeTestData') === 'true';
  const reviews = await ReviewService.listAllReviewsForAdmin(filter, { includeTestData });
  return NextResponse.json({ success: true, reviews });
}

export async function PATCH(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (session.role === 'ORDER_OPERATOR') {
    return NextResponse.json(
      { error: 'Forbidden: Order operators have read-only moderation access' },
      { status: 403 }
    );
  }

  try {
    const body = await request.json().catch(() => ({}));
    const reviewId = String(body.reviewId || '').trim();
    const status = String(body.status || '').toUpperCase() as ModerationStatus;
    const reason = body.reason ? String(body.reason).trim() : undefined;

    if (!reviewId || !['PUBLISHED', 'HIDDEN', 'REJECTED'].includes(status)) {
      return NextResponse.json(
        { error: 'reviewId and valid status (PUBLISHED | HIDDEN | REJECTED) are required' },
        { status: 422 }
      );
    }

    const updated = await ReviewService.moderateReview(reviewId, status, session.userId, reason);
    try {
      revalidatePath('/shop');
      if (updated.productSlug) {
        revalidatePath(`/products/${updated.productSlug}`);
      }
      revalidatePath('/');
    } catch {}

    return NextResponse.json({
      success: true,
      review: updated,
    });
  } catch (err: unknown) {
    if (err instanceof ValidationError) {
      return NextResponse.json({ error: err.message }, { status: 422 });
    }
    const message = err instanceof Error ? err.message : 'Failed to moderate review';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
