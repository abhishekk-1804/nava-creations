export interface EnvValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
}

const WEAK_SECRETS = new Set([
  'placeholder',
  'placeholder_minimum_32_character_cryptographic_secret',
  'nava-default-fallback-secret-256',
  'nava-cron-secret-2026-safe',
  'nava-dev-webhook-secret-key-2026-secure',
  'nava-dev-fallback-secret-must-be-set-in-env',
  'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90',
  'c1d2e3f4a5b60718293a4b5c6d7e8f90c1d2e3f4a5b60718293a4b5c6d7e8f90',
  'change-me',
  'secret',
  'admin',
  'password',
  '1234567890',
]);

function validateSecretField(
  name: string,
  value: string | undefined,
  isProduction: boolean,
  errors: string[],
  warnings: string[]
): void {
  const clean = value?.trim();
  if (!clean) {
    if (isProduction) {
      errors.push(`${name} is required in production.`);
    } else {
      warnings.push(`${name} is missing; using development-only dynamic secret.`);
    }
    return;
  }

  if (clean.length < 32) {
    if (isProduction) {
      errors.push(`${name} must be at least 32 characters in production (currently ${clean.length}).`);
    } else {
      warnings.push(`${name} has only ${clean.length} characters (recommended >= 32).`);
    }
  }

  if (isProduction && WEAK_SECRETS.has(clean.toLowerCase())) {
    errors.push(`${name} is configured with a known weak or placeholder value.`);
  }
}

export function isLoopbackTestDatabaseUrl(dbUrl: string | undefined): boolean {
  const clean = dbUrl?.trim();
  if (!clean) return false;
  try {
    const parsed = new URL(clean);
    const host = parsed.hostname.toLowerCase();
    const dbName = parsed.pathname.replace(/^\/+/, '').split('/')[0];
    return (host === '127.0.0.1' || host === 'localhost' || host === '::1') && dbName === 'nava_gateb_test';
  } catch {
    return false;
  }
}

/**
 * Three-part isolated test gate: test-only behaviours require APP_ENV=test,
 * a test-only-e2e- ADMIN_AUTH_SECRET prefix, and the loopback nava_gateb_test DB together.
 */
export function isIsolatedTestGate(env: Record<string, string | undefined> = process.env): boolean {
  const adminSecret = (env.ADMIN_AUTH_SECRET || '').trim();
  return (
    env.APP_ENV === 'test' &&
    adminSecret.startsWith('test-only-e2e-') &&
    isLoopbackTestDatabaseUrl(env.DATABASE_URL)
  );
}

/**
 * Validates critical environment variables and secrets.
 * Enforces strict fail-closed requirements in production.
 */
export function validateEnvironment(env: Record<string, string | undefined> = process.env): EnvValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const isProduction = env.NODE_ENV === 'production';

  for (const secretName of [
    'ADMIN_AUTH_SECRET',
    'SESSION_SIGNING_SECRET',
    'UPI_WEBHOOK_SECRET',
    'CRON_SECRET',
  ]) {
    validateSecretField(secretName, env[secretName], isProduction, errors, warnings);
  }

  // Optional one-time admin bootstrap token: never reusable as signing key and >= 32 chars
  const bootstrapToken = env.ADMIN_BOOTSTRAP_TOKEN?.trim();
  if (bootstrapToken) {
    if (bootstrapToken.length < 32) {
      errors.push(`ADMIN_BOOTSTRAP_TOKEN must be at least 32 characters when configured (currently ${bootstrapToken.length}).`);
    }
    if (WEAK_SECRETS.has(bootstrapToken.toLowerCase())) {
      errors.push('ADMIN_BOOTSTRAP_TOKEN is configured with a known weak or placeholder value.');
    }
    const adminSecret = env.ADMIN_AUTH_SECRET?.trim();
    if (adminSecret && bootstrapToken === adminSecret) {
      errors.push('ADMIN_BOOTSTRAP_TOKEN must not match ADMIN_AUTH_SECRET.');
    }
  }

  const adminAuthSecret = env.ADMIN_AUTH_SECRET?.trim();
  if (
    isProduction &&
    adminAuthSecret &&
    adminAuthSecret.startsWith('test-only-e2e-') &&
    !isLoopbackTestDatabaseUrl(env.DATABASE_URL)
  ) {
    errors.push('ADMIN_AUTH_SECRET cannot use the test-only-e2e- prefix outside the isolated loopback nava_gateb_test database.');
  }

  // Optional 2FA AES-256-GCM encryption key validation (must be base64-encoded 32 bytes)
  const totpKey = env.ADMIN_TOTP_ENCRYPTION_KEY?.trim();
  if (totpKey) {
    try {
      const bin = typeof Buffer !== 'undefined' ? Buffer.from(totpKey, 'base64') : null;
      if (bin && bin.length !== 32) {
        errors.push('ADMIN_TOTP_ENCRYPTION_KEY must decode to exactly 32 bytes (base64).');
      }
    } catch {
      errors.push('ADMIN_TOTP_ENCRYPTION_KEY must be valid base64.');
    }
  }

  // 3. Database URL validation
  const dbUrl = env.DATABASE_URL?.trim();
  if (!dbUrl) {
    if (isProduction) {
      errors.push('DATABASE_URL is required in production.');
    }
  } else {
    if (!dbUrl.startsWith('postgresql://') && !dbUrl.startsWith('postgres://')) {
      errors.push('DATABASE_URL must be a valid postgresql:// connection string.');
    }
    if (isProduction && (dbUrl.includes('placeholder') || dbUrl.includes('ep-sample'))) {
      errors.push('DATABASE_URL contains placeholder host credentials in production.');
    }
  }

  // 4. Canonical Public Site URL validation
  const siteUrl = env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!siteUrl) {
    if (isProduction) {
      errors.push('NEXT_PUBLIC_SITE_URL is required in production (non-localhost https URL).');
    } else {
      warnings.push('NEXT_PUBLIC_SITE_URL is unset.');
    }
  } else if (isProduction) {
    if (/localhost|127\.0\.0\.1/i.test(siteUrl)) {
      errors.push('NEXT_PUBLIC_SITE_URL cannot point to localhost or 127.0.0.1 in production.');
    }
    if (!siteUrl.startsWith('https://') && !siteUrl.startsWith('http://')) {
      errors.push('NEXT_PUBLIC_SITE_URL must start with https:// in production.');
    }
  }

  // 5. Anti-Bypass Guard: APP_ENV=test is forbidden in production outside the strict 3-part isolated test gate
  if (isProduction && env.APP_ENV === 'test') {
    if (!isIsolatedTestGate(env)) {
      errors.push(
        'APP_ENV=test is forbidden in production outside the isolated test gate (requires loopback nava_gateb_test DB and test-only-e2e- ADMIN_AUTH_SECRET prefix).'
      );
    } else {
      warnings.push(
        'APP_ENV=test active inside isolated test gate (nava_gateb_test + test-only-e2e- secret). Production security guards remain strictly authoritative.'
      );
    }
  }

  // 6. Merchant UPI VPA configuration validation in production
  const merchantVpa = env.MERCHANT_UPI_VPA?.trim();
  const upiApproved = env.MERCHANT_ONBOARDING_APPROVED === 'true';
  if (isProduction && upiApproved && (!merchantVpa || !merchantVpa.includes('@'))) {
    errors.push('MERCHANT_UPI_VPA must be a valid UPI handle (example@bank) when MERCHANT_ONBOARDING_APPROVED=true.');
  } else if (isProduction && !merchantVpa) {
    warnings.push('MERCHANT_UPI_VPA is unset; direct UPI checkout remains disabled until configured.');
  }

  const s3Vars = ['S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY', 'MEDIA_PUBLIC_BASE_URL'] as const;
  const setS3Vars = s3Vars.filter((k) => Boolean(env[k]?.trim()));
  if (setS3Vars.length > 0 && setS3Vars.length < s3Vars.length) {
    const missingS3 = s3Vars.filter((k) => !env[k]?.trim());
    errors.push(`Partial S3/R2 media configuration; missing: ${missingS3.join(', ')}.`);
  } else if (isProduction && setS3Vars.length === 0) {
    warnings.push('S3/R2 media storage is not configured; product image uploads are disabled.');
  }

  const isTestGate = env.APP_ENV === 'test' && isLoopbackTestDatabaseUrl(env.DATABASE_URL);
  if (isProduction && !isTestGate && env.ALLOW_TEST_MOCK_STORAGE === 'true') {
    errors.push('ALLOW_TEST_MOCK_STORAGE=true is strictly forbidden in production.');
  }
  if (isProduction && !isIsolatedTestGate(env) && env.ALLOW_TEST_NOTIFICATION_CAPTURE === 'true') {
    errors.push('ALLOW_TEST_NOTIFICATION_CAPTURE=true is strictly forbidden in production.');
  }

  // Partial Telegram owner-alert config warning (never blocks startup)
  const hasTgToken = Boolean(env.TELEGRAM_BOT_TOKEN?.trim());
  const hasTgChat = Boolean(env.TELEGRAM_CHAT_ID?.trim());
  if (hasTgToken !== hasTgChat) {
    warnings.push(
      'Partial Telegram owner-alert configuration: set both TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID together.'
    );
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Asserts production secrets are valid. Fails closed with an error in production.
 */
export function assertProductionSecrets(): void {
  if (process.env.NODE_ENV === 'production') {
    const result = validateEnvironment();
    if (!result.isValid) {
      console.error('[SECURITY FATAL] Production environment validation failed:\n' + result.errors.map(e => ` - ${e}`).join('\n'));
      throw new Error(`Production environment configuration error: ${result.errors.join('; ')}`);
    }
  }
}

let devEphemeralSecret: string | null = null;

/**
 * Resolves a strong HMAC signing secret from environment variables, failing closed in production.
 */
export function getRuntimeSigningSecret(purpose: string): string {
  const configured = (process.env.SESSION_SIGNING_SECRET || process.env.ADMIN_AUTH_SECRET || '').trim();
  if (configured.length >= 32 && !WEAK_SECRETS.has(configured.toLowerCase())) {
    return configured;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error(`A 32+ char signing secret is required in production for ${purpose}.`);
  }
  if (!devEphemeralSecret) {
    devEphemeralSecret = `dev-ephemeral-${Math.random().toString(36).slice(2)}-${Date.now()}`;
  }
  return devEphemeralSecret;
}
