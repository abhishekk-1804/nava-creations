import { NextRequest, NextResponse } from 'next/server';
import { ConflictError, DomainError, ValidationError } from '@nava/shared';
import { verifyCustomerSession } from '@/lib/customer-auth';
import { WalletService } from '@/lib/wallet-service';

export async function POST(request: NextRequest) {
  try {
    const session = await verifyCustomerSession(request);
    if (!session?.userId) {
      return NextResponse.json(
        { error: 'Unauthorized: Please log in to redeem a referral code' },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const code = body.code;

    if (!code || typeof code !== 'string') {
      return NextResponse.json(
        { error: 'A valid referral or promo code is required.' },
        { status: 400 }
      );
    }

    const updatedWallet = await WalletService.redeemReferralCode(session.userId, code);

    return NextResponse.json({
      success: true,
      message: 'Referral reward of ₹200.00 credited to your NAVA Atelier Wallet!',
      wallet: updatedWallet,
    });
  } catch (error: any) {
    console.error('[API /api/customer/wallet/redeem-referral] Error:', error);
    const status =
      error?.statusCode ||
      (error instanceof ConflictError || error?.code === 'CONFLICT' || error?.code === 'CONFLICT_ERROR' || error?.name === 'ConflictError'
        ? 409
        : error instanceof ValidationError || error?.code === 'VALIDATION_ERROR' || error?.name === 'ValidationError'
          ? 400
          : error instanceof DomainError
            ? 400
            : 500);
    return NextResponse.json(
      { error: error?.message || 'Failed to redeem referral code' },
      { status }
    );
  }
}
