import { sanitizeEmailHeader } from '@nava/domain';
import { NotificationService } from './notification-service';

export interface EnquiryEmailPayload {
  enquiryNumber: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  eventType: string;
  eventDate?: string;
  bangleSize?: string;
  notes: string;
  receivedAt: string;
}

export type EmailDeliveryStatus = 'SIMULATED' | 'ACCEPTED_BY_PROVIDER' | 'FAILED' | 'UNCONFIGURED';

export interface EmailDispatchResult {
  success: boolean;
  status: EmailDeliveryStatus;
  messageId?: string;
  error?: string;
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Thin compatibility wrapper unifying bridal enquiry email dispatch onto NotificationService.
 */
export class EmailService {
  static isConfigured(): boolean {
    if (NotificationService.isCaptureModeActive()) {
      return false;
    }
    return NotificationService.getChannelConfigurationStatus().emailConfigured;
  }

  static async sendEnquiryNotification(
    enquiry: EnquiryEmailPayload
  ): Promise<EmailDispatchResult> {
    if (!this.isConfigured()) {
      return {
        success: true,
        status: 'SIMULATED',
        messageId: `sim_${enquiry.enquiryNumber}_${Date.now()}`,
      };
    }

    const studioNotificationEmail = sanitizeEmailHeader(
      process.env.STUDIO_NOTIFICATION_EMAIL || 'orders@navacreations.in',
      160
    );
    const safeEnqNum = escapeHtml(String(enquiry.enquiryNumber || '').slice(0, 40));
    const safeName = escapeHtml(String(enquiry.customerName || '').slice(0, 80));
    const safePhone = escapeHtml(String(enquiry.customerPhone || '').slice(0, 30));
    const safeEmail = enquiry.customerEmail ? escapeHtml(String(enquiry.customerEmail).slice(0, 120)) : '';
    const safeEvent = escapeHtml(String(enquiry.eventType || '').slice(0, 80));
    const safeDate = enquiry.eventDate ? escapeHtml(String(enquiry.eventDate).slice(0, 40)) : '';
    const safeSize = escapeHtml(String(enquiry.bangleSize || 'Not specified').slice(0, 30));
    const safeNotes = escapeHtml(String(enquiry.notes || '').slice(0, 1200));
    const safeReceived = escapeHtml(String(enquiry.receivedAt || '').slice(0, 60));

    const emailHtml = `
      <div style="font-family: Georgia, serif; color: #1c1917; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e7e5e4; border-radius: 8px;">
        <h2 style="color: #6d1a24; border-bottom: 2px solid #b89758; padding-bottom: 8px;">
          Bespoke Bridal Enquiry: ${safeEnqNum}
        </h2>
        <table style="width: 100%; border-collapse: collapse; font-size: 13px; margin: 20px 0;">
          <tr style="border-bottom: 1px solid #f5f5f4;"><td style="padding: 8px; font-weight: bold;">Client Name</td><td style="padding: 8px;">${safeName}</td></tr>
          <tr style="border-bottom: 1px solid #f5f5f4;"><td style="padding: 8px; font-weight: bold;">Contact Phone</td><td style="padding: 8px;">${safePhone}</td></tr>
          ${safeEmail ? `<tr style="border-bottom: 1px solid #f5f5f4;"><td style="padding: 8px; font-weight: bold;">Email</td><td style="padding: 8px;">${safeEmail}</td></tr>` : ''}
          <tr style="border-bottom: 1px solid #f5f5f4;"><td style="padding: 8px; font-weight: bold;">Celebration Event</td><td style="padding: 8px;">${safeEvent}</td></tr>
          ${safeDate ? `<tr style="border-bottom: 1px solid #f5f5f4;"><td style="padding: 8px; font-weight: bold;">Target Event Date</td><td style="padding: 8px;">${safeDate}</td></tr>` : ''}
          <tr style="border-bottom: 1px solid #f5f5f4;"><td style="padding: 8px; font-weight: bold;">Bangle Sizing</td><td style="padding: 8px;">${safeSize}</td></tr>
        </table>
        <div style="background-color: #fafaf9; border-left: 4px solid #6d1a24; padding: 12px 16px; margin: 20px 0;">
          <strong>Design &amp; Outfit Notes:</strong>
          <p style="font-size: 13px; margin-top: 6px; white-space: pre-wrap;">${safeNotes}</p>
        </div>
        <p style="font-size: 11px; color: #78716c; margin-top: 24px;">
          Received at: ${safeReceived} IST &bull; Bengaluru Atelier Consultation Queue
        </p>
      </div>
    `;

    const emailText = [
      `Bespoke Bridal Enquiry: ${enquiry.enquiryNumber}`,
      `Client: ${String(enquiry.customerName || '').slice(0, 80)}`,
      `Phone: ${String(enquiry.customerPhone || '').slice(0, 30)}`,
      enquiry.customerEmail ? `Email: ${String(enquiry.customerEmail).slice(0, 120)}` : null,
      `Event: ${String(enquiry.eventType || '').slice(0, 80)}`,
      enquiry.eventDate ? `Event Date: ${String(enquiry.eventDate).slice(0, 40)}` : null,
      `Bangle Size: ${String(enquiry.bangleSize || 'Not specified').slice(0, 30)}`,
      '',
      String(enquiry.notes || '').slice(0, 1200),
      '',
      `Received: ${String(enquiry.receivedAt || '').slice(0, 60)} IST`,
    ]
      .filter((line): line is string => line !== null)
      .join('\n');

    const res = await NotificationService.sendRawTransactionalEmail({
      to: studioNotificationEmail,
      subject: `[Bridal Enquiry] ${sanitizeEmailHeader(enquiry.customerName, 50)} - ${sanitizeEmailHeader(enquiry.eventType, 40)} (${sanitizeEmailHeader(enquiry.enquiryNumber, 32)})`,
      html: emailHtml,
      text: emailText,
      skipSuppressionCheck: true,
    });

    if (res.status === 'SENT' || res.status === 'TEST_CAPTURED') {
      return {
        success: true,
        status: 'ACCEPTED_BY_PROVIDER',
        messageId: res.providerMessageId || undefined,
      };
    }
    if (res.status === 'SKIPPED_UNCONFIGURED') {
      return { success: true, status: 'UNCONFIGURED' };
    }
    return {
      success: false,
      status: 'FAILED',
      error: res.errorMessage || 'Email dispatch failed',
    };
  }
}
