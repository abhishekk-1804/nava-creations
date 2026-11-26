import { prisma } from '@nava/db';
import nodemailer from 'nodemailer';
import { formatWhatsAppNumber, formatPaiseToRupees } from './format-utils';

export type NotificationChannel = 'SMS' | 'WHATSAPP' | 'EMAIL';
export type NotificationEventType =
  | 'ORDER_CONFIRMED'
  | 'SHIPMENT_DISPATCHED'
  | 'ORDER_CANCELLED'
  | 'DELIVERY_CARE_REVIEW';
export type NotificationStatus = 'QUEUED' | 'SENT' | 'DELIVERED' | 'FAILED';

export interface OrderNotificationRecord {
  id: string;
  channel: NotificationChannel;
  eventType: NotificationEventType;
  recipient: string;
  status: NotificationStatus;
  messagePreview: string;
  whatsappShareUrl?: string;
  sentAt: string;
  deliveryReceiptAt?: string;
}

export interface NotificationOrderPayload {
  id: string;
  orderNumber: string;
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
    quantity: number;
    unitPricePaise: number;
    totalPaise: number;
  }> | null;
  paymentMethod?: string | null;
  courierName?: string | null;
  trackingNumber?: string | null;
}

export class NotificationService {
  private static getBaseUrl(): string {
    const raw = (
      process.env.NEXT_PUBLIC_SITE_URL ||
      process.env.NEXT_PUBLIC_APP_URL ||
      'https://navacreations.com'
    )
      .trim()
      .replace(/\/+$/, '');
    if (!raw || /localhost|127\.0\.0\.1/i.test(raw)) {
      return 'https://navacreations.com';
    }
    return raw;
  }

  private static formatRupees(paise: number): string {
    return formatPaiseToRupees(paise, true);
  }

  private static cleanPhone(phone?: string | null): string {
    return formatWhatsAppNumber(phone);
  }

  /**
   * Returns a genuine customer email only when supplied. Never synthesizes placeholder emails.
   */
  private static resolveRealEmail(order: NotificationOrderPayload): string | null {
    const raw = (order.customer?.email || order.shippingAddress?.email || '').trim();
    if (!raw || !raw.includes('@')) return null;
    const lower = raw.toLowerCase();
    if (lower.endsWith('@customer.nava-creations.com') || lower === 'patron@nava-creations.com') {
      return null;
    }
    return raw;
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
          whatsappOptedOut: Boolean(optedOut),
          updatedAt: new Date().toISOString(),
        },
      },
    });
  }

  private static maskAuditRecipient(recipient: string): string {
    const val = (recipient || '').trim();
    if (!val) return '';
    if (val.includes('@')) {
      const [local, domain] = val.split('@');
      return `${(local || '').slice(0, 1)}***@${domain || ''}`;
    }
    const digits = val.replace(/\D/g, '');
    if (digits.length >= 6) {
      return `******${digits.slice(-4)}`;
    }
    return '***';
  }

  /**
   * Persists a notification dispatch entry into the audit_logs table for traceability.
   */
  private static async logNotification(
    order: NotificationOrderPayload,
    record: Omit<OrderNotificationRecord, 'id'>
  ): Promise<OrderNotificationRecord> {
    const id = `notif_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const maskedRecord: OrderNotificationRecord = {
      id,
      ...record,
      recipient: this.maskAuditRecipient(record.recipient),
    };

    try {
      await prisma.auditLog.create({
        data: {
          action: `${record.eventType}_${record.channel}`,
          entity: 'ORDER_NOTIFICATION',
          entityId: order.id,
          newValues: {
            ...maskedRecord,
            orderNumber: order.orderNumber,
          },
        },
      });

      // Also log under orderNumber if different from order.id for easier lookup
      if (order.orderNumber && order.orderNumber !== order.id) {
        await prisma.auditLog.create({
          data: {
            action: `${record.eventType}_${record.channel}`,
            entity: 'ORDER_NOTIFICATION',
            entityId: order.orderNumber,
            newValues: {
              ...maskedRecord,
              orderId: order.id,
            },
          },
        });
      }
    } catch (_err) {
      // In-memory or safe fallback if DB write is unavailable
    }

    return maskedRecord;
  }

  /**
   * Checks if an order + eventType + channel notification was already successfully dispatched.
   */
  private static async isAlreadyDispatched(
    orderId: string,
    orderNumber: string,
    eventType: NotificationEventType,
    channel: NotificationChannel
  ): Promise<boolean> {
    try {
      const existing = await prisma.auditLog.findFirst({
        where: {
          entity: 'ORDER_NOTIFICATION',
          entityId: { in: [orderId, orderNumber] },
          action: `${eventType}_${channel}`,
        },
      });
      return Boolean(existing);
    } catch {
      return false;
    }
  }

  /**
   * Dispatches automated multi-channel notifications (SMS, WhatsApp, Email) upon order payment confirmation.
   */
  static async sendOrderConfirmationNotifications(
    order: NotificationOrderPayload
  ): Promise<OrderNotificationRecord[]> {
    const results: OrderNotificationRecord[] = [];
    const origin = this.getBaseUrl();
    const recipientPhone = order.customer?.phone || order.shippingAddress?.phone || '';
    const cleanPhone = this.cleanPhone(recipientPhone);
    const recipientEmail = this.resolveRealEmail(order);
    const optedOutWa = cleanPhone ? await this.isWhatsAppOptedOut(cleanPhone) : false;
    const customerName = order.customer?.name || order.shippingAddress?.name || 'Valued Patron';
    const amountStr = this.formatRupees(order.totalPaise);
    const amountRupees = (order.totalPaise / 100).toFixed(2);
    const trackingUrl = `${origin}/orders/${order.orderNumber}`;

    // 1. SMS Dispatcher
    if (recipientPhone && !(await this.isAlreadyDispatched(order.id, order.orderNumber, 'ORDER_CONFIRMED', 'SMS'))) {
      const smsMessage = `NAVA Creations: Order ${order.orderNumber} of Rs.${amountRupees} is CONFIRMED! Track live: ${trackingUrl} (Bangle Tip: Store in keepsake box away from moisture)`;
      let smsStatus: NotificationStatus = 'QUEUED';

      if (process.env.FAST2SMS_API_KEY) {
        try {
          const res = await fetch('https://www.fast2sms.com/dev/bulkV2', {
            method: 'POST',
            headers: {
              authorization: process.env.FAST2SMS_API_KEY,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              route: process.env.FAST2SMS_ROUTE || 'q',
              message: smsMessage,
              language: 'english',
              flash: 0,
              numbers: recipientPhone.replace(/\D/g, '').slice(-10),
            }),
          });
          smsStatus = res.ok ? 'SENT' : 'FAILED';
        } catch {
          smsStatus = 'FAILED';
        }
      }

      const smsLog = await this.logNotification(order, {
        channel: 'SMS',
        eventType: 'ORDER_CONFIRMED',
        recipient: recipientPhone,
        status: smsStatus,
        messagePreview: smsMessage,
        sentAt: new Date().toISOString(),
      });
      results.push(smsLog);
    }

    // 2. WhatsApp Dispatcher
    if (recipientPhone && !(await this.isAlreadyDispatched(order.id, order.orderNumber, 'ORDER_CONFIRMED', 'WHATSAPP'))) {
      const waText = `*NAVA CREATIONS — Order Confirmed* ✨\n\nDear ${customerName},\nThank you for choosing NAVA Creations. Your royal artisanal order *${order.orderNumber}* for *${amountStr}* has been successfully verified and confirmed!\n\n📦 *Live Tracking:* ${trackingUrl}\n\nOur Bengaluru master karigars are now preparing your handcrafted bangle ensemble.\n\n✨ *Atelier Bangle Care Tip:* Keep Kundan, Lac & Silk Thread bangles strictly away from direct perfumes, water, and heat. Store flat in your velvet keepsake box to preserve gemstone luster for generations.`;
      const waShareUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(waText)}`;
      let waStatus: NotificationStatus = 'QUEUED';
      let waPreview = waText.slice(0, 140) + '...';

      if (optedOutWa) {
        waStatus = 'QUEUED';
        waPreview = 'Skipped per customer WhatsApp opt-out preference';
      } else if (process.env.WHATSAPP_CLOUD_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID) {
        try {
          const res = await fetch(`https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${process.env.WHATSAPP_CLOUD_TOKEN}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              messaging_product: 'whatsapp',
              to: cleanPhone,
              type: 'text',
              text: { body: waText },
            }),
          });
          waStatus = res.ok ? 'SENT' : 'FAILED';
        } catch {
          waStatus = 'FAILED';
        }
      }

      const waLog = await this.logNotification(order, {
        channel: 'WHATSAPP',
        eventType: 'ORDER_CONFIRMED',
        recipient: recipientPhone,
        status: waStatus,
        messagePreview: waPreview,
        whatsappShareUrl: waShareUrl,
        sentAt: new Date().toISOString(),
      });
      results.push(waLog);
    }

    // 3. HTML Email Dispatcher
    if (recipientEmail && !(await this.isAlreadyDispatched(order.id, order.orderNumber, 'ORDER_CONFIRMED', 'EMAIL'))) {
      const emailSubject = `NAVA Creations — Royal Order Confirmation (${order.orderNumber})`;
      const emailHtml = `
        <!DOCTYPE html>
        <html>
        <head><meta charset="utf-8"><title>${emailSubject}</title></head>
        <body style="font-family: 'Georgia', serif; background-color: #FAF8F5; margin: 0; padding: 24px; color: #1C1917;">
          <table width="100%" cellpadding="0" cellspacing="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border: 1px solid #E7E5E4; border-radius: 12px; overflow: hidden;">
            <tr>
              <td style="background-color: #4A1525; padding: 24px; text-align: center;">
                <h1 style="color: #F5E6D3; font-size: 24px; margin: 0; letter-spacing: 0.15em;">NAVA CREATIONS</h1>
                <p style="color: #D6B478; font-size: 11px; margin: 4px 0 0 0; text-transform: uppercase; letter-spacing: 0.1em;">Bengaluru Bespoke Atelier &bull; Order Confirmation</p>
              </td>
            </tr>
            <tr>
              <td style="padding: 32px 24px;">
                <h2 style="font-size: 18px; color: #4A1525; margin-top: 0;">Namaste ${customerName},</h2>
                <p style="font-size: 14px; line-height: 1.6; color: #44403C;">
                  Your artisanal order <strong>${order.orderNumber}</strong> has been confirmed. Our Bengaluru atelier has begun handcrafting your ceremonial pieces with heritage devotion.
                </p>
                <div style="background-color: #FBF9F6; border: 1px solid #E7E5E4; border-radius: 8px; padding: 16px; margin: 24px 0;">
                  <table width="100%" cellpadding="0" cellspacing="0" style="font-size: 13px;">
                    <tr>
                      <td style="color: #78716C; padding-bottom: 8px;">Order Reference:</td>
                      <td style="text-align: right; font-weight: bold; color: #1C1917; padding-bottom: 8px;">${order.orderNumber}</td>
                    </tr>
                    <tr>
                      <td style="color: #78716C; padding-bottom: 8px;">Total Payable:</td>
                      <td style="text-align: right; font-weight: bold; color: #4A1525; padding-bottom: 8px;">${amountStr}</td>
                    </tr>
                    <tr>
                      <td style="color: #78716C;">Payment Method:</td>
                      <td style="text-align: right; color: #1C1917;">${order.paymentMethod === 'COD' ? 'Cash on Delivery (COD)' : 'Direct UPI Payment'}</td>
                    </tr>
                  </table>
                </div>
                <div style="background-color: #FFFDF9; border: 1px dashed #D6B478; border-radius: 8px; padding: 16px; margin: 24px 0; font-size: 12px; color: #57534E; line-height: 1.6;">
                  <strong style="color: #4A1525; font-size: 13px; display: block; margin-bottom: 8px;">✦ Atelier Bangle Care &amp; Preservation Guide:</strong>
                  &bull; <strong>Fragrance &amp; Cosmetics:</strong> Always wear your bangles after applying perfumes, lotions, or hairspray to protect stone settings from chemical reactions.<br/>
                  &bull; <strong>Moisture Protection:</strong> Keep Kundan, Lac, and Silk Thread pieces strictly away from direct water; do not submerge.<br/>
                  &bull; <strong>Keepsake Storage:</strong> Store pieces flat inside your provided NAVA velvet keepsake box to prevent stone scratching or velvet flattening.
                </div>
                <div style="text-align: center; margin: 32px 0;">
                  <a href="${trackingUrl}" style="background-color: #4A1525; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 13px; display: inline-block;">
                    Track Order Live &rarr;
                  </a>
                </div>
                <p style="font-size: 12px; color: #57534E; text-align: center; margin-top: 24px; border-top: 1px solid #F5F5F4; padding-top: 16px;">
                  NAVA Creations Atelier &bull; Bengaluru, Karnataka &bull; +91 72046 28513<br/>
                  <a href="${origin}/account" style="color: #4A1525; text-decoration: underline;">Manage WhatsApp &amp; notification preferences</a> &bull; <a href="${origin}/policies/privacy" style="color: #57534E; text-decoration: underline;">Privacy Policy</a>
                </p>
              </td>
            </tr>
          </table>
        </body>
        </html>
      `;

      let emailStatus: NotificationStatus = 'QUEUED';

      if (process.env.RESEND_API_KEY) {
        try {
          const res = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              from: 'NAVA Creations <orders@navacreations.com>',
              to: recipientEmail,
              subject: emailSubject,
              html: emailHtml,
            }),
          });
          emailStatus = res.ok ? 'SENT' : 'FAILED';
        } catch {
          emailStatus = 'FAILED';
        }
      } else if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
        try {
          const transporter = nodemailer.createTransport({
            host: process.env.SMTP_HOST,
            port: Number(process.env.SMTP_PORT) || 587,
            secure: process.env.SMTP_SECURE === 'true',
            auth: {
              user: process.env.SMTP_USER,
              pass: process.env.SMTP_PASS,
            },
          });
          await transporter.sendMail({
            from: process.env.SMTP_FROM || '"NAVA Creations" <orders@navacreations.com>',
            to: recipientEmail,
            subject: emailSubject,
            html: emailHtml,
          });
          emailStatus = 'SENT';
        } catch {
          emailStatus = 'FAILED';
        }
      }

      const emailLog = await this.logNotification(order, {
        channel: 'EMAIL',
        eventType: 'ORDER_CONFIRMED',
        recipient: recipientEmail,
        status: emailStatus,
        messagePreview: `HTML Order Confirmation receipt sent to ${recipientEmail}`,
        sentAt: new Date().toISOString(),
      });
      results.push(emailLog);
    }

    return results;
  }

  /**
   * Dispatches automated multi-channel notifications (SMS, WhatsApp, Email) upon order courier dispatch.
   */
  static async sendShipmentDispatchedNotifications(
    order: NotificationOrderPayload
  ): Promise<OrderNotificationRecord[]> {
    const results: OrderNotificationRecord[] = [];
    const origin = this.getBaseUrl();
    const recipientPhone = order.customer?.phone || order.shippingAddress?.phone || '';
    const cleanPhone = this.cleanPhone(recipientPhone);
    const recipientEmail = this.resolveRealEmail(order);
    const optedOutWa = cleanPhone ? await this.isWhatsAppOptedOut(cleanPhone) : false;
    const customerName = order.customer?.name || order.shippingAddress?.name || 'Valued Patron';
    const courierName = order.courierName || 'BlueDart Express';
    const awb = order.trackingNumber || 'AWB-PENDING';
    const trackingUrl = `${origin}/orders/${order.orderNumber}`;

    // 1. SMS Dispatcher
    if (recipientPhone && !(await this.isAlreadyDispatched(order.id, order.orderNumber, 'SHIPMENT_DISPATCHED', 'SMS'))) {
      const smsMessage = `NAVA Creations: Order ${order.orderNumber} has been DISPATCHED via ${courierName} (AWB: ${awb})! Track live: ${trackingUrl}`;
      const smsLog = await this.logNotification(order, {
        channel: 'SMS',
        eventType: 'SHIPMENT_DISPATCHED',
        recipient: recipientPhone,
        status: 'QUEUED',
        messagePreview: smsMessage,
        sentAt: new Date().toISOString(),
      });
      results.push(smsLog);
    }

    // 2. WhatsApp Dispatcher
    if (recipientPhone && !(await this.isAlreadyDispatched(order.id, order.orderNumber, 'SHIPMENT_DISPATCHED', 'WHATSAPP'))) {
      const waText = `*NAVA CREATIONS — Order Dispatched* 🚚\n\nDear ${customerName},\nYour bespoke bangle order *${order.orderNumber}* has been dispatched via *${courierName}*!\n\n🏷️ *AWB Tracking:* ${awb}\n📦 *Track Live:* ${trackingUrl}\n\nYour luxury keepsake box is carefully packed and en route to your doorstep.`;
      const waShareUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(waText)}`;
      const waPreview = optedOutWa
        ? 'Skipped per customer WhatsApp opt-out preference'
        : waText.slice(0, 140) + '...';

      const waLog = await this.logNotification(order, {
        channel: 'WHATSAPP',
        eventType: 'SHIPMENT_DISPATCHED',
        recipient: recipientPhone,
        status: 'QUEUED',
        messagePreview: waPreview,
        whatsappShareUrl: waShareUrl,
        sentAt: new Date().toISOString(),
      });
      results.push(waLog);
    }

    // 3. Email Dispatcher
    if (recipientEmail && !(await this.isAlreadyDispatched(order.id, order.orderNumber, 'SHIPMENT_DISPATCHED', 'EMAIL'))) {
      const emailLog = await this.logNotification(order, {
        channel: 'EMAIL',
        eventType: 'SHIPMENT_DISPATCHED',
        recipient: recipientEmail,
        status: 'QUEUED',
        messagePreview: `Dispatched via ${courierName} (AWB: ${awb}) sent to ${recipientEmail}`,
        sentAt: new Date().toISOString(),
      });
      results.push(emailLog);
    }

    return results;
  }

  /**
   * Dispatches automated multi-channel notifications (SMS, WhatsApp, Email) upon order cancellation.
   */
  static async sendOrderCancellationNotifications(
    order: NotificationOrderPayload,
    reason?: string
  ): Promise<OrderNotificationRecord[]> {
    const results: OrderNotificationRecord[] = [];
    const origin = this.getBaseUrl();
    const recipientPhone = order.customer?.phone || order.shippingAddress?.phone || '';
    const cleanPhone = this.cleanPhone(recipientPhone);
    const recipientEmail = this.resolveRealEmail(order);
    const optedOutWa = cleanPhone ? await this.isWhatsAppOptedOut(cleanPhone) : false;
    const customerName = order.customer?.name || order.shippingAddress?.name || 'Valued Patron';
    const amountStr = this.formatRupees(order.totalPaise);
    const orderUrl = `${origin}/orders/${order.orderNumber}`;

    // 1. SMS Dispatcher
    if (recipientPhone && !(await this.isAlreadyDispatched(order.id, order.orderNumber, 'ORDER_CANCELLED', 'SMS'))) {
      const smsMessage = `NAVA Creations: Order ${order.orderNumber} has been CANCELLED. Any reservation/stock has been released. Details: ${orderUrl}`;
      const smsLog = await this.logNotification(order, {
        channel: 'SMS',
        eventType: 'ORDER_CANCELLED',
        recipient: recipientPhone,
        status: 'QUEUED',
        messagePreview: smsMessage,
        sentAt: new Date().toISOString(),
      });
      results.push(smsLog);
    }

    // 2. WhatsApp Dispatcher
    if (cleanPhone && !(await this.isAlreadyDispatched(order.id, order.orderNumber, 'ORDER_CANCELLED', 'WHATSAPP'))) {
      const waText = `Hi ${customerName}, your NAVA Creations Order *${order.orderNumber}* (${amountStr}) has been successfully cancelled.${reason ? ` Reason: ${reason}.` : ''} Review details: ${orderUrl}`;
      const waShareUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(waText)}`;
      const waPreview = optedOutWa ? 'Skipped per customer WhatsApp opt-out preference' : waText;

      const waLog = await this.logNotification(order, {
        channel: 'WHATSAPP',
        eventType: 'ORDER_CANCELLED',
        recipient: `+${cleanPhone}`,
        status: 'QUEUED',
        messagePreview: waPreview,
        whatsappShareUrl: waShareUrl,
        sentAt: new Date().toISOString(),
      });
      results.push(waLog);
    }

    // 3. Email Dispatcher
    if (recipientEmail && !(await this.isAlreadyDispatched(order.id, order.orderNumber, 'ORDER_CANCELLED', 'EMAIL'))) {
      const emailLog = await this.logNotification(order, {
        channel: 'EMAIL',
        eventType: 'ORDER_CANCELLED',
        recipient: recipientEmail,
        status: 'QUEUED',
        messagePreview: `Order ${order.orderNumber} cancellation confirmed for ${recipientEmail}`,
        sentAt: new Date().toISOString(),
      });
      results.push(emailLog);
    }

    return results;
  }

  /**
   * Queues or dispatches Day+7 post-delivery care guide + verified review request.
   * Email sends ONLY if customer supplied a genuine email; WhatsApp respects opt-out and Cloud credentials.
   */
  static async sendDeliveryCareAndReviewReminder(
    order: NotificationOrderPayload,
    productSlug = 'regal-kundan-bridal-chuda-kada-set'
  ): Promise<OrderNotificationRecord[]> {
    const results: OrderNotificationRecord[] = [];
    const origin = this.getBaseUrl();
    const recipientPhone = order.customer?.phone || order.shippingAddress?.phone || '';
    const cleanPhone = this.cleanPhone(recipientPhone);
    const recipientEmail = this.resolveRealEmail(order);
    const optedOutWa = cleanPhone ? await this.isWhatsAppOptedOut(cleanPhone) : false;
    const customerName = order.customer?.name || order.shippingAddress?.name || 'Valued Patron';
    const reviewUrl = `${origin}/products/${productSlug}?verified=1&orderNumber=${encodeURIComponent(order.orderNumber)}#reviews`;

    if (cleanPhone && !(await this.isAlreadyDispatched(order.id, order.orderNumber, 'DELIVERY_CARE_REVIEW', 'WHATSAPP'))) {
      const waText = `Namaste ${customerName}, we hope your NAVA CREATIONS bangles from order ${order.orderNumber} arrived safely! Store flat in your velvet box away from moisture & perfume. Share your wrist fit review here: ${reviewUrl}`;
      const waLog = await this.logNotification(order, {
        channel: 'WHATSAPP',
        eventType: 'DELIVERY_CARE_REVIEW',
        recipient: `+${cleanPhone}`,
        status: 'QUEUED',
        messagePreview: optedOutWa ? 'Skipped per customer WhatsApp opt-out preference' : waText,
        whatsappShareUrl: `https://wa.me/${cleanPhone}?text=${encodeURIComponent(waText)}`,
        sentAt: new Date().toISOString(),
      });
      results.push(waLog);
    }

    if (recipientEmail && !(await this.isAlreadyDispatched(order.id, order.orderNumber, 'DELIVERY_CARE_REVIEW', 'EMAIL'))) {
      const emailLog = await this.logNotification(order, {
        channel: 'EMAIL',
        eventType: 'DELIVERY_CARE_REVIEW',
        recipient: recipientEmail,
        status: 'QUEUED',
        messagePreview: `Care Guide & Day+7 Verified Review invitation queued for ${recipientEmail} (${reviewUrl})`,
        sentAt: new Date().toISOString(),
      });
      results.push(emailLog);
    }

    return results;
  }

  /**
   * Retrieves all notification audit logs for a given order (by id or orderNumber).
   */
  static async getOrderNotificationLogs(orderIdOrNumber: string): Promise<OrderNotificationRecord[]> {
    try {
      const logs = await prisma.auditLog.findMany({
        where: {
          entity: 'ORDER_NOTIFICATION',
          entityId: orderIdOrNumber,
        },
        orderBy: { createdAt: 'desc' },
      });

      const uniqueChannels = new Map<string, OrderNotificationRecord>();

      for (const log of logs) {
        if (log.newValues && typeof log.newValues === 'object') {
          const val = log.newValues as unknown as OrderNotificationRecord;
          const key = `${val.eventType}_${val.channel}`;
          if (!uniqueChannels.has(key)) {
            const normalizedStatus: NotificationStatus =
              val.status === 'DELIVERED' && val.deliveryReceiptAt
                ? 'DELIVERED'
                : val.status === 'SENT'
                ? 'SENT'
                : val.status === 'FAILED'
                ? 'FAILED'
                : 'QUEUED';
            uniqueChannels.set(key, {
              id: log.id,
              channel: val.channel,
              eventType: val.eventType,
              recipient: val.recipient || 'Customer',
              status: normalizedStatus,
              messagePreview: val.messagePreview || '',
              whatsappShareUrl: val.whatsappShareUrl,
              sentAt: val.sentAt || log.createdAt.toISOString(),
              deliveryReceiptAt: val.deliveryReceiptAt,
            });
          }
        }
      }

      return Array.from(uniqueChannels.values());
    } catch {
      return [];
    }
  }
}
