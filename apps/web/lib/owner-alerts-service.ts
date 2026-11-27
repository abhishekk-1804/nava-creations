import { prisma } from '@nava/db';
import { SettingsService } from './settings-service';
import { EmailService } from './email-service';

export interface OwnerAlertInput {
  event:
    | 'VPA_OR_BANK_CHANGED'
    | 'NEW_DEVICE_LOGIN'
    | 'DAILY_SUMMARY'
    | 'SECURITY_ALERT'
    | 'UTR_SUBMITTED'
    | 'NEW_ENQUIRY'
    | 'QUOTE_ACCEPTED'
    | 'LOW_STOCK'
    | 'NEW_REVIEW'
    | 'HIGH_VALUE_ORDER';
  subject: string;
  message: string;
  linkUrl?: string;
  severity?: 'INFO' | 'WARNING' | 'CRITICAL';
  actorUserId?: string | null;
  metadata?: Record<string, unknown>;
}

function isWithinIstQuietHours(startHHMM: string, endHHMM: string): boolean {
  const nowIst = new Date().toLocaleTimeString('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
  });
  if (!startHHMM || !endHHMM || startHHMM === endHHMM) return false;
  if (startHHMM < endHHMM) {
    return nowIst >= startHHMM && nowIst < endHHMM;
  }
  return nowIst >= startHHMM || nowIst < endHHMM;
}

export interface OwnerAlertDeliveryResult {
  emailStatus: 'SENT' | 'NOT_CONFIGURED' | 'FAILED';
  whatsappStatus: 'QUEUED' | 'NOT_CONFIGURED';
  detail: string;
}

export class OwnerAlertsService {
  static async sendOwnerAlert(input: OwnerAlertInput): Promise<OwnerAlertDeliveryResult> {
    const settings = await SettingsService.getSettings();
    const ownerEmail = (settings.ownerAlertEmail || '').trim();
    const ownerWhatsapp = (settings.ownerAlertWhatsapp || '').trim();

    const isSecurityCritical =
      input.event === 'VPA_OR_BANK_CHANGED' ||
      input.event === 'NEW_DEVICE_LOGIN' ||
      input.event === 'SECURITY_ALERT';
    const quietNow =
      !isSecurityCritical &&
      isWithinIstQuietHours(settings.alertQuietStartIst || '', settings.alertQuietEndIst || '');

    let emailStatus: 'SENT' | 'NOT_CONFIGURED' | 'FAILED' = 'NOT_CONFIGURED';
    if (!quietNow && ownerEmail && EmailService.isConfigured()) {
      try {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: process.env.EMAIL_FROM || 'NAVA Studio <alerts@navacreations.com>',
            to: [ownerEmail],
            subject: input.subject,
            html: `<div style="font-family:sans-serif;max-width:600px;padding:16px;"><h2 style="color:#4A1525;">${input.subject}</h2><p>${input.message}</p></div>`,
          }),
        });
        emailStatus = res.ok ? 'SENT' : 'FAILED';
      } catch {
        emailStatus = 'FAILED';
      }
    }

    const hasWhatsappProvider = Boolean(
      process.env.WHATSAPP_CLOUD_TOKEN?.trim() &&
        process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()
    );
    const whatsappStatus: 'QUEUED' | 'NOT_CONFIGURED' =
      ownerWhatsapp && hasWhatsappProvider ? 'QUEUED' : 'NOT_CONFIGURED';

    const detail =
      emailStatus === 'SENT'
        ? 'Owner alert email dispatched.'
        : 'not delivered: provider not configured';

    try {
      await prisma.adminNotification.create({
        data: {
          eventType: input.event,
          title: input.subject,
          message: input.message,
          severity: input.severity || (input.event === 'VPA_OR_BANK_CHANGED' ? 'CRITICAL' : 'INFO'),
          linkUrl: input.linkUrl || '/admin',
          channel: ownerEmail ? 'EMAIL' : 'IN_APP',
          deliveryStatus: emailStatus === 'SENT' ? 'SENT' : 'IN_APP_ONLY',
        },
      });
    } catch {
      // Non-fatal
    }

    try {
      await prisma.auditLog.create({
        data: {
          userId:
            input.actorUserId && input.actorUserId !== 'dev-store-manager'
              ? input.actorUserId
              : null,
          action: `OWNER_ALERT_${input.event}`,
          entity: 'OWNER_ALERT',
          entityId: input.event,
          newValues: {
            subject: input.subject,
            emailConfigured: Boolean(ownerEmail),
            whatsappConfigured: Boolean(ownerWhatsapp),
            emailStatus,
            whatsappStatus,
            detail,
            ...(input.metadata ?? {}),
            createdAt: new Date().toISOString(),
          } as never,
        },
      });
    } catch {
      // Non-fatal if audit table write fails
    }

    return { emailStatus, whatsappStatus, detail };
  }
}
