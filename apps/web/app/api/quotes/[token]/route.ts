import { NextRequest, NextResponse } from 'next/server';
import { QuoteService } from '@/lib/quote-service';
import { SettingsService } from '@/lib/settings-service';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;
  const quote = await QuoteService.getQuoteByToken(token);
  if (!quote) {
    return NextResponse.json({ error: 'Quotation not found.' }, { status: 404 });
  }

  const settings = await SettingsService.getSettings();
  const eligibleForBankTransfer = quote.totalPaise >= settings.bankTransferThresholdPaise;

  return NextResponse.json({
    success: true,
    quote: {
      quoteNumber: quote.quoteNumber,
      accessToken: quote.accessToken,
      customerName: quote.customerName,
      customerPhone: quote.customerPhone,
      customerEmail: quote.customerEmail,
      companyName: quote.companyName,
      gstin: quote.gstin,
      city: quote.city,
      status: quote.status,
      notes: quote.notes,
      subtotalPaise: quote.subtotalPaise,
      discountPaise: quote.discountPaise,
      shippingPaise: quote.shippingPaise,
      totalPaise: quote.totalPaise,
      validUntil: quote.validUntil,
      acceptedAt: quote.acceptedAt,
      items: quote.items,
    },
    paymentOptions: {
      upiEnabled: settings.isMerchantConfirmed,
      codEnabled: settings.codEnabled && quote.totalPaise <= settings.codMaxPaise,
      codMaxPaise: settings.codMaxPaise,
      bankTransferEnabled: eligibleForBankTransfer,
      bankTransferThresholdPaise: settings.bankTransferThresholdPaise,
      bankTransferDetails: eligibleForBankTransfer
        ? {
            accountName: settings.bankTransferAccountName,
            bankName: settings.bankTransferBankName || 'Configured Atelier Current Account',
            accountNumber: settings.bankTransferAccountNumber || 'Request on WhatsApp for NEFT/RTGS',
            ifsc: settings.bankTransferIfsc || 'Provided with invoice confirmation',
          }
        : null,
    },
  });
}
