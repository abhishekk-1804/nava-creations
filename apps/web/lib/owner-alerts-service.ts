import crypto from 'node:crypto';
import { prisma } from '@nava/db';
import { SettingsService } from './settings-service';

export type OwnerAlertEventType =
  | 'UTR_SUBMITTED'
  | 'PAYMENT_WAITING_OVERDUE'
  | 'NEW_ENQUIRY'
  | 'QUOTE_ACCEPTED'
  | 'LOW_STOCK'
  | 'FAILED_NOTIFICATION'
  | 'NEW_REVIEW'
  | 'HIGH_VALUE_ORDER'
  | 'NEW_DEVICE_LOGIN'
  | 'VPA_OR_BANK_CHANGED'
  | 'DAILY_SUMMARY'
  | 'SYSTEM_ALERT';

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
  channel: 'IN_APP' | 'EMAIL' | 'WHATSAPP' | 'AUDIT_LOG';
  deliveryStatus:
    | 'DELIVERED'
    | 'DEDUPLICATED'
    | 'RATE_LIMITED'
    | 'SUPPRESSED_TEST'
    | 'NOT_CONFIGURED'
    | 'QUEUED_QUIET_HOURS'
    | 'FAILED';
  detail: string;
  deduplicated?: boolean;
  isTest?: boolean;
}

const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX_PER_TYPE = 5;
const PURGE_THROTTLE_MS = 10 * 60 * 1000;

const globalForAlerts = globalThis as unknown as {
  __nava_last_alert_purge_ms__?: number;
};

function getIstDateStamp(now = new Date()): string {
  const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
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

  static async sendOwnerAlert(input: OwnerAlertInput): Promise<OwnerAlertDeliveryResult> {
    const settings = await SettingsService.getSettings();
    const now = new Date();
    const quiet = isWithinIstQuietHours(settings.alertQuietStartIst, settings.alertQuietEndIst, now);
    const hasEmail = Boolean(settings.ownerAlertEmail && settings.ownerAlertEmail.includes('@'));
    const hasWhatsapp = Boolean(settings.ownerAlertWhatsapp && settings.ownerAlertWhatsapp.trim().length >= 10);
    const severity = input.severity || 'INFO';
    const eventKey = this.resolveEventKey(input, now);
    const isTestAlert = isSyntheticTestActorOrPayload(input);
    const linkUrl = input.linkUrl || '/admin/settings?tab=alerts';

    let channel: OwnerAlertDeliveryResult['channel'] = 'IN_APP';
    let deliveryStatus: OwnerAlertDeliveryResult['deliveryStatus'] = isTestAlert
      ? 'SUPPRESSED_TEST'
      : 'DELIVERED';
    let detail = isTestAlert
      ? 'Test-origin alert isolated from live studio owner feed (external delivery not delivered).'
      : 'Delivered to Studio Admin notification bell.';
    let notificationId: string | undefined;
    let deduplicated = false;

    if (!isTestAlert && quiet && severity !== 'CRITICAL') {
      detail = 'Delivered to Studio Admin bell; external notification queued until quiet hours end (IST).';
    } else if (!isTestAlert && !hasEmail && !hasWhatsapp) {
      detail =
        'Delivered to Studio Admin bell. Owner Alert Email and WhatsApp are not configured — external delivery skipped (not delivered externally).';
    } else if (!isTestAlert && hasEmail) {
      channel = 'EMAIL';
      detail = `Delivered to Studio Admin bell; email provider not configured so email to ${settings.ownerAlertEmail} was not delivered externally.`;
    } else if (!isTestAlert && hasWhatsapp) {
      channel = 'WHATSAPP';
      detail = `Delivered to Studio Admin bell; WhatsApp utility provider not configured so alert was not delivered externally.`;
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
            title: input.subject,
            message: input.message,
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
                  message: input.message,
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
              title: input.subject,
              message: input.message,
              severity,
              linkUrl,
              isRead: false,
              isTest: isTestAlert,
              channel: 'IN_APP',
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
            channel,
            deliveryStatus,
            detail,
            subject: input.subject,
            isTest: isTestAlert,
            deduplicated,
            metadata: JSON.parse(JSON.stringify(input.metadata || {})),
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
      channel,
      deliveryStatus,
      detail,
      deduplicated,
      isTest: isTestAlert,
    };
  }
}
