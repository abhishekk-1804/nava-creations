import QRCode from 'qrcode';
import { SettingsService } from './settings-service';
import type { OrderDto } from './order-service';

export interface ZeroMdrUpiIntentResult {
  orderNumber: string;
  amountPaise: number;
  amountFormatted: string;
  amountRupees: string;
  upiVpa: string;
  merchantName: string;
  upiUri: string;
  appDeepLinks: {
    gpay: string;
    phonepe: string;
    paytm: string;
    bhim: string;
    genericUpi: string;
  };
  qrDataUrl: string;
  paymentStatus: string;
}

export class UpiIntentService {
  /**
   * Generates NPCI-compliant Zero-MDR Merchant UPI Intent links and Dynamic Scannable QR code.
   * Strictly keeps '@' unencoded in the 'pa' parameter (e.g. pa=studio@bankupi, NEVER %40).
   * Merchant Category Code mc=5944 (Jewelry & Silverware), Dynamic QR mode=02.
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
        'Merchant UPI VPA is not configured. Configure MERCHANT_UPI_VPA or Studio UPI ID in Admin Settings.'
      );
    }
    const merchantName = (snap?.merchantName || settings.merchantName || 'NAVA CREATIONS').trim();

    const payableAmountPaise = order.payment?.amountPaise !== undefined ? order.payment.amountPaise : order.totalPaise;
    const amountRupees = (payableAmountPaise / 100).toFixed(2);
    const amountFormatted = new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: 2,
    }).format(payableAmountPaise / 100);

    // Build the query string with @ unencoded in pa:
    // pa=...&pn=...&mc=5944&mode=02&am=...&cu=INR&tr=...&tn=...
    const tr = encodeURIComponent(order.orderNumber);
    const tn = encodeURIComponent(`NAVA-${order.orderNumber}`);
    const pn = encodeURIComponent(merchantName);
    
    // Explicitly construct query string ensuring pa keeps literal '@'
    const queryString = `pa=${upiVpa}&pn=${pn}&mc=5944&mode=02&am=${amountRupees}&cu=INR&tr=${tr}&tn=${tn}`;

    const upiUri = `upi://pay?${queryString}`;

    const appDeepLinks = {
      gpay: `tez://upi/pay?${queryString}`,
      phonepe: `phonepe://pay?${queryString}`,
      paytm: `paytmmp://pay?${queryString}`,
      bhim: `upi://pay?${queryString}`,
      genericUpi: `upi://pay?${queryString}`,
    };

    let qrDataUrl = '';
    try {
      qrDataUrl = await QRCode.toDataURL(upiUri, {
        width: 280,
        margin: 2,
        errorCorrectionLevel: 'H',
        color: {
          dark: '#1C1917',
          light: '#FFFFFF',
        },
      });
    } catch (_err) {
      // Fallback empty or default placeholder if canvas fails in test environment
      qrDataUrl = '';
    }

    const paymentStatus = order.payment?.status || (order.status === 'PAYMENT_CONFIRMED' ? 'VERIFIED' : 'INITIATED');

    return {
      orderNumber: order.orderNumber,
      amountPaise: order.totalPaise,
      amountFormatted,
      amountRupees,
      upiVpa,
      merchantName,
      upiUri,
      appDeepLinks,
      qrDataUrl,
      paymentStatus,
    };
  }
}
