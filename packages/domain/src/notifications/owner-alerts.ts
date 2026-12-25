export type OwnerAlertTier = 'URGENT' | 'NORMAL' | 'INFO';

export interface OwnerAlertFormatInput {
  event: string;
  tier?: OwnerAlertTier;
  actionLabel: string;
  orderNumber?: string | null;
  amountPaise?: number | null;
  city?: string | null;
  state?: string | null;
  exceptionFlag?: string | null;
  detailLine?: string | null;
  adminPath?: string | null;
  storefrontOrigin?: string | null;
}

const TELEGRAM_CHAT_ID_RE = /^-?\d{5,20}$/;

function isPlaceholderToken(val: string): boolean {
  const lower = val.toLowerCase();
  return (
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

/**
 * Parses comma- or whitespace-separated Telegram chat IDs (individual users or private group IDs).
 * Rejects placeholders and invalid ID formats, and deduplicates preserving order.
 */
export function parseTelegramChatIds(raw?: string | null): string[] {
  if (!raw || typeof raw !== 'string') return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,\s;]+/)) {
    const clean = part.trim();
    if (!clean || isPlaceholderToken(clean)) continue;
    if (!TELEGRAM_CHAT_ID_RE.test(clean)) continue;
    if (!seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

/**
 * Masks a Telegram chat ID so full IDs never appear in logs, DB previews, or UI responses.
 */
export function maskTelegramChatId(chatId: string): string {
  const clean = String(chatId || '').trim();
  if (!clean) return '••••';
  if (clean.length <= 4) return '••••';
  const prefix = clean.startsWith('-') ? '-••••' : '••••';
  return `${prefix}${clean.slice(-4)}`;
}

/**
 * Escapes HTML special characters required by Telegram Bot API `parse_mode: "HTML"`.
 * Also strips unsafe control characters.
 */
export function escapeTelegramHtml(raw: string): string {
  return String(raw || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]+/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .trim();
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Redacts Telegram Bot API URLs, `bot<TOKEN>` segments, exact configured bot tokens,
 * and `<digits>:<secret>` bot-token shapes across strings, Errors, and nested `err.cause`.
 */
export function redactTelegramSecrets(
  raw: unknown,
  configuredToken?: string | null,
  maxLength = 320
): string {
  const parts: string[] = [];
  const seen = new Set<unknown>();
  let cur: unknown = raw;
  let depth = 0;
  while (cur !== undefined && cur !== null && depth < 4 && !seen.has(cur)) {
    seen.add(cur);
    if (cur instanceof Error) {
      if (cur.message) parts.push(cur.message);
      cur = (cur as Error & { cause?: unknown }).cause;
    } else if (typeof cur === 'string') {
      parts.push(cur);
      break;
    } else {
      parts.push(String(cur));
      break;
    }
    depth++;
  }

  let out = parts.join(' | ');
  const tok = String(configuredToken || '').trim();
  if (tok && tok.length >= 6) {
    out = out.replace(new RegExp(escapeRegExp(tok), 'g'), '[telegram-token-redacted]');
  }
  out = out
    .replace(/https?:\/\/api\.telegram\.org\/bot[^/\s"'?#]+(?:\/[^\s"'?#]*)?/gi, '[telegram-url-redacted]')
    .replace(/\bbot\d{6,}:[A-Za-z0-9_-]{6,}\b/gi, 'bot[redacted]')
    .replace(/\b\d{6,}:[A-Za-z0-9_-]{20,}\b/g, '[telegram-token-redacted]')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (out.length > maxLength) {
    out = out.slice(0, maxLength).trimEnd();
  }
  return out;
}

/**
 * Defense-in-depth sanitizer ensuring zero customer PII (phone numbers, raw UTR/RRN,
 * wa.me links, guest capability tokens, or emails) ever leaks into owner Telegram/Email alerts.
 */
export function stripPiiForOwnerAlert(raw: string, maxLength = 220): string {
  let clean = String(raw || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]+/g, ' ')
    .replace(/https?:\/\/(?:api\.whatsapp\.com|wa\.me)\/[^\s"'<>]*/gi, '[link removed]')
    .replace(/\bwa\.me\/[^\s"'<>]*/gi, '[link removed]')
    .replace(/([?&](?:token|access_token|secret|auth)=)[^&\s"'<>]+/gi, '$1[redacted]')
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[email removed]')
    .replace(/(?:\+91[\s-]?)?(?<!\d)[6-9]\d{4}[\s-]?\d{5}(?!\d)/g, '[redacted]')
    .replace(/(?<!\d)\d{10,16}(?!\d)/g, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length > maxLength) {
    clean = clean.slice(0, maxLength).trimEnd();
  }
  return clean;
}

/**
 * Formats an integer paise amount strictly with Indian digit grouping (e.g., ₹1,23,456).
 */
export function formatInrForOwnerAlert(amountPaise: number): string {
  const rupees = Math.round(Number(amountPaise || 0) / 100);
  return `₹${rupees.toLocaleString('en-IN')}`;
}

/**
 * Maps every owner alert event type to its operational urgency tier:
 * - URGENT: Telegram + Owner Email immediately (bypasses quiet hours) + Admin Bell
 * - NORMAL: Telegram + Owner Email respecting IST quiet hours + Admin Bell
 * - INFO: Admin Bell only (zero phone noise)
 */
export function classifyOwnerAlertTier(
  event: string,
  opts?: { exceptionFlag?: string | null; isUrgent?: boolean }
): OwnerAlertTier {
  if (opts?.isUrgent) return 'URGENT';
  const evt = String(event || '').trim().toUpperCase();
  const flag = String(opts?.exceptionFlag || '').trim().toUpperCase();

  if (
    evt === 'UTR_SUBMITTED' ||
    evt === 'DUPLICATE_RRN_COLLISION' ||
    evt === 'LATE_PAYMENT_UTR' ||
    evt === 'PAYMENT_WAITING_OVERDUE' ||
    evt === 'CANCELLATION_REQUESTED' ||
    evt === 'HIGH_VALUE_ORDER' ||
    evt === 'VPA_OR_BANK_CHANGED' ||
    evt === 'NEW_DEVICE_LOGIN' ||
    evt === 'TEST_ALERT' ||
    flag.includes('DUPLICATE_RRN_COLLISION') ||
    flag.includes('LATE')
  ) {
    return 'URGENT';
  }

  if (evt === 'LOW_STOCK' || evt === 'NEW_REVIEW') {
    return 'INFO';
  }

  return 'NORMAL';
}

/**
 * Determines whether an alert should push to external owner channels (Telegram / Email).
 */
export function shouldSendExternalOwnerAlert(params: {
  tier: OwnerAlertTier;
  withinQuietHours: boolean;
}): boolean {
  if (params.tier === 'INFO') return false;
  if (params.tier === 'URGENT') return true;
  return !params.withinQuietHours;
}

/**
 * Validates and constructs a safe, canonical `/admin/...` deep link.
 * Non-admin paths, backslashes, protocol-relative URLs, and query tokens are rejected.
 */
export function buildSafeAdminDeepLink(
  rawOrigin?: string | null,
  rawAdminPath?: string | null
): { path: string; url: string } {
  let cleanOrigin = String(rawOrigin || 'https://navacreations.in').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(cleanOrigin)) {
    cleanOrigin = 'https://navacreations.in';
  }

  const candidate = String(rawAdminPath || '/admin').trim();
  const isSafeRelativeAdminPath =
    candidate.startsWith('/admin') &&
    !candidate.startsWith('//') &&
    !candidate.includes('\\') &&
    !/[\u0000-\u001F\u007F]/.test(candidate);

  const safePath = isSafeRelativeAdminPath ? candidate : '/admin';
  return {
    path: safePath,
    url: `${cleanOrigin}${safePath}`,
  };
}

function resolveTierPrefix(tier: OwnerAlertTier): string {
  if (tier === 'URGENT') return '[URGENT]';
  if (tier === 'INFO') return '[INFO]';
  return '[NOTICE]';
}

/**
 * Builds a zero-PII Telegram HTML message for studio owners.
 * Contains ONLY urgency/action label, Order Short ID (NAV-...), INR amount, city/state,
 * key exception flag, sanitized detail line, and safe Admin panel deep link.
 * Never includes customer full name, phone, street address, raw UTR/RRN, tokens, or wa.me links.
 */
export function formatOwnerTelegramMessage(input: OwnerAlertFormatInput): {
  html: string;
  plainPreview: string;
  adminUrl: string;
  tier: OwnerAlertTier;
} {
  const tier = input.tier || classifyOwnerAlertTier(input.event, { exceptionFlag: input.exceptionFlag });
  const prefix = resolveTierPrefix(tier);
  const actionLabel = stripPiiForOwnerAlert(input.actionLabel || 'Studio Alert', 80);

  const headlineParts: string[] = [`${prefix} ${actionLabel}`];
  const plainParts: string[] = [`${prefix} ${actionLabel}`];

  if (typeof input.amountPaise === 'number' && Number.isFinite(input.amountPaise) && input.amountPaise >= 0) {
    const formatted = formatInrForOwnerAlert(input.amountPaise);
    headlineParts.push(formatted);
    plainParts.push(formatted);
  }

  const cleanOrderNum = input.orderNumber
    ? stripPiiForOwnerAlert(input.orderNumber, 36).replace(/[^A-Za-z0-9\-]/g, '')
    : '';
  if (cleanOrderNum) {
    headlineParts.push(cleanOrderNum);
    plainParts.push(cleanOrderNum);
  }

  const location = stripPiiForOwnerAlert(input.city || input.state || '', 48);
  if (location) {
    headlineParts.push(location);
    plainParts.push(location);
  }

  const htmlLines: string[] = [
    `<b>${escapeTelegramHtml(prefix)} ${escapeTelegramHtml(actionLabel)}</b>` +
      (headlineParts.length > 1
        ? ' · ' + headlineParts.slice(1).map((p) => (p === cleanOrderNum ? `<code>${escapeTelegramHtml(p)}</code>` : escapeTelegramHtml(p))).join(' · ')
        : ''),
  ];

  const cleanFlag = input.exceptionFlag ? stripPiiForOwnerAlert(input.exceptionFlag, 64) : '';
  if (cleanFlag) {
    htmlLines.push(`Flag: <b>${escapeTelegramHtml(cleanFlag)}</b>`);
    plainParts.push(`Flag: ${cleanFlag}`);
  }

  const cleanDetail = input.detailLine ? stripPiiForOwnerAlert(input.detailLine, 180) : '';
  if (cleanDetail) {
    htmlLines.push(escapeTelegramHtml(cleanDetail));
    plainParts.push(cleanDetail);
  }

  const { url: adminUrl } = buildSafeAdminDeepLink(input.storefrontOrigin, input.adminPath);
  htmlLines.push(`<a href="${escapeTelegramHtml(adminUrl)}">Open Studio Admin</a>`);

  return {
    html: htmlLines.join('\n'),
    plainPreview: plainParts.join(' · ').slice(0, 420),
    adminUrl,
    tier,
  };
}

/**
 * Builds a zero-PII owner alert email (HTML + plain-text) sharing the same privacy guarantees.
 */
export function formatOwnerAlertEmail(input: OwnerAlertFormatInput): {
  subject: string;
  html: string;
  text: string;
  adminUrl: string;
  tier: OwnerAlertTier;
} {
  const tg = formatOwnerTelegramMessage(input);
  const cleanOrderNum = input.orderNumber
    ? stripPiiForOwnerAlert(input.orderNumber, 36).replace(/[^A-Za-z0-9\-]/g, '')
    : '';
  const prefix = resolveTierPrefix(tg.tier);
  const actionLabel = stripPiiForOwnerAlert(input.actionLabel || 'Studio Alert', 80);
  const amt =
    typeof input.amountPaise === 'number' && Number.isFinite(input.amountPaise) && input.amountPaise >= 0
      ? formatInrForOwnerAlert(input.amountPaise)
      : '';
  const location = stripPiiForOwnerAlert(input.city || input.state || '', 48);
  const cleanFlag = input.exceptionFlag ? stripPiiForOwnerAlert(input.exceptionFlag, 64) : '';
  const cleanDetail = input.detailLine ? stripPiiForOwnerAlert(input.detailLine, 220) : '';

  const subject = [prefix, actionLabel, amt, cleanOrderNum].filter(Boolean).join(' · ').slice(0, 160);
  const textLines = [
    `${prefix} ${actionLabel}`,
    cleanOrderNum ? `Order: ${cleanOrderNum}` : '',
    amt ? `Amount: ${amt}` : '',
    location ? `Location: ${location}` : '',
    cleanFlag ? `Flag: ${cleanFlag}` : '',
    cleanDetail ? cleanDetail : '',
    `Open Studio Admin: ${tg.adminUrl}`,
    '',
    'For customer privacy, full contact details are shown only after signing in to Studio Admin.',
  ].filter(Boolean);

  const html = `
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; color: #1c1917; max-width: 560px; margin: 0 auto; padding: 20px;">
  <div style="border: 1px solid #e7e5e4; border-radius: 10px; padding: 20px; background: #fff;">
    <p style="margin: 0 0 8px 0; font-size: 12px; font-weight: 700; color: ${tg.tier === 'URGENT' ? '#9f1239' : '#78350f'}; letter-spacing: 0.04em;">${escapeTelegramHtml(prefix)} NAVA STUDIO ALERT</p>
    <h1 style="margin: 0 0 12px 0; font-size: 18px; color: #1c1917;">${escapeTelegramHtml(actionLabel)}</h1>
    <table style="width: 100%; border-collapse: collapse; font-size: 14px; margin-bottom: 14px;">
      ${cleanOrderNum ? `<tr><td style="padding: 4px 0; color: #57534e;">Order</td><td style="padding: 4px 0; font-weight: 600;">${escapeTelegramHtml(cleanOrderNum)}</td></tr>` : ''}
      ${amt ? `<tr><td style="padding: 4px 0; color: #57534e;">Amount</td><td style="padding: 4px 0; font-weight: 600;">${escapeTelegramHtml(amt)}</td></tr>` : ''}
      ${location ? `<tr><td style="padding: 4px 0; color: #57534e;">Location</td><td style="padding: 4px 0;">${escapeTelegramHtml(location)}</td></tr>` : ''}
      ${cleanFlag ? `<tr><td style="padding: 4px 0; color: #9f1239;">Flag</td><td style="padding: 4px 0; color: #9f1239; font-weight: 600;">${escapeTelegramHtml(cleanFlag)}</td></tr>` : ''}
    </table>
    ${cleanDetail ? `<p style="margin: 0 0 16px 0; font-size: 14px; color: #44403c;">${escapeTelegramHtml(cleanDetail)}</p>` : ''}
    <p style="margin: 0 0 16px 0;">
      <a href="${escapeTelegramHtml(tg.adminUrl)}" style="display: inline-block; background: #6b1426; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; padding: 10px 18px; border-radius: 6px;">Open Studio Admin</a>
    </p>
    <p style="margin: 0; font-size: 12px; color: #78716c;">For customer privacy, full contact details are shown only after signing in to Studio Admin.</p>
  </div>
</div>`.trim();

  return {
    subject,
    html,
    text: textLines.join('\n'),
    adminUrl: tg.adminUrl,
    tier: tg.tier,
  };
}
