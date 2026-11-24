import { NextRequest, NextResponse } from 'next/server';
import { verifyCustomerSession } from '@/lib/customer-auth';
import { WalletService } from '@/lib/wallet-service';

export async function GET(request: NextRequest) {
  try {
    const session = await verifyCustomerSession(request);
    if (!session?.userId) {
      return NextResponse.json(
        { error: 'Unauthorized: Please log in to view your wallet balance' },
        { status: 401 }
      );
    }

    const wallet = await WalletService.getWalletSummary(session.userId);

    return NextResponse.json({
      success: true,
      wallet,
    });
  } catch (error: any) {
    console.error('[API /api/customer/wallet] Error:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to retrieve wallet summary' },
      { status: error?.statusCode || 500 }
    );
  }
}
