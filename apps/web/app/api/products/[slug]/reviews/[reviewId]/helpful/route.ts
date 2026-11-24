import { NextResponse } from 'next/server';
import { ReviewService } from '@/lib/review-service';

export const dynamic = 'force-dynamic';

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ slug: string; reviewId: string }> }
) {
  try {
    const { slug, reviewId } = await params;
    if (!reviewId) {
      return NextResponse.json({ error: 'Review ID is required' }, { status: 400 });
    }

    const result = await ReviewService.voteHelpful(reviewId, slug);
    return NextResponse.json({
      success: true,
      helpfulVotes: result.helpfulVotes,
    });
  } catch (error) {
    console.error('[API POST /api/products/[slug]/reviews/[reviewId]/helpful] Error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Internal server error' },
      { status: 500 }
    );
  }
}
