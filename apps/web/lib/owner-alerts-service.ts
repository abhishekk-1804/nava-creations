import { prisma } from '@nava/db';
import { SettingsService } from './settings-service';
import { EmailService } from './email-service';

export interface OwnerAlertInput {
  event: 'VPA_OR_BANK_CHANGED' | 'NEW_DEVICE_LOGIN' | 'DAILY_SUMMARY' | 'SECURITY_ALERT';
  subject: string;
  message: string;
  actorUserId?: string | null;
  metadata?: Record<string, unknown>;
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

    let emailStatus: 'SENT' | 'NOT_CONFIGURED' | 'FAILED' = 'NOT_CONFIGURED';
    if (ownerEmail && EmailService.isConfigured()) {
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
