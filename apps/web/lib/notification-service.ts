import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { prisma } from '@nava/db';
import {
  renderNotificationTemplates,
  normalizeNotificationEventType,
  normalizeIndianPhoneForMessaging,
  maskUtrLast4,
  redactSensitiveText,
  type NotificationLifecycleEvent,
} from '@nava/domain';
import { formatWhatsAppNumber } from './format-utils';

export type NotificationChannel = 'SMS' | 'WHATSAPP' | 'EMAIL';
export type NotificationEventType =
  | NotificationLifecycleEvent
  | 'ORDER_CONFIRMED'
  | 'SHIPMENT_DISPATCHED';

export type NotificationStatus =
  | 'SENT'
  | 'FAILED'
  | 'SKIPPED_UNCONFIGURED'
  | 'TEST_CAPTURED'
  | 'QUEUED'
  | 'DELIVERED';

export interface ChannelConfigurationStatus {
  emailConfigured: boolean;
  emailProvider: 'RESEND' | 'SMTP' | 'NONE';
  whatsappCloudConfigured: boolean;
  dltSmsConfigured: boolean;
  smsProvider: 'MSG91' | 'FAST2SMS' | 'GENERIC_DLT' | 'NONE';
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
  attemptCount?: number;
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
  static getChannelConfigurationStatus(): ChannelConfigurationStatus {
    const hasResend = isConfiguredSecret(process.env.RESEND_API_KEY);
    const hasSmtp =
      isConfiguredSecret(process.env.SMTP_HOST) &&
      Boolean((process.env.SMTP_USER || '').trim()) &&
      isConfiguredSecret(process.env.SMTP_PASS);
    const emailProvider: ChannelConfigurationStatus['emailProvider'] = hasResend
      ? 'RESEND'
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

    return {
      emailConfigured: emailProvider !== 'NONE',
      emailProvider,
      whatsappCloudConfigured,
      dltSmsConfigured,
      smsProvider,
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

  private static async sendEmailAdapter(params: {
    to: string;
    subject: string;
    html: string;
    text: string;
  }): Promise<{
    status: NotificationStatus;
    provider: string;
    providerMessageId?: string | null;
    errorMessage?: string | null;
  }> {
    const cfg = this.getChannelConfigurationStatus();
    const fromEmail = (process.env.EMAIL_FROM || process.env.SMTP_FROM || 'orders@navacreations.in').trim();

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
            to: [params.to],
            subject: params.subject,
            html: params.html,
            text: params.text,
          }),
          signal: AbortSignal.timeout(8000),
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
          socketTimeout: 8000,
        });
        const info = await transporter.sendMail({
          from: fromEmail,
          to: params.to,
          subject: params.subject,
          html: params.html,
          text: params.text,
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
            errorMessage: redactSensitiveText(Array.isArray(data.message) ? data.message.join(', ') : data.message || `Fast2SMS HTTP ${res.status}`),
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
    whatsappShareUrl?: string;
    forceResend?: boolean;
  }): Promise<OrderNotificationRecord> {
    const now = new Date();
    const safePreview = redactSensitiveText(params.payloadPreview).slice(0, 500);
    let recordId = `notif_${crypto.randomUUID()}`;
    let attemptCount = 1;
    let sentAtIso = now.toISOString();

    try {
      const existing = await prisma.notificationDelivery.findUnique({
        where: { idempotencyKey: params.idempotencyKey },
      });

      if (existing && !params.forceResend) {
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
          attemptCount: existing.attemptCount,
          whatsappShareUrl: params.whatsappShareUrl,
          sentAt: (existing.sentAt || existing.createdAt).toISOString(),
        };
      }

      if (existing && params.forceResend) {
        const updated = await prisma.notificationDelivery.update({
          where: { id: existing.id },
          data: {
            recipient: params.recipient,
            status: params.status,
            provider: params.provider || null,
            providerMessageId: params.providerMessageId || null,
            payloadPreview: safePreview,
            errorMessage: params.errorMessage || null,
            attemptCount: { increment: 1 },
            sentAt: params.status === 'SENT' ? now : existing.sentAt,
          },
        });
        recordId = updated.id;
        attemptCount = updated.attemptCount;
        sentAtIso = (updated.sentAt || updated.updatedAt).toISOString();
      } else {
        const created = await prisma.notificationDelivery.create({
          data: {
            orderId: params.orderId || null,
            orderNumber: params.orderNumber,
            channel: params.channel,
            eventType: params.eventType,
            recipient: params.recipient,
            status: params.status,
            provider: params.provider || null,
            providerMessageId: params.providerMessageId || null,
            idempotencyKey: params.idempotencyKey,
            payloadPreview: safePreview,
            errorMessage: params.errorMessage || null,
            attemptCount: 1,
            sentAt: params.status === 'SENT' ? now : null,
          },
        });
        recordId = created.id;
        attemptCount = created.attemptCount;
        sentAtIso = (created.sentAt || created.createdAt).toISOString();

        // Mirror notification record in ORDER_NOTIFICATION audit trail for existing downstream consumers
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
                status: params.status,
                provider: params.provider || null,
                messagePreview: safePreview,
                whatsappShareUrl: params.whatsappShareUrl,
                sentAt: sentAtIso,
              },
            },
          })
          .catch(() => {});
      }
    } catch (dbErr) {
      console.warn(
        '[NotificationService:persistDelivery] Non-blocking DB log warning:',
        dbErr instanceof Error ? dbErr.message : String(dbErr)
      );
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
      attemptCount,
      whatsappShareUrl: params.whatsappShareUrl,
      sentAt: sentAtIso,
    };
  }

  /**
   * Unified non-blocking, DB-idempotent dispatcher across Email, WhatsApp Cloud, and India DLT SMS.
   * Never blocks or rolls back an order transaction on provider failures or missing keys.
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

    for (const channel of channels) {
      const idempotencyKey = `notif:${order.orderNumber}:${eventType}:${channel}${suffix}`;

      if (!options?.forceResend) {
        try {
          const existing = await prisma.notificationDelivery.findUnique({
            where: { idempotencyKey },
          });
          if (existing) {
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
              attemptCount: existing.attemptCount,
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

      if (channel === 'EMAIL') {
        if (!customerEmail) continue;
        const emailResult = await this.sendEmailAdapter({
          to: customerEmail,
          subject: rendered.emailSubject,
          html: rendered.emailHtml,
          text: rendered.emailText,
        });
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
            } | ${rendered.safeTrackUrl}`,
            errorMessage: emailResult.errorMessage,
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
   * Backwards-compatible order confirmation router.
   * Crucially distinguishes unpaid UPI pending vs COD/verified confirmed so an unpaid UPI order is NEVER labelled "Confirmed".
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

  /**
   * Builds a safe manual 1-Tap WhatsApp URL for studio operators (₹0 fallback when Meta Cloud API is unconfigured).
   */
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

  /**
   * Retrieves notification deliveries from `notification_deliveries` merged cleanly with legacy `ORDER_NOTIFICATION` audit logs.
   */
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
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
        }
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
          attemptCount: row.attemptCount,
          whatsappShareUrl: waShareUrl,
          sentAt: (row.sentAt || row.createdAt).toISOString(),
        });
      }
    } catch {
      // Non-blocking fallback to legacy logs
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
