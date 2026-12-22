import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { NotificationService } from '@/lib/notification-service';
import {
  verifyBrevoWebhookSignature,
  verifyResendSvixSignature,
} from '@/lib/email-webhook-auth';
import { redactSensitiveText } from '@nava/domain';

type BounceReason = 'BOUNCE' | 'COMPLAINT';

interface ParsedEmailEvent {
  provider: 'RESEND' | 'BREVO';
  eventId: string | null;
  reason: BounceReason | null;
  recipients: string[];
  providerMessageId: string | null;
  rawType: string;
}

function parseProviderEvent(payload: Record<string, unknown>, provider: 'RESEND' | 'BREVO'): ParsedEmailEvent {
  if (provider === 'RESEND') {
    const rawType = String(payload.type || '').toLowerCase();
    const data = (payload.data && typeof payload.data === 'object' ? payload.data : {}) as Record<string, unknown>;
    const toRaw = data.to;
    const recipients = Array.isArray(toRaw)
      ? toRaw.map((x) => String(x || '').trim().toLowerCase()).filter((e) => e.includes('@'))
      : typeof toRaw === 'string' && toRaw.includes('@')
      ? [toRaw.trim().toLowerCase()]
      : [];
    const reason: BounceReason | null =
      rawType.includes('bounced') || rawType === 'email.bounced'
        ? 'BOUNCE'
        : rawType.includes('complained') || rawType === 'email.complained'
        ? 'COMPLAINT'
        : null;
    return {
      provider: 'RESEND',
      eventId: payload.svix_id ? String(payload.svix_id) : data.email_id ? String(data.email_id) : null,
      reason,
      recipients,
      providerMessageId: data.email_id ? String(data.email_id) : null,
      rawType,
    };
  }

  // Brevo event shape: { event: 'hard_bounce'|'spam'|'invalid_email'|..., email: '...', 'message-id': '...' }
  const rawType = String(payload.event || payload.type || '').toLowerCase();
  const singleEmail = String(payload.email || '').trim().toLowerCase();
  const recipients = singleEmail.includes('@') ? [singleEmail] : [];
  const reason: BounceReason | null =
    rawType === 'hard_bounce' || rawType === 'invalid_email' || rawType === 'blocked' || rawType === 'error'
      ? 'BOUNCE'
      : rawType === 'spam' || rawType === 'complaint'
      ? 'COMPLAINT'
      : null;

  return {
    provider: 'BREVO',
    eventId: payload.id ? String(payload.id) : payload['message-id'] ? String(payload['message-id']) : null,
    reason,
    recipients,
    providerMessageId: payload['message-id'] ? String(payload['message-id']) : null,
    rawType,
  };
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  if (!rawBody || rawBody.length > 262_144) {
    return NextResponse.json({ error: 'Invalid webhook body' }, { status: 400 });
  }

  const svixId = request.headers.get('svix-id');
  const svixTimestamp = request.headers.get('svix-timestamp');
  const svixSignature = request.headers.get('svix-signature');
  const brevoSig = request.headers.get('x-brevo-signature');
  const brevoToken = request.headers.get('x-webhook-token');
  const authHeader = request.headers.get('authorization');

  const isResendAttempt = Boolean(svixId || svixTimestamp || svixSignature);
  const resendValid = verifyResendSvixSignature({
    rawBody,
    svixId,
    svixTimestamp,
    svixSignature,
    secret: process.env.RESEND_WEBHOOK_SECRET,
  });
  const brevoValid = verifyBrevoWebhookSignature({
    rawBody,
    signatureHeader: brevoSig,
    tokenHeader: brevoToken,
    authorizationHeader: authHeader,
    secret: process.env.BREVO_WEBHOOK_SECRET,
  });

  if (!resendValid && !brevoValid) {
    return NextResponse.json(
      { error: 'Unauthorized', message: 'Invalid or missing webhook signature.' },
      { status: 401 }
    );
  }

  const provider: 'RESEND' | 'BREVO' = resendValid ? 'RESEND' : isResendAttempt ? 'RESEND' : 'BREVO';

  let parsedJson: Record<string, unknown>;
  try {
    parsedJson = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Malformed JSON body' }, { status: 400 });
  }

  const evt = parseProviderEvent(parsedJson, provider);
  if (!evt.reason || evt.recipients.length === 0) {
    return NextResponse.json({ ok: true, ignored: true, eventType: evt.rawType });
  }

  const suppressedReason =
    evt.reason === 'COMPLAINT'
      ? `Recipient marked email as spam (${provider}).`
      : `Email address hard-bounced (${provider}).`;

  let updatedDeliveries = 0;
  for (const email of evt.recipients) {
    await NotificationService.recordEmailSuppression({
      email,
      reason: evt.reason,
      provider,
      eventId: evt.eventId || svixId || null,
    });

    const res = await prisma.notificationDelivery.updateMany({
      where: {
        channel: 'EMAIL',
        recipient: { equals: email, mode: 'insensitive' },
        ...(evt.providerMessageId
          ? {
              OR: [
                { providerMessageId: evt.providerMessageId },
                { status: { in: ['SENT', 'TEST_CAPTURED', 'PENDING', 'RETRY_PENDING'] } },
              ],
            }
          : { status: { in: ['SENT', 'TEST_CAPTURED', 'PENDING', 'RETRY_PENDING'] } }),
      },
      data: {
        status: 'BOUNCED',
        suppressedReason,
        errorMessage: suppressedReason,
        nextRetryAt: null,
      },
    });
    updatedDeliveries += res.count;
  }

  await prisma.auditLog
    .create({
      data: {
        action: evt.reason === 'COMPLAINT' ? 'EMAIL_COMPLAINT_SUPPRESSED' : 'EMAIL_BOUNCE_SUPPRESSED',
        entity: 'EMAIL_SUPPRESSION',
        entityId: evt.recipients[0] || 'unknown',
        newValues: {
          provider,
          reason: evt.reason,
          recipientCount: evt.recipients.length,
          updatedDeliveries,
          rawType: redactSensitiveText(evt.rawType),
        },
      },
    })
    .catch(() => {});

  return NextResponse.json(
    {
      ok: true,
      provider,
      reason: evt.reason,
      suppressedCount: evt.recipients.length,
      updatedDeliveries,
    },
    { status: 200 }
  );
}
