export interface UploadedMediaImage {
  id: string | null;
  url: string;
  cardUrl: string;
  thumbUrl: string;
  publicId: string;
  width: number;
  height: number;
  altText: string | null;
  isPrimary: boolean;
  adapter: string;
}

const DEFAULT_UPLOAD_TIMEOUT_MS = 45_000;

export function mapClientUploadHttpStatusError(status: number, serverMessage?: string): string {
  const cleanServer = serverMessage?.trim();
  if (cleanServer && !/failed to fetch/i.test(cleanServer)) {
    return cleanServer;
  }
  switch (status) {
    case 401:
    case 403:
      return 'Permission denied: please sign in with an authorised studio role.';
    case 413:
      return 'File too large: exceeds maximum allowed upload size.';
    case 422:
      return 'Image-processing failure: unable to decode or convert the selected file.';
    case 503:
      return 'Storage not configured: configure Cloudflare R2 / S3 or local staging storage before uploading.';
    case 504:
      return 'Upload timeout: the upload took too long to complete. Please try again.';
    case 502:
      return 'Storage network failure: could not reach the media bucket.';
    default:
      return `Upload failed (HTTP ${status}). Please try again.`;
  }
}

export async function uploadMediaFormData(
  endpoint: string,
  formData: FormData,
  options?: { timeoutMs?: number; method?: 'POST' | 'PATCH' }
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }> {
  const controller = new AbortController();
  const timeoutMs = options?.timeoutMs ?? DEFAULT_UPLOAD_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(endpoint, {
      method: options?.method ?? 'POST',
      body: formData,
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      return {
        ok: false,
        error: mapClientUploadHttpStatusError(
          res.status,
          typeof data.error === 'string'
            ? data.error
            : typeof data.message === 'string'
            ? data.message
            : undefined
        ),
      };
    }
    return { ok: true, data };
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return {
        ok: false,
        error: 'Upload timeout: the upload exceeded the time limit. Please check your connection and try a smaller image.',
      };
    }
    const rawMsg = err instanceof Error ? err.message : '';
    if (/failed to fetch|networkerror|load failed/i.test(rawMsg) || err instanceof TypeError) {
      return {
        ok: false,
        error: 'Storage network failure: unable to connect to the upload server. Please check your connection and retry.',
      };
    }
    return {
      ok: false,
      error: rawMsg || 'Upload failed due to an unexpected connection interruption.',
    };
  } finally {
    clearTimeout(timer);
  }
}
