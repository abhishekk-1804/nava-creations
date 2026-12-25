import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { after } from 'next/server';
import { prisma, type Prisma } from '@nava/db';
import {
  renderNotificationTemplates,
  normalizeNotificationEventType,
  normalizeIndianPhoneForMessaging,
  maskUtrLast4,
  redactSensitiveText,
  sanitizeEmailHeader,
  computeOutboxRetryDelayMs,
  evaluateStaleSuppression,
  shouldAttachReceiptPdf,
  OUTBOX_DEFAULT_MAX_ATTEMPTS,
  parseTelegramChatIds,
  type NotificationLifecycleEvent,
} from '@nava/domain';
import { isIsolatedTestGate } from './env-validator';
import { formatWhatsAppNumber } from './format-utils';

export type NotificationChannel = 'SMS' | 'WHATSAPP' | 'EMAIL';
export type NotificationEventType =
  | NotificationLifecycleEvent
  | 'ORDER_CONFIRMED'
  | 'SHIPMENT_DISPATCHED';

export type NotificationStatus =
  | 'PENDING'
  | 'RETRY_PENDING'
  | 'SENT'
  | 'FAILED'
  | 'SKIPPED_UNCONFIGURED'
  | 'SUPPRESSED_STALE'
  | 'BOUNCED'
  | 'TEST_CAPTURED'
  | 'QUEUED'
  | 'DELIVERED';

export interface ChannelConfigurationStatus {
  emailConfigured: boolean;
  emailProvider: 'RESEND' | 'BREVO' | 'SMTP' | 'NONE';
  whatsappCloudConfigured: boolean;
  dltSmsConfigured: boolean;
  smsProvider: 'MSG91' | 'FAST2SMS' | 'GENERIC_DLT' | 'NONE';
  telegramConfigured: boolean;
  telegramChatCount: number;
  captureModeActive: boolean;
}

export interface EmailAttachmentPayload {
  filename: string;
  content: Uint8Array;
  contentType: string;
}

export interface OrderNotificationRecord {
  id: string;
  channel: NotificationChannel;
  eventType: NotificationEventType;
  recipient: string;
  status: NotificationStatus;
  provider?: string | null;
  providerMessageId?: string | null;
  messagePreview: string;
  errorMessage?: string | null;
  suppressedReason?: string | null;
  hasPdfAttachment?: boolean;
  attemptCount?: number;
  attempts?: number;
  maxAttempts?: number;
  nextRetryAt?: string | null;
  whatsappShareUrl?: string;
  sentAt: string;
  deliveryReceiptAt?: string;
}

export interface NotificationOrderPayload {
  id: string;
  orderNumber: string;
  userId?: string | null;
  status?: string | null;
  paymentState?: string | null;
  totalPaise: number;
  customer?: {
    name?: string | null;
    phone?: string | null;
    email?: string | null;
  } | null;
  shippingAddress?: {
    name?: string | null;
    phone?: string | null;
    email?: string | null;
    addressLine1?: string | null;
    city?: string | null;
    stateName?: string | null;
    postalCode?: string | null;
  } | null;
  items?: Array<{
    title: string;
    sku?: string;
    quantity: number;
    unitPricePaise: number;
    totalPaise: number;
  }> | null;
  paymentMethod?: string | null;
  courierName?: string | null;
  trackingNumber?: string | null;
  courierAwb?: string | null;
  trackingUrl?: string | null;
  payment?: {
    status?: string | null;
    claimedUtr?: string | null;
    verifiedTransactionId?: string | null;
    courierAwb?: string | null;
  } | null;
  createdAt?: Date | string | null;
}

export interface DispatchLifecycleOptions {
  reason?: string;
  hasSubmittedPaymentProof?: boolean;
  channels?: NotificationChannel[];
  forceResend?: boolean;
  idempotencySuffix?: string;
  bypassStaleCheck?: boolean;
}

export interface CapturedNotificationItem {
  channel: NotificationChannel | 'EMAIL_RAW' | 'TELEGRAM';
  to: string;
  subject?: string;
  textPreview: string;
  hasAttachment: boolean;
  attachmentFilename?: string;
  attachmentBytes?: number;
  capturedAt: string;
}

const globalForCapture = globalThis as unknown as {
  __nava_captured_notifications__?: CapturedNotificationItem[];
};
if (!globalForCapture.__nava_captured_notifications__) {
  globalForCapture.__nava_captured_notifications__ = [];
}

function recordCaptured(entry: CapturedNotificationItem) {
  const list = globalForCapture.__nava_captured_notifications__ || [];
  list.unshift(entry);
  if (list.length > 200) list.length = 200;
  globalForCapture.__nava_captured_notifications__ = list;
}

function isConfiguredSecret(raw?: string | null): boolean {
  const v = String(raw || '').trim();
  if (!v || v.length < 6) return false;
  const lower = v.toLowerCase();
  return !(
    lower.includes('placeholder') ||
    lower.includes('example') ||
    lower.includes('changeme') ||
    lower.includes('your_') ||
    lower.includes('replace_') ||
    lower.includes('dummy') ||
    lower === 'test' ||
    lower === 'none'
  );
}

export class NotificationService {
  /**
   * Capture mode forces safe local recording without outbound network calls.
   * Strictly gated by the 3-part isolated test gate so real production can never enable it.
   */
  static isCaptureModeActive(): boolean {
    return (
      process.env.ALLOW_TEST_NOTIFICATION_CAPTURE === 'true' &&
      isIsolatedTestGate()
    );
  }

  static getCapturedNotifications(): CapturedNotificationItem[] {
    return [...(globalForCapture.__nava_captured_notifications__ || [])];
  }

  static recordCapturedNotification(entry: CapturedNotificationItem): void {
    recordCaptured(entry);
  }

  static getTelegramConfig(): { configured: boolean; botToken: string; chatIds: string[] } {
    const botToken = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
    const validToken = isConfiguredSecret(botToken) && botToken.includes(':') && botToken.length >= 20;
    const chatIds = parseTelegramChatIds(process.env.TELEGRAM_CHAT_ID);
    return {
      configured: validToken && chatIds.length > 0,
      botToken: validToken ? botToken : '',
      chatIds,
    };
  }

  static getChannelConfigurationStatus(): ChannelConfigurationStatus {
    const hasResend = isConfiguredSecret(process.env.RESEND_API_KEY);
    const hasBrevo = isConfiguredSecret(process.env.BREVO_API_KEY);
    const hasSmtp =
      isConfiguredSecret(process.env.SMTP_HOST) &&
      Boolean((process.env.SMTP_USER || '').trim()) &&
      isConfiguredSecret(process.env.SMTP_PASS);
    const emailProvider: ChannelConfigurationStatus['emailProvider'] = hasResend
      ? 'RESEND'
      : hasBrevo
      ? 'BREVO'
      : hasSmtp
      ? 'SMTP'
      : 'NONE';

    const waToken = process.env.WHATSAPP_CLOUD_ACCESS_TOKEN || process.env.WHATSAPP_CLOUD_TOKEN;
    const waPhoneId = process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID || process.env.WHATSAPP_PHONE_NUMBER_ID;
    const whatsappCloudConfigured = isConfiguredSecret(waToken) && isConfiguredSecret(waPhoneId);

    const smsKey = process.env.SMS_API_KEY;
    const smsSender = (process.env.SMS_SENDER_ID || '').trim();
    const rawSmsProvider = (process.env.SMS_PROVIDER || '').trim().toUpperCase();
    const smsEntity = process.env.SMS_DLT_ENTITY_ID;
    const dltSmsConfigured =
      isConfiguredSecret(smsKey) &&
      smsSender.length >= 3 &&
      (isConfiguredSecret(smsEntity) || rawSmsProvider === 'FAST2SMS');

    let smsProvider: ChannelConfigurationStatus['smsProvider'] = 'NONE';
    if (dltSmsConfigured) {
      if (rawSmsProvider === 'FAST2SMS') smsProvider = 'FAST2SMS';
      else if (rawSmsProvider === 'GENERIC_DLT' || process.env.SMS_DLT_ENDPOINT_URL) smsProvider = 'GENERIC_DLT';
      else smsProvider = 'MSG91';
    }

    const telegramCfg = this.getTelegramConfig();

    return {
      emailConfigured: emailProvider !== 'NONE',
      emailProvider,
      whatsappCloudConfigured,
      dltSmsConfigured,
      smsProvider,
      telegramConfigured: telegramCfg.configured,
      telegramChatCount: telegramCfg.configured ? telegramCfg.chatIds.length : 0,
      captureModeActive: this.isCaptureModeActive(),
    };
  }

  private static getBaseUrl(): string {
    const raw = (
      process.env.NEXT_PUBLIC_SITE_URL ||
      process.env.NEXT_PUBLIC_APP_URL ||
      process.env.APP_BASE_URL ||
      'https://navacreations.in'
    )
      .trim()
      .replace(/\/+$/, '');
    if (!raw || /localhost|127\.0\.0\.1/i.test(raw)) {
      return 'https://navacreations.in';
    }
    return raw;
  }

  private static cleanPhone(phone?: string | null): string {
    return formatWhatsAppNumber(phone);
  }

  private static resolveRealEmail(order: NotificationOrderPayload): string | null {
    const raw = (order.customer?.email || order.shippingAddress?.email || '').trim();
    if (!raw || !raw.includes('@')) return null;
    const lower = raw.toLowerCase();
    if (lower.endsWith('@customer.nava-creations.com') || lower === 'patron@nava-creations.com') {
      return null;
    }
    return raw;
  }

  private static resolveRecipientName(order: NotificationOrderPayload): string {
    return (order.customer?.name || order.shippingAddress?.name || 'Valued Patron').trim();
  }

  private static resolvePhone(order: NotificationOrderPayload): string | null {
    const candidate = order.customer?.phone || order.shippingAddress?.phone || '';
    const digits = normalizeIndianPhoneForMessaging(candidate) || this.cleanPhone(candidate);
    return digits || null;
  }

  private static async loadStudioMessagingMeta(): Promise<{
    studioSupportPhone: string | null;
    underReviewEtaText: string | null;
  }> {
    try {
      const { SettingsService } = await import('./settings-service');
      const settings = await SettingsService.getSettings();
      return {
        studioSupportPhone: settings.whatsappNumber || null,
        underReviewEtaText: settings.underReviewEtaText || null,
      };
    } catch {
      return { studioSupportPhone: null, underReviewEtaText: null };
    }
  }

  static async isEmailSuppressed(email: string): Promise<{ suppressed: boolean; reason?: string }> {
    const normalized = String(email || '').trim().toLowerCase();
    if (!normalized) return { suppressed: false };
    try {
      const row = await prisma.emailSuppression.findUnique({ where: { email: normalized } });
      if (row && row.suppressed) {
        return {
          suppressed: true,
          reason: `Suppressed due to prior ${row.reason.toLowerCase()} (${row.provider}).`,
        };
      }
      return { suppressed: false };
    } catch {
      return { suppressed: false };
    }
  }

  static async recordEmailSuppression(params: {
    email: string;
    reason: 'BOUNCE' | 'COMPLAINT';
    provider: string;
    eventId?: string | null;
  }): Promise<void> {
    const normalized = String(params.email || '').trim().toLowerCase();
    if (!normalized || !normalized.includes('@')) return;
    await prisma.emailSuppression.upsert({
      where: { email: normalized },
      update: {
        reason: params.reason,
        provider: params.provider,
        eventId: params.eventId || null,
        suppressed: true,
        lastEventAt: new Date(),
      },
      create: {
        email: normalized,
        reason: params.reason,
        provider: params.provider,
        eventId: params.eventId || null,
        suppressed: true,
        lastEventAt: new Date(),
      },
    });
  }

  static async isWhatsAppOptedOut(phone: string): Promise<boolean> {
    const clean = this.cleanPhone(phone);
    if (!clean) return false;
    try {
      const pref = await prisma.auditLog.findFirst({
        where: {
          entity: 'NOTIFICATION_PREFERENCE',
          entityId: clean,
        },
        orderBy: { createdAt: 'desc' },
      });
      const nv = (pref?.newValues as Record<string, unknown> | null) || null;
      return Boolean(nv?.whatsappOptedOut);
    } catch {
      return false;
    }
  }

  static async setWhatsAppOptOut(phone: string, optedOut: boolean): Promise<void> {
    const clean = this.cleanPhone(phone);
    if (!clean) return;
    await prisma.auditLog.create({
      data: {
        action: optedOut ? 'WHATSAPP_OPT_OUT' : 'WHATSAPP_OPT_IN',
        entity: 'NOTIFICATION_PREFERENCE',
        entityId: clean,
        newValues: {
          phone: clean,
          whatsappOptedOut: optedOut,
          updatedAt: new Date().toISOString(),
        },
      },
    });
  }

  private static parseFromField(rawFrom: string): { name: string; email: string } {
    const clean = sanitizeEmailHeader(rawFrom, 140);
    const match = /^(.*?)<([^>]+)>$/.exec(clean);
    if (match?.[2]) {
      return {
        name: (match[1] || 'NAVA CREATIONS').trim().replace(/^["']|["']$/g, '') || 'NAVA CREATIONS',
        email: match[2].trim(),
      };
    }
    return { name: 'NAVA CREATIONS', email: clean || 'orders@navacreations.in' };
  }

  /**
   * Unified transactional email sender (Resend, Brevo, generic SMTP, and isolated test capture).
   * Reused by order outbox, Enquiry notifications, and Email OTP fallback.
   */
  static async sendRawTransactionalEmail(params: {
    to: string;
    subject: string;
    html: string;
    text: string;
    attachments?: EmailAttachmentPayload[];
    skipSuppressionCheck?: boolean;
  }): Promise<{
    status: NotificationStatus;
    provider: string;
    providerMessageId?: string | null;
    errorMessage?: string | null;
    suppressedReason?: string | null;
  }> {
    const safeTo = sanitizeEmailHeader(params.to, 180);
    const safeSubject = sanitizeEmailHeader(params.subject, 180);
    const safeText = redactSensitiveText(params.text);
    const safeHtml = redactSensitiveText(params.html);
    const attachments = params.attachments || [];

    if (!params.skipSuppressionCheck) {
      const sup = await this.isEmailSuppressed(safeTo);
      if (sup.suppressed) {
        return {
          status: 'BOUNCED',
          provider: 'SUPPRESSED',
          suppressedReason: sup.reason || 'Recipient address is suppressed.',
          errorMessage: sup.reason || 'Recipient address is suppressed.',
        };
      }
    }

    // Isolated test capture transport: NEVER hits external network even if keys exist in shell
    if (this.isCaptureModeActive()) {
      const firstAtt = attachments[0];
      recordCaptured({
        channel: 'EMAIL',
        to: safeTo,
        subject: safeSubject,
        textPreview: safeText.slice(0, 240),
        hasAttachment: attachments.length > 0,
        attachmentFilename: firstAtt?.filename,
        attachmentBytes: firstAtt?.content?.byteLength,
        capturedAt: new Date().toISOString(),
      });
      return {
        status: 'TEST_CAPTURED',
        provider: 'TEST_CAPTURE',
        providerMessageId: `cap_${crypto.randomBytes(6).toString('hex')}`,
      };
    }

    const cfg = this.getChannelConfigurationStatus();
    const fromEmail = sanitizeEmailHeader(
      process.env.EMAIL_FROM || process.env.SMTP_FROM || 'NAVA CREATIONS <orders@navacreations.in>',
      160
    );

    if (cfg.emailProvider === 'RESEND') {
      try {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: fromEmail,
            to: [safeTo],
            subject: safeSubject,
            html: safeHtml,
            text: safeText,
            ...(attachments.length > 0
              ? {
                  attachments: attachments.map((a) => ({
                    filename: sanitizeEmailHeader(a.filename, 80),
                    content: Buffer.from(a.content).toString('base64'),
                  })),
                }
              : {}),
          }),
          signal: AbortSignal.timeout(10000),
        });
        const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
        if (!res.ok) {
          return {
            status: 'FAILED',
            provider: 'RESEND',
            errorMessage: redactSensitiveText(data.message || `Resend HTTP ${res.status}`),
          };
        }
        return { status: 'SENT', provider: 'RESEND', providerMessageId: data.id || null };
      } catch (err) {
        return {
          status: 'FAILED',
          provider: 'RESEND',
          errorMessage: err instanceof Error ? err.message : 'Resend request timed out',
        };
      }
    }

    if (cfg.emailProvider === 'BREVO') {
      try {
        const sender = this.parseFromField(fromEmail);
        const res = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: {
            'api-key': String(process.env.BREVO_API_KEY || '').trim(),
            'Content-Type': 'application/json',
            accept: 'application/json',
          },
          body: JSON.stringify({
            sender,
            to: [{ email: safeTo }],
            subject: safeSubject,
            htmlContent: safeHtml,
            textContent: safeText,
            ...(attachments.length > 0
              ? {
                  attachment: attachments.map((a) => ({
                    name: sanitizeEmailHeader(a.filename, 80),
                    content: Buffer.from(a.content).toString('base64'),
                  })),
                }
              : {}),
          }),
          signal: AbortSignal.timeout(10000),
        });
        const data = (await res.json().catch(() => ({}))) as { messageId?: string; message?: string };
        if (!res.ok) {
          return {
            status: 'FAILED',
            provider: 'BREVO',
            errorMessage: redactSensitiveText(data.message || `Brevo HTTP ${res.status}`),
          };
        }
        return { status: 'SENT', provider: 'BREVO', providerMessageId: data.messageId || null };
      } catch (err) {
        return {
          status: 'FAILED',
          provider: 'BREVO',
          errorMessage: err instanceof Error ? err.message : 'Brevo request timed out',
        };
      }
    }

    if (cfg.emailProvider === 'SMTP') {
      try {
        const port = Number(process.env.SMTP_PORT || 587);
        const transporter = nodemailer.createTransport({
          host: process.env.SMTP_HOST,
          port,
          secure: port === 465,
          auth: {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS,
          },
          connectionTimeout: 8000,
          greetingTimeout: 8000,
          socketTimeout: 10000,
        });
        const info = await transporter.sendMail({
          from: fromEmail,
          to: safeTo,
          subject: safeSubject,
          html: safeHtml,
          text: safeText,
          ...(attachments.length > 0
            ? {
                attachments: attachments.map((a) => ({
                  filename: sanitizeEmailHeader(a.filename, 80),
                  content: Buffer.from(a.content),
                  contentType: a.contentType || 'application/pdf',
                })),
              }
            : {}),
        });
        return { status: 'SENT', provider: 'SMTP', providerMessageId: info.messageId || null };
      } catch (err) {
        return {
          status: 'FAILED',
          provider: 'SMTP',
          errorMessage: err instanceof Error ? err.message : 'SMTP delivery failed',
        };
      }
    }

    return { status: 'SKIPPED_UNCONFIGURED', provider: 'NONE' };
  }

  private static async sendWhatsAppCloudAdapter(params: {
    toDigits: string;
    templateName: string;
    bodyParams: string[];
  }): Promise<{
    status: NotificationStatus;
    provider: string;
    providerMessageId?: string | null;
    errorMessage?: string | null;
  }> {
    if (this.isCaptureModeActive()) {
      recordCaptured({
        channel: 'WHATSAPP',
        to: params.toDigits,
        textPreview: `${params.templateName}: ${params.bodyParams.join(' | ')}`.slice(0, 240),
        hasAttachment: false,
        capturedAt: new Date().toISOString(),
      });
      return {
        status: 'TEST_CAPTURED',
        provider: 'TEST_CAPTURE',
        providerMessageId: `cap_wa_${crypto.randomBytes(5).toString('hex')}`,
      };
    }

    const cfg = this.getChannelConfigurationStatus();
    if (!cfg.whatsappCloudConfigured) {
      return { status: 'SKIPPED_UNCONFIGURED', provider: 'NONE' };
    }

    const accessToken = (process.env.WHATSAPP_CLOUD_ACCESS_TOKEN || process.env.WHATSAPP_CLOUD_TOKEN || '').trim();
    const phoneNumberId = (process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID || process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
    const langCode = (process.env.WHATSAPP_CLOUD_TEMPLATE_LANG || 'en').trim();

    try {
      const res = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(phoneNumberId)}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: params.toDigits,
          type: 'template',
          template: {
            name: params.templateName,
            language: { code: langCode },
            components: [
              {
                type: 'body',
                parameters: params.bodyParams.map((text) => ({ type: 'text', text })),
              },
            ],
          },
        }),
        signal: AbortSignal.timeout(8000),
      });
      const data = (await res.json().catch(() => ({}))) as {
        messages?: Array<{ id?: string }>;
        error?: { message?: string };
      };
      if (!res.ok) {
        return {
          status: 'FAILED',
          provider: 'META_CLOUD',
          errorMessage: redactSensitiveText(data.error?.message || `WhatsApp Cloud HTTP ${res.status}`),
        };
      }
      return {
        status: 'SENT',
        provider: 'META_CLOUD',
        providerMessageId: data.messages?.[0]?.id || null,
      };
    } catch (err) {
      return {
        status: 'FAILED',
        provider: 'META_CLOUD',
        errorMessage: err instanceof Error ? err.message : 'WhatsApp Cloud request timed out',
      };
    }
  }

  private static async sendDltSmsAdapter(params: {
    toDigits: string;
    message: string;
    dltTemplateEnvKey: string;
    orderNumber: string;
  }): Promise<{
    status: NotificationStatus;
    provider: string;
    providerMessageId?: string | null;
    errorMessage?: string | null;
  }> {
    if (this.isCaptureModeActive()) {
      recordCaptured({
        channel: 'SMS',
        to: params.toDigits,
        textPreview: redactSensitiveText(params.message).slice(0, 160),
        hasAttachment: false,
        capturedAt: new Date().toISOString(),
      });
      return {
        status: 'TEST_CAPTURED',
        provider: 'TEST_CAPTURE',
        providerMessageId: `cap_sms_${crypto.randomBytes(5).toString('hex')}`,
      };
    }

    const cfg = this.getChannelConfigurationStatus();
    if (!cfg.dltSmsConfigured) {
      return { status: 'SKIPPED_UNCONFIGURED', provider: 'NONE' };
    }

    const apiKey = (process.env.SMS_API_KEY || '').trim();
    const senderId = (process.env.SMS_SENDER_ID || 'NAVACR').trim();
    const entityId = (process.env.SMS_DLT_ENTITY_ID || '').trim();
    const templateId = (process.env[params.dltTemplateEnvKey] || process.env.SMS_DLT_TEMPLATE_ID || '').trim();

    try {
      if (cfg.smsProvider === 'FAST2SMS') {
        const local10 = params.toDigits.slice(-10);
        const res = await fetch('https://www.fast2sms.com/dev/bulkV2', {
          method: 'POST',
          headers: {
            authorization: apiKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            route: templateId ? 'dlt' : 'q',
            sender_id: senderId,
            message: templateId || params.message,
            variables_values: templateId ? `${params.orderNumber}|` : undefined,
            numbers: local10,
          }),
          signal: AbortSignal.timeout(8000),
        });
        const data = (await res.json().catch(() => ({}))) as { request_id?: string; message?: string[] | string };
        if (!res.ok) {
          return {
            status: 'FAILED',
            provider: 'FAST2SMS',
            errorMessage: redactSensitiveText(
              Array.isArray(data.message) ? data.message.join(', ') : data.message || `Fast2SMS HTTP ${res.status}`
            ),
          };
        }
        return { status: 'SENT', provider: 'FAST2SMS', providerMessageId: data.request_id || null };
      }

      const endpoint =
        cfg.smsProvider === 'GENERIC_DLT' && process.env.SMS_DLT_ENDPOINT_URL
          ? process.env.SMS_DLT_ENDPOINT_URL.trim()
          : 'https://control.msg91.com/api/v5/flow';

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          authkey: apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          template_id: templateId,
          sender: senderId,
          entity_id: entityId,
          short_url: '0',
          recipients: [
            {
              mobiles: params.toDigits,
              order_number: params.orderNumber,
              message: params.message,
            },
          ],
        }),
        signal: AbortSignal.timeout(8000),
      });
      const data = (await res.json().catch(() => ({}))) as { request_id?: string; message?: string };
      if (!res.ok) {
        return {
          status: 'FAILED',
          provider: cfg.smsProvider,
          errorMessage: redactSensitiveText(data.message || `SMS HTTP ${res.status}`),
        };
      }
      return { status: 'SENT', provider: cfg.smsProvider, providerMessageId: data.request_id || null };
    } catch (err) {
      return {
        status: 'FAILED',
        provider: cfg.smsProvider,
        errorMessage: err instanceof Error ? err.message : 'SMS request timed out',
      };
    }
  }

  /**
   * Builds final PDF receipt attachment using frozen Part A snapshot ONLY when eligible.
   */
  private static async buildReceiptPdfAttachment(
    orderNumber: string,
    eventType: NotificationLifecycleEvent,
    paymentMethod?: string | null
  ): Promise<EmailAttachmentPayload | null> {
    if (!shouldAttachReceiptPdf(eventType, paymentMethod)) {
      return null;
    }
    try {
      const { OrderDocumentService } = await import('./order-document-service');
      const { generateOrderReceiptPdf } = await import('./order-pdf-generator');
      const doc = await OrderDocumentService.issueOrderDocumentIfEligible(orderNumber);
      if (!doc) return null;
      const snapshot = doc.snapshotJson as unknown as Parameters<typeof generateOrderReceiptPdf>[0];
      const pdfBytes = await generateOrderReceiptPdf(snapshot);
      const safeOrder = orderNumber.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || 'order';
      const prefix = doc.documentType === 'TAX_INVOICE' ? 'NAVA-Tax-Invoice' : 'NAVA-Receipt';
      return {
        filename: `${prefix}-${safeOrder}.pdf`,
        content: pdfBytes,
        contentType: 'application/pdf',
      };
    } catch (err) {
      console.warn(
        '[NotificationService:PDF] Non-blocking receipt PDF generation warning:',
        err instanceof Error ? err.message : String(err)
      );
      return null;
    }
  }

  /**
   * Inserts customer outbox rows (PENDING) INSIDE the same Prisma transaction as the order/payment state change.
   * Guarantees zero lost messages if the server crashes between DB commit and HTTP send.
   */
  static async enqueueOutboxInTx(
    tx: Prisma.TransactionClient,
    rawEvent: NotificationEventType | string,
    order: {
      id: string;
      orderNumber: string;
      paymentMethod?: string | null;
      shippingAddress?: { email?: string | null; phone?: string | null } | null;
      customer?: { email?: string | null; phone?: string | null } | null;
    },
    opts?: {
      channels?: NotificationChannel[];
      idempotencySuffix?: string;
      recipientType?: 'CUSTOMER' | 'STUDIO';
      payloadPreview?: string;
    }
  ): Promise<void> {
    const eventType = normalizeNotificationEventType(rawEvent);
    const channels = opts?.channels?.length
      ? opts.channels
      : (['EMAIL', 'WHATSAPP', 'SMS'] as NotificationChannel[]);
    const suffix = opts?.idempotencySuffix ? `:${opts.idempotencySuffix}` : '';
    const email = this.resolveRealEmail({
      id: order.id,
      orderNumber: order.orderNumber,
      totalPaise: 0,
      customer: order.customer,
      shippingAddress: order.shippingAddress,
    });
    const phoneDigits = this.resolvePhone({
      id: order.id,
      orderNumber: order.orderNumber,
      totalPaise: 0,
      customer: order.customer,
      shippingAddress: order.shippingAddress,
    });
    const willAttachPdf = shouldAttachReceiptPdf(eventType, order.paymentMethod);

    const rows: Prisma.NotificationDeliveryCreateManyInput[] = [];
    for (const channel of channels) {
      const recipient = channel === 'EMAIL' ? email : phoneDigits;
      if (!recipient) continue;
      rows.push({
        orderId: order.id,
        orderNumber: order.orderNumber,
        channel,
        eventType,
        recipient,
        recipientType: opts?.recipientType || 'CUSTOMER',
        status: 'PENDING',
        idempotencyKey: `notif:${order.orderNumber}:${eventType}:${channel}${suffix}`,
        payloadPreview: opts?.payloadPreview
          ? redactSensitiveText(opts.payloadPreview).slice(0, 500)
          : `Queued ${eventType.replace(/_/g, ' ').toLowerCase()}`,
        hasPdfAttachment: channel === 'EMAIL' ? willAttachPdf : false,
        attemptCount: 0,
        attempts: 0,
        maxAttempts: OUTBOX_DEFAULT_MAX_ATTEMPTS,
        nextRetryAt: new Date(),
      });
    }
    if (rows.length > 0) {
      await tx.notificationDelivery.createMany({
        data: rows,
        skipDuplicates: true,
      });
    }
  }

  /**
   * Schedules best-effort immediate outbox processing after the HTTP response finishes
   * using Next.js 15 `after()`. Falls back safely when called outside a request context.
   */
  static scheduleImmediateOutboxFlush(orderNumber?: string): void {
    const task = async () => {
      try {
        await this.processPendingOutboxBatch({ limit: 10, orderNumber });
      } catch {
        // Cron sweeper guarantees retry on failure
      }
    };
    try {
      after(task);
    } catch {
      void task();
    }
  }

  private static async persistDelivery(params: {
    orderId?: string | null;
    orderNumber: string;
    channel: NotificationChannel;
    eventType: NotificationLifecycleEvent;
    recipient: string;
    status: NotificationStatus;
    provider?: string | null;
    providerMessageId?: string | null;
    idempotencyKey: string;
    payloadPreview: string;
    errorMessage?: string | null;
    suppressedReason?: string | null;
    hasPdfAttachment?: boolean;
    whatsappShareUrl?: string;
    forceResend?: boolean;
  }): Promise<OrderNotificationRecord> {
    const now = new Date();
    const safePreview = redactSensitiveText(params.payloadPreview).slice(0, 500);
    let recordId = `notif_${crypto.randomUUID()}`;
    let attemptCount = 1;
    let attempts = 1;
    let sentAtIso = now.toISOString();

    try {
      const existing = await prisma.notificationDelivery.findUnique({
        where: { idempotencyKey: params.idempotencyKey },
      });

      const isTerminalSuccess = params.status === 'SENT' || params.status === 'TEST_CAPTURED';

      if (existing && !params.forceResend && existing.status !== 'PENDING' && existing.status !== 'RETRY_PENDING') {
        return {
          id: existing.id,
          channel: existing.channel as NotificationChannel,
          eventType: existing.eventType as NotificationEventType,
          recipient: existing.recipient,
          status: existing.status as NotificationStatus,
          provider: existing.provider,
          providerMessageId: existing.providerMessageId,
          messagePreview: existing.payloadPreview || safePreview,
          errorMessage: existing.errorMessage,
          suppressedReason: existing.suppressedReason,
          hasPdfAttachment: existing.hasPdfAttachment,
          attemptCount: existing.attemptCount,
          attempts: existing.attempts,
          maxAttempts: existing.maxAttempts,
          nextRetryAt: existing.nextRetryAt ? existing.nextRetryAt.toISOString() : null,
          whatsappShareUrl: params.whatsappShareUrl,
          sentAt: (existing.sentAt || existing.createdAt).toISOString(),
        };
      }

      if (existing) {
        const nextAttempts = existing.attempts + 1;
        const shouldRetry = params.status === 'FAILED' && nextAttempts < existing.maxAttempts;
        const resolvedStatus: NotificationStatus = shouldRetry ? 'RETRY_PENDING' : params.status;
        const nextRetryAt = shouldRetry
          ? new Date(now.getTime() + computeOutboxRetryDelayMs(nextAttempts))
          : null;

        const updated = await prisma.notificationDelivery.update({
          where: { id: existing.id },
          data: {
            recipient: params.recipient,
            status: resolvedStatus,
            provider: params.provider || null,
            providerMessageId: params.providerMessageId || null,
            payloadPreview: safePreview,
            errorMessage: params.errorMessage || null,
            suppressedReason: params.suppressedReason || null,
            hasPdfAttachment: Boolean(params.hasPdfAttachment || existing.hasPdfAttachment),
            attemptCount: { increment: 1 },
            attempts: nextAttempts,
            lastAttemptAt: now,
            nextRetryAt,
            sentAt: isTerminalSuccess ? now : existing.sentAt,
          },
        });
        recordId = updated.id;
        attemptCount = updated.attemptCount;
        attempts = updated.attempts;
        sentAtIso = (updated.sentAt || updated.updatedAt).toISOString();

        // Mirror initial completion from PENDING/RETRY_PENDING/PROCESSING_CLAIM into ORDER_NOTIFICATION audit trail
        if (
          existing.status === 'PENDING' ||
          existing.status === 'RETRY_PENDING' ||
          existing.status === 'PROCESSING_CLAIM'
        ) {
          await prisma.auditLog
            .create({
              data: {
                action: `${params.eventType}_${params.channel}`,
                entity: 'ORDER_NOTIFICATION',
                entityId: params.orderNumber,
                newValues: {
                  deliveryId: updated.id,
                  channel: params.channel,
                  eventType: params.eventType,
                  recipient: params.recipient,
                  status: resolvedStatus,
                  provider: params.provider || null,
                  hasPdfAttachment: Boolean(params.hasPdfAttachment),
                  messagePreview: safePreview,
                  whatsappShareUrl: params.whatsappShareUrl,
                  sentAt: sentAtIso,
                },
              },
            })
            .catch(() => {});
        }
      } else {
        const shouldRetry = params.status === 'FAILED';
        const resolvedStatus: NotificationStatus = shouldRetry ? 'RETRY_PENDING' : params.status;
        const created = await prisma.notificationDelivery.create({
          data: {
            orderId: params.orderId || null,
            orderNumber: params.orderNumber,
            channel: params.channel,
            eventType: params.eventType,
            recipient: params.recipient,
            recipientType: 'CUSTOMER',
            status: resolvedStatus,
            provider: params.provider || null,
            providerMessageId: params.providerMessageId || null,
            idempotencyKey: params.idempotencyKey,
            payloadPreview: safePreview,
            errorMessage: params.errorMessage || null,
            suppressedReason: params.suppressedReason || null,
            hasPdfAttachment: Boolean(params.hasPdfAttachment),
            attemptCount: 1,
            attempts: 1,
            maxAttempts: OUTBOX_DEFAULT_MAX_ATTEMPTS,
            lastAttemptAt: now,
            nextRetryAt: shouldRetry ? new Date(now.getTime() + computeOutboxRetryDelayMs(1)) : null,
            sentAt: isTerminalSuccess ? now : null,
          },
        });
        recordId = created.id;
        attemptCount = created.attemptCount;
        attempts = created.attempts;
        sentAtIso = (created.sentAt || created.createdAt).toISOString();

        await prisma.auditLog
          .create({
            data: {
              action: `${params.eventType}_${params.channel}`,
              entity: 'ORDER_NOTIFICATION',
              entityId: params.orderNumber,
              newValues: {
                deliveryId: created.id,
                channel: params.channel,
                eventType: params.eventType,
                recipient: params.recipient,
                status: resolvedStatus,
                provider: params.provider || null,
                hasPdfAttachment: Boolean(params.hasPdfAttachment),
                messagePreview: safePreview,
                whatsappShareUrl: params.whatsappShareUrl,
                sentAt: sentAtIso,
              },
            },
          })
          .catch(() => {});
      }
    } catch (dbErr) {
      const prismaCode =
        dbErr && typeof dbErr === 'object' && 'code' in dbErr
          ? String((dbErr as { code?: unknown }).code || '')
          : '';
      const msg = dbErr instanceof Error ? dbErr.message : String(dbErr);
      // Gracefully ignore FK races when an async after() flush runs after a test order is deleted
      if (prismaCode === 'P2003' || msg.includes('notification_deliveries_order_id_fkey')) {
        return {
          id: recordId,
          channel: params.channel,
          eventType: params.eventType,
          recipient: params.recipient,
          status: 'SUPPRESSED_STALE',
          provider: 'ORDER_DELETED',
          messagePreview: safePreview,
          suppressedReason: 'Order was removed before delivery log write completed.',
          hasPdfAttachment: Boolean(params.hasPdfAttachment),
          attemptCount,
          attempts,
          sentAt: sentAtIso,
        };
      }
      console.warn('[NotificationService:persistDelivery] Non-blocking DB log warning:', msg);
    }

    return {
      id: recordId,
      channel: params.channel,
      eventType: params.eventType,
      recipient: params.recipient,
      status: params.status,
      provider: params.provider || null,
      providerMessageId: params.providerMessageId || null,
      messagePreview: safePreview,
      errorMessage: params.errorMessage || null,
      suppressedReason: params.suppressedReason || null,
      hasPdfAttachment: Boolean(params.hasPdfAttachment),
      attemptCount,
      attempts,
      whatsappShareUrl: params.whatsappShareUrl,
      sentAt: sentAtIso,
    };
  }

  /**
   * Unified non-blocking, DB-idempotent dispatcher across Email, WhatsApp Cloud, and India DLT SMS.
   * Performs mandatory live-order stale suppression and email bounce suppression checks before transmitting,
   * and attaches the frozen Part A PDF receipt strictly on final-bill milestones.
   */
  static async dispatchLifecycleNotification(
    rawEvent: NotificationEventType | string,
    order: NotificationOrderPayload,
    options?: DispatchLifecycleOptions
  ): Promise<OrderNotificationRecord[]> {
    const eventType = normalizeNotificationEventType(rawEvent);
    const channels = options?.channels?.length
      ? options.channels
      : (['EMAIL', 'WHATSAPP', 'SMS'] as NotificationChannel[]);
    const studioMeta = await this.loadStudioMessagingMeta();
    const customerEmail = this.resolveRealEmail(order);
    const phoneDigits = this.resolvePhone(order);
    const customerName = this.resolveRecipientName(order);
    const trackingNumber = order.trackingNumber || order.courierAwb || order.payment?.courierAwb || null;
    const claimedUtr = order.payment?.claimedUtr || null;
    const verifiedTxId = order.payment?.verifiedTransactionId || null;

    // Live DB state check for mandatory stale suppression before sending
    let staleDecision: { suppressed: boolean; reason?: string } = { suppressed: false };
    if (!options?.bypassStaleCheck) {
      try {
        const live = await prisma.order.findFirst({
          where: { OR: [{ orderNumber: order.orderNumber }, { id: order.id }] },
          select: {
            status: true,
            paymentState: true,
            payments: { orderBy: { createdAt: 'desc' }, take: 1, select: { status: true } },
          },
        });
        if (live) {
          staleDecision = evaluateStaleSuppression(eventType, {
            status: live.status,
            paymentState: live.paymentState,
            paymentStatus: live.payments[0]?.status ?? null,
          });
        } else {
          staleDecision = evaluateStaleSuppression(eventType, {
            status: order.status,
            paymentState: order.paymentState,
            paymentStatus: order.payment?.status ?? null,
          });
        }
      } catch {
        staleDecision = evaluateStaleSuppression(eventType, {
          status: order.status,
          paymentState: order.paymentState,
          paymentStatus: order.payment?.status ?? null,
        });
      }
    }

    const rendered = renderNotificationTemplates({
      eventType,
      orderNumber: order.orderNumber,
      totalPaise: order.totalPaise,
      paymentMethod: order.paymentMethod,
      customerName,
      hasUserAccount: Boolean(order.userId),
      items: (order.items || []).map((i) => ({
        title: i.title,
        sku: i.sku,
        quantity: i.quantity,
        unitPricePaise: i.unitPricePaise,
        totalPaise: i.totalPaise,
      })),
      claimedUtr,
      verifiedTransactionId: verifiedTxId,
      courierName: order.courierName || (trackingNumber ? 'BlueDart Express' : null),
      trackingNumber,
      trackingUrl: order.trackingUrl,
      reason: options?.reason,
      hasSubmittedPaymentProof:
        typeof options?.hasSubmittedPaymentProof === 'boolean'
          ? options.hasSubmittedPaymentProof
          : Boolean(claimedUtr || verifiedTxId),
      underReviewEtaText: studioMeta.underReviewEtaText,
      createdAt: order.createdAt,
      storefrontOrigin: this.getBaseUrl(),
      studioSupportPhone: studioMeta.studioSupportPhone,
    });

    const results: OrderNotificationRecord[] = [];
    const suffix = options?.idempotencySuffix ? `:${options.idempotencySuffix}` : '';

    // Pre-generate final PDF receipt once if email is queued for a final-bill milestone
    let cachedPdfAttachment: EmailAttachmentPayload | null = null;
    if (
      !staleDecision.suppressed &&
      channels.includes('EMAIL') &&
      customerEmail &&
      shouldAttachReceiptPdf(eventType, order.paymentMethod)
    ) {
      cachedPdfAttachment = await this.buildReceiptPdfAttachment(
        order.orderNumber,
        eventType,
        order.paymentMethod
      );
    }

    for (const channel of channels) {
      const idempotencyKey = `notif:${order.orderNumber}:${eventType}:${channel}${suffix}`;

      if (!options?.forceResend) {
        try {
          const existing = await prisma.notificationDelivery.findUnique({
            where: { idempotencyKey },
          });
          if (existing && existing.status !== 'PENDING' && existing.status !== 'RETRY_PENDING') {
            results.push({
              id: existing.id,
              channel: existing.channel as NotificationChannel,
              eventType: existing.eventType as NotificationEventType,
              recipient: existing.recipient,
              status: existing.status as NotificationStatus,
              provider: existing.provider,
              providerMessageId: existing.providerMessageId,
              messagePreview: existing.payloadPreview || rendered.payloadPreview,
              errorMessage: existing.errorMessage,
              suppressedReason: existing.suppressedReason,
              hasPdfAttachment: existing.hasPdfAttachment,
              attemptCount: existing.attemptCount,
              attempts: existing.attempts,
              maxAttempts: existing.maxAttempts,
              whatsappShareUrl:
                channel === 'WHATSAPP' && phoneDigits
                  ? `https://wa.me/${phoneDigits}?text=${encodeURIComponent(rendered.whatsappMessage)}`
                  : undefined,
              sentAt: (existing.sentAt || existing.createdAt).toISOString(),
            });
            continue;
          }
        } catch {
          // Proceed cleanly if DB unavailable in offline mode
        }
      }

      if (staleDecision.suppressed) {
        const recipient = channel === 'EMAIL' ? customerEmail : phoneDigits;
        if (!recipient) continue;
        results.push(
          await this.persistDelivery({
            orderId: order.id,
            orderNumber: order.orderNumber,
            channel,
            eventType,
            recipient,
            status: 'SUPPRESSED_STALE',
            provider: 'STALE_GUARD',
            idempotencyKey,
            payloadPreview: `[Suppressed stale] ${rendered.emailSubject}`,
            suppressedReason: staleDecision.reason || 'Superseded by newer order state.',
            forceResend: options?.forceResend,
          })
        );
        continue;
      }

      if (channel === 'EMAIL') {
        if (!customerEmail) continue;
        const emailResult = await this.sendRawTransactionalEmail({
          to: customerEmail,
          subject: rendered.emailSubject,
          html: rendered.emailHtml,
          text: rendered.emailText,
          attachments: cachedPdfAttachment ? [cachedPdfAttachment] : undefined,
        });
        const attNote = cachedPdfAttachment
          ? ` [PDF: ${cachedPdfAttachment.filename}, ${cachedPdfAttachment.content.byteLength}B]`
          : '';
        results.push(
          await this.persistDelivery({
            orderId: order.id,
            orderNumber: order.orderNumber,
            channel: 'EMAIL',
            eventType,
            recipient: customerEmail,
            status: emailResult.status,
            provider: emailResult.provider,
            providerMessageId: emailResult.providerMessageId,
            idempotencyKey,
            payloadPreview: `${rendered.emailSubject}${
              claimedUtr || verifiedTxId ? ` (Ref ${maskUtrLast4(verifiedTxId || claimedUtr)})` : ''
            }${attNote} | ${rendered.safeTrackUrl}`,
            errorMessage: emailResult.errorMessage,
            suppressedReason: emailResult.suppressedReason,
            hasPdfAttachment: Boolean(cachedPdfAttachment),
            forceResend: options?.forceResend,
          })
        );
      } else if (channel === 'WHATSAPP') {
        if (!phoneDigits) continue;
        const shareUrl = `https://wa.me/${phoneDigits}?text=${encodeURIComponent(rendered.whatsappMessage)}`;
        const optedOut = await this.isWhatsAppOptedOut(phoneDigits);
        if (optedOut) {
          results.push(
            await this.persistDelivery({
              orderId: order.id,
              orderNumber: order.orderNumber,
              channel: 'WHATSAPP',
              eventType,
              recipient: phoneDigits,
              status: 'SKIPPED_UNCONFIGURED',
              provider: 'OPT_OUT',
              idempotencyKey,
              payloadPreview: 'Skipped per customer WhatsApp opt-out preference',
              whatsappShareUrl: shareUrl,
              forceResend: options?.forceResend,
            })
          );
          continue;
        }
        const waResult = await this.sendWhatsAppCloudAdapter({
          toDigits: phoneDigits,
          templateName: rendered.whatsappMetaTemplateName,
          bodyParams: rendered.whatsappMetaBodyParams,
        });
        results.push(
          await this.persistDelivery({
            orderId: order.id,
            orderNumber: order.orderNumber,
            channel: 'WHATSAPP',
            eventType,
            recipient: phoneDigits,
            status: waResult.status,
            provider: waResult.provider,
            providerMessageId: waResult.providerMessageId,
            idempotencyKey,
            payloadPreview: rendered.whatsappMessage,
            errorMessage: waResult.errorMessage,
            whatsappShareUrl: shareUrl,
            forceResend: options?.forceResend,
          })
        );
      } else if (channel === 'SMS') {
        if (!phoneDigits) continue;
        const smsResult = await this.sendDltSmsAdapter({
          toDigits: phoneDigits,
          message: rendered.smsDltText,
          dltTemplateEnvKey: rendered.dltTemplateEnvKey,
          orderNumber: order.orderNumber,
        });
        results.push(
          await this.persistDelivery({
            orderId: order.id,
            orderNumber: order.orderNumber,
            channel: 'SMS',
            eventType,
            recipient: phoneDigits,
            status: smsResult.status,
            provider: smsResult.provider,
            providerMessageId: smsResult.providerMessageId,
            idempotencyKey,
            payloadPreview: rendered.smsDltText,
            errorMessage: smsResult.errorMessage,
            forceResend: options?.forceResend,
          })
        );
      }
    }

    return results;
  }

  /**
   * Race-safe PostgreSQL outbox worker using `FOR UPDATE SKIP LOCKED`.
   * Re-checks live order state for stale suppression, skips suppressed bounced addresses,
   * attaches frozen Part A PDF receipts on final-bill milestones, applies exponential backoff
   * (2m -> 10m -> 30m), dead-letters after maxAttempts, and records worker heartbeat.
   */
  static async processPendingOutboxBatch(opts?: {
    limit?: number;
    orderNumber?: string;
    recordHeartbeat?: boolean;
  }): Promise<{
    claimed: number;
    sent: number;
    captured: number;
    skipped: number;
    suppressedStale: number;
    bounced: number;
    retried: number;
    failed: number;
  }> {
    const limit = Math.max(1, Math.min(50, opts?.limit ?? 20));
    const stats = {
      claimed: 0,
      sent: 0,
      captured: 0,
      skipped: 0,
      suppressedStale: 0,
      bounced: 0,
      retried: 0,
      failed: 0,
    };

    const claimedIds = await prisma.$transaction(async (tx) => {
      const rows = opts?.orderNumber
        ? await tx.$queryRaw<Array<{ id: string }>>`
            SELECT "id" FROM "notification_deliveries"
            WHERE (
              "status" IN ('PENDING', 'RETRY_PENDING')
              OR ("status" = 'PROCESSING_CLAIM' AND "last_attempt_at" < NOW() - INTERVAL '5 minutes')
            )
              AND "order_number" = ${opts.orderNumber}
              AND ("next_retry_at" IS NULL OR "next_retry_at" <= NOW())
              AND "attempts" < "max_attempts"
            ORDER BY "created_at" ASC
            LIMIT ${limit}
            FOR UPDATE SKIP LOCKED
          `
        : await tx.$queryRaw<Array<{ id: string }>>`
            SELECT "id" FROM "notification_deliveries"
            WHERE (
              "status" IN ('PENDING', 'RETRY_PENDING')
              OR ("status" = 'PROCESSING_CLAIM' AND "last_attempt_at" < NOW() - INTERVAL '5 minutes')
            )
              AND ("next_retry_at" IS NULL OR "next_retry_at" <= NOW())
              AND "attempts" < "max_attempts"
            ORDER BY "created_at" ASC
            LIMIT ${limit}
            FOR UPDATE SKIP LOCKED
          `;

      if (rows.length === 0) return [] as string[];
      const ids = rows.map((r) => r.id);
      await tx.notificationDelivery.updateMany({
        where: { id: { in: ids } },
        data: {
          status: 'PROCESSING_CLAIM',
          lastAttemptAt: new Date(),
        },
      });
      return ids;
    });

    stats.claimed = claimedIds.length;

    const { OrderService } = await import('./order-service');
    for (const id of claimedIds) {
      const row = await prisma.notificationDelivery.findUnique({ where: { id } });
      if (!row) continue;

      try {
        const order = await OrderService.getOrder(row.orderNumber);
        if (!order) {
          await prisma.notificationDelivery.update({
            where: { id: row.id },
            data: {
              status: 'SUPPRESSED_STALE',
              suppressedReason: 'Order no longer exists.',
              provider: 'STALE_GUARD',
              nextRetryAt: null,
            },
          });
          stats.suppressedStale++;
          continue;
        }

        const results = await this.dispatchLifecycleNotification(
          row.eventType as NotificationEventType,
          order,
          {
            channels: [row.channel as NotificationChannel],
            forceResend: true,
            idempotencySuffix: row.idempotencyKey.startsWith(
              `notif:${row.orderNumber}:${row.eventType}:${row.channel}:`
            )
              ? row.idempotencyKey.slice(
                  `notif:${row.orderNumber}:${row.eventType}:${row.channel}:`.length
                )
              : undefined,
          }
        );

        const r = results[0];
        if (!r) {
          await prisma.notificationDelivery.update({
            where: { id: row.id },
            data: {
              status: 'SUPPRESSED_STALE',
              suppressedReason: 'Recipient contact missing at send time.',
              nextRetryAt: null,
            },
          });
          stats.suppressedStale++;
        } else if (r.status === 'SENT') stats.sent++;
        else if (r.status === 'TEST_CAPTURED') stats.captured++;
        else if (r.status === 'SUPPRESSED_STALE') stats.suppressedStale++;
        else if (r.status === 'BOUNCED') stats.bounced++;
        else if (r.status === 'SKIPPED_UNCONFIGURED') stats.skipped++;
        else if (r.status === 'FAILED') {
          const fresh = await prisma.notificationDelivery.findUnique({
            where: { id: row.id },
            select: { status: true },
          });
          if (fresh?.status === 'RETRY_PENDING') stats.retried++;
          else stats.failed++;
        }
      } catch (err) {
        const nextAttempts = row.attempts + 1;
        const deadLetter = nextAttempts >= row.maxAttempts;
        await prisma.notificationDelivery
          .update({
            where: { id: row.id },
            data: {
              status: deadLetter ? 'FAILED' : 'RETRY_PENDING',
              attempts: nextAttempts,
              attemptCount: { increment: 1 },
              errorMessage: redactSensitiveText(
                err instanceof Error ? err.message : 'Outbox worker error'
              ),
              nextRetryAt: deadLetter
                ? null
                : new Date(Date.now() + computeOutboxRetryDelayMs(nextAttempts)),
            },
          })
          .catch(() => {});
        if (deadLetter) stats.failed++;
        else stats.retried++;
      }
    }

    if (opts?.recordHeartbeat !== false) {
      await prisma.systemHeartbeat
        .upsert({
          where: { jobName: 'process-notifications' },
          update: {
            lastRunAt: new Date(),
            lastStatus: stats.failed > 0 ? 'WARN' : 'OK',
            processedCount: stats.claimed,
            meta: stats as unknown as Prisma.InputJsonValue,
          },
          create: {
            jobName: 'process-notifications',
            lastRunAt: new Date(),
            lastStatus: stats.failed > 0 ? 'WARN' : 'OK',
            processedCount: stats.claimed,
            meta: stats as unknown as Prisma.InputJsonValue,
          },
        })
        .catch(() => {});
    }

    return stats;
  }

  /**
   * Backwards-compatible order confirmation router.
   */
  static async sendOrderConfirmationNotifications(
    order: NotificationOrderPayload
  ): Promise<OrderNotificationRecord[]> {
    const status = String(order.status || '').toUpperCase();
    const paymentState = String(order.paymentState || '').toLowerCase();
    const method = String(order.paymentMethod || '').toUpperCase();

    if (status === 'DELIVERED') {
      return this.dispatchLifecycleNotification('ORDER_DELIVERED', order);
    }
    if (status === 'CANCELLED') {
      return this.dispatchLifecycleNotification('ORDER_CANCELLED', order);
    }
    if (status === 'AWAITING_PAYMENT_VERIFICATION' || paymentState === 'under_review') {
      return this.dispatchLifecycleNotification('PAYMENT_UTR_SUBMITTED', order);
    }
    if (method === 'COD' && (status === 'PAYMENT_CONFIRMED' || status === 'PROCESSING' || status === 'CONFIRMED')) {
      return this.dispatchLifecycleNotification('ORDER_CREATED_COD_CONFIRMED', order);
    }
    if ((status === 'PENDING_PAYMENT' || status === 'PAYMENT_PENDING') && paymentState !== 'paid') {
      return this.dispatchLifecycleNotification('ORDER_CREATED_UPI_PENDING', order);
    }
    if (paymentState === 'paid' || status === 'PAYMENT_CONFIRMED' || status === 'CONFIRMED' || status === 'PACKED') {
      return this.dispatchLifecycleNotification('PAYMENT_VERIFIED_CONFIRMED', order);
    }
    return [];
  }

  static async sendShipmentDispatchedNotifications(
    order: NotificationOrderPayload
  ): Promise<OrderNotificationRecord[]> {
    return this.dispatchLifecycleNotification('ORDER_DISPATCHED', order);
  }

  static async sendOrderCancellationNotifications(
    order: NotificationOrderPayload,
    reason?: string
  ): Promise<OrderNotificationRecord[]> {
    return this.dispatchLifecycleNotification('ORDER_CANCELLED', order, { reason });
  }

  static async sendDeliveryCareAndReviewReminder(
    order: NotificationOrderPayload
  ): Promise<OrderNotificationRecord[]> {
    return this.dispatchLifecycleNotification('DELIVERY_CARE_REVIEW', order);
  }

  static async buildManualWhatsappUrlForEvent(
    rawEvent: NotificationEventType | string,
    order: NotificationOrderPayload,
    reason?: string
  ): Promise<{ phoneDigits: string | null; url: string | null; message: string }> {
    const phoneDigits = this.resolvePhone(order);
    const studioMeta = await this.loadStudioMessagingMeta();
    const rendered = renderNotificationTemplates({
      eventType: normalizeNotificationEventType(rawEvent),
      orderNumber: order.orderNumber,
      totalPaise: order.totalPaise,
      paymentMethod: order.paymentMethod,
      customerName: this.resolveRecipientName(order),
      hasUserAccount: Boolean(order.userId),
      items: (order.items || []).map((i) => ({
        title: i.title,
        sku: i.sku,
        quantity: i.quantity,
        unitPricePaise: i.unitPricePaise,
        totalPaise: i.totalPaise,
      })),
      claimedUtr: order.payment?.claimedUtr || null,
      verifiedTransactionId: order.payment?.verifiedTransactionId || null,
      courierName: order.courierName || (order.courierAwb ? 'BlueDart Express' : null),
      trackingNumber: order.trackingNumber || order.courierAwb || order.payment?.courierAwb || null,
      trackingUrl: order.trackingUrl,
      reason,
      hasSubmittedPaymentProof: Boolean(order.payment?.claimedUtr || order.payment?.verifiedTransactionId),
      underReviewEtaText: studioMeta.underReviewEtaText,
      createdAt: order.createdAt,
      storefrontOrigin: this.getBaseUrl(),
      studioSupportPhone: studioMeta.studioSupportPhone,
    });
    if (!phoneDigits) {
      return { phoneDigits: null, url: null, message: rendered.whatsappMessage };
    }
    return {
      phoneDigits,
      url: `https://wa.me/${phoneDigits}?text=${encodeURIComponent(rendered.whatsappMessage)}`,
      message: rendered.whatsappMessage,
    };
  }

  static async getOrderNotificationLogs(orderIdOrNumber: string): Promise<OrderNotificationRecord[]> {
    const records: OrderNotificationRecord[] = [];
    const seenKeys = new Set<string>();

    try {
      const deliveries = await prisma.notificationDelivery.findMany({
        where: {
          OR: [{ orderNumber: orderIdOrNumber }, { orderId: orderIdOrNumber }],
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
      });

      for (const row of deliveries) {
        const key = `${row.eventType}_${row.channel}`;
        seenKeys.add(key);
        const waShareUrl =
          row.channel === 'WHATSAPP' && row.recipient
            ? `https://wa.me/${this.cleanPhone(row.recipient) || row.recipient}?text=${encodeURIComponent(
                redactSensitiveText(row.payloadPreview || `Order update for ${row.orderNumber}`)
              )}`
            : undefined;
        records.push({
          id: row.id,
          channel: row.channel as NotificationChannel,
          eventType: row.eventType as NotificationEventType,
          recipient: row.recipient,
          status: row.status as NotificationStatus,
          provider: row.provider,
          providerMessageId: row.providerMessageId,
          messagePreview: redactSensitiveText(row.payloadPreview || ''),
          errorMessage: row.errorMessage,
          suppressedReason: row.suppressedReason,
          hasPdfAttachment: row.hasPdfAttachment,
          attemptCount: row.attemptCount,
          attempts: row.attempts,
          maxAttempts: row.maxAttempts,
          nextRetryAt: row.nextRetryAt ? row.nextRetryAt.toISOString() : null,
          whatsappShareUrl: waShareUrl,
          sentAt: (row.sentAt || row.createdAt).toISOString(),
        });
      }
    } catch {
      // Non-blocking fallback
    }

    try {
      const legacyLogs = await prisma.auditLog.findMany({
        where: {
          entity: 'ORDER_NOTIFICATION',
          entityId: orderIdOrNumber,
        },
        orderBy: { createdAt: 'desc' },
        take: 30,
      });

      for (const log of legacyLogs) {
        if (log.newValues && typeof log.newValues === 'object') {
          const val = log.newValues as unknown as OrderNotificationRecord;
          const key = `${val.eventType}_${val.channel}`;
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            const normalizedStatus: NotificationStatus =
              val.status === 'DELIVERED' && val.deliveryReceiptAt
                ? 'DELIVERED'
                : val.status === 'SENT'
                ? 'SENT'
                : val.status === 'FAILED'
                ? 'FAILED'
                : val.status === 'BOUNCED'
                ? 'BOUNCED'
                : val.status === 'SUPPRESSED_STALE'
                ? 'SUPPRESSED_STALE'
                : val.status === 'SKIPPED_UNCONFIGURED'
                ? 'SKIPPED_UNCONFIGURED'
                : 'QUEUED';
            records.push({
              id: log.id,
              channel: val.channel,
              eventType: val.eventType,
              recipient: val.recipient || 'Customer',
              status: normalizedStatus,
              messagePreview: redactSensitiveText(val.messagePreview || ''),
              whatsappShareUrl: val.whatsappShareUrl,
              sentAt: val.sentAt || log.createdAt.toISOString(),
              deliveryReceiptAt: val.deliveryReceiptAt,
            });
          }
        }
      }
    } catch {
      // Ignore unavailable audit store
    }

    return records;
  }
}
