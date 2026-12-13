import QRCode from 'qrcode';
import { buildUpiPaymentUri, type UpiAccountMode, type UpiAppDeepLinks } from '@nava/domain';
import { SettingsService } from './settings-service';
import type { OrderDto } from './order-service';

export interface ZeroMdrUpiIntentResult {
  orderNumber: string;
  amountPaise: number;
  amountFormatted: string;
  amountRupees: string;
  upiVpa: string;
  upiMode: UpiAccountMode;
  merchantCategoryCode: string | null;
  upiInstructions: string | null;
  orderReferenceTag: string;
  merchantName: string;
  upiUri: string;
  appDeepLinks: UpiAppDeepLinks;
  qrDataUrl: string;
  paymentStatus: string;
}

export class UpiIntentService {
  /**
   * Generates canonical UPI Payment URI links and Dynamic Scannable QR code using the
   * order's immutable PaymentConfigVersion snapshot (falling back to active settings).
   */
  static async createZeroMdrUpiIntent(order: Partial<OrderDto> & {
    orderNumber: string;
    totalPaise: number;
  }): Promise<ZeroMdrUpiIntentResult> {
    const settings = await SettingsService.getSettings();
    const snap = order.paymentInstructionSnapshot;
    const upiVpa = (snap?.upiVpa || settings.upiVpa || '').trim();
    if (!upiVpa || !upiVpa.includes('@')) {
      throw new Error(
        'Studio UPI ID is not configured. Configure UPI VPA in Admin Payment Settings.'
      );
    }
    const merchantName = (snap?.merchantName || settings.merchantName || 'NAVA CREATIONS').trim();
    const upiMode: UpiAccountMode =
      (snap?.upiMode || settings.upiMode) === 'VERIFIED_MERCHANT'
        ? 'VERIFIED_MERCHANT'
        : 'STANDARD_VPA';
    const merchantCategoryCode =
      upiMode === 'VERIFIED_MERCHANT'
        ? (snap?.merchantCategoryCode ?? settings.merchantCategoryCode ?? null) || null
        : null;
    const upiInstructions =
      (snap?.upiInstructions ?? settings.upiInstructions ?? '').trim() || null;

    const payableAmountPaise =
      order.payment?.amountPaise !== undefined ? order.payment.amountPaise : order.totalPaise;

    const built = buildUpiPaymentUri({
      upiVpa,
      merchantName,
      amountPaise: payableAmountPaise,
      orderNumber: order.orderNumber,
      upiMode,
      merchantCategoryCode,
    });

    const amountFormatted = new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: 2,
    }).format(payableAmountPaise / 100);

    let qrDataUrl = '';
    try {
      qrDataUrl = await QRCode.toDataURL(built.upiUri, {
        width: 280,
        margin: 2,
        errorCorrectionLevel: 'H',
        color: {
          dark: '#1C1917',
          light: '#FFFFFF',
        },
      });
    } catch (_err) {
      qrDataUrl = '';
    }

    const paymentStatus =
      order.payment?.status || (order.status === 'PAYMENT_CONFIRMED' ? 'VERIFIED' : 'INITIATED');

    return {
      orderNumber: order.orderNumber,
      amountPaise: payableAmountPaise,
      amountFormatted,
      amountRupees: built.amountRupees,
      upiVpa,
      upiMode: built.upiMode,
      merchantCategoryCode,
      upiInstructions,
      orderReferenceTag: built.orderReferenceTag,
      merchantName,
      upiUri: built.upiUri,
      appDeepLinks: built.appDeepLinks,
      qrDataUrl,
      paymentStatus,
    };
  }
}
