import crypto from 'node:crypto';
import { prisma } from '@nava/db';
import {
  classifyOwnerAlertTier,
  formatOwnerAlertEmail,
  formatOwnerTelegramMessage,
  maskTelegramChatId,
  redactTelegramSecrets,
  shouldSendExternalOwnerAlert,
  stripPiiForOwnerAlert,
  type OwnerAlertTier,
} from '@nava/domain';
import { NotificationService } from './notification-service';
import { SettingsService, type StudioSettingsDto } from './settings-service';

export type OwnerAlertEventType =
  | 'UTR_SUBMITTED'
  | 'DUPLICATE_RRN_COLLISION'
  | 'LATE_PAYMENT_UTR'
  | 'PAYMENT_WAITING_OVERDUE'
  | 'CANCELLATION_REQUESTED'
  | 'ORDER_CANCELLED'
  | 'NEW_ORDER'
  | 'NEW_ENQUIRY'
  | 'QUOTE_ACCEPTED'
  | 'LOW_STOCK'
  | 'FAILED_NOTIFICATION'
  | 'NEW_REVIEW'
  | 'HIGH_VALUE_ORDER'
  | 'NEW_DEVICE_LOGIN'
  | 'VPA_OR_BANK_CHANGED'
  | 'DAILY_SUMMARY'
  | 'SYSTEM_ALERT'
  | 'TEST_ALERT';

export interface OwnerAlertInput {
  event: OwnerAlertEventType;
  eventKey?: string;
  subject: string;
  message: string;
  severity?: 'INFO' | 'WARNING' | 'CRITICAL';
  linkUrl?: string;
  actorUserId?: string;
  actorEmail?: string | null;
  isTest?: boolean;
  allowInTestFeed?: boolean;
  orderId?: string | null;
  orderNumber?: string | null;
  amountPaise?: number | null;
  city?: string | null;
  state?: string | null;
  exceptionFlag?: string | null;
  tierOverride?: OwnerAlertTier;
  bypassQuietHours?: boolean;
  /** Optional injectable clock (for deterministic quiet-hours and reconciliation tests; never changes system time). */
  now?: Date;
  metadata?: Record<string, unknown>;
}

export function isWithinIstQuietHours(startIst: string, endIst: string, now = new Date()): boolean {
  const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
  const istDate = new Date(istMs);
  const currentMins = istDate.getUTCHours() * 60 + istDate.getUTCMinutes();

  const [sh = '22', sm = '00'] = (startIst || '22:00').split(':');
  const [eh = '07', em = '00'] = (endIst || '07:00').split(':');
  const startMins = (Number(sh) || 22) * 60 + (Number(sm) || 0);
  const endMins = (Number(eh) || 7) * 60 + (Number(em) || 0);

  if (startMins <= endMins) {
    return currentMins >= startMins && currentMins < endMins;
  }
  // Spans midnight (e.g. 22:00 to 07:00)
  return currentMins >= startMins || currentMins < endMins;
}

export interface OwnerAlertDeliveryResult {
  ok: boolean;
  id?: string;
  tier?: OwnerAlertTier;
  channel: 'IN_APP' | 'EMAIL' | 'TELEGRAM' | 'WHATSAPP' | 'AUDIT_LOG';
  deliveryStatus:
    | 'DELIVERED'
    | 'DEDUPLICATED'
    | 'RATE_LIMITED'
    | 'SUPPRESSED_TEST'
    | 'NOT_CONFIGURED'
    | 'QUEUED_QUIET_HOURS'
    | 'TEST_CAPTURED'
    | 'FAILED';
  detail: string;
  deduplicated?: boolean;
  isTest?: boolean;
  externalResults?: Array<{
    channel: 'TELEGRAM' | 'EMAIL';
    status: 'SENT' | 'TEST_CAPTURED' | 'SKIPPED_UNCONFIGURED' | 'QUEUED_QUIET_HOURS' | 'FAILED';
    recipientCount: number;
    detail: string;
  }>;
}

const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX_PER_TYPE = 5;
const PURGE_THROTTLE_MS = 10 * 60 * 1000;
const TELEGRAM_TIMEOUT_MS = 5000;

const globalForAlerts = globalThis as unknown as {
  __nava_last_alert_purge_ms__?: number;
};

function getIstDateStamp(now = new Date()): string {
  const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

function getSafeBaseOrigin(): string {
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

function isEventEnabledBySettings(event: OwnerAlertEventType, settings: StudioSettingsDto): boolean {
  const toggles = settings.alertEvents;
  if (!toggles) return true;
  switch (event) {
    case 'UTR_SUBMITTED':
    case 'DUPLICATE_RRN_COLLISION':
    case 'LATE_PAYMENT_UTR':
    case 'CANCELLATION_REQUESTED':
      return toggles.utrSubmitted !== false;
    case 'NEW_ENQUIRY':
      return toggles.newEnquiry !== false;
    case 'QUOTE_ACCEPTED':
      return toggles.quoteAccepted !== false;
    case 'LOW_STOCK':
      return toggles.lowStock !== false;
    case 'FAILED_NOTIFICATION':
      return toggles.failedNotification !== false;
    case 'NEW_REVIEW':
      return toggles.newReview !== false;
    case 'HIGH_VALUE_ORDER':
      return toggles.highValueOrder !== false;
    case 'NEW_DEVICE_LOGIN':
      return toggles.newAdminDevice !== false;
    default:
      return true;
  }
}

function isSyntheticTestActorOrPayload(input: OwnerAlertInput): boolean {
  if (input.isTest === true) return true;
  if (input.allowInTestFeed === true) return false;

  const actorEmail = (input.actorEmail || '').trim().toLowerCase();
  if (
    actorEmail &&
    (/@(?:studio\.local|example\.com)$/i.test(actorEmail) ||
      /^(?:v4-|v5-p\d|test[-_]|zz-test-)/i.test(actorEmail))
  ) {
    return true;
  }

  if (input.metadata && (input.metadata.isTest === true || input.metadata.isTestOrder === true)) {
    return true;
  }

  const hay = `${input.subject} ${input.message} ${JSON.stringify(input.metadata || {})}`.toLowerCase();
  if (
    hay.includes('@studio.local') ||
    hay.includes('@example.com') ||
    hay.includes('zz-test-') ||
    hay.includes('nava.live@okhdfcbank')
  ) {
    return true;
  }

  return false;
}

function resolveDefaultAdminPath(event: OwnerAlertEventType, linkUrl?: string): string {
  if (linkUrl && linkUrl.startsWith('/admin') && !linkUrl.startsWith('//') && !linkUrl.includes('\\')) {
    return linkUrl;
  }
  switch (event) {
    case 'UTR_SUBMITTED':
    case 'DUPLICATE_RRN_COLLISION':
    case 'LATE_PAYMENT_UTR':
    case 'PAYMENT_WAITING_OVERDUE':
    case 'CANCELLATION_REQUESTED':
      return '/admin/payments';
    case 'NEW_ENQUIRY':
    case 'QUOTE_ACCEPTED':
      return '/admin/enquiries';
    case 'LOW_STOCK':
      return '/admin/inventory';
    case 'NEW_REVIEW':
      return '/admin/reviews';
    case 'NEW_DEVICE_LOGIN':
      return '/admin/security';
    case 'VPA_OR_BANK_CHANGED':
    case 'TEST_ALERT':
      return '/admin/settings?tab=alerts';
    default:
      return '/admin';
  }
}

export class OwnerAlertsService {
  static resolveEventKey(input: OwnerAlertInput, now = new Date()): string {
    if (input.eventKey && input.eventKey.trim()) {
      return input.eventKey.trim().slice(0, 160);
    }

    if (input.event === 'DAILY_SUMMARY') {
      return `DAILY_SUMMARY:${getIstDateStamp(now)}`;
    }

    if (input.event === 'NEW_DEVICE_LOGIN') {
      const ip = String(input.metadata?.ipAddress || 'unknown');
      const ua = String(input.metadata?.userAgent || 'unknown');
      const fp = crypto.createHash('sha256').update(`${ip}|${ua}`).digest('hex').slice(0, 12);
      return `NEW_DEVICE_LOGIN:${input.actorUserId || 'anon'}:${fp}`;
    }

    if (input.event === 'VPA_OR_BANK_CHANGED') {
      const target = String(input.metadata?.newVpa || input.metadata?.vpaChanged || 'payment-creds');
      const fp = crypto.createHash('sha256').update(target).digest('hex').slice(0, 10);
      return `VPA_OR_BANK_CHANGED:${fp}`;
    }

    const digest = crypto
      .createHash('sha256')
      .update(`${input.event}|${input.subject}|${input.linkUrl || ''}`)
      .digest('hex')
      .slice(0, 12);
    return `${input.event}:${digest}`;
  }

  static async purgeExpiredReadNotifications(overrideRetentionDays?: number): Promise<number> {
    try {
      let retentionDays = overrideRetentionDays;
      if (retentionDays == null) {
        const settings = await SettingsService.getSettings();
        retentionDays = settings.alertRetentionDays ?? 30;
      }
      const clampedDays = Math.min(365, Math.max(1, Math.round(retentionDays)));
      const cutoff = new Date(Date.now() - clampedDays * 24 * 60 * 60 * 1000);

      const result = await prisma.adminNotification.deleteMany({
        where: {
          isRead: true,
          OR: [
            { readAt: { lt: cutoff } },
            { readAt: null, updatedAt: { lt: cutoff } },
            { readAt: null, createdAt: { lt: cutoff } },
          ],
        },
      });
      globalForAlerts.__nava_last_alert_purge_ms__ = Date.now();
      return result.count;
    } catch {
      return 0;
    }
  }

  static async maybePurgeExpiredReadNotifications(): Promise<void> {
    const last = globalForAlerts.__nava_last_alert_purge_ms__ || 0;
    if (Date.now() - last < PURGE_THROTTLE_MS) return;
    await this.purgeExpiredReadNotifications();
  }

  /**
   * Records an idempotent owner alert delivery row in `notification_deliveries`
   * with `recipientType: 'OWNER'` and strictly zero-PII preview text.
   */
  private static async recordOwnerDelivery(params: {
    orderId?: string | null;
    orderNumber: string;
    channel: 'TELEGRAM' | 'EMAIL';
    eventType: string;
    recipient: string;
    status: 'SENT' | 'TEST_CAPTURED' | 'SKIPPED_UNCONFIGURED' | 'QUEUED_QUIET_HOURS' | 'FAILED';
    provider: string;
    providerMessageId?: string | null;
    idempotencyKey: string;
    payloadPreview: string;
    errorMessage?: string | null;
    suppressedReason?: string | null;
  }): Promise<boolean> {
    const safePreview = stripPiiForOwnerAlert(params.payloadPreview, 420);
    const now = new Date();
    const isTerminalSent = params.status === 'SENT' || params.status === 'TEST_CAPTURED';

    try {
      const existing = await prisma.notificationDelivery.findUnique({
        where: { idempotencyKey: params.idempotencyKey },
        select: { id: true, status: true },
      });
      if (existing) {
        return false;
      }

      await prisma.notificationDelivery.create({
        data: {
          orderId: params.orderId || null,
          orderNumber: params.orderNumber.slice(0, 80),
          channel: params.channel,
          eventType: params.eventType,
          recipient: params.recipient.slice(0, 120),
          recipientType: 'OWNER',
          status: params.status,
          provider: params.provider,
          providerMessageId: params.providerMessageId || null,
          idempotencyKey: params.idempotencyKey.slice(0, 180),
          payloadPreview: redactTelegramSecrets(safePreview, process.env.TELEGRAM_BOT_TOKEN, 420),
          errorMessage: params.errorMessage
            ? redactTelegramSecrets(stripPiiForOwnerAlert(params.errorMessage, 240), process.env.TELEGRAM_BOT_TOKEN, 240)
            : null,
          suppressedReason: params.suppressedReason || (params.status === 'QUEUED_QUIET_HOURS' ? 'Held during configured IST quiet hours.' : null),
          hasPdfAttachment: false,
          attemptCount: 1,
          attempts: 1,
          maxAttempts: 1,
          sentAt: isTerminalSent ? now : null,
        },
      });
      return true;
    } catch (err) {
      const code = err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
      if (code === 'P2002') return false;
      // If order was concurrently torn down, retry once with orderId = null
      if (code === 'P2003' && params.orderId) {
        return this.recordOwnerDelivery({ ...params, orderId: null });
      }
      return false;
    }
  }

  /**
   * Sends a zero-PII Telegram message to one or multiple comma-separated studio owner chat IDs.
   * Under `ALLOW_TEST_NOTIFICATION_CAPTURE=true` + isolated test gate, strictly uses capture
   * transport and NEVER contacts `api.telegram.org`.
   */
  static async sendTelegramOwnerAlert(params: {
    event: OwnerAlertEventType;
    eventKey: string;
    orderId?: string | null;
    orderNumber?: string | null;
    html: string;
    plainPreview: string;
    skipIdempotency?: boolean;
    /** Optional overrides used strictly for unit/integration verification of redaction & failure paths. */
    telegramConfigOverride?: { configured: boolean; botToken: string; chatIds: string[] };
    fetchImpl?: typeof fetch;
    logger?: (line: string) => void;
    bypassCapture?: boolean;
  }): Promise<{
    status: 'SENT' | 'TEST_CAPTURED' | 'SKIPPED_UNCONFIGURED' | 'FAILED';
    recipientCount: number;
    detail: string;
  }> {
    const orderRef = params.orderNumber || params.eventKey.slice(0, 48);
    const idempBase = params.skipIdempotency
      ? `owner:${params.eventKey}:TELEGRAM:${crypto.randomBytes(4).toString('hex')}`
      : `owner:${params.eventKey}:TELEGRAM`;

    if (!params.bypassCapture && NotificationService.isCaptureModeActive()) {
      NotificationService.recordCapturedNotification({
        channel: 'TELEGRAM',
        to: 'telegram-owner-capture',
        textPreview: params.plainPreview.slice(0, 240),
        hasAttachment: false,
        capturedAt: new Date().toISOString(),
      });
      await this.recordOwnerDelivery({
        orderId: params.orderId,
        orderNumber: orderRef,
        channel: 'TELEGRAM',
        eventType: params.event,
        recipient: 'telegram-owner-capture',
        status: 'TEST_CAPTURED',
        provider: 'TEST_CAPTURE',
        providerMessageId: `cap_tg_${crypto.randomBytes(5).toString('hex')}`,
        idempotencyKey: `${idempBase}:capture`,
        payloadPreview: params.plainPreview,
      });
      return {
        status: 'TEST_CAPTURED',
        recipientCount: 1,
        detail: 'Captured safely in isolated test mode (no live Telegram message sent).',
      };
    }

    const tgCfg = params.telegramConfigOverride || NotificationService.getTelegramConfig();
    if (!tgCfg.configured) {
      await this.recordOwnerDelivery({
        orderId: params.orderId,
        orderNumber: orderRef,
        channel: 'TELEGRAM',
        eventType: params.event,
        recipient: 'unconfigured',
        status: 'SKIPPED_UNCONFIGURED',
        provider: 'TELEGRAM_BOT',
        idempotencyKey: `${idempBase}:unconfigured`,
        payloadPreview: params.plainPreview,
        suppressedReason: 'TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID is not configured.',
      });
      return {
        status: 'SKIPPED_UNCONFIGURED',
        recipientCount: 0,
        detail: 'Telegram is not configured in environment variables yet.',
      };
    }

    const httpFetch = params.fetchImpl || fetch;
    const logFn = params.logger || ((line: string) => console.warn(line));
    let sentCount = 0;
    let lastError: string | null = null;
    for (const chatId of tgCfg.chatIds) {
      const masked = maskTelegramChatId(chatId);
      const idempKey = `${idempBase}:${masked}`;
      if (!params.skipIdempotency) {
        const exists = await prisma.notificationDelivery
          .findUnique({ where: { idempotencyKey: idempKey }, select: { id: true } })
          .catch(() => null);
        if (exists) {
          sentCount++;
          continue;
        }
      }

      try {
        const res = await httpFetch(`https://api.telegram.org/bot${tgCfg.botToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chatId,
            text: params.html,
            parse_mode: 'HTML',
            disable_web_page_preview: true,
          }),
          signal: AbortSignal.timeout(TELEGRAM_TIMEOUT_MS),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          description?: string;
          result?: { message_id?: number };
        };
        if (!res.ok || data.ok === false) {
          lastError = redactTelegramSecrets(
            stripPiiForOwnerAlert(data.description || `Telegram HTTP ${res.status}`, 200),
            tgCfg.botToken,
            200
          );
          logFn(`[OwnerAlertsService:Telegram] Delivery failed for ${orderRef}: ${lastError}`);
          await this.recordOwnerDelivery({
            orderId: params.orderId,
            orderNumber: orderRef,
            channel: 'TELEGRAM',
            eventType: params.event,
            recipient: masked,
            status: 'FAILED',
            provider: 'TELEGRAM_BOT',
            idempotencyKey: idempKey,
            payloadPreview: params.plainPreview,
            errorMessage: lastError,
          });
          continue;
        }

        sentCount++;
        await this.recordOwnerDelivery({
          orderId: params.orderId,
          orderNumber: orderRef,
          channel: 'TELEGRAM',
          eventType: params.event,
          recipient: masked,
          status: 'SENT',
          provider: 'TELEGRAM_BOT',
          providerMessageId: data.result?.message_id ? String(data.result.message_id) : null,
          idempotencyKey: idempKey,
          payloadPreview: params.plainPreview,
        });
      } catch (err) {
        lastError = redactTelegramSecrets(err, tgCfg.botToken, 240) || 'Telegram request failed';
        logFn(`[OwnerAlertsService:Telegram] Request error for ${orderRef}: ${lastError}`);
        await this.recordOwnerDelivery({
          orderId: params.orderId,
          orderNumber: orderRef,
          channel: 'TELEGRAM',
          eventType: params.event,
          recipient: masked,
          status: 'FAILED',
          provider: 'TELEGRAM_BOT',
          idempotencyKey: idempKey,
          payloadPreview: params.plainPreview,
          errorMessage: lastError,
        });
      }
    }

    if (sentCount > 0) {
      return {
        status: 'SENT',
        recipientCount: sentCount,
        detail: `Test alert sent to ${sentCount} Telegram chat(s).`,
      };
    }

    return {
      status: 'FAILED',
      recipientCount: 0,
      detail: lastError || 'Failed to deliver Telegram alert.',
    };
  }

  /**
   * Sends a zero-PII owner alert email reusing NotificationService's unified email/capture transport.
   */
  private static async sendEmailOwnerAlert(params: {
    event: OwnerAlertEventType;
    eventKey: string;
    orderId?: string | null;
    orderNumber?: string | null;
    ownerEmail: string;
    subject: string;
    html: string;
    text: string;
    skipIdempotency?: boolean;
  }): Promise<{
    status: 'SENT' | 'TEST_CAPTURED' | 'SKIPPED_UNCONFIGURED' | 'FAILED';
    recipientCount: number;
    detail: string;
  }> {
    const orderRef = params.orderNumber || params.eventKey.slice(0, 48);
    const idempKey = params.skipIdempotency
      ? `owner:${params.eventKey}:EMAIL:${crypto.randomBytes(4).toString('hex')}`
      : `owner:${params.eventKey}:EMAIL`;

    if (!params.skipIdempotency) {
      const exists = await prisma.notificationDelivery
        .findUnique({ where: { idempotencyKey: idempKey }, select: { id: true } })
        .catch(() => null);
      if (exists) {
        return { status: 'SENT', recipientCount: 1, detail: 'Already sent for this event.' };
      }
    }

    const effectiveTo = params.ownerEmail.trim() || (NotificationService.isCaptureModeActive() ? 'owner-alert-capture@internal.invalid' : '');
    if (!effectiveTo) {
      await this.recordOwnerDelivery({
        orderId: params.orderId,
        orderNumber: orderRef,
        channel: 'EMAIL',
        eventType: params.event,
        recipient: 'unconfigured',
        status: 'SKIPPED_UNCONFIGURED',
        provider: 'OWNER_EMAIL',
        idempotencyKey: idempKey,
        payloadPreview: params.subject,
        suppressedReason: 'Owner Alert Email is not configured in Studio Settings.',
      });
      return {
        status: 'SKIPPED_UNCONFIGURED',
        recipientCount: 0,
        detail: 'Owner Alert Email is not configured in Studio Settings yet.',
      };
    }

    const sendRes = await NotificationService.sendRawTransactionalEmail({
      to: effectiveTo,
      subject: params.subject,
      html: params.html,
      text: params.text,
      skipSuppressionCheck: effectiveTo.endsWith('@internal.invalid'),
    });

    const mappedStatus: 'SENT' | 'TEST_CAPTURED' | 'SKIPPED_UNCONFIGURED' | 'FAILED' =
      sendRes.status === 'SENT'
        ? 'SENT'
        : sendRes.status === 'TEST_CAPTURED'
        ? 'TEST_CAPTURED'
        : sendRes.status === 'SKIPPED_UNCONFIGURED'
        ? 'SKIPPED_UNCONFIGURED'
        : 'FAILED';

    await this.recordOwnerDelivery({
      orderId: params.orderId,
      orderNumber: orderRef,
      channel: 'EMAIL',
      eventType: params.event,
      recipient: effectiveTo.endsWith('@internal.invalid') ? 'owner-email-capture' : 'owner-alert-email',
      status: mappedStatus,
      provider: sendRes.provider || 'NONE',
      providerMessageId: sendRes.providerMessageId,
      idempotencyKey: idempKey,
      payloadPreview: params.subject,
      errorMessage: sendRes.errorMessage,
      suppressedReason: sendRes.suppressedReason,
    });

    const detail =
      mappedStatus === 'SENT'
        ? 'Test email alert sent.'
        : mappedStatus === 'TEST_CAPTURED'
        ? 'Captured safely in isolated test mode (no live email sent).'
        : mappedStatus === 'SKIPPED_UNCONFIGURED'
        ? 'Email provider is not configured in environment variables yet.'
        : sendRes.errorMessage || 'Failed to deliver owner email alert.';

    return {
      status: mappedStatus,
      recipientCount: mappedStatus === 'SENT' || mappedStatus === 'TEST_CAPTURED' ? 1 : 0,
      detail,
    };
  }

  /**
   * 1-click admin verification helper for Settings -> WhatsApp & Alerts ("Send Test Email/Telegram Alert").
   */
  static async sendTestOwnerAlert(params: {
    channel: 'EMAIL' | 'TELEGRAM';
    actorUserId: string;
    actorRole: string;
  }): Promise<{
    ok: boolean;
    channel: 'EMAIL' | 'TELEGRAM';
    status: 'SENT' | 'TEST_CAPTURED' | 'SKIPPED_UNCONFIGURED' | 'FAILED';
    message: string;
  }> {
    const settings = await SettingsService.getSettings();
    const origin = getSafeBaseOrigin();
    const nowKey = `test-alert-${params.channel.toLowerCase()}-${Date.now()}`;

    const formatInput = {
      event: 'TEST_ALERT',
      tier: 'URGENT' as const,
      actionLabel: 'Test Owner Alert',
      orderNumber: undefined,
      amountPaise: undefined,
      city: settings.studioCity || 'Bengaluru',
      detailLine: 'Your studio owner alert channel is connected and working.',
      adminPath: '/admin/settings?tab=alerts',
      storefrontOrigin: origin,
    };

    const result =
      params.channel === 'TELEGRAM'
        ? await this.sendTelegramOwnerAlert({
            event: 'TEST_ALERT',
            eventKey: nowKey,
            ...formatOwnerTelegramMessage(formatInput),
            skipIdempotency: true,
          })
        : await this.sendEmailOwnerAlert({
            event: 'TEST_ALERT',
            eventKey: nowKey,
            ownerEmail: settings.ownerAlertEmail || '',
            ...formatOwnerAlertEmail(formatInput),
            skipIdempotency: true,
          });

    await prisma.auditLog
      .create({
        data: {
          userId: params.actorUserId,
          action: 'OWNER_TEST_ALERT_SENT',
          entity: 'OWNER_ALERT',
          entityId: params.channel,
          newValues: {
            channel: params.channel,
            actorRole: params.actorRole,
            status: result.status,
            recipientCount: result.recipientCount,
            occurredAt: new Date().toISOString(),
          },
        },
      })
      .catch(() => {});

    return {
      ok: result.status !== 'FAILED',
      channel: params.channel,
      status: result.status,
      message:
        result.status === 'SENT'
          ? params.channel === 'TELEGRAM'
            ? `Test alert sent to ${result.recipientCount} Telegram chat(s).`
            : 'Test email alert sent.'
          : result.detail,
    };
  }

  static async sendOwnerAlert(input: OwnerAlertInput): Promise<OwnerAlertDeliveryResult> {
    const settings = await SettingsService.getSettings();
    const now = input.now instanceof Date ? input.now : new Date();
    const quiet = isWithinIstQuietHours(settings.alertQuietStartIst, settings.alertQuietEndIst, now);
    const hasEmail = Boolean(settings.ownerAlertEmail && settings.ownerAlertEmail.includes('@'));
    const hasWhatsapp = Boolean(settings.ownerAlertWhatsapp && settings.ownerAlertWhatsapp.trim().length >= 10);
    const severity = input.severity || 'INFO';
    const tier =
      input.tierOverride ||
      classifyOwnerAlertTier(input.event, {
        exceptionFlag: input.exceptionFlag,
        isUrgent: input.bypassQuietHours || severity === 'CRITICAL',
      });
    const eventKey = this.resolveEventKey(input, now);
    const isTestAlert = isSyntheticTestActorOrPayload(input);
    const safeAdminPath = resolveDefaultAdminPath(input.event, input.linkUrl);
    const linkUrl = safeAdminPath;
    const eventEnabled = isEventEnabledBySettings(input.event, settings);

    // Strip any accidental PII before persisting or pushing externally
    const safeSubject = stripPiiForOwnerAlert(input.subject, 140);
    const safeMessage = stripPiiForOwnerAlert(input.message, 280);

    let channel: OwnerAlertDeliveryResult['channel'] = 'IN_APP';
    let deliveryStatus: OwnerAlertDeliveryResult['deliveryStatus'] = isTestAlert
      ? 'SUPPRESSED_TEST'
      : 'DELIVERED';
    let detail = isTestAlert
      ? 'Test-origin alert isolated from live studio owner feed (external delivery not delivered).'
      : 'Delivered to Studio Admin notification bell.';
    let notificationId: string | undefined;
    let deduplicated = false;

    const shouldPushExternal =
      !isTestAlert &&
      eventEnabled &&
      shouldSendExternalOwnerAlert({
        tier,
        withinQuietHours: input.bypassQuietHours ? false : quiet,
      });

    const externalResults: NonNullable<OwnerAlertDeliveryResult['externalResults']> = [];

    if (!isTestAlert && tier === 'INFO') {
      detail = 'Delivered to Studio Admin bell only (Info alerts do not buzz owner phones).';
    } else if (!isTestAlert && !eventEnabled) {
      detail = 'Delivered to Studio Admin bell; external alert muted by Studio Alert Preferences.';
    } else if (!isTestAlert && quiet && tier === 'NORMAL' && !input.bypassQuietHours) {
      deliveryStatus = 'QUEUED_QUIET_HOURS';
      detail = 'Delivered to Studio Admin bell; external notification held during IST quiet hours.';
      await this.recordOwnerDelivery({
        orderId: input.orderId,
        orderNumber: input.orderNumber || eventKey.slice(0, 48),
        channel: 'TELEGRAM',
        eventType: input.event,
        recipient: 'quiet-hours',
        status: 'QUEUED_QUIET_HOURS',
        provider: 'QUIET_HOURS',
        idempotencyKey: `owner:${eventKey}:TELEGRAM:quiet`,
        payloadPreview: `${safeSubject}`,
      });
    } else if (shouldPushExternal) {
      const origin = getSafeBaseOrigin();
      const formatPayload = {
        event: input.event,
        tier,
        actionLabel: safeSubject,
        orderNumber: input.orderNumber,
        amountPaise: input.amountPaise,
        city: input.city,
        state: input.state,
        exceptionFlag: input.exceptionFlag,
        detailLine: safeMessage,
        adminPath: safeAdminPath,
        storefrontOrigin: origin,
      };
      const tgFormatted = formatOwnerTelegramMessage(formatPayload);
      const emailFormatted = formatOwnerAlertEmail(formatPayload);

      const tgRes = await this.sendTelegramOwnerAlert({
        event: input.event,
        eventKey,
        orderId: input.orderId,
        orderNumber: input.orderNumber,
        html: tgFormatted.html,
        plainPreview: tgFormatted.plainPreview,
      });
      externalResults.push({ channel: 'TELEGRAM', ...tgRes });

      const emailRes = await this.sendEmailOwnerAlert({
        event: input.event,
        eventKey,
        orderId: input.orderId,
        orderNumber: input.orderNumber,
        ownerEmail: settings.ownerAlertEmail || '',
        subject: emailFormatted.subject,
        html: emailFormatted.html,
        text: emailFormatted.text,
      });
      externalResults.push({ channel: 'EMAIL', ...emailRes });

      if (tgRes.status === 'SENT' || tgRes.status === 'TEST_CAPTURED') {
        channel = 'TELEGRAM';
        detail = `Bell + Telegram (${tgRes.status === 'TEST_CAPTURED' ? 'captured in test mode' : 'sent'}).`;
      } else if (emailRes.status === 'SENT' || emailRes.status === 'TEST_CAPTURED') {
        channel = 'EMAIL';
        detail = `Bell + Owner Email (${emailRes.status === 'TEST_CAPTURED' ? 'captured in test mode' : 'sent'}).`;
      } else if (!hasEmail && !hasWhatsapp && !NotificationService.getTelegramConfig().configured) {
        detail =
          'Delivered to Studio Admin bell. Owner Telegram, Email, and WhatsApp are not configured yet.';
      }
    }

    // Best-effort retention maintenance
    void this.maybePurgeExpiredReadNotifications();

    try {
      // 1. Deduplicate unread alerts sharing the same eventKey (keep 1 live row, bump occurrenceCount)
      const existingSameKey = await prisma.adminNotification.findFirst({
        where: {
          eventKey,
          isRead: false,
          isTest: isTestAlert,
        },
        orderBy: { createdAt: 'desc' },
      });

      if (existingSameKey) {
        const updated = await prisma.adminNotification.update({
          where: { id: existingSameKey.id },
          data: {
            occurrenceCount: { increment: 1 },
            title: safeSubject,
            message: safeMessage,
            severity,
            linkUrl,
            updatedAt: now,
          },
          select: { id: true },
        });
        notificationId = updated.id;
        deduplicated = true;
        if (!isTestAlert) {
          deliveryStatus = 'DEDUPLICATED';
        }
      } else {
        // 2. Per-eventType rate limiting for live (non-test) alerts
        let rateLimited = false;
        if (!isTestAlert) {
          const recentSameTypeCount = await prisma.adminNotification.count({
            where: {
              eventType: input.event,
              isTest: false,
              createdAt: { gte: new Date(now.getTime() - RATE_LIMIT_WINDOW_MS) },
            },
          });
          if (recentSameTypeCount >= RATE_LIMIT_MAX_PER_TYPE) {
            rateLimited = true;
            deliveryStatus = 'RATE_LIMITED';
            detail = `Rate limit reached for ${input.event} within 15 minutes; alert folded into existing feed item.`;
            const latestOfType = await prisma.adminNotification.findFirst({
              where: { eventType: input.event, isTest: false },
              orderBy: { createdAt: 'desc' },
              select: { id: true },
            });
            if (latestOfType) {
              notificationId = latestOfType.id;
              await prisma.adminNotification.update({
                where: { id: latestOfType.id },
                data: {
                  occurrenceCount: { increment: 1 },
                  message: safeMessage,
                  isRead: false,
                  readAt: null,
                  updatedAt: now,
                },
              });
            }
          }
        }

        if (!rateLimited) {
          const created = await prisma.adminNotification.create({
            data: {
              eventType: input.event,
              eventKey,
              occurrenceCount: 1,
              title: safeSubject,
              message: safeMessage,
              severity,
              linkUrl,
              isRead: false,
              isTest: isTestAlert,
              channel: channel === 'TELEGRAM' ? 'TELEGRAM' : 'IN_APP',
              deliveryStatus: isTestAlert ? 'SUPPRESSED_TEST' : 'DELIVERED',
            },
            select: { id: true },
          });
          notificationId = created.id;
        }
      }
    } catch {
      // Non-fatal if DB notification table unavailable
    }

    try {
      await prisma.auditLog.create({
        data: {
          userId: input.actorUserId ?? null,
          action: `OWNER_ALERT_${input.event}`,
          entity: 'OWNER_ALERT',
          entityId: eventKey,
          newValues: {
            tier,
            channel,
            deliveryStatus,
            detail,
            subject: safeSubject,
            isTest: isTestAlert,
            deduplicated,
            externalCount: externalResults.length,
            occurredAt: now.toISOString(),
          },
        },
      });
    } catch {
      // Non-fatal
    }

    return {
      ok: true,
      id: notificationId,
      tier,
      channel,
      deliveryStatus,
      detail,
      deduplicated,
      isTest: isTestAlert,
      externalResults,
    };
  }

  /**
   * Builds real-DB metrics for the 09:00 IST Daily Summary, including any NORMAL alerts
   * that were held during quiet hours so they are never silently dropped.
   */
  static async buildDailySummary(now = new Date()): Promise<{
    verifiedOrdersCount: number;
    verifiedRevenuePaise: number;
    waitingPayments: number;
    toPackOrders: number;
    openEnquiries: number;
    lowStockCount: number;
    quietHoursHeldAlerts: number;
    quietHoursAlertTitles: string[];
  }> {
    const yesterdayStart = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const [
      verifiedOrders,
      waitingPayments,
      openEnquiries,
      toPackOrders,
      lowStockCount,
      quietHeldRows,
    ] = await Promise.all([
      prisma.order.findMany({
        where: {
          isTestOrder: false,
          paymentState: 'paid',
          createdAt: { gte: yesterdayStart },
        },
        select: { totalPaise: true },
      }),
      prisma.order.count({
        where: {
          isTestOrder: false,
          status: 'AWAITING_PAYMENT_VERIFICATION',
        },
      }),
      prisma.enquiry.count({ where: { status: 'NEW' } }),
      prisma.order.count({
        where: {
          isTestOrder: false,
          status: { in: ['PAYMENT_CONFIRMED', 'PROCESSING'] },
        },
      }),
      prisma.inventoryItem.count({ where: { availableQty: { lte: 3 } } }),
      prisma.notificationDelivery
        .findMany({
          where: {
            recipientType: 'OWNER',
            status: 'QUEUED_QUIET_HOURS',
            createdAt: { gte: yesterdayStart },
          },
          orderBy: { createdAt: 'desc' },
          take: 25,
          select: { payloadPreview: true, eventType: true },
        })
        .catch(() => [] as Array<{ payloadPreview: string | null; eventType: string }>),
    ]);

    const verifiedRevenuePaise = verifiedOrders.reduce((sum, o) => sum + o.totalPaise, 0);
    const quietHoursAlertTitles = quietHeldRows.map((r) =>
      stripPiiForOwnerAlert(r.payloadPreview || r.eventType, 80)
    );

    return {
      verifiedOrdersCount: verifiedOrders.length,
      verifiedRevenuePaise,
      waitingPayments,
      toPackOrders,
      openEnquiries,
      lowStockCount,
      quietHoursHeldAlerts: quietHeldRows.length,
      quietHoursAlertTitles,
    };
  }

  /**
   * Idempotent owner-alert reconciliation sweep for the existing notification cron worker.
   * Scans ONLY records OLDER than 2 minutes (avoids racing live post-commit sends) and
   * YOUNGER than 24 hours (prevents alert floods on first deploy):
   *  - Orders actively awaiting payment verification (skips approved, rejected, cancelled, expired)
   *  - New non-test enquiries lacking a matching OWNER alert delivery row
   */
  static async reconcileMissingOwnerAlerts(opts?: {
    now?: Date;
    limit?: number;
  }): Promise<{
    scannedOrders: number;
    reconciledOrders: number;
    scannedEnquiries: number;
    reconciledEnquiries: number;
  }> {
    const now = opts?.now instanceof Date ? opts.now : new Date();
    const limit = Math.max(1, Math.min(50, opts?.limit ?? 25));
    const scanLimit = Math.max(limit * 4, 100);
    const twoMinutesAgo = new Date(now.getTime() - 2 * 60 * 1000);
    const twentyFourHoursAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const stats = {
      scannedOrders: 0,
      reconciledOrders: 0,
      scannedEnquiries: 0,
      reconciledEnquiries: 0,
    };

    try {
      const candidateOrders = await prisma.order.findMany({
        where: {
          isTestOrder: false,
          status: 'AWAITING_PAYMENT_VERIFICATION',
          paymentState: { in: ['under_review', 'paid_late', 'amount_mismatch'] },
          payments: {
            some: {
              status: 'AWAITING_VERIFICATION',
              claimSubmittedAt: { gte: twentyFourHoursAgo, lte: twoMinutesAgo },
            },
          },
        },
        include: {
          payments: {
            where: { status: 'AWAITING_VERIFICATION' },
            orderBy: { updatedAt: 'desc' },
            take: 1,
          },
        },
        orderBy: { updatedAt: 'desc' },
        take: scanLimit,
      });

      stats.scannedOrders = candidateOrders.length;
      for (const order of candidateOrders) {
        if (stats.reconciledOrders >= limit) break;
        const payment = order.payments[0];
        if (!payment) continue;
        const alertEvent: OwnerAlertEventType =
          payment.collisionFlag === 'DUPLICATE_RRN_COLLISION'
            ? 'DUPLICATE_RRN_COLLISION'
            : order.paymentState === 'paid_late'
            ? 'LATE_PAYMENT_UTR'
            : 'UTR_SUBMITTED';
        const utrSuffix = (payment.claimedUtr || '').slice(-4) || 'none';
        const eventKey = `OWNER:${alertEvent}:${order.id}:${payment.id}:${utrSuffix}`;

        const existingOwnerRow = await prisma.notificationDelivery.findFirst({
          where: {
            recipientType: 'OWNER',
            idempotencyKey: { startsWith: `owner:${eventKey}:` },
          },
          select: { id: true },
        });
        if (existingOwnerRow) continue;

        const shippingAddr = (order.shippingAddress || {}) as { city?: string; stateName?: string };
        await this.sendOwnerAlert({
          event: alertEvent,
          eventKey,
          subject:
            alertEvent === 'DUPLICATE_RRN_COLLISION'
              ? 'Duplicate UTR Flagged'
              : alertEvent === 'LATE_PAYMENT_UTR'
              ? 'Late UTR Submitted'
              : 'UTR Submitted',
          message:
            alertEvent === 'DUPLICATE_RRN_COLLISION'
              ? 'Verify against bank statement before approving. Matching reference exists on another order.'
              : alertEvent === 'LATE_PAYMENT_UTR'
              ? 'Submitted after hold expired. Review stock and bank credit manually.'
              : 'Customer submitted a payment reference. Verify bank credit manually.',
          severity: 'CRITICAL',
          orderId: order.id,
          orderNumber: order.orderNumber,
          amountPaise: order.totalPaise,
          city: shippingAddr.city || null,
          state: shippingAddr.stateName || null,
          exceptionFlag:
            alertEvent === 'DUPLICATE_RRN_COLLISION'
              ? 'DUPLICATE_RRN_COLLISION'
              : alertEvent === 'LATE_PAYMENT_UTR'
              ? 'Late (Post-Hold)'
              : null,
          linkUrl: '/admin/payments',
          now,
          metadata: { isTestOrder: false, reconciledBySweep: true },
        });
        stats.reconciledOrders++;
      }

      const candidateEnquiries = await prisma.enquiry.findMany({
        where: {
          isTest: false,
          status: 'NEW',
          createdAt: { gte: twentyFourHoursAgo, lte: twoMinutesAgo },
        },
        orderBy: { createdAt: 'desc' },
        take: scanLimit,
      });

      stats.scannedEnquiries = candidateEnquiries.length;
      for (const enquiry of candidateEnquiries) {
        if (stats.reconciledEnquiries >= limit) break;
        const eventKey = `OWNER:NEW_ENQUIRY:${enquiry.enquiryNumber}`;
        const existingOwnerRow = await prisma.notificationDelivery.findFirst({
          where: {
            recipientType: 'OWNER',
            idempotencyKey: { startsWith: `owner:${eventKey}:` },
          },
          select: { id: true },
        });
        if (existingOwnerRow) continue;

        await this.sendOwnerAlert({
          event: 'NEW_ENQUIRY',
          eventKey,
          subject: enquiry.enquiryCategory === 'BRIDAL' ? 'New Bridal Enquiry' : 'New Studio Enquiry',
          message: `${enquiry.enquiryCategory === 'CORPORATE' ? 'Bulk / corporate' : 'Bespoke'} enquiry ${enquiry.enquiryNumber} awaiting studio review.`,
          severity: 'INFO',
          city: enquiry.city || null,
          linkUrl: '/admin/enquiries',
          now,
          metadata: { isTest: false, reconciledBySweep: true },
        });
        stats.reconciledEnquiries++;
      }
    } catch {
      // Non-fatal sweep failure
    }

    return stats;
  }
}
