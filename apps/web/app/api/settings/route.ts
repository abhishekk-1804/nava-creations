import { NextResponse } from 'next/server';
import { SettingsService, isBankTransferConfigured } from '@/lib/settings-service';

export const dynamic = 'force-dynamic';

/**
 * Public Storefront Settings Endpoint
 *
 * Exposes non-sensitive studio settings (shipping thresholds, atelier details,
 * payment availability) for public cart and checkout calculation.
 */
export async function GET() {
  try {
    const settings = await SettingsService.getSettings();
    return NextResponse.json(
      {
        success: true,
        settings: {
          freeShippingThresholdPaise: settings.freeShippingThresholdPaise,
          standardShippingFeePaise: settings.standardShippingFeePaise,
          studioName: settings.studioName,
          studioCity: settings.studioCity,
          studioState: settings.studioState,
          whatsappDisplay: settings.whatsappDisplay,
          supportPhone: settings.supportPhone || settings.whatsappDisplay,
          instagramHandle: settings.instagramHandle,
          codEnabled: settings.codEnabled,
          codMaxPaise: settings.codMaxPaise,
          codCourierChargePaise: settings.codCourierChargePaise,
          codOtpThresholdPaise: settings.codOtpThresholdPaise,
          standardLeadTimeDays: settings.standardLeadTimeDays,
          returnWindowDays: settings.returnWindowDays,
          underReviewEtaText: settings.underReviewEtaText,
          gstStatus: settings.gstStatus,
          analyticsConsentRequired: settings.analyticsConsentRequired,
          referralFriendRewardPaise: settings.referralFriendRewardPaise,
          referralAdvocateRewardPaise: settings.referralAdvocateRewardPaise,
          isMerchantConfirmed: settings.isMerchantConfirmed,
          upiEnabled: settings.upiEnabled,
          bankTransferEnabled: Boolean(settings.bankTransferEnabled && isBankTransferConfigured(settings)),
          upiVpa: settings.upiVpa,
          upiMode: settings.upiMode || 'STANDARD_VPA',
          merchantCategoryCode: settings.upiMode === 'VERIFIED_MERCHANT' ? settings.merchantCategoryCode || '' : '',
          upiInstructions: settings.upiInstructions || '',
          merchantName: settings.merchantName,
          maxDirectQtyPerLine: settings.maxDirectQtyPerLine,
          bankTransferThresholdPaise: settings.bankTransferThresholdPaise,
          bulkMinQty: settings.bulkMinQty,
          giftingMinOrderPaise: settings.giftingMinOrderPaise,
          quoteValidityDays: settings.quoteValidityDays,
          upiLimitThresholdPaise: settings.upiLimitThresholdPaise,
        },
      },
      {
        status: 200,
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        },
      }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to retrieve settings';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
