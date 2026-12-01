export interface UtmTouchSnapshot {
  source: string | null;
  medium: string | null;
  campaign: string | null;
  content: string | null;
  capturedAt: string;
}

const UTM_FIRST_KEY = 'nava_utm_first_v1';
const UTM_LAST_KEY = 'nava_utm_last_v1';
const UTM_TTL_MS = 30 * 86_400_000;

function sanitizeUtmParam(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().slice(0, 80);
  if (!cleaned) return null;
  // Strictly non-PII: reject emails, phones, whitespace, or script chars
  if (cleaned.includes('@') || /\d{9,}/.test(cleaned) || /[<>'"\s\\]/.test(cleaned)) {
    return null;
  }
  const safe = cleaned.replace(/[^A-Za-z0-9._-]/g, '');
  return safe || null;
}

export function sanitizeUtmSnapshot(raw: unknown): UtmTouchSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const source = sanitizeUtmParam(obj.source ?? obj.utm_source);
  const medium = sanitizeUtmParam(obj.medium ?? obj.utm_medium);
  const campaign = sanitizeUtmParam(obj.campaign ?? obj.utm_campaign);
  const content = sanitizeUtmParam(obj.content ?? obj.utm_content);
  if (!source && !medium && !campaign && !content) return null;
  const rawDate = typeof obj.capturedAt === 'string' ? new Date(obj.capturedAt) : null;
  const capturedAt =
    rawDate && !Number.isNaN(rawDate.getTime()) ? rawDate.toISOString() : new Date().toISOString();
  return { source, medium, campaign, content, capturedAt };
}

export function captureUtmFromSearch(search: string): void {
  if (typeof window === 'undefined' || !search) return;
  try {
    const params = new URLSearchParams(search);
    const snap = sanitizeUtmSnapshot({
      source: params.get('utm_source'),
      medium: params.get('utm_medium'),
      campaign: params.get('utm_campaign'),
      content: params.get('utm_content'),
      capturedAt: new Date().toISOString(),
    });
    if (!snap) return;

    const existingFirstRaw = window.localStorage.getItem(UTM_FIRST_KEY);
    let hasValidFirst = false;
    if (existingFirstRaw) {
      const parsed = sanitizeUtmSnapshot(JSON.parse(existingFirstRaw));
      if (parsed && Date.now() - new Date(parsed.capturedAt).getTime() <= UTM_TTL_MS) {
        hasValidFirst = true;
      }
    }
    if (!hasValidFirst) {
      window.localStorage.setItem(UTM_FIRST_KEY, JSON.stringify(snap));
    }
    window.localStorage.setItem(UTM_LAST_KEY, JSON.stringify(snap));
  } catch {
    // Ignore storage/private mode restrictions
  }
}

export function readUtmAttribution(): {
  firstTouchUtm: UtmTouchSnapshot | null;
  lastTouchUtm: UtmTouchSnapshot | null;
} {
  if (typeof window === 'undefined') {
    return { firstTouchUtm: null, lastTouchUtm: null };
  }
  try {
    const firstRaw = window.localStorage.getItem(UTM_FIRST_KEY);
    const lastRaw = window.localStorage.getItem(UTM_LAST_KEY);
    const first = firstRaw ? sanitizeUtmSnapshot(JSON.parse(firstRaw)) : null;
    const last = lastRaw ? sanitizeUtmSnapshot(JSON.parse(lastRaw)) : null;
    const now = Date.now();
    return {
      firstTouchUtm:
        first && now - new Date(first.capturedAt).getTime() <= UTM_TTL_MS ? first : null,
      lastTouchUtm:
        last && now - new Date(last.capturedAt).getTime() <= UTM_TTL_MS ? last : null,
    };
  } catch {
    return { firstTouchUtm: null, lastTouchUtm: null };
  }
}
